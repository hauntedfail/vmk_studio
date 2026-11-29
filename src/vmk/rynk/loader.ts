import initWasm, {
  initSync,
  connect as wasmConnect,
  all_consumer_keys,
  all_hid_keycodes,
  all_system_control_keys,
  hid_keycode_values,
  decide_active_connection,
  type ConsumerKey,
  type HidKeyCode,
  type RynkClient,
  type SystemControlKey,
  type ConnectionStatus,
  type ConnectionType,
} from "./wasm/rynk_wasm";
import wasmUrl from "./wasm/rynk_wasm_bg.wasm?url";

export type {
  Action,
  BatteryStatus,
  BehaviorConfig,
  BleState,
  BleStatus,
  ChargeState,
  Combo,
  ConnectionStatus,
  ConnectionType,
  ConsumerKey,
  DeviceCapabilities,
  DeviceInfo,
  Encoder,
  EncoderAction,
  FirmwareVersion,
  Fork,
  GetComboBulkResponse,
  GetKeymapBulkResponse,
  GetMorseBulkResponse,
  HidKeyCode,
  Key,
  KeyAction,
  KeyCode,
  KeyboardAction,
  KeyPosition,
  LayoutInfo,
  LedIndicator,
  LightAction,
  LockStatus,
  MacroOp,
  MatrixState,
  ModifierCombination,
  Morse,
  MorseMode,
  MorseProfile,
  MouseButtons,
  PeripheralStatus,
  ProtocolVersion,
  Rect,
  Region,
  RynkClient,
  RynkError,
  SpecialKey,
  StateBits,
  StenoKey,
  StorageResetMode,
  SystemControlKey,
  TopicEvent,
  TouchGesture,
  UsbState,
  Variant,
} from "./wasm/rynk_wasm";

/** JS byte-stream boundary consumed by `rynk-wasm`'s `JsByteLink` / `RynkDevice`. */
export interface RynkByteLink {
  readonly label: string;
  readonly transportLabel: string;
  send(bytes: Uint8Array): Promise<void>;
  recv(): Promise<Uint8Array>;
  probeVersion?(): Promise<{ major: number; minor: number }>;
  onDisconnect?(cb: () => void): () => void;
  close(): Promise<void>;
}

export interface RynkKeycodeCatalog {
  hidKeycodes: HidKeyCode[];
  hidValues: Uint8Array;
  hidNameToByte: Map<HidKeyCode, number>;
  hidByteToName: Map<number, HidKeyCode>;
  consumerKeys: ConsumerKey[];
  systemControlKeys: SystemControlKey[];
}

let initialized = false;
let initPromise: Promise<void> | null = null;
let cachedCatalog: RynkKeycodeCatalog | null = null;

/** Initialize `rynk-wasm` synchronously from raw bytes (used in Node/Vitest tests). */
export function initRynkWasmSync(module: BufferSource | WebAssembly.Module): void {
  if (initialized) return;
  initSync({ module });
  initialized = true;
}

/** Lazily initialize the browser `rynk-wasm` binary via Vite asset URL. */
export async function ensureRynkWasm(): Promise<void> {
  if (initialized) return;
  if (!initPromise) {
    initPromise = initWasm({ module_or_path: wasmUrl })
      .then(() => {
        initialized = true;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  await initPromise;
}

/**
 * Probe protocol major (if supported by the byte link), load the matching
 * `rynk-wasm` module, and run the authoritative `rynk::RynkDevice::connect` handshake.
 */
export async function connectRynkLink(link: RynkByteLink): Promise<RynkClient> {
  if (link.probeVersion) {
    const version = await link.probeVersion();
    if (version.major !== 0) {
      throw new Error(
        `Unsupported Rynk protocol v${version.major}.${version.minor}: this build bundles rynk-wasm for protocol v0.x.`
      );
    }
  }
  await ensureRynkWasm();
  return wasmConnect(link);
}

/** Return the runtime keycode catalog exported by `rynk-wasm` (must be initialized first). */
export function getRynkKeycodeCatalog(): RynkKeycodeCatalog {
  if (!initialized) {
    throw new Error("rynk-wasm is not initialized yet");
  }
  if (!cachedCatalog) {
    const hidKeycodes = all_hid_keycodes();
    const hidValues = hid_keycode_values();
    const hidNameToByte = new Map<HidKeyCode, number>();
    const hidByteToName = new Map<number, HidKeyCode>();
    for (let i = 0; i < hidKeycodes.length; i += 1) {
      const name = hidKeycodes[i];
      const byte = hidValues[i];
      hidNameToByte.set(name, byte);
      if (!hidByteToName.has(byte)) {
        hidByteToName.set(byte, name);
      }
    }
    cachedCatalog = {
      hidKeycodes,
      hidValues,
      hidNameToByte,
      hidByteToName,
      consumerKeys: all_consumer_keys(),
      systemControlKeys: all_system_control_keys(),
    };
  }
  return cachedCatalog;
}

export function decideRynkActiveConnection(
  status: ConnectionStatus
): ConnectionType | undefined {
  if (!initialized) return status.preferred;
  return decide_active_connection(status);
}
