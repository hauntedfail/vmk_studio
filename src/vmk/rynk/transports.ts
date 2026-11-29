import type { RynkByteLink } from "./loader";

// Wire constants matching `rmk-types/src/protocol/rynk/mod.rs` and `rynk-wasm/index.html`.
export const RYNK_HEADER_SIZE = 3; // cmd: u16 LE, seq: u8
export const RYNK_TOPIC_BIT = 0x8000;
export const RYNK_HID_USAGE_PAGE = 0xff14;
export const RYNK_HID_USAGE = 0x61;
export const RYNK_HID_REPORT_SIZE = 32;
export const RYNK_USB_INTERFACE_CLASS = 0xff;
export const RYNK_USB_INTERFACE_SUBCLASS = 0x52; // 'R'
export const RYNK_USB_INTERFACE_PROTOCOL = 0x52; // 'R'
export const RYNK_BLE_SERVICE_UUID = "10900067-537f-4f0a-9b55-929e271f61ab";
export const RYNK_BLE_INPUT_CHAR_UUID = "80f9319b-0c74-43a5-9738-c59d6dda3db9";
export const RYNK_BLE_OUTPUT_CHAR_UUID = "19802524-6f90-4346-93c2-63dbc509ab55";
export const RYNK_BLE_CHUNK_SIZE = 244;

// Frozen GetVersion probe (cmd 0x0001, seq 1, empty payload), COBS-framed behind a 0x00 sync byte.
export const PROBE_GET_VERSION = Uint8Array.from([0x00, 0x02, 0x01, 0x02, 0x01, 0x00]);

export class RynkUserCancelledError extends Error {
  constructor(message = "Device selection cancelled") {
    super(message);
    this.name = "RynkUserCancelledError";
  }
}

function isAbortLikeError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "NotFoundError" ||
    err.name === "AbortError" ||
    err instanceof RynkUserCancelledError
  );
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export function cobsDecode(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let offset = 0;
  while (offset < data.length) {
    const code = data[offset++];
    if (code === 0) throw new Error("Invalid COBS code byte");
    const end = offset + code - 1;
    if (end > data.length) throw new Error("Truncated COBS block");
    while (offset < end) out.push(data[offset++]);
    if (code !== 0xff && offset < data.length) out.push(0);
  }
  return Uint8Array.from(out);
}

export function cobsEncode(data: Uint8Array): Uint8Array {
  const out: number[] = [0];
  let codeIdx = 0;
  let code = 1;
  for (let i = 0; i < data.length; i += 1) {
    const b = data[i];
    if (b === 0) {
      out[codeIdx] = code;
      codeIdx = out.length;
      out.push(0);
      code = 1;
    } else {
      out.push(b);
      code += 1;
      if (code === 0xff) {
        out[codeIdx] = code;
        codeIdx = out.length;
        out.push(0);
        code = 1;
      }
    }
  }
  out[codeIdx] = code;
  out.push(0); // trailing frame delimiter
  return Uint8Array.from(out);
}

interface FramedLinkConfig {
  label: string;
  transportLabel: string;
  start: (push: (bytes: Uint8Array) => void, end: () => void) => void;
  send: (bytes: Uint8Array) => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Shared byte-link queue with COBS pre-wasm `GetVersion` probe and clean EOF signaling.
 * Matches `rynk-wasm/index.html`'s `framedLink` contract.
 */
export function createFramedByteLink(cfg: FramedLinkConfig): RynkByteLink {
  let rx: Uint8Array = new Uint8Array(0);
  let closed = false;
  let closePromise: Promise<void> | null = null;
  let wake: (() => void) | null = null;
  const disconnectListeners = new Set<() => void>();

  const signal = () => {
    if (wake) {
      const w = wake;
      wake = null;
      w();
    }
  };

  const notifyEnd = () => {
    if (closed) return;
    closed = true;
    signal();
    for (const cb of disconnectListeners) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  };

  cfg.start((bytes) => {
    if (closed || bytes.length === 0) return;
    rx = concatBytes(rx, bytes);
    signal();
  }, notifyEnd);

  async function waitReady(timeoutMs?: number): Promise<void> {
    if (rx.length > 0 || closed) return;
    await new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        if (timer !== undefined) clearTimeout(timer);
        resolve();
      };
      wake = done;
      if (timeoutMs !== undefined) {
        timer = setTimeout(() => {
          if (wake === done) wake = null;
          reject(new Error("Timed out waiting for Rynk device response"));
        }, timeoutMs);
      }
    });
  }

  async function readFrame(timeoutMs: number): Promise<{
    cmd: number;
    seq: number;
    payload: Uint8Array;
  }> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      let delimiter = rx.indexOf(0);
      while (delimiter < 0) {
        if (closed) throw new Error("Rynk link closed during version probe");
        const remaining = Math.max(1, deadline - Date.now());
        await waitReady(remaining);
        delimiter = rx.indexOf(0);
      }
      const encoded = rx.slice(0, delimiter);
      rx = rx.slice(delimiter + 1);
      if (encoded.length === 0) continue;
      try {
        const decoded = cobsDecode(encoded);
        if (decoded.length < RYNK_HEADER_SIZE) continue;
        return {
          cmd: decoded[0] | (decoded[1] << 8),
          seq: decoded[2],
          payload: decoded.slice(RYNK_HEADER_SIZE),
        };
      } catch {
        // Skip malformed frames and resync at the next 0x00 delimiter.
      }
    }
  }

  return {
    label: cfg.label,
    transportLabel: cfg.transportLabel,
    async probeVersion(timeoutMs = 3000): Promise<{ major: number; minor: number }> {
      await cfg.send(PROBE_GET_VERSION);
      let frame;
      do {
        frame = await readFrame(timeoutMs);
      } while ((frame.cmd & RYNK_TOPIC_BIT) !== 0);

      if (frame.payload.length < 3 || frame.payload[0] !== 0x00) {
        throw new Error(`Unexpected Rynk version reply: [${Array.from(frame.payload).join(", ")}]`);
      }
      return { major: frame.payload[1], minor: frame.payload[2] };
    },
    send: cfg.send,
    async recv(): Promise<Uint8Array> {
      await waitReady();
      if (rx.length > 0) {
        const chunk = rx;
        rx = new Uint8Array(0);
        return chunk;
      }
      return new Uint8Array(0);
    },
    onDisconnect(cb: () => void): () => void {
      disconnectListeners.add(cb);
      return () => {
        disconnectListeners.delete(cb);
      };
    },
    async close(): Promise<void> {
      if (!closePromise) {
        closePromise = (async () => {
          notifyEnd();
          try {
            await cfg.close();
          } catch {
            // ignore transport close errors
          }
        })();
      }
      await closePromise;
    },
  };
}

/**
 * Connect to an RMK / Rust VMK Rynk keyboard over its vendor-specific USB bulk
 * interface (`class 0xFF, subclass 'R' (0x52), protocol 'R' (0x52)`).
 */
export async function openRynkWebUsbLink(): Promise<RynkByteLink> {
  if (!navigator.usb) {
    throw new Error("WebUSB is not available in this browser. Use Chrome or Edge.");
  }

  let device: USBDevice;
  try {
    device = await navigator.usb.requestDevice({
      filters: [
        {
          classCode: RYNK_USB_INTERFACE_CLASS,
          subclassCode: RYNK_USB_INTERFACE_SUBCLASS,
          protocolCode: RYNK_USB_INTERFACE_PROTOCOL,
        },
      ],
    });
  } catch (err) {
    if (isAbortLikeError(err)) throw new RynkUserCancelledError();
    throw err;
  }

  let claimedInterface: number | null = null;
  try {
    if (!device.opened) await device.open();
    if (!device.configuration && device.configurations.length > 0) {
      await device.selectConfiguration(device.configurations[0].configurationValue);
    }

    const config = device.configuration;
    if (!config) {
      throw new Error("USB device has no active configuration");
    }

    let ifaceNum: number | null = null;
    let altSetting = 0;
    let epIn: USBEndpoint | null = null;
    let epOut: USBEndpoint | null = null;

    for (const iface of config.interfaces) {
      for (const alt of iface.alternates) {
        if (
          alt.interfaceClass === RYNK_USB_INTERFACE_CLASS &&
          alt.interfaceSubclass === RYNK_USB_INTERFACE_SUBCLASS &&
          alt.interfaceProtocol === RYNK_USB_INTERFACE_PROTOCOL
        ) {
          const foundIn = alt.endpoints.find((e) => e.direction === "in" && e.type === "bulk");
          const foundOut = alt.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
          if (foundIn && foundOut) {
            ifaceNum = iface.interfaceNumber;
            altSetting = alt.alternateSetting;
            epIn = foundIn;
            epOut = foundOut;
            break;
          }
        }
      }
      if (ifaceNum !== null) break;
    }

    if (ifaceNum === null || !epIn || !epOut) {
      throw new Error(
        "Selected USB device does not expose a Rynk vendor bulk interface (0xFF/0x52/0x52)."
      );
    }

    await device.claimInterface(ifaceNum);
    claimedInterface = ifaceNum;
    if (altSetting !== 0) {
      await device.selectAlternateInterface(ifaceNum, altSetting);
    }

    const vid = device.vendorId.toString(16).padStart(4, "0");
    const pid = device.productId.toString(16).padStart(4, "0");
    const label = device.productName?.trim() || `USB ${vid}:${pid}`;
    const inEndpoint = epIn.endpointNumber;
    const outEndpoint = epOut.endpointNumber;
    const inPacketSize = Math.max(64, epIn.packetSize || 64);
    const outPacketSize = Math.max(64, epOut.packetSize || 64);

    let stopping = false;
    let onUsbDisconnect: ((ev: USBConnectionEvent) => void) | null = null;

    return createFramedByteLink({
      label,
      transportLabel: "WebUSB",
      start(push, end) {
        onUsbDisconnect = (ev) => {
          if (ev.device === device) {
            stopping = true;
            end();
          }
        };
        navigator.usb?.addEventListener("disconnect", onUsbDisconnect);

        (async () => {
          try {
            while (!stopping) {
              const res = await device.transferIn(inEndpoint, inPacketSize);
              if (res.status !== "ok") break;
              if (res.data && res.data.byteLength > 0) {
                push(
                  new Uint8Array(
                    res.data.buffer,
                    res.data.byteOffset,
                    res.data.byteLength
                  )
                );
              }
            }
          } catch {
            // Transfer fails when device disconnects or closes.
          } finally {
            end();
          }
        })();
      },
      async send(bytes) {
        for (let off = 0; off < bytes.length; off += outPacketSize) {
          const slice = bytes.slice(off, Math.min(off + outPacketSize, bytes.length));
          const res = await device.transferOut(outEndpoint, slice);
          if (res.status !== "ok") {
            throw new Error(`USB bulk OUT transfer failed (${res.status})`);
          }
        }
      },
      async close() {
        stopping = true;
        if (onUsbDisconnect) {
          navigator.usb?.removeEventListener("disconnect", onUsbDisconnect);
        }
        try {
          if (claimedInterface !== null) {
            await device.releaseInterface(claimedInterface);
          }
        } catch {
          // ignore release errors
        }
        try {
          if (device.opened) await device.close();
        } catch {
          // ignore close errors
        }
      },
    });
  } catch (err) {
    try {
      if (claimedInterface !== null) await device.releaseInterface(claimedInterface);
    } catch {
      // ignore
    }
    try {
      if (device.opened) await device.close();
    } catch {
      // ignore
    }
    throw err;
  }
}

/**
 * Connect to an OS-bonded BLE (or HID) Rynk keyboard via `RynkHidService`
 * (usage page `0xFF14`, usage `0x61`, 32-byte reports, report ID 0).
 */
export async function openRynkWebHidLink(): Promise<RynkByteLink> {
  if (!navigator.hid) {
    throw new Error("WebHID is not available in this browser. Use Chrome or Edge.");
  }

  let devices: HIDDevice[];
  try {
    devices = await navigator.hid.requestDevice({
      filters: [{ usagePage: RYNK_HID_USAGE_PAGE, usage: RYNK_HID_USAGE }],
    });
  } catch (err) {
    if (isAbortLikeError(err)) throw new RynkUserCancelledError();
    throw err;
  }

  if (!devices.length) {
    throw new RynkUserCancelledError();
  }

  const device = devices[0];
  if (!device.opened) {
    await device.open();
  }

  const vid = device.vendorId.toString(16).padStart(4, "0");
  const pid = device.productId.toString(16).padStart(4, "0");
  const label = device.productName?.trim() || `HID ${vid}:${pid}`;

  let onReport: ((ev: HIDInputReportEvent) => void) | null = null;
  let onHidDisconnect: ((ev: HIDConnectionEvent) => void) | null = null;

  return createFramedByteLink({
    label,
    transportLabel: "WebHID (BLE)",
    start(push, end) {
      onReport = (ev) => {
        const bytes = new Uint8Array(
          ev.data.buffer,
          ev.data.byteOffset,
          ev.data.byteLength
        );
        push(bytes);
      };
      onHidDisconnect = (ev) => {
        if (ev.device === device) end();
      };
      device.addEventListener("inputreport", onReport);
      navigator.hid?.addEventListener("disconnect", onHidDisconnect);
    },
    async send(bytes) {
      for (let off = 0; off < bytes.length; off += RYNK_HID_REPORT_SIZE) {
        const chunk = bytes.subarray(off, off + RYNK_HID_REPORT_SIZE);
        const report = new Uint8Array(RYNK_HID_REPORT_SIZE);
        report.set(chunk);
        await device.sendReport(0, report);
      }
    },
    async close() {
      if (onReport) device.removeEventListener("inputreport", onReport);
      if (onHidDisconnect) navigator.hid?.removeEventListener("disconnect", onHidDisconnect);
      try {
        if (device.opened) await device.close();
      } catch {
        // ignore close errors
      }
    },
  });
}

/**
 * Connect to a Rynk keyboard directly over BLE GATT (`RynkGattService`).
 */
export async function openRynkWebBleLink(): Promise<RynkByteLink> {
  if (!navigator.bluetooth) {
    throw new Error("Web Bluetooth is not available in this browser.");
  }

  let device: BluetoothDevice;
  try {
    device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [RYNK_BLE_SERVICE_UUID] }],
    });
  } catch (err) {
    if (isAbortLikeError(err)) throw new RynkUserCancelledError();
    throw err;
  }

  if (!device.gatt) {
    throw new Error("Selected Bluetooth device does not expose a GATT server");
  }

  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(RYNK_BLE_SERVICE_UUID);
  const inputChar = await service.getCharacteristic(RYNK_BLE_INPUT_CHAR_UUID);
  const outputChar = await service.getCharacteristic(RYNK_BLE_OUTPUT_CHAR_UUID);

  let onNotify: ((ev: Event) => void) | null = null;
  let onGattDisconnect: (() => void) | null = null;

  await inputChar.startNotifications();

  return createFramedByteLink({
    label: device.name?.trim() || "BLE Rynk Keyboard",
    transportLabel: "Web Bluetooth",
    start(push, end) {
      onNotify = (ev) => {
        const target = ev.target as BluetoothRemoteGATTCharacteristic | null;
        const val = target?.value;
        if (!val || val.byteLength === 0) return;
        push(new Uint8Array(val.buffer, val.byteOffset, val.byteLength));
      };
      onGattDisconnect = () => end();
      inputChar.addEventListener("characteristicvaluechanged", onNotify);
      device.addEventListener("gattserverdisconnected", onGattDisconnect);
    },
    async send(bytes) {
      // Acknowledged GATT writes preserve stream order per `rynk` transport contract.
      for (let off = 0; off < bytes.length; off += RYNK_BLE_CHUNK_SIZE) {
        const chunk = bytes.slice(off, Math.min(off + RYNK_BLE_CHUNK_SIZE, bytes.length));
        await outputChar.writeValueWithResponse(chunk);
      }
    },
    async close() {
      if (onNotify) inputChar.removeEventListener("characteristicvaluechanged", onNotify);
      if (onGattDisconnect) device.removeEventListener("gattserverdisconnected", onGattDisconnect);
      try {
        await inputChar.stopNotifications();
      } catch {
        // ignore
      }
      try {
        if (device.gatt?.connected) device.gatt.disconnect();
      } catch {
        // ignore
      }
    },
  });
}

/**
 * Connect to a Rynk device over Web Serial (USB CDC / UART / QEMU).
 */
export async function openRynkWebSerialLink(): Promise<RynkByteLink> {
  if (!navigator.serial) {
    throw new Error("Web Serial is not available in this browser. Use Chrome or Edge.");
  }

  let port: SerialPort;
  try {
    port = await navigator.serial.requestPort();
  } catch (err) {
    if (isAbortLikeError(err)) throw new RynkUserCancelledError();
    throw err;
  }

  await port.open({ baudRate: 115200 });
  if (!port.readable || !port.writable) {
    await port.close();
    throw new Error("Opened serial port does not expose readable/writable streams");
  }

  const reader = port.readable.getReader();
  let writer: WritableStreamDefaultWriter<Uint8Array>;
  try {
    writer = port.writable.getWriter();
  } catch (err) {
    reader.releaseLock();
    await port.close();
    throw err;
  }

  const info = port.getInfo();
  const label =
    info.usbVendorId !== undefined && info.usbProductId !== undefined
      ? `Serial ${info.usbVendorId.toString(16).padStart(4, "0")}:${info.usbProductId
          .toString(16)
          .padStart(4, "0")}`
      : "Web Serial Rynk";

  let onSerialDisconnect: ((ev: Event) => void) | null = null;

  return createFramedByteLink({
    label,
    transportLabel: "Web Serial",
    start(push, end) {
      onSerialDisconnect = (ev) => {
        if (ev.target === port) end();
      };
      navigator.serial?.addEventListener("disconnect", onSerialDisconnect);

      (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value && value.length > 0) push(value);
          }
        } catch {
          // ignore read error on disconnect
        } finally {
          end();
        }
      })();
    },
    async send(bytes) {
      await writer.write(bytes);
    },
    async close() {
      if (onSerialDisconnect) {
        navigator.serial?.removeEventListener("disconnect", onSerialDisconnect);
      }
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
      try {
        await writer.abort();
      } catch {
        // ignore
      }
      try {
        writer.releaseLock();
      } catch {
        // ignore
      }
      try {
        await port.close();
      } catch {
        // ignore
      }
    },
  });
}

export interface RynkTransportOption {
  id: "webusb" | "webhid" | "webble" | "webserial";
  label: string;
  description: string;
  available: boolean;
  isWireless?: boolean;
  open: () => Promise<RynkByteLink>;
}

export function getAvailableRynkTransports(): RynkTransportOption[] {
  if (typeof navigator === "undefined") return [];
  return [
    {
      id: "webusb",
      label: "USB (WebUSB)",
      description: "RMK / Rust VMK native vendor bulk USB interface",
      available: Boolean(navigator.usb),
      open: openRynkWebUsbLink,
    },
    {
      id: "webhid",
      label: "BLE / OS Bond (WebHID)",
      description: "RynkHidService (0xFF14) over existing OS Bluetooth bond",
      available: Boolean(navigator.hid),
      isWireless: true,
      open: openRynkWebHidLink,
    },
    {
      id: "webble",
      label: "BLE GATT (Web Bluetooth)",
      description: "Direct Rynk GATT service connection",
      available: Boolean(navigator.bluetooth),
      isWireless: true,
      open: openRynkWebBleLink,
    },
    {
      id: "webserial",
      label: "Serial (Web Serial)",
      description: "USB CDC / UART / QEMU Rynk link",
      available: Boolean(navigator.serial),
      open: openRynkWebSerialLink,
    },
  ];
}
