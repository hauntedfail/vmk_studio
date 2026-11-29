import { describe, expect, it, beforeAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const zmkRpcMock = vi.hoisted(() => ({
  create_rpc_connection: vi.fn(),
  call_rpc: vi.fn(),
}));

vi.mock("@zmkfirmware/zmk-studio-ts-client", () => ({
  create_rpc_connection: zmkRpcMock.create_rpc_connection,
}));
vi.mock("@zmkfirmware/zmk-studio-ts-client/core", () => ({
  LockState: {
    ZMK_STUDIO_CORE_LOCK_STATE_LOCKED: 0,
    ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED: 1,
  },
}));
vi.mock("@zmkfirmware/zmk-studio-ts-client/keymap", () => ({
  SetLayerBindingResponse: {
    SET_LAYER_BINDING_RESP_OK: 0,
  },
  SetLayerPropsResponse: {
    SET_LAYER_PROPS_RESP_OK: 0,
  },
}));
vi.mock("../../rpc/logging", () => ({
  call_rpc: zmkRpcMock.call_rpc,
}));

import {
  initRynkWasmSync,
  getRynkKeycodeCatalog,
  decideRynkActiveConnection,
  type KeyAction,
} from "../rynk/loader";
import {
  cobsDecode,
  cobsEncode,
  createFramedByteLink,
  RYNK_HEADER_SIZE,
} from "../rynk/transports";
import {
  RYNK_BEHAVIOR_ID,
  behaviorBindingToRynkKeyAction,
  buildRynkProjectedLayouts,
  isProtectedRynkKeyAction,
  rynkKeyActionToBehaviorBinding,
} from "../rynk/adapter";
import {
  RynkFirmwareBackend,
  type RynkClientLike,
} from "../backends/rynkBackend";
import { ZmkFirmwareBackend } from "../backends/zmkBackend";
import { BackendLockedError, type BackendLiveStatus, type BackendLockStatus } from "../backends/types";

// Load the real compiled rynk-wasm binary once for end-to-end protocol tests.
beforeAll(() => {
  const wasmPath = path.resolve(__dirname, "../rynk/wasm/rynk_wasm_bg.wasm");
  const wasmBytes = fs.readFileSync(wasmPath);
  initRynkWasmSync(wasmBytes);
});

// ---- Minimal postcard encoder helpers (matching rmk-types snapshots/wire_values.snap) ----

function encodeVarint(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

function encodeString(s: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(s));
  return [...encodeVarint(bytes.length), ...bytes];
}

function encodeF32(v: number): number[] {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setFloat32(0, v, true);
  return Array.from(new Uint8Array(buf));
}

function encodeFrame(cmd: number, seq: number, payload: number[]): Uint8Array {
  const raw = Uint8Array.from([cmd & 0xff, (cmd >> 8) & 0xff, seq, ...payload]);
  return cobsEncode(raw);
}

function encodeOk(payload: number[]): number[] {
  return [0x00, ...payload];
}

function encodeErr(rynkErrVariant: number): number[] {
  return [0x01, rynkErrVariant];
}

// KeyAction wire encoding matching snapshots/wire_values.snap
function encodeKeyAction(action: KeyAction, hidByte: Map<string, number>): number[] {
  if (action === "No") return [0x00];
  if (action === "Transparent") return [0x01];
  if ("Morse" in action) return [0x05, action.Morse];
  if ("Single" in action) {
    const s = action.Single;
    if (s === "No") return [0x02, 0x00];
    if (typeof s === "object" && "Key" in s && "Hid" in s.Key) {
      return [0x02, 0x01, 0x00, hidByte.get(s.Key.Hid) ?? 0];
    }
    if (typeof s === "object" && "LayerOn" in s) {
      return [0x02, 0x04, s.LayerOn];
    }
    if (typeof s === "object" && "User" in s) {
      return [0x02, 0x13, s.User];
    }
    if (typeof s === "object" && "KeyboardControl" in s) {
      const idx =
        s.KeyboardControl === "Bootloader"
          ? 0
          : s.KeyboardControl === "Reboot"
            ? 1
            : s.KeyboardControl === "SwapCtrlGuiToggle"
              ? 4
              : 0;
      return [0x02, 0x11, idx];
    }
  }
  throw new Error(`Unsupported test KeyAction encoding: ${JSON.stringify(action)}`);
}

function decodeKeyAction(bytes: Uint8Array, byteToHid: Map<number, string>): KeyAction {
  const tag = bytes[0];
  if (tag === 0x00) return "No";
  if (tag === 0x01) return "Transparent";
  if (tag === 0x05) return { Morse: bytes[1] };
  if (tag === 0x02) {
    const actionTag = bytes[1];
    if (actionTag === 0x00) return { Single: "No" };
    if (actionTag === 0x01 && bytes[2] === 0x00) {
      return { Single: { Key: { Hid: (byteToHid.get(bytes[3]) ?? "No") as never } } };
    }
    if (actionTag === 0x04) {
      return { Single: { LayerOn: bytes[2] } };
    }
    if (actionTag === 0x13) {
      return { Single: { User: bytes[2] } };
    }
  }
  throw new Error(`Unsupported test KeyAction decoding: [${Array.from(bytes).join(",")}]`);
}

function encodeCompressedLayoutBlob(variants: Array<{
  name: string;
  keys: Array<{ row: number; col: number; x: number; y: number }>;
}>): Uint8Array {
  const bytes: number[] = [];
  bytes.push(0); // default_variant = 0
  bytes.push(...encodeVarint(variants.length));
  for (const v of variants) {
    bytes.push(...encodeString(v.name));
    bytes.push(...encodeVarint(v.keys.length));
    for (const k of v.keys) {
      bytes.push(k.row, k.col);
      bytes.push(...encodeF32(k.x), ...encodeF32(k.y), ...encodeF32(1.0), ...encodeF32(1.0));
      bytes.push(...encodeF32(0.0)); // r
      bytes.push(0x00); // rect2: None
      bytes.push(0x00); // pivot: None
    }
    bytes.push(0x00); // encoders: empty vec
  }
  return new Uint8Array(zlib.deflateRawSync(Uint8Array.from(bytes)));
}

interface SimOptions {
  protocolMajor?: number;
  protocolMinor?: number;
  numLayers?: number;
  numRows?: number;
  numCols?: number;
  storageEnabled?: boolean;
  bulkTransferSupported?: boolean;
  initialLocked?: boolean;
  unlockKeys?: Array<[number, number]>;
  layoutBlob?: Uint8Array;
  productName?: string;
}

/**
 * In-memory COBS + postcard Rynk firmware simulator speaking the real wire
 * protocol (rmk-types v0.3) directly into the real compiled `rynk-wasm` binary.
 */
function createSimulatedRynkLink(opts: SimOptions = {}) {
  const catalog = getRynkKeycodeCatalog();
  const hidByte = catalog.hidNameToByte as Map<string, number>;
  const byteToHid = catalog.hidByteToName as Map<number, string>;

  const numLayers = opts.numLayers ?? 2;
  const numRows = opts.numRows ?? 2;
  const numCols = opts.numCols ?? 2;
  const storageEnabled = opts.storageEnabled ?? true;
  const bulkSupported = opts.bulkTransferSupported ?? true;
  const layoutBlob = opts.layoutBlob ?? new Uint8Array(0);
  const protocolMajor = opts.protocolMajor ?? 0;
  const protocolMinor = opts.protocolMinor ?? 3;
  const unlockKeys = opts.unlockKeys ?? [
    [0, 0],
    [0, 1],
  ];

  let locked = opts.initialLocked ?? true;
  let unlockStep = 0;
  let storageResetCalls = 0;
  let singleGetKeyCalls = 0;
  let bulkGetKeymapCalls = 0;
  let closed = false;

  const totalKeys = numLayers * numRows * numCols;
  const keymap: KeyAction[] = Array.from({ length: totalKeys }, (_, i) => {
    if (i === 0) return { Single: { Key: { Hid: "A" } } };
    if (i === 1) return { Single: { Key: { Hid: "B" } } };
    if (i === 2) return { Single: { LayerOn: 1 } };
    if (i === 3) return { Single: { User: 2 } };
    return "Transparent";
  });

  let pushToHost: ((bytes: Uint8Array) => void) | null = null;
  let endHost: (() => void) | null = null;
  let rxAccum: Uint8Array = new Uint8Array(0);

  const handleRequestFrame = (frame: Uint8Array) => {
    const cmd = frame[0] | (frame[1] << 8);
    const seq = frame[2];
    const req = frame.subarray(RYNK_HEADER_SIZE);

    const reply = (payload: number[]) => {
      pushToHost?.(encodeFrame(cmd, seq, payload));
    };

    switch (cmd) {
      case 0x0001: // GetVersion
        reply(encodeOk([protocolMajor, protocolMinor]));
        break;

      case 0x0002: // GetCapabilities
        reply(
          encodeOk([
            numLayers,
            numRows,
            numCols,
            0, // num_encoders
            8, // max_combos
            4, // max_combo_keys
            8, // max_macros
            ...encodeVarint(256), // macro_space_size
            storageEnabled ? 1 : 0, // macros_writable
            4, // max_morses
            4, // max_patterns_per_key
            4, // max_forks
            storageEnabled ? 1 : 0, // storage_enabled
            0, // lighting_enabled
            1, // is_split
            1, // num_split_peripherals
            1, // ble_enabled
            5, // num_ble_profiles
            2, // max_connections
            0, // dongle_profile = None
            ...encodeVarint(240), // max_payload_size
            16, // max_bulk_keys
            4, // max_bulk_items
            bulkSupported ? 1 : 0, // bulk_transfer_supported
          ])
        );
        break;

      case 0x000a: // GetDeviceInfo
        reply(
          encodeOk([
            0,
            8,
            1, // rmk_version 0.8.1
            ...encodeVarint(0x4c4b), // vendor_id
            ...encodeVarint(0x4643), // product_id
            ...encodeString("VMK"),
            ...encodeString(opts.productName ?? "Toucan 2 Rynk"),
            ...encodeString("rynk:0001"),
          ])
        );
        break;

      case 0x0009: {
        // GetLayout (u32 offset varint -> LayoutChunk)
        const offset = req[0] ?? 0;
        const slice = layoutBlob.subarray(offset, offset + 200);
        reply(
          encodeOk([
            ...encodeVarint(layoutBlob.length),
            ...encodeVarint(slice.length),
            ...Array.from(slice),
          ])
        );
        break;
      }

      case 0x0006: // GetLockStatus
        reply(
          encodeOk([
            locked ? 1 : 0,
            0, // unlocking
            locked ? unlockKeys.length : 0,
            ...encodeVarint(unlockKeys.length),
            ...unlockKeys.flat(),
          ])
        );
        break;

      case 0x0007: {
        // UnlockPoll
        if (!locked) {
          reply(encodeOk([0, 0, 0, ...encodeVarint(unlockKeys.length), ...unlockKeys.flat()]));
          break;
        }
        if (unlockKeys.length === 0) {
          reply(encodeOk([1, 0, 0, 0]));
          break;
        }
        unlockStep += 1;
        const remaining = Math.max(0, unlockKeys.length - unlockStep);
        if (remaining === 0) {
          locked = false;
        }
        reply(
          encodeOk([
            locked ? 1 : 0,
            locked ? 1 : 0,
            remaining,
            ...encodeVarint(unlockKeys.length),
            ...unlockKeys.flat(),
          ])
        );
        break;
      }

      case 0x0008: // Lock
        locked = true;
        unlockStep = 0;
        reply(encodeOk([]));
        break;

      case 0x0005: // StorageReset
        if (locked) {
          reply(encodeErr(7)); // RynkError::Locked
        } else if (!storageEnabled) {
          reply(encodeErr(4)); // Unimplemented
        } else {
          storageResetCalls += 1;
          reply(encodeOk([]));
        }
        break;

      case 0x0101: {
        // GetKeyAction
        singleGetKeyCalls += 1;
        const [layer, row, col] = req;
        const idx = layer * numRows * numCols + row * numCols + col;
        reply(encodeOk(encodeKeyAction(keymap[idx] ?? "No", hidByte)));
        break;
      }

      case 0x0102: {
        // SetKeyAction
        if (locked) {
          reply(encodeErr(7)); // RynkError::Locked
          break;
        }
        const [layer, row, col] = req;
        const actionBytes = req.subarray(3);
        const idx = layer * numRows * numCols + row * numCols + col;
        keymap[idx] = decodeKeyAction(actionBytes, byteToHid);
        reply(encodeOk([]));
        break;
      }

      case 0x0107: {
        // GetKeymapBulk
        bulkGetKeymapCalls += 1;
        const [layer, startRow, startCol] = req;
        const start = layer * numRows * numCols + startRow * numCols + startCol;
        const page = keymap.slice(start, start + 16);
        const encodedActions = page.flatMap((a) => encodeKeyAction(a, hidByte));
        reply(encodeOk([...encodeVarint(page.length), ...encodedActions]));
        break;
      }

      case 0x0103: // GetDefaultLayer
        reply(encodeOk([0]));
        break;

      case 0x0801: // GetCurrentLayer
        reply(encodeOk([1]));
        break;

      case 0x0805: // GetWpm
        reply(encodeOk([...encodeVarint(72)]));
        break;

      case 0x0803: // GetBatteryStatus (Available { Discharging, Some(85) })
        reply(encodeOk([0x01, 0x01, 0x01, 85]));
        break;

      case 0x0702: // GetConnectionStatus (Configured, [Connected+bonded], selected=0, Usb)
        reply(encodeOk([0x02, 0x01, 0x01, 0x01, 0x00, 0x00]));
        break;

      default:
        reply(encodeErr(6)); // UnknownCmd
        break;
    }
  };

  const link = createFramedByteLink({
    label: "Sim Rynk",
    transportLabel: "WebUSB (Sim)",
    start(push, end) {
      pushToHost = push;
      endHost = end;
    },
    async send(bytes) {
      if (closed) throw new Error("Simulated link closed");
      const merged = new Uint8Array(rxAccum.length + bytes.length);
      merged.set(rxAccum, 0);
      merged.set(bytes, rxAccum.length);
      rxAccum = merged;

      for (;;) {
        const delim = rxAccum.indexOf(0);
        if (delim < 0) break;
        const raw = rxAccum.subarray(0, delim);
        rxAccum = rxAccum.subarray(delim + 1);
        if (raw.length === 0) continue;
        const decoded = cobsDecode(raw);
        if (decoded.length >= RYNK_HEADER_SIZE) {
          handleRequestFrame(decoded);
        }
      }
    },
    async close() {
      closed = true;
      endHost?.();
    },
  });

  return {
    link,
    keymap,
    isClosed: () => closed,
    getCounts: () => ({ storageResetCalls, singleGetKeyCalls, bulkGetKeymapCalls }),
    pushTopic(cmd: number, payload: number[]) {
      pushToHost?.(encodeFrame(cmd, 0, payload));
    },
  };
}

describe("rynk-wasm runtime & protocol end-to-end", () => {
  it("loads the compiled rynk-wasm keycode catalog and connection helper", () => {
    const cat = getRynkKeycodeCatalog();
    expect(cat.hidKeycodes.length).toBeGreaterThan(100);
    expect(cat.hidNameToByte.get("A")).toBe(0x04);
    expect(cat.hidByteToName.get(0x2c)).toBe("Space");
    expect(cat.consumerKeys).toContain("VolumeIncrement");
    expect(cat.systemControlKeys).toContain("Sleep");

    expect(
      decideRynkActiveConnection({
        usb: "Configured",
        ble: [{ state: "Connected", bonded: true }],
        selected: 0,
        preferred: "Usb",
      })
    ).toBe("Usb");
    expect(
      decideRynkActiveConnection({
        usb: "Disabled",
        ble: [{ state: "Connected", bonded: true }],
        selected: 0,
        preferred: "Usb",
      })
    ).toBe("Ble");
  });

  it("connects via real rynk-wasm, decodes compressed LayoutInfo, enforces lock, unlocks, writes, streams topics, and disconnects", async () => {
    const layoutBlob = encodeCompressedLayoutBlob([
      {
        name: "Default Split",
        keys: [
          { row: 0, col: 0, x: 0.5, y: 0.5 },
          { row: 0, col: 1, x: 1.5, y: 0.5 },
          { row: 1, col: 0, x: 0.5, y: 1.5 },
          { row: 1, col: 1, x: 1.5, y: 1.5 },
        ],
      },
      {
        name: "Compact 2-key",
        keys: [
          { row: 0, col: 0, x: 0.5, y: 0.5 },
          { row: 1, col: 1, x: 1.5, y: 0.5 },
        ],
      },
    ]);

    const sim = createSimulatedRynkLink({
      numLayers: 2,
      numRows: 2,
      numCols: 2,
      initialLocked: true,
      unlockKeys: [
        [0, 0],
        [0, 1],
      ],
      layoutBlob,
    });

    const backend = await RynkFirmwareBackend.connect(sim.link);
    try {
      // Handshake identity & capabilities
      expect(backend.protocol).toBe("rynk");
      expect(backend.info.name).toBe("Toucan 2 Rynk");
      expect(backend.info.firmwareVersion).toBe("RMK 0.8.1");
      expect(backend.info.protocolVersion).toBe("Rynk v0.3");
      expect(backend.capabilities.supportsExplicitSave).toBe(false);
      expect(backend.capabilities.supportsLiveReadWhileLocked).toBe(true);
      expect(backend.capabilities.supportsLockPoll).toBe(true);
      expect(backend.capabilities.supportsRelock).toBe(true);
      expect(backend.capabilities.supportsStorageReset).toBe(true);
      expect(backend.capabilities.supportsLayerAddRemove).toBe(false);
      expect(backend.capabilities.supportsPhysicalLayoutSelect).toBe(true);

      // Compressed LayoutInfo decoded inside WASM -> projected into PhysicalLayout[]
      const { layouts, activeLayoutIndex } = await backend.getPhysicalLayouts();
      expect(activeLayoutIndex).toBe(0);
      expect(layouts).toHaveLength(2);
      expect(layouts[0].name).toBe("Default Split");
      expect(layouts[0].keys).toHaveLength(4);
      expect(layouts[1].name).toBe("Compact 2-key");
      expect(layouts[1].keys).toHaveLength(2);

      // Live keymap read succeeds EVEN WHILE LOCKED (via GetKeymapBulk)
      const km = await backend.getKeymap();
      expect(km.layers).toHaveLength(2);
      expect(km.layers[0].bindings).toHaveLength(4);
      expect(backend.getRynkAction(0, 0)).toEqual({ Single: { Key: { Hid: "A" } } });
      expect(backend.getRynkAction(0, 3)).toEqual({ Single: { User: 2 } });
      expect(sim.getCounts().bulkGetKeymapCalls).toBeGreaterThan(0);

      // Subscribe to lock & live status events
      const lockEvents: BackendLockStatus[] = [];
      const liveEvents: Array<Partial<BackendLiveStatus>> = [];
      const disconnectReasons: Array<string | undefined> = [];
      backend.subscribe({
        onLockStatusChanged: (s) => lockEvents.push(s),
        onLiveStatusChanged: (p) => liveEvents.push(p),
        onDisconnected: (r) => disconnectReasons.push(r),
      });

      // Write while locked rejects with BackendLockedError
      const initialLock = await backend.getLockStatus();
      expect(initialLock.locked).toBe(true);
      expect(initialLock.keyPositions).toEqual([
        [0, 0],
        [0, 1],
      ]);
      await expect(
        backend.setRynkAction(0, 0, { Single: { Key: { Hid: "Z" } } })
      ).rejects.toBeInstanceOf(BackendLockedError);

      // Unlock poll countdown: 2 keys -> 1 remaining -> unlocked
      const poll1 = await backend.pollUnlock();
      expect(poll1.locked).toBe(true);
      expect(poll1.unlocking).toBe(true);
      expect(poll1.remainingKeys).toBe(1);

      const poll2 = await backend.pollUnlock();
      expect(poll2.locked).toBe(false);
      expect(poll2.remainingKeys).toBe(0);

      // Write native Rynk KeyAction now succeeds and updates firmware state
      const projectedBinding = await backend.setRynkAction(0, 0, {
        Single: { Key: { Hid: "Z" } },
      });
      expect(projectedBinding.behaviorId).toBe(RYNK_BEHAVIOR_ID.KEY_PRESS);
      expect(sim.keymap[0]).toEqual({ Single: { Key: { Hid: "Z" } } });
      expect(backend.getRynkAction(0, 0)).toEqual({ Single: { Key: { Hid: "Z" } } });

      // Write via shared BehaviorBinding interface also translates to Rynk KeyAction
      await backend.setBinding(0, 1, {
        behaviorId: RYNK_BEHAVIOR_ID.MOMENTARY_LAYER,
        param1: 1,
        param2: 0,
      });
      expect(sim.keymap[1]).toEqual({ Single: { LayerOn: 1 } });

      // Switch active physical layout variant
      const compactKm = await backend.setActivePhysicalLayout(1);
      expect(compactKm?.layers[0].bindings).toHaveLength(2);
      expect(backend.getKeyMatrixPosition(1)).toEqual({ row: 1, col: 1 });

      // Live status query
      const liveStatus = await backend.getLiveStatus();
      expect(liveStatus).toMatchObject({
        currentLayer: 1,
        defaultLayer: 0,
        wpm: 72,
        batteryLabel: "85%",
        connectionLabel: "USB",
      });

      // Topic pushes stream concurrently through next_topic()
      sim.pushTopic(0x8001, [2]); // LayerChange(2)
      sim.pushTopic(0x8002, encodeVarint(95)); // WpmUpdate(95)
      sim.pushTopic(0x8006, [0x01, 0x00, 0x01, 91]); // BatteryStatusChange(Charging, 91%)
      await new Promise((r) => setTimeout(r, 40));
      expect(liveEvents).toEqual(
        expect.arrayContaining([
          { currentLayer: 2 },
          { wpm: 95 },
          { batteryLabel: "91% ⚡" },
        ])
      );

      // Storage reset works while unlocked
      await backend.resetSettings();
      expect(sim.getCounts().storageResetCalls).toBe(1);

      // Relock blocks subsequent writes again
      await backend.lock();
      expect(lockEvents[lockEvents.length - 1]?.locked).toBe(true);
      await expect(backend.resetSettings()).rejects.toBeInstanceOf(BackendLockedError);

      // Disconnect closes the link cleanly
      await backend.disconnect();
      expect(sim.isClosed()).toBe(true);
      expect(disconnectReasons.length).toBeGreaterThanOrEqual(1);
    } finally {
      await backend.disconnect();
    }
  });

  it("falls back to per-key GetKeyAction when bulk_transfer_supported is false and gates storage_reset when storage is disabled", async () => {
    const sim = createSimulatedRynkLink({
      numLayers: 2,
      numRows: 2,
      numCols: 2,
      bulkTransferSupported: false,
      storageEnabled: false,
      initialLocked: false,
      unlockKeys: [],
    });

    const backend = await RynkFirmwareBackend.connect(sim.link);
    try {
      expect(backend.capabilities.bulkTransferSupported).toBe(false);
      expect(backend.capabilities.supportsStorageReset).toBe(false);
      expect(backend.capabilities.storageEnabled).toBe(false);

      const km = await backend.getKeymap();
      expect(km.layers).toHaveLength(2);
      expect(sim.getCounts().bulkGetKeymapCalls).toBe(0);
      expect(sim.getCounts().singleGetKeyCalls).toBe(8); // 2 * 2 * 2

      await expect(backend.resetSettings()).rejects.toThrow(/persistent storage/i);
      expect(sim.getCounts().storageResetCalls).toBe(0);
    } finally {
      await backend.disconnect();
    }
  });

  it("detects permanently locked firmware (locked with empty unlock_keys) and rejects incompatible protocol major", async () => {
    const permLockedSim = createSimulatedRynkLink({
      initialLocked: true,
      unlockKeys: [],
    });
    const backend = await RynkFirmwareBackend.connect(permLockedSim.link);
    try {
      const status = await backend.getLockStatus();
      expect(status.locked).toBe(true);
      expect(status.permanentlyLocked).toBe(true);
      expect(status.keyPositions).toEqual([]);
    } finally {
      await backend.disconnect();
    }

    const mismatchSim = createSimulatedRynkLink({
      protocolMajor: 1,
      protocolMinor: 0,
    });
    await expect(RynkFirmwareBackend.connect(mismatchSim.link)).rejects.toThrow(
      /Unsupported Rynk protocol v1\.0/i
    );
    expect(mismatchSim.isClosed()).toBe(true);
  });
});

describe("Rynk adapter, layout fallbacks, and ZMK/Rynk backend capability parity", () => {
  it("projects empty GetLayout to Toucan 42-key visual layout for 4x12 Toucan firmware and grid layout otherwise", () => {
    const baseCaps = {
      num_layers: 5,
      num_rows: 4,
      num_cols: 12,
      num_encoders: 0,
      max_combos: 8,
      max_combo_keys: 4,
      max_macros: 8,
      macro_space_size: 256,
      macros_writable: true,
      max_morses: 4,
      max_patterns_per_key: 4,
      max_forks: 4,
      storage_enabled: true,
      lighting_enabled: false,
      is_split: true,
      num_split_peripherals: 1,
      ble_enabled: true,
      num_ble_profiles: 5,
      max_connections: 2,
      dongle_profile: undefined,
      max_payload_size: 240,
      max_bulk_keys: 16,
      max_bulk_items: 4,
      bulk_transfer_supported: true,
    };

    const toucanFallback = buildRynkProjectedLayouts(
      { default_variant: 0, variants: [] },
      baseCaps,
      {
        rmk_version: { major: 0, minor: 8, patch: 0 },
        vendor_id: 0x4c4b,
        product_id: 0x4643,
        manufacturer: "VMK",
        product_name: "Toucan 2",
        serial_number: "rynk:0001",
      }
    );
    expect(toucanFallback.layouts).toHaveLength(2);
    expect(toucanFallback.activeLayoutIndex).toBe(0);
    expect(toucanFallback.layouts[0].physicalLayout.name).toBe("Toucan 2 (42-key)");
    expect(toucanFallback.layouts[0].physicalLayout.keys).toHaveLength(42);
    expect(toucanFallback.layouts[0].matrixPositions[36]).toEqual({ row: 3, col: 3 });
    expect(toucanFallback.layouts[1].physicalLayout.name).toBe("Matrix (4x12)");
    expect(toucanFallback.layouts[1].physicalLayout.keys).toHaveLength(48);

    const genericFallback = buildRynkProjectedLayouts(
      null,
      { ...baseCaps, num_rows: 3, num_cols: 5 },
      null
    );
    expect(genericFallback.layouts[0].physicalLayout.keys).toHaveLength(15);
  });

  it("round-trips key actions through BehaviorBinding and guards safety/custom actions", () => {
    const cat = getRynkKeycodeCatalog();
    const cases: KeyAction[] = [
      "No",
      "Transparent",
      { Single: { Key: { Hid: "Space" } } },
      {
        Single: {
          KeyWithModifier: [
            "C",
            {
              left_ctrl: false,
              left_shift: false,
              left_alt: false,
              left_gui: true,
              right_ctrl: false,
              right_shift: false,
              right_alt: false,
              right_gui: false,
            },
          ],
        },
      },
      { Single: { LayerOn: 2 } },
      { Single: { LayerToggle: 3 } },
      { Single: { User: 4 } },
      { Single: { KeyboardControl: "Bootloader" } },
      { Single: { KeyboardControl: "SwapCtrlGuiToggle" } },
      { Morse: 1 },
    ];

    for (const action of cases) {
      const binding = rynkKeyActionToBehaviorBinding(action, cat.hidNameToByte);
      const back = behaviorBindingToRynkKeyAction(binding, cat.hidByteToName);
      expect(back).toEqual(action);
    }

    expect(isProtectedRynkKeyAction({ Single: { KeyboardControl: "Bootloader" } })).toMatchObject({
      protected: true,
      kind: "safety",
    });
    expect(isProtectedRynkKeyAction({ Single: { KeyboardControl: "SwapCtrlGuiToggle" } })).toMatchObject({
      protected: true,
      kind: "custom",
    });
    expect(isProtectedRynkKeyAction({ Single: { User: 0 } })).toMatchObject({
      protected: true,
      kind: "custom",
    });
    expect(isProtectedRynkKeyAction({ Morse: 0 })).toMatchObject({
      protected: true,
      kind: "custom",
    });
    expect(isProtectedRynkKeyAction({ Single: { Key: { Hid: "A" } } }).protected).toBe(false);
  });

  it("keeps ZmkFirmwareBackend and RynkFirmwareBackend cleanly differentiated via shared FirmwareBackend contract", async () => {
    // Verify COBS encode/decode round-trip directly.
    const sample = Uint8Array.from([0x01, 0x00, 0x02, 0x00, 0x00, 0xfe, 0xff]);
    const encoded = cobsEncode(sample);
    expect(encoded[encoded.length - 1]).toBe(0);
    expect(cobsDecode(encoded.subarray(0, encoded.length - 1))).toEqual(sample);

    // Exercise ZmkFirmwareBackend through the shared FirmwareBackend contract.
    const fakeWritableClose = vi.fn(async () => {});
    const notifStream = new ReadableStream({
      start(controller) {
        controller.enqueue({
          core: { lockStateChanged: 1 },
        });
        controller.enqueue({
          keymap: { unsavedChangesStatusChanged: true },
        });
      },
    });
    zmkRpcMock.create_rpc_connection.mockResolvedValueOnce({
      request_writable: { close: fakeWritableClose },
      notification_readable: notifStream,
    });
    zmkRpcMock.call_rpc.mockImplementation(async (_conn: unknown, req: Record<string, unknown>) => {
      const core = req.core as Record<string, unknown> | undefined;
      const keymap = req.keymap as Record<string, unknown> | undefined;
      if (core?.getDeviceInfo) {
        return {
          core: {
            getDeviceInfo: { name: "Toucan ZMK", serialNumber: Uint8Array.from([0xde, 0xad]) },
          },
        };
      }
      if (core?.getLockState) return { core: { getLockState: 1 } };
      if (keymap?.getKeymap) {
        return {
          keymap: {
            getKeymap: {
              layers: [{ id: 0, name: "BASE", bindings: [{ behaviorId: 1, param1: 4, param2: 0 }] }],
              availableLayers: 1,
              maxLayerNameLength: 16,
            },
          },
        };
      }
      if (keymap?.setLayerBinding) return { keymap: { setLayerBinding: 0 } };
      if (keymap?.saveChanges) return { keymap: { saveChanges: { ok: true } } };
      return {};
    });

    const zmkBackend = await ZmkFirmwareBackend.connect({} as never, "Web Serial");
    expect(zmkBackend.protocol).toBe("zmk");
    expect(zmkBackend.info.name).toBe("Toucan ZMK");
    expect(zmkBackend.info.serialNumber).toBe("dead");
    expect(zmkBackend.capabilities.supportsExplicitSave).toBe(true);
    expect(zmkBackend.capabilities.supportsLayerAddRemove).toBe(true);
    expect(zmkBackend.capabilities.supportsLiveReadWhileLocked).toBe(false);
    expect(await zmkBackend.getLockStatus()).toEqual({ locked: false, unlocking: false });
    const zmkKm = await zmkBackend.getKeymap();
    expect(zmkKm.layers[0].name).toBe("BASE");
    await zmkBackend.setBinding(0, 0, { behaviorId: 1, param1: 5, param2: 0 });
    await zmkBackend.saveChanges();
    await zmkBackend.disconnect();
    expect(fakeWritableClose).toHaveBeenCalledTimes(1);

    // Verify RynkFirmwareBackend.fromClient works with a mock RynkClientLike too.
    const mockClient: RynkClientLike = {
      get_version: async () => ({ major: 0, minor: 3 }),
      get_capabilities: async () => ({
        num_layers: 1,
        num_rows: 1,
        num_cols: 2,
        num_encoders: 0,
        max_combos: 0,
        max_combo_keys: 0,
        max_macros: 0,
        macro_space_size: 0,
        macros_writable: false,
        max_morses: 0,
        max_patterns_per_key: 0,
        max_forks: 0,
        storage_enabled: true,
        lighting_enabled: false,
        is_split: false,
        num_split_peripherals: 0,
        ble_enabled: false,
        num_ble_profiles: 0,
        max_connections: 0,
        dongle_profile: undefined,
        max_payload_size: 240,
        max_bulk_keys: 16,
        max_bulk_items: 4,
        bulk_transfer_supported: true,
      }),
      get_device_info: async () => ({
        rmk_version: { major: 0, minor: 8, patch: 0 },
        vendor_id: 1,
        product_id: 2,
        manufacturer: "RMK",
        product_name: "Mock Board",
        serial_number: "rynk:mock",
      }),
      get_lock_status: async () => ({
        locked: false,
        unlocking: false,
        remaining_keys: 0,
        key_positions: [],
      }),
      unlock_poll: async () => ({
        locked: false,
        unlocking: false,
        remaining_keys: 0,
        key_positions: [],
      }),
      lock: async () => {},
      get_layout: async () => ({ default_variant: 0, variants: [] }),
      get_key: async () => "No",
      set_key: async () => {},
      read_all_keymap: async () => [{ Single: { Key: { Hid: "A" } } }, "Transparent"],
      get_current_layer: async () => 0,
      get_default_layer: async () => 0,
      get_wpm: async () => 0,
      get_battery_status: async () => "Unavailable",
      get_connection_status: async () => ({
        usb: "Configured",
        ble: [],
        selected: 0,
        preferred: "Usb",
      }),
      storage_reset: async () => {},
      next_topic: () => new Promise(() => {}),
    };

    const mockBackend = await RynkFirmwareBackend.fromClient(mockClient, {
      transportLabel: "Mock",
      fallbackLabel: "Mock",
      closeLink: async () => {},
    });
    expect(mockBackend.capabilities.protocol).toBe("rynk");
    expect(mockBackend.capabilities.supportsExplicitSave).toBe(false);
    expect(mockBackend.capabilities.supportsLayerAddRemove).toBe(false);
    await mockBackend.disconnect();
  });
});
