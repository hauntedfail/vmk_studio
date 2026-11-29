import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type {
  BehaviorBinding,
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  connectRynkLink,
  decideRynkActiveConnection,
  getRynkKeycodeCatalog,
  type BatteryStatus,
  type ConnectionStatus,
  type DeviceCapabilities,
  type DeviceInfo,
  type HidKeyCode,
  type KeyAction,
  type LayoutInfo,
  type LockStatus,
  type ProtocolVersion,
  type RynkByteLink,
  type StorageResetMode,
  type TopicEvent,
} from "../rynk/loader";
import {
  RYNK_SYNTHETIC_BEHAVIORS,
  behaviorBindingToRynkKeyAction,
  buildRynkProjectedLayouts,
  projectRynkKeymap,
  rynkKeyActionToBehaviorBinding,
  type ProjectedRynkLayout,
} from "../rynk/adapter";
import {
  BackendLockedError,
  type BackendDeviceInfo,
  type BackendEventHandlers,
  type BackendLiveStatus,
  type BackendLockStatus,
  type FirmwareBackend,
  type FirmwareBackendCapabilities,
} from "./types";

/**
 * Subset of `rynk-wasm`'s `RynkClient` surface consumed by `RynkFirmwareBackend`.
 * Typing against this interface lets production code use the real WASM `RynkClient`
 * while unit tests can also inject deterministic mocks.
 */
export interface RynkClientLike {
  get_version(): Promise<ProtocolVersion>;
  get_capabilities(): Promise<DeviceCapabilities>;
  get_device_info(): Promise<DeviceInfo>;
  get_lock_status(): Promise<LockStatus>;
  unlock_poll(): Promise<LockStatus>;
  lock(): Promise<void>;
  get_layout(): Promise<LayoutInfo>;
  get_key(layer: number, row: number, col: number): Promise<KeyAction>;
  set_key(layer: number, row: number, col: number, action: KeyAction): Promise<void>;
  read_all_keymap(): Promise<KeyAction[]>;
  get_current_layer(): Promise<number>;
  get_default_layer(): Promise<number>;
  get_wpm(): Promise<number>;
  get_battery_status(): Promise<BatteryStatus>;
  get_connection_status(): Promise<ConnectionStatus>;
  storage_reset(mode: StorageResetMode): Promise<void>;
  next_topic(): Promise<TopicEvent>;
  free?(): void;
}

export function isRynkLockedError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err instanceof BackendLockedError) return true;
  return (
    (err.name === "Rejected" && /\blocked\b/i.test(err.message)) ||
    /device rejected Locked/i.test(err.message)
  );
}

function isRynkUnsupportedError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "Unsupported" ||
    (err.name === "Rejected" && /\b(Unimplemented|UnknownCmd)\b/i.test(err.message))
  );
}

function formatBatteryStatus(battery: BatteryStatus): string {
  if (battery === "Unavailable") return "N/A";
  const { charge_state, level } = battery.Available;
  const pct = level !== undefined ? `${level}%` : "?%";
  return charge_state === "Charging" ? `${pct} ⚡` : pct;
}

function formatConnectionStatus(status: ConnectionStatus): string {
  const active = decideRynkActiveConnection(status);
  if (active === "Usb") return "USB";
  if (active === "Ble") return `BLE #${status.selected}`;
  return status.preferred;
}

function mapLockStatus(status: LockStatus): BackendLockStatus {
  return {
    locked: status.locked,
    unlocking: status.unlocking,
    remainingKeys: status.remaining_keys,
    keyPositions: status.key_positions,
    permanentlyLocked: status.locked && status.key_positions.length === 0,
  };
}

export class RynkFirmwareBackend implements FirmwareBackend {
  readonly protocol = "rynk" as const;
  readonly info: BackendDeviceInfo;
  readonly capabilities: FirmwareBackendCapabilities;

  private readonly client: RynkClientLike;
  private readonly closeLink: () => Promise<void>;
  private readonly unsubscribeLinkDisconnect?: () => void;
  private readonly listeners = new Set<BackendEventHandlers>();

  private readonly rawCaps: DeviceCapabilities;
  private readonly rawDeviceInfo: DeviceInfo | null;
  private readonly extraByteMap?: Map<HidKeyCode, number>;
  private readonly extraByteToName?: Map<number, HidKeyCode>;

  private layoutInfo: LayoutInfo | null = null;
  private projectedLayouts: ProjectedRynkLayout[] = [];
  private activeLayoutIndex = 0;
  private flatActions: KeyAction[] = [];
  private layerNames: string[] = [];
  private disconnected = false;
  private topicPumpPromise: Promise<void> | null = null;

  private constructor(params: {
    client: RynkClientLike;
    closeLink: () => Promise<void>;
    onLinkDisconnect?: (cb: () => void) => () => void;
    version: ProtocolVersion;
    caps: DeviceCapabilities;
    deviceInfo: DeviceInfo | null;
    transportLabel: string;
    fallbackLabel: string;
    layoutInfo: LayoutInfo | null;
    extraByteMap?: Map<HidKeyCode, number>;
    extraByteToName?: Map<number, HidKeyCode>;
  }) {
    this.client = params.client;
    this.closeLink = params.closeLink;
    this.rawCaps = params.caps;
    this.rawDeviceInfo = params.deviceInfo;
    this.layoutInfo = params.layoutInfo;
    this.extraByteMap = params.extraByteMap;
    this.extraByteToName = params.extraByteToName;

    const productName =
      params.deviceInfo?.product_name?.trim() || params.fallbackLabel || "RMK Keyboard";
    const rmkVer = params.deviceInfo?.rmk_version;

    this.info = {
      name: productName,
      protocol: "rynk",
      transportLabel: params.transportLabel,
      manufacturer: params.deviceInfo?.manufacturer?.trim() || undefined,
      serialNumber: params.deviceInfo?.serial_number?.trim() || undefined,
      firmwareVersion: rmkVer
        ? `RMK ${rmkVer.major}.${rmkVer.minor}.${rmkVer.patch}`
        : undefined,
      protocolVersion: `Rynk v${params.version.major}.${params.version.minor}`,
      vendorId: params.deviceInfo?.vendor_id,
      productId: params.deviceInfo?.product_id,
    };

    const initialLayout = buildRynkProjectedLayouts(
      this.layoutInfo,
      this.rawCaps,
      this.rawDeviceInfo
    );
    this.projectedLayouts = initialLayout.layouts;
    this.activeLayoutIndex = initialLayout.activeLayoutIndex;

    this.capabilities = {
      protocol: "rynk",
      supportsExplicitSave: false,
      supportsDiscardChanges: false,
      supportsStorageReset: params.caps.storage_enabled,
      supportsLayerAddRemove: false,
      supportsLayerReorder: false,
      supportsLayerRename: false,
      supportsPhysicalLayoutSelect: this.projectedLayouts.length > 1,
      supportsLockPoll: true,
      supportsRelock: true,
      supportsLiveReadWhileLocked: true,
      storageEnabled: params.caps.storage_enabled,
      bulkTransferSupported: params.caps.bulk_transfer_supported,
      numLayers: params.caps.num_layers,
      numRows: params.caps.num_rows,
      numCols: params.caps.num_cols,
      numEncoders: params.caps.num_encoders,
      maxCombos: params.caps.max_combos,
      maxMacros: params.caps.max_macros,
      maxMorses: params.caps.max_morses,
      maxForks: params.caps.max_forks,
      bleEnabled: params.caps.ble_enabled,
      isSplit: params.caps.is_split,
      rawRynkCapabilities: params.caps,
    };

    this.layerNames = this.buildDefaultLayerNames(productName, params.caps.num_layers);

    if (params.onLinkDisconnect) {
      this.unsubscribeLinkDisconnect = params.onLinkDisconnect(() => {
        this.markDisconnected("Rynk link disconnected");
      });
    }

    this.topicPumpPromise = this.pumpTopics();
  }

  /**
   * Connect to a Rynk device over an opened browser `RynkByteLink` using the
   * authoritative `rynk-wasm` client. Closes `link` automatically if handshake fails.
   */
  static async connect(link: RynkByteLink): Promise<RynkFirmwareBackend> {
    let client: RynkClientLike | null = null;
    try {
      client = await connectRynkLink(link);
      let extraByteMap: Map<HidKeyCode, number> | undefined;
      let extraByteToName: Map<number, HidKeyCode> | undefined;
      try {
        const cat = getRynkKeycodeCatalog();
        extraByteMap = cat.hidNameToByte;
        extraByteToName = cat.hidByteToName;
      } catch {
        // Fallback static tables in adapter remain usable.
      }
      return await RynkFirmwareBackend.fromClient(client, {
        transportLabel: link.transportLabel,
        fallbackLabel: link.label,
        closeLink: () => link.close(),
        onLinkDisconnect: link.onDisconnect?.bind(link),
        extraByteMap,
        extraByteToName,
      });
    } catch (err) {
      await link.close();
      try {
        client?.free?.();
      } catch {
        // ignore wasm cleanup error
      }
      throw err;
    }
  }

  /** Construct a `RynkFirmwareBackend` from an already-connected `RynkClientLike` (also used in tests). */
  static async fromClient(
    client: RynkClientLike,
    options: {
      transportLabel: string;
      fallbackLabel: string;
      closeLink: () => Promise<void>;
      onLinkDisconnect?: (cb: () => void) => () => void;
      extraByteMap?: Map<HidKeyCode, number>;
      extraByteToName?: Map<number, HidKeyCode>;
    }
  ): Promise<RynkFirmwareBackend> {
    const [version, caps] = await Promise.all([
      client.get_version(),
      client.get_capabilities(),
    ]);

    let deviceInfo: DeviceInfo | null = null;
    try {
      deviceInfo = await client.get_device_info();
    } catch (err) {
      if (!isRynkUnsupportedError(err)) {
        console.warn("Rynk get_device_info failed:", err);
      }
    }

    let layoutInfo: LayoutInfo | null = null;
    try {
      layoutInfo = await client.get_layout();
    } catch (err) {
      if (!isRynkUnsupportedError(err)) {
        console.warn("Rynk get_layout failed; falling back to matrix layout:", err);
      }
    }

    return new RynkFirmwareBackend({
      client,
      closeLink: options.closeLink,
      onLinkDisconnect: options.onLinkDisconnect,
      version,
      caps,
      deviceInfo,
      transportLabel: options.transportLabel,
      fallbackLabel: options.fallbackLabel,
      layoutInfo,
      extraByteMap: options.extraByteMap,
      extraByteToName: options.extraByteToName,
    });
  }

  private buildDefaultLayerNames(productName: string, numLayers: number): string[] {
    // Provide helpful Toucan 2 layer labels when connected to a 5-layer Toucan firmware.
    if (/toucan|vmk/i.test(productName) && numLayers === 5) {
      return ["BASE", "NAV", "SYM", "ADJ", "MOU"];
    }
    return Array.from({ length: numLayers }, (_, i) => `Layer ${i}`);
  }

  private markDisconnected(reason: string): void {
    if (this.disconnected) return;
    this.disconnected = true;
    this.unsubscribeLinkDisconnect?.();
    for (const l of this.listeners) {
      l.onDisconnected?.(reason);
    }
  }

  private async pumpTopics(): Promise<void> {
    while (!this.disconnected) {
      try {
        const ev = await this.client.next_topic();
        if (this.disconnected) break;
        if ("LayerChange" in ev) {
          for (const l of this.listeners) {
            l.onLiveStatusChanged?.({ currentLayer: ev.LayerChange });
          }
        } else if ("WpmUpdate" in ev) {
          for (const l of this.listeners) {
            l.onLiveStatusChanged?.({ wpm: ev.WpmUpdate });
          }
        } else if ("BatteryStatusChange" in ev) {
          const batteryLabel = formatBatteryStatus(ev.BatteryStatusChange);
          for (const l of this.listeners) {
            l.onLiveStatusChanged?.({ batteryLabel });
          }
        } else if ("ConnectionChange" in ev) {
          const connectionLabel = formatConnectionStatus(ev.ConnectionChange);
          for (const l of this.listeners) {
            l.onLiveStatusChanged?.({ connectionLabel });
          }
        }
      } catch (err) {
        if (!this.disconnected) {
          this.markDisconnected(
            err instanceof Error ? err.message : "Rynk topic stream ended"
          );
        }
        break;
      }
    }
  }

  async getLockStatus(): Promise<BackendLockStatus> {
    try {
      const status = await this.client.get_lock_status();
      return mapLockStatus(status);
    } catch (err) {
      if (isRynkUnsupportedError(err)) {
        return { locked: false, unlocking: false };
      }
      throw err;
    }
  }

  async pollUnlock(): Promise<BackendLockStatus> {
    const status = await this.client.unlock_poll();
    const mapped = mapLockStatus(status);
    for (const l of this.listeners) l.onLockStatusChanged?.(mapped);
    return mapped;
  }

  async lock(): Promise<void> {
    await this.client.lock();
    const status = await this.getLockStatus();
    for (const l of this.listeners) l.onLockStatusChanged?.(status);
  }

  async getPhysicalLayouts(): Promise<{
    layouts: PhysicalLayout[];
    activeLayoutIndex: number;
  }> {
    return {
      layouts: this.projectedLayouts.map((p) => p.physicalLayout),
      activeLayoutIndex: this.activeLayoutIndex,
    };
  }

  async setActivePhysicalLayout(index: number): Promise<Keymap | null> {
    if (index < 0 || index >= this.projectedLayouts.length) {
      return null;
    }
    this.activeLayoutIndex = index;
    if (this.flatActions.length === 0) {
      return this.getKeymap();
    }
    return projectRynkKeymap(
      this.flatActions,
      this.rawCaps,
      this.projectedLayouts[this.activeLayoutIndex],
      this.extraByteMap,
      this.layerNames
    );
  }

  async getBehaviors(): Promise<Record<number, GetBehaviorDetailsResponse>> {
    return { ...RYNK_SYNTHETIC_BEHAVIORS };
  }

  private async readFlatKeymap(): Promise<KeyAction[]> {
    const { num_layers, num_rows, num_cols, bulk_transfer_supported } = this.rawCaps;
    const expectedTotal = num_layers * num_rows * num_cols;

    if (bulk_transfer_supported) {
      try {
        const actions = await this.client.read_all_keymap();
        if (actions.length >= expectedTotal) {
          return actions.slice(0, expectedTotal);
        }
        // Pad any short read by querying missing slots directly.
        const filled = [...actions];
        for (let idx = filled.length; idx < expectedTotal; idx += 1) {
          const layer = Math.floor(idx / (num_rows * num_cols));
          const rem = idx % (num_rows * num_cols);
          const row = Math.floor(rem / num_cols);
          const col = rem % num_cols;
          filled.push(await this.client.get_key(layer, row, col));
        }
        return filled;
      } catch (err) {
        if (!isRynkUnsupportedError(err)) throw err;
      }
    }

    const actions: KeyAction[] = [];
    for (let layer = 0; layer < num_layers; layer += 1) {
      for (let row = 0; row < num_rows; row += 1) {
        for (let col = 0; col < num_cols; col += 1) {
          actions.push(await this.client.get_key(layer, row, col));
        }
      }
    }
    return actions;
  }

  async getKeymap(): Promise<Keymap> {
    this.flatActions = await this.readFlatKeymap();

    // Re-evaluate fallback layout once keymap data is loaded (for Toucan 42-key heuristic).
    if (!this.layoutInfo || this.layoutInfo.variants.length === 0) {
      const rebuilt = buildRynkProjectedLayouts(
        this.layoutInfo,
        this.rawCaps,
        this.rawDeviceInfo,
        this.flatActions
      );
      this.projectedLayouts = rebuilt.layouts;
      if (this.activeLayoutIndex >= this.projectedLayouts.length) {
        this.activeLayoutIndex = rebuilt.activeLayoutIndex;
      }
      this.capabilities.supportsPhysicalLayoutSelect = this.projectedLayouts.length > 1;
    }

    return projectRynkKeymap(
      this.flatActions,
      this.rawCaps,
      this.projectedLayouts[this.activeLayoutIndex],
      this.extraByteMap,
      this.layerNames
    );
  }

  getKeyMatrixPosition(keyPosition: number): { row: number; col: number } | undefined {
    return this.projectedLayouts[this.activeLayoutIndex]?.matrixPositions[keyPosition];
  }

  getRynkAction(layerIndex: number, keyPosition: number): KeyAction | undefined {
    const pos = this.getKeyMatrixPosition(keyPosition);
    if (!pos) return undefined;
    const flatIdx =
      layerIndex * this.rawCaps.num_rows * this.rawCaps.num_cols +
      pos.row * this.rawCaps.num_cols +
      pos.col;
    return this.flatActions[flatIdx];
  }

  async setRynkAction(
    layerIndex: number,
    keyPosition: number,
    action: KeyAction
  ): Promise<BehaviorBinding> {
    const pos = this.getKeyMatrixPosition(keyPosition);
    if (!pos) {
      throw new Error(`Invalid key position ${keyPosition} for active layout`);
    }
    try {
      await this.client.set_key(layerIndex, pos.row, pos.col, action);
    } catch (err) {
      if (isRynkLockedError(err)) {
        try {
          const status = await this.getLockStatus();
          for (const l of this.listeners) l.onLockStatusChanged?.(status);
        } catch {
          // ignore secondary lock status fetch error
        }
        throw new BackendLockedError();
      }
      throw err;
    }

    const flatIdx =
      layerIndex * this.rawCaps.num_rows * this.rawCaps.num_cols +
      pos.row * this.rawCaps.num_cols +
      pos.col;
    this.flatActions[flatIdx] = action;
    return rynkKeyActionToBehaviorBinding(action, this.extraByteMap);
  }

  async setBinding(
    layerIndex: number,
    keyPosition: number,
    binding: BehaviorBinding
  ): Promise<void> {
    const action = behaviorBindingToRynkKeyAction(binding, this.extraByteToName);
    await this.setRynkAction(layerIndex, keyPosition, action);
  }

  async getLiveStatus(): Promise<BackendLiveStatus> {
    const status: BackendLiveStatus = {};
    const settled = await Promise.allSettled([
      this.client.get_current_layer(),
      this.client.get_default_layer(),
      this.client.get_wpm(),
      this.client.get_battery_status(),
      this.client.get_connection_status(),
    ]);
    if (settled[0].status === "fulfilled") status.currentLayer = settled[0].value;
    if (settled[1].status === "fulfilled") status.defaultLayer = settled[1].value;
    if (settled[2].status === "fulfilled") status.wpm = settled[2].value;
    if (settled[3].status === "fulfilled") {
      status.batteryLabel = formatBatteryStatus(settled[3].value);
    }
    if (settled[4].status === "fulfilled") {
      status.connectionLabel = formatConnectionStatus(settled[4].value);
    }
    return status;
  }

  async resetSettings(): Promise<void> {
    if (!this.rawCaps.storage_enabled) {
      throw new Error("This RMK firmware does not have persistent storage enabled.");
    }
    try {
      await this.client.storage_reset("Full");
    } catch (err) {
      if (isRynkLockedError(err)) {
        try {
          const status = await this.getLockStatus();
          for (const l of this.listeners) l.onLockStatusChanged?.(status);
        } catch {
          // ignore
        }
        throw new BackendLockedError("Keyboard must be unlocked to reset storage.");
      }
      throw err;
    }
  }

  subscribe(handlers: BackendEventHandlers): () => void {
    this.listeners.add(handlers);
    return () => {
      this.listeners.delete(handlers);
    };
  }

  async disconnect(): Promise<void> {
    this.markDisconnected("User disconnected");
    await this.closeLink();
    if (this.topicPumpPromise) {
      await Promise.race([
        this.topicPumpPromise.catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 100)),
      ]);
    }
    try {
      this.client.free?.();
    } catch {
      // ignore wasm handle cleanup if already freed
    }
  }
}
