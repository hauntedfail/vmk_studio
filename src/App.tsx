import { AppHeader, VmkTab } from "./AppHeader";

import { ConnectionState, ConnectionContext } from "./rpc/ConnectionContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConnectModal, TransportFactory } from "./ConnectModal";

import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import { connect as gatt_connect } from "@zmkfirmware/zmk-studio-ts-client/transport/gatt";
import { connect as serial_connect } from "@zmkfirmware/zmk-studio-ts-client/transport/serial";
import {
  connect as tauri_ble_connect,
  list_devices as ble_list_devices,
} from "./tauri/ble";
import {
  connect as tauri_serial_connect,
  list_devices as serial_list_devices,
} from "./tauri/serial";
import Keyboard from "./keyboard/Keyboard";
import { UndoRedoContext, useUndoRedo } from "./undoRedo";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import { LockStateContext } from "./rpc/LockStateContext";
import { UnlockModal } from "./UnlockModal";
import { AppFooter } from "./AppFooter";
import { AboutModal } from "./AboutModal";
import { LicenseNoticeModal } from "./misc/LicenseNoticeModal";
import {
  getFirmwareModel,
  getWorkspaceStatus,
  listSnapshots,
  loadSavedWorkspacePaths,
} from "./vmk/api";
import type {
  FirmwareModel,
  SnapshotSummary,
  VmkWorkspacePaths,
  VmkWorkspaceStatus,
} from "./vmk/types";
import { VisualRepoKeymapEditor } from "./vmk/components/VisualRepoKeymapEditor";
import {
  FirmwareTunerView,
  type TunerSection,
} from "./vmk/components/FirmwareTunerView";
import { CustomBehaviorsAndFilesView } from "./vmk/components/CustomBehaviorsAndFilesView";
import { BuildAndFlashView } from "./vmk/components/BuildAndFlashView";
import { Toaster, toast } from "@/components/ui/toast";
import {
  BackendContext,
  DEFAULT_LOCK_STATUS,
} from "./vmk/backends/BackendContext";
import {
  BackendLockedError,
  type BackendLiveStatus,
  type BackendLockStatus,
  type FirmwareBackend,
} from "./vmk/backends/types";
import { ZmkFirmwareBackend } from "./vmk/backends/zmkBackend";
import { RynkFirmwareBackend } from "./vmk/backends/rynkBackend";
import { getAvailableRynkTransports } from "./vmk/rynk/transports";
import type { RynkByteLink } from "./vmk/rynk/loader";
import { HardDrive, Plug, Usb } from "lucide-react";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: object;
  }
}

const THEME_STORAGE_KEY = "vmk_studio_theme_v1";

const ZMK_TRANSPORTS: TransportFactory[] = [
  navigator.serial && { label: "USB", connect: serial_connect },
  ...(navigator.bluetooth && navigator.userAgent.indexOf("Linux") >= 0
    ? [{ label: "BLE", isWireless: true, connect: gatt_connect }]
    : []),
  ...(window.__TAURI_INTERNALS__
    ? [
        {
          label: "BLE",
          isWireless: true,
          pick_and_connect: {
            connect: tauri_ble_connect,
            list: ble_list_devices,
          },
        },
      ]
    : []),
  ...(window.__TAURI_INTERNALS__
    ? [
        {
          label: "USB",
          pick_and_connect: {
            connect: tauri_serial_connect,
            list: serial_list_devices,
          },
        },
      ]
    : []),
].filter((t) => t !== undefined);

function App() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      // ignore
    }
    return "dark";
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
      root.classList.remove("light");
    } else {
      root.classList.remove("dark");
      root.classList.add("light");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const [backend, setBackend] = useState<FirmwareBackend | null>(null);
  const [lockStatus, setLockStatus] =
    useState<BackendLockStatus>(DEFAULT_LOCK_STATUS);
  const [unsaved, setUnsaved] = useState(false);
  const [liveStatus, setLiveStatus] = useState<BackendLiveStatus>({});
  const [reloadToken, setReloadToken] = useState(0);
  const [showRynkUnlockModal, setShowRynkUnlockModal] = useState(false);

  const [doIt, undo, redo, canUndo, canRedo, reset] = useUndoRedo();
  const [showAbout, setShowAbout] = useState(false);
  const [showLicenseNotice, setShowLicenseNotice] = useState(false);
  const [showConnectModal, setShowConnectModal] = useState(false);

  const [activeTab, setActiveTab] = useState<VmkTab>("keymap");
  const [tunerInitialSection, setTunerInitialSection] =
    useState<TunerSection>("cg");
  const [keymapSource, setKeymapSource] = useState<"live" | "repo">("live");
  const [selectedEditorFile, setSelectedEditorFile] = useState<string>(
    "config/toucan.keymap"
  );
  const [customPaths, setCustomPaths] = useState<Partial<VmkWorkspacePaths>>(
    () => loadSavedWorkspacePaths()
  );
  const [workspaceStatus, setWorkspaceStatus] =
    useState<VmkWorkspaceStatus | null>(null);
  const [firmwareModel, setFirmwareModel] = useState<FirmwareModel | null>(
    null
  );
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);

  const rynkTransports = useMemo(() => getAvailableRynkTransports(), []);

  const refreshWorkspace = useCallback(
    async (pathsOverride?: Partial<VmkWorkspacePaths>) => {
      const p = pathsOverride ?? customPaths;
      try {
        const st = await getWorkspaceStatus(p);
        setWorkspaceStatus(st);
        const [model, snaps] = await Promise.all([
          st.repoExists
            ? getFirmwareModel(st.paths.firmwareRepoPath)
            : Promise.resolve(null),
          listSnapshots(st.paths.backupsDir).catch(() => []),
        ]);
        setFirmwareModel(model);
        setSnapshots(snaps);
      } catch (e) {
        console.warn("VMK local workspace bridge unavailable (browser-only mode):", e);
      } finally {
        setWorkspaceLoading(false);
      }
    },
    [customPaths]
  );

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  // Subscribe to backend lifecycle, lock status, unsaved changes, and live topics.
  useEffect(() => {
    if (!backend) {
      reset();
      setLockStatus(DEFAULT_LOCK_STATUS);
      setUnsaved(false);
      setLiveStatus({});
      setShowRynkUnlockModal(false);
      return;
    }

    let cancelled = false;

    const unsub = backend.subscribe({
      onLockStatusChanged: (next) => {
        if (!cancelled) setLockStatus(next);
      },
      onUnsavedChangesChanged: (nextUnsaved) => {
        if (!cancelled) setUnsaved(nextUnsaved);
      },
      onLiveStatusChanged: (patch) => {
        if (!cancelled) {
          setLiveStatus((prev) => ({ ...prev, ...patch }));
        }
      },
      onDisconnected: () => {
        if (!cancelled) {
          setBackend((cur) => (cur === backend ? null : cur));
        }
      },
    });

    (async () => {
      try {
        const ls = await backend.getLockStatus();
        if (!cancelled) setLockStatus(ls);
      } catch (err) {
        console.warn("Failed to read lock status:", err);
      }
      if (backend.checkUnsavedChanges) {
        try {
          const hasUnsaved = await backend.checkUnsavedChanges();
          if (!cancelled) setUnsaved(hasUnsaved);
        } catch {
          // ignore
        }
      }
      if (backend.getLiveStatus) {
        try {
          const st = await backend.getLiveStatus();
          if (!cancelled) setLiveStatus(st);
        } catch {
          // ignore
        }
      }
    })();

    return () => {
      cancelled = true;
      unsub();
    };
  }, [backend, reset]);

  const legacyConn = useMemo<ConnectionState>(
    () => ({
      conn: backend instanceof ZmkFirmwareBackend ? backend.getRpcConnection() : null,
    }),
    [backend]
  );

  const legacyLockState = lockStatus.locked
    ? LockState.ZMK_STUDIO_CORE_LOCK_STATE_LOCKED
    : LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED;

  const save = useCallback(() => {
    async function doSave() {
      if (!backend?.saveChanges) return;
      try {
        await backend.saveChanges();
        setUnsaved(false);
        toast.success("Keymap saved to keyboard flash");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to save changes to keyboard"
        );
      }
    }
    void doSave();
  }, [backend]);

  const discard = useCallback(() => {
    async function doDiscard() {
      if (!backend?.discardChanges) return;
      try {
        await backend.discardChanges();
        setUnsaved(false);
        toast.info("Discarded unsaved keyboard changes");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to discard changes"
        );
      }
      reset();
      setReloadToken((t) => t + 1);
    }
    void doDiscard();
  }, [backend, reset]);

  const resetSettings = useCallback(() => {
    async function doReset() {
      if (!backend) return;
      try {
        await backend.resetSettings();
        toast.warning("Stock settings restored");
        reset();
        setReloadToken((t) => t + 1);
      } catch (err) {
        if (err instanceof BackendLockedError) {
          toast.warning(err.message);
          setShowRynkUnlockModal(true);
        } else {
          toast.error(
            err instanceof Error ? err.message : "Failed to reset settings"
          );
        }
      }
    }
    void doReset();
  }, [backend, reset]);

  const disconnect = useCallback(() => {
    async function doDisconnect() {
      if (!backend) return;
      const active = backend;
      setBackend(null);
      await active.disconnect();
      toast.info("Keyboard disconnected");
    }
    void doDisconnect();
  }, [backend]);

  const lockDevice = useCallback(() => {
    async function doLock() {
      if (!backend?.lock) return;
      try {
        await backend.lock();
        toast.info("Keyboard locked");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to lock keyboard"
        );
      }
    }
    void doLock();
  }, [backend]);

  const onConnectZmk = useCallback(
    async (t: RpcTransport, transportLabel?: string) => {
      try {
        const nextBackend = await ZmkFirmwareBackend.connect(t, transportLabel);
        setShowConnectModal(false);
        setActiveTab("keymap");
        setKeymapSource("live");
        setBackend(nextBackend);
        toast.success(`Connected to ${nextBackend.info.name} (ZMK Studio)`);
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to connect to the chosen ZMK device"
        );
      }
    },
    []
  );

  const onConnectRynk = useCallback(async (link: RynkByteLink) => {
    const nextBackend = await RynkFirmwareBackend.connect(link);
    setShowConnectModal(false);
    setActiveTab("keymap");
    setKeymapSource("live");
    setBackend(nextBackend);
    toast.success(
      `Connected to ${nextBackend.info.name} (${nextBackend.info.protocolVersion ?? "Rynk"} · ${link.transportLabel})`
    );
  }, []);

  const requestUnlock = useCallback(() => {
    if (backend?.protocol === "rynk") {
      setShowRynkUnlockModal(true);
    }
  }, [backend]);

  const backendCtxValue = useMemo(
    () => ({
      backend,
      lockStatus,
      unsaved,
      liveStatus,
      requestUnlock,
    }),
    [backend, lockStatus, unsaved, liveStatus, requestUnlock]
  );

  const repoStatusLabel = workspaceStatus?.repoExists
    ? `${workspaceStatus.gitTag || workspaceStatus.gitBranch || "repo"}@${workspaceStatus.gitHead || ""} · ${firmwareModel?.customBehaviors.length ?? 0} custom`
    : backend
      ? `${backend.info.protocolVersion ?? backend.protocol.toUpperCase()}${backend.info.transportLabel ? ` · ${backend.info.transportLabel}` : ""}`
      : "Browser client mode";

  const browserOnlyMode =
    !workspaceLoading && !firmwareModel && !workspaceStatus?.repoExists;

  useEffect(() => {
    if (browserOnlyMode && (activeTab === "files" || activeTab === "build")) {
      setActiveTab("keymap");
    }
  }, [browserOnlyMode, activeTab]);

  const showLiveKeymap = Boolean(
    backend && (keymapSource === "live" || !firmwareModel)
  );

  return (
    <BackendContext.Provider value={backendCtxValue}>
      <ConnectionContext.Provider value={legacyConn}>
        <LockStateContext.Provider value={legacyLockState}>
          <UndoRedoContext.Provider value={doIt}>
            <Toaster position="bottom-right" />
            <UnlockModal
              rynkOpen={showRynkUnlockModal}
              onCloseRynk={() => setShowRynkUnlockModal(false)}
            />
            <ConnectModal
              open={showConnectModal && !backend}
              transports={ZMK_TRANSPORTS}
              onTransportCreated={onConnectZmk}
              rynkTransports={rynkTransports}
              onRynkLinkCreated={onConnectRynk}
              onDismiss={() => setShowConnectModal(false)}
            />
            <AboutModal open={showAbout} onClose={() => setShowAbout(false)} />
            <LicenseNoticeModal
              open={showLicenseNotice}
              onClose={() => setShowLicenseNotice(false)}
            />
            <div className="bg-background text-foreground h-full max-h-[100vh] w-full max-w-[100vw] grid grid-cols-1 grid-rows-[auto_1fr_auto] overflow-hidden">
              <AppHeader
                activeTab={activeTab}
                onSelectTab={setActiveTab}
                browserOnly={browserOnlyMode}
                theme={theme}
                onChangeTheme={setTheme}
                dirtyFileCount={workspaceStatus?.dirtyFiles.length ?? 0}
                connectedDeviceLabel={backend?.info.name}
                onOpenConnect={() => setShowConnectModal(true)}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={undo}
                onRedo={redo}
                onSave={save}
                onDiscard={discard}
                onDisconnect={disconnect}
                onResetSettings={resetSettings}
                onLockDevice={lockDevice}
              />

              <main className="min-h-0 min-w-0 overflow-hidden bg-background">
                {activeTab === "keymap" &&
                  (showLiveKeymap ? (
                    <Keyboard
                      deviceName={backend?.info.name}
                      customBehaviors={firmwareModel?.customBehaviors}
                      firmwareModel={firmwareModel}
                      snapshots={snapshots}
                      backupsDir={workspaceStatus?.paths.backupsDir}
                      reloadToken={reloadToken}
                      onSnapshotSaved={() => refreshWorkspace()}
                      onSwitchToRepoKeymap={
                        firmwareModel ? () => setKeymapSource("repo") : undefined
                      }
                      onSelectHardwareModule={(mod) => {
                        setTunerInitialSection(
                          mod === "lcd" ? "display" : "trackpad"
                        );
                        setActiveTab("tuner");
                      }}
                    />
                  ) : !firmwareModel && !workspaceLoading ? (
                    <div className="h-full flex items-center justify-center p-6">
                      <div className="max-w-lg w-full rounded-2xl bg-surface border border-border p-6 space-y-4 text-center shadow-xl">
                        <div className="mx-auto w-12 h-12 rounded-2xl bg-accent/15 text-accent flex items-center justify-center">
                          <Usb className="w-6 h-6" />
                        </div>
                        <div className="space-y-1.5">
                          <h1 className="text-lg font-semibold text-foreground">
                            Connect a Live Keyboard
                          </h1>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            Edit live keymaps directly in the browser for{" "}
                            <span className="text-foreground font-medium">
                              RMK / Rust VMK (Rynk)
                            </span>{" "}
                            or{" "}
                            <span className="text-foreground font-medium">
                              ZMK Studio
                            </span>{" "}
                            keyboards — no local firmware repository required.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setShowConnectModal(true)}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                          >
                            <Plug className="w-4 h-4" />
                            Connect Keyboard
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTunerInitialSection("uf2");
                              setActiveTab("tuner");
                            }}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-recess border border-border text-foreground text-xs font-semibold hover:bg-muted transition-colors"
                          >
                            <HardDrive className="w-4 h-4 text-[#FC4C01]" />
                            Patch .uf2 Offline
                          </button>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Supports WebUSB, WebHID (BLE bond), Web Bluetooth, and Web Serial in Chrome/Edge.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <VisualRepoKeymapEditor
                      firmwareModel={firmwareModel}
                      loading={workspaceLoading}
                      snapshots={snapshots}
                      backupsDir={workspaceStatus?.paths.backupsDir}
                      isConnected={Boolean(backend)}
                      onModelUpdated={(nextModel) => {
                        setFirmwareModel(nextModel);
                        void refreshWorkspace();
                      }}
                      onOpenConnect={() => setShowConnectModal(true)}
                      onSwitchToLive={() => setKeymapSource("live")}
                      onEditKeymapFile={() => {
                        setSelectedEditorFile("config/toucan.keymap");
                        setActiveTab("files");
                      }}
                      onEditRepoFile={(relPath) => {
                        setSelectedEditorFile(relPath);
                        setActiveTab("files");
                      }}
                      onOpenTunerSection={(sec) => {
                        setTunerInitialSection(sec);
                        setActiveTab("tuner");
                      }}
                    />
                  ))}

                {activeTab === "tuner" && (
                  <FirmwareTunerView
                    firmwareModel={firmwareModel}
                    initialSection={tunerInitialSection}
                    onModelUpdated={(nextModel) => {
                      setFirmwareModel(nextModel);
                      void refreshWorkspace();
                    }}
                    onGoToBuild={() => setActiveTab("build")}
                    onEditFile={(relPath) => {
                      setSelectedEditorFile(relPath);
                      setActiveTab("files");
                    }}
                  />
                )}

                {activeTab === "files" && (
                  <CustomBehaviorsAndFilesView
                    firmwareModel={firmwareModel}
                    initialFile={selectedEditorFile}
                    onModelUpdated={(nextModel) => {
                      setFirmwareModel(nextModel);
                      void refreshWorkspace();
                    }}
                    onRefreshModel={() => refreshWorkspace()}
                  />
                )}

                {activeTab === "build" && (
                  <BuildAndFlashView
                    status={workspaceStatus}
                    customPaths={customPaths}
                    onPathsChanged={(nextPaths) => {
                      setCustomPaths(nextPaths);
                      void refreshWorkspace(nextPaths);
                    }}
                    onRefreshStatus={refreshWorkspace}
                  />
                )}
              </main>

              <AppFooter
                repoStatusLabel={repoStatusLabel}
                onShowAbout={() => setShowAbout(true)}
                onShowLicenseNotice={() => setShowLicenseNotice(true)}
              />
            </div>
          </UndoRedoContext.Provider>
        </LockStateContext.Provider>
      </ConnectionContext.Provider>
    </BackendContext.Provider>
  );
}

export default App;
