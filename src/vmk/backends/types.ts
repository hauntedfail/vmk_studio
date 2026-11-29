import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type {
  BehaviorBinding,
  Keymap,
  Layer,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { DeviceCapabilities, KeyAction } from "../rynk/loader";

export type FirmwareProtocol = "zmk" | "rynk";

export interface BackendLockStatus {
  locked: boolean;
  unlocking: boolean;
  remainingKeys?: number;
  keyPositions?: Array<[number, number]>;
  permanentlyLocked?: boolean;
}

export interface BackendDeviceInfo {
  name: string;
  protocol: FirmwareProtocol;
  transportLabel?: string;
  manufacturer?: string;
  serialNumber?: string;
  firmwareVersion?: string;
  protocolVersion?: string;
  vendorId?: number;
  productId?: number;
}

export interface FirmwareBackendCapabilities {
  protocol: FirmwareProtocol;
  /** Whether edits are staged in RAM and need explicit save/discard commands (ZMK = true, Rynk = false). */
  supportsExplicitSave: boolean;
  supportsDiscardChanges: boolean;
  supportsStorageReset: boolean;
  supportsLayerAddRemove: boolean;
  supportsLayerReorder: boolean;
  supportsLayerRename: boolean;
  supportsPhysicalLayoutSelect: boolean;
  /** Whether host drives an active unlock poll ceremony (Rynk = true, ZMK = false). */
  supportsLockPoll: boolean;
  /** Whether host can relock the session on demand (Rynk = true). */
  supportsRelock: boolean;
  /** Whether live keymap/layout can be read before unlocking (Rynk = true, ZMK = false). */
  supportsLiveReadWhileLocked: boolean;
  /** Whether writes persist to non-volatile storage. */
  storageEnabled: boolean;
  bulkTransferSupported: boolean;
  numLayers?: number;
  numRows?: number;
  numCols?: number;
  numEncoders?: number;
  maxCombos?: number;
  maxMacros?: number;
  maxMorses?: number;
  maxForks?: number;
  bleEnabled?: boolean;
  isSplit?: boolean;
  rawRynkCapabilities?: DeviceCapabilities;
}

export interface BackendLiveStatus {
  currentLayer?: number;
  defaultLayer?: number;
  wpm?: number;
  batteryLabel?: string;
  connectionLabel?: string;
}

export interface BackendEventHandlers {
  onLockStatusChanged?: (status: BackendLockStatus) => void;
  onUnsavedChangesChanged?: (unsaved: boolean) => void;
  onLiveStatusChanged?: (patch: Partial<BackendLiveStatus>) => void;
  onDisconnected?: (reason?: string) => void;
}

/**
 * Shared live firmware backend contract implemented by both ZMK Studio RPC
 * (`ZmkFirmwareBackend`) and RMK / Rust VMK Rynk (`RynkFirmwareBackend`).
 */
export interface FirmwareBackend {
  readonly protocol: FirmwareProtocol;
  readonly info: BackendDeviceInfo;
  readonly capabilities: FirmwareBackendCapabilities;

  getLockStatus(): Promise<BackendLockStatus>;
  pollUnlock?(): Promise<BackendLockStatus>;
  lock?(): Promise<void>;

  getPhysicalLayouts(): Promise<{
    layouts: PhysicalLayout[];
    activeLayoutIndex: number;
  }>;
  setActivePhysicalLayout(index: number): Promise<Keymap | null>;

  getBehaviors(): Promise<Record<number, GetBehaviorDetailsResponse>>;
  getKeymap(): Promise<Keymap>;

  setBinding(
    layerIndex: number,
    keyPosition: number,
    binding: BehaviorBinding
  ): Promise<void>;

  /** Native Rynk `KeyAction` read/write (lossless, bypassing ZMK param1/param2 projection). */
  getRynkAction?(layerIndex: number, keyPosition: number): KeyAction | undefined;
  setRynkAction?(
    layerIndex: number,
    keyPosition: number,
    action: KeyAction
  ): Promise<BehaviorBinding>;
  getKeyMatrixPosition?(keyPosition: number): { row: number; col: number } | undefined;
  getLiveStatus?(): Promise<BackendLiveStatus>;

  /** Optional ZMK layer management commands (gated by `capabilities`). */
  addLayer?(): Promise<{ index: number; layer: Layer }>;
  removeLayer?(layerIndex: number): Promise<void>;
  restoreLayer?(layerId: number, atIndex: number): Promise<Layer>;
  moveLayer?(startIndex: number, destIndex: number): Promise<Keymap>;
  setLayerName?(layerId: number, name: string): Promise<void>;

  /** Optional explicit save/discard (ZMK). */
  checkUnsavedChanges?(): Promise<boolean>;
  saveChanges?(): Promise<void>;
  discardChanges?(): Promise<void>;

  resetSettings(): Promise<void>;
  subscribe(handlers: BackendEventHandlers): () => void;
  disconnect(): Promise<void>;
}

export class BackendLockedError extends Error {
  constructor(message = "Keyboard is locked. Unlock the keyboard to apply changes.") {
    super(message);
    this.name = "BackendLockedError";
  }
}
