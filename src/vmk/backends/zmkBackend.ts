import {
  create_rpc_connection,
  type RpcConnection,
} from "@zmkfirmware/zmk-studio-ts-client";
import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import {
  SetLayerBindingResponse,
  SetLayerPropsResponse,
  type BehaviorBinding,
  type Keymap,
  type Layer,
  type PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { Notification } from "@zmkfirmware/zmk-studio-ts-client/studio";
import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import { call_rpc } from "../../rpc/logging";
import { valueAfter } from "../../misc/async";
import type {
  BackendDeviceInfo,
  BackendEventHandlers,
  BackendLockStatus,
  FirmwareBackend,
  FirmwareBackendCapabilities,
} from "./types";

function lockStateToStatus(state: LockState): BackendLockStatus {
  return {
    locked: state !== LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED,
    unlocking: false,
  };
}

export class ZmkFirmwareBackend implements FirmwareBackend {
  readonly protocol = "zmk" as const;
  readonly info: BackendDeviceInfo;
  readonly capabilities: FirmwareBackendCapabilities;

  private readonly conn: RpcConnection;
  private readonly abortController: AbortController;
  private readonly listeners = new Set<BackendEventHandlers>();
  private layerIds: number[] = [];
  private disconnected = false;

  private constructor(
    conn: RpcConnection,
    info: BackendDeviceInfo,
    abortController: AbortController
  ) {
    this.conn = conn;
    this.info = info;
    this.abortController = abortController;
    this.capabilities = {
      protocol: "zmk",
      supportsExplicitSave: true,
      supportsDiscardChanges: true,
      supportsStorageReset: true,
      supportsLayerAddRemove: true,
      supportsLayerReorder: true,
      supportsLayerRename: true,
      supportsPhysicalLayoutSelect: true,
      supportsLockPoll: false,
      supportsRelock: false,
      supportsLiveReadWhileLocked: false,
      storageEnabled: true,
      bulkTransferSupported: false,
    };

    void this.pumpNotifications(conn.notification_readable, abortController.signal);
  }

  static async connect(
    transport: RpcTransport,
    transportLabel?: string
  ): Promise<ZmkFirmwareBackend> {
    const ac = new AbortController();
    const conn = await create_rpc_connection(transport, { signal: ac.signal });

    const details = await Promise.race([
      call_rpc(conn, { core: { getDeviceInfo: true } })
        .then((r) => r?.core?.getDeviceInfo)
        .catch((e) => {
          console.error("Failed first ZMK RPC call", e);
          return undefined;
        }),
      valueAfter(undefined, 1500),
    ]);

    if (!details) {
      try {
        await conn.request_writable.close();
      } catch {
        // ignore close errors
      }
      ac.abort("Handshake timed out");
      throw new Error("Failed to connect to the chosen ZMK Studio device");
    }

    const serialHex = details.serialNumber
      ? Array.from(details.serialNumber)
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("")
      : undefined;

    return new ZmkFirmwareBackend(
      conn,
      {
        name: details.name,
        protocol: "zmk",
        transportLabel,
        serialNumber: serialHex,
      },
      ac
    );
  }

  /** Expose raw `RpcConnection` for legacy ZMK context compatibility. */
  getRpcConnection(): RpcConnection {
    return this.conn;
  }

  private async pumpNotifications(
    stream: ReadableStream<Notification>,
    signal: AbortSignal
  ): Promise<void> {
    const reader = stream.getReader();
    const onAbort = () => {
      void reader.cancel().catch(() => {});
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        if (value.core?.lockStateChanged !== undefined) {
          const status = lockStateToStatus(value.core.lockStateChanged);
          for (const l of this.listeners) l.onLockStatusChanged?.(status);
        }
        if (value.keymap?.unsavedChangesStatusChanged !== undefined) {
          const unsaved = value.keymap.unsavedChangesStatusChanged;
          for (const l of this.listeners) l.onUnsavedChangesChanged?.(unsaved);
        }
      }
    } catch {
      // Stream terminated or aborted.
    } finally {
      signal.removeEventListener("abort", onAbort);
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
      try {
        await stream.cancel();
      } catch {
        // ignore
      }
      if (!this.disconnected) {
        this.disconnected = true;
        for (const l of this.listeners) l.onDisconnected?.("ZMK transport closed");
      }
    }
  }

  async getLockStatus(): Promise<BackendLockStatus> {
    const resp = await call_rpc(this.conn, { core: { getLockState: true } });
    const ls =
      resp.core?.getLockState ?? LockState.ZMK_STUDIO_CORE_LOCK_STATE_LOCKED;
    return lockStateToStatus(ls);
  }

  async getPhysicalLayouts(): Promise<{
    layouts: PhysicalLayout[];
    activeLayoutIndex: number;
  }> {
    const resp = await call_rpc(this.conn, { keymap: { getPhysicalLayouts: true } });
    return {
      layouts: resp.keymap?.getPhysicalLayouts?.layouts ?? [],
      activeLayoutIndex: resp.keymap?.getPhysicalLayouts?.activeLayoutIndex ?? 0,
    };
  }

  async setActivePhysicalLayout(index: number): Promise<Keymap | null> {
    const resp = await call_rpc(this.conn, {
      keymap: { setActivePhysicalLayout: index },
    });
    const next = resp.keymap?.setActivePhysicalLayout?.ok ?? null;
    if (next) {
      this.layerIds = next.layers.map((l) => l.id);
    }
    return next;
  }

  async getBehaviors(): Promise<Record<number, GetBehaviorDetailsResponse>> {
    const listResp = await call_rpc(this.conn, {
      behaviors: { listAllBehaviors: true },
    });
    const map: Record<number, GetBehaviorDetailsResponse> = {};
    for (const behaviorId of listResp.behaviors?.listAllBehaviors?.behaviors ?? []) {
      const detResp = await call_rpc(this.conn, {
        behaviors: { getBehaviorDetails: { behaviorId } },
      });
      const dets = detResp.behaviors?.getBehaviorDetails;
      if (dets) map[dets.id] = dets;
    }
    return map;
  }

  async getKeymap(): Promise<Keymap> {
    const resp = await call_rpc(this.conn, { keymap: { getKeymap: true } });
    const km = resp.keymap?.getKeymap;
    if (!km) {
      throw new Error("ZMK keyboard did not return a keymap");
    }
    this.layerIds = km.layers.map((l) => l.id);
    return km;
  }

  async setBinding(
    layerIndex: number,
    keyPosition: number,
    binding: BehaviorBinding
  ): Promise<void> {
    const layerId = this.layerIds[layerIndex] ?? layerIndex;
    const resp = await call_rpc(this.conn, {
      keymap: { setLayerBinding: { layerId, keyPosition, binding } },
    });
    if (
      resp.keymap?.setLayerBinding !==
      SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK
    ) {
      throw new Error(`Failed to set ZMK binding: ${resp.keymap?.setLayerBinding}`);
    }
  }

  async addLayer(): Promise<{ index: number; layer: Layer }> {
    const resp = await call_rpc(this.conn, { keymap: { addLayer: {} } });
    const ok = resp.keymap?.addLayer?.ok;
    if (!ok || !ok.layer) {
      throw new Error(`Failed to add layer: ${resp.keymap?.addLayer?.err}`);
    }
    this.layerIds.splice(ok.index, 0, ok.layer.id);
    return { index: ok.index, layer: ok.layer };
  }

  async removeLayer(layerIndex: number): Promise<void> {
    const resp = await call_rpc(this.conn, {
      keymap: { removeLayer: { layerIndex } },
    });
    if (!resp.keymap?.removeLayer?.ok) {
      throw new Error(`Failed to remove layer: ${resp.keymap?.removeLayer?.err}`);
    }
    this.layerIds.splice(layerIndex, 1);
  }

  async restoreLayer(layerId: number, atIndex: number): Promise<Layer> {
    const resp = await call_rpc(this.conn, {
      keymap: { restoreLayer: { layerId, atIndex } },
    });
    const ok = resp.keymap?.restoreLayer?.ok;
    if (!ok) {
      throw new Error(`Failed to restore layer: ${resp.keymap?.restoreLayer?.err}`);
    }
    this.layerIds.splice(atIndex, 0, ok.id);
    return ok;
  }

  async moveLayer(startIndex: number, destIndex: number): Promise<Keymap> {
    const resp = await call_rpc(this.conn, {
      keymap: { moveLayer: { startIndex, destIndex } },
    });
    const ok = resp.keymap?.moveLayer?.ok;
    if (!ok) {
      throw new Error(`Failed to move layer: ${resp.keymap?.moveLayer?.err}`);
    }
    this.layerIds = ok.layers.map((l) => l.id);
    return ok;
  }

  async setLayerName(layerId: number, name: string): Promise<void> {
    const resp = await call_rpc(this.conn, {
      keymap: { setLayerProps: { layerId, name } },
    });
    if (
      resp.keymap?.setLayerProps !== SetLayerPropsResponse.SET_LAYER_PROPS_RESP_OK
    ) {
      throw new Error(`Failed to rename layer: ${resp.keymap?.setLayerProps}`);
    }
  }

  async checkUnsavedChanges(): Promise<boolean> {
    const resp = await call_rpc(this.conn, {
      keymap: { checkUnsavedChanges: true },
    });
    return Boolean(resp.keymap?.checkUnsavedChanges);
  }

  async saveChanges(): Promise<void> {
    const resp = await call_rpc(this.conn, { keymap: { saveChanges: true } });
    if (!resp.keymap?.saveChanges || resp.keymap.saveChanges.err) {
      throw new Error("Failed to save changes to keyboard flash");
    }
  }

  async discardChanges(): Promise<void> {
    const resp = await call_rpc(this.conn, { keymap: { discardChanges: true } });
    if (!resp.keymap?.discardChanges) {
      throw new Error("Failed to discard unsaved keyboard changes");
    }
  }

  async resetSettings(): Promise<void> {
    const resp = await call_rpc(this.conn, { core: { resetSettings: true } });
    if (!resp.core?.resetSettings) {
      throw new Error("Failed to reset ZMK keyboard settings");
    }
  }

  subscribe(handlers: BackendEventHandlers): () => void {
    this.listeners.add(handlers);
    return () => {
      this.listeners.delete(handlers);
    };
  }

  async disconnect(): Promise<void> {
    this.disconnected = true;
    try {
      await this.conn.request_writable.close();
    } catch {
      // ignore close errors
    }
    this.abortController.abort("User disconnected");
    for (const l of this.listeners) l.onDisconnected?.("User disconnected");
  }
}
