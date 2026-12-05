import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  PhysicalLayout,
  Keymap,
  BehaviorBinding,
  Layer,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";

import { LayerPicker } from "./LayerPicker";
import { PhysicalLayoutPicker } from "./PhysicalLayoutPicker";
import { Keymap as KeymapComp } from "./Keymap";
import { UndoRedoContext } from "../undoRedo";
import { BehaviorBindingPicker } from "../behaviors/BehaviorBindingPicker";
import { produce } from "immer";
import { deserializeLayoutZoom, LayoutZoom } from "./PhysicalLayout";
import { useLocalStorageState } from "../misc/useLocalStorageState";
import type {
  CustomBehaviorDef,
  FirmwareModel,
  SnapshotSummary,
  StudioSnapshot,
} from "../vmk/types";
import type { ToucanHardwareModuleId } from "../vmk/components/ToucanHardwareModules";
import { diffKeymapAgainstSnapshot } from "../vmk/customBehaviors";
import { readSnapshot, saveSnapshot } from "../vmk/api";
import { BackendContext } from "../vmk/backends/BackendContext";
import { BackendLockedError } from "../vmk/backends/types";
import type { KeyAction } from "../vmk/rynk/loader";
import { RynkActionEditor } from "../vmk/components/RynkActionEditor";
import { ConfirmDialog, PromptDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import {
  Camera,
  Check,
  GitCompare,
  Lock,
  RotateCcw,
  Shield,
  ShieldOff,
  Unlock,
  Upload,
} from "lucide-react";

type BehaviorMap = Record<number, GetBehaviorDetailsResponse>;

export interface KeyboardProps {
  deviceName?: string;
  customBehaviors?: CustomBehaviorDef[];
  firmwareModel?: FirmwareModel | null;
  snapshots?: SnapshotSummary[];
  backupsDir?: string;
  reloadToken?: number;
  onSnapshotSaved?: () => Promise<void>;
  onSwitchToRepoKeymap?: () => void;
  onSelectHardwareModule?: (module: ToucanHardwareModuleId) => void;
}

function downloadJsonFile(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function Keyboard({
  deviceName = "Keyboard",
  customBehaviors = [],
  firmwareModel,
  snapshots = [],
  backupsDir,
  reloadToken = 0,
  onSnapshotSaved,
  onSwitchToRepoKeymap,
  onSelectHardwareModule,
}: KeyboardProps) {
  const { backend, lockStatus, liveStatus, requestUnlock } =
    useContext(BackendContext);
  const undoRedo = useContext(UndoRedoContext);

  const [layouts, setLayouts] = useState<PhysicalLayout[] | undefined>(
    undefined
  );
  const [selectedPhysicalLayoutIndex, setSelectedPhysicalLayoutIndex] =
    useState<number>(0);
  const [keymap, setKeymap] = useState<Keymap | undefined>(undefined);
  const keymapRef = useRef<Keymap | undefined>(keymap);
  keymapRef.current = keymap;
  const [behaviors, setBehaviors] = useState<BehaviorMap>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rynkRevision, setRynkRevision] = useState(0);

  const [keymapScale, setKeymapScale] = useLocalStorageState<LayoutZoom>(
    "keymapScale",
    "auto",
    {
      deserialize: deserializeLayoutZoom,
    }
  );

  const [guardEnabled, setGuardEnabled] = useState(true);
  const [compareSnapshotRel, setCompareSnapshotRel] = useState<string>("");
  const [comparedSnapshot, setComparedSnapshot] =
    useState<StudioSnapshot | null>(null);
  const [snapshotToast, setSnapshotToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedLayerIndex, setSelectedLayerIndex] = useState<number>(0);
  const [selectedKeyPosition, setSelectedKeyPosition] = useState<
    number | undefined
  >(undefined);
  const [saveSnapshotOpen, setSaveSnapshotOpen] = useState(false);
  const [confirmRestoreCount, setConfirmRestoreCount] = useState<number | null>(
    null
  );

  const canReadLive = Boolean(
    backend &&
      (!lockStatus.locked || backend.capabilities.supportsLiveReadWhileLocked)
  );

  useEffect(() => {
    setSelectedLayerIndex(0);
    setSelectedKeyPosition(undefined);
    setLoadError(null);
  }, [backend]);

  useEffect(() => {
    if (!backend || !canReadLive) {
      setLayouts(undefined);
      setKeymap(undefined);
      setBehaviors({});
      return;
    }

    let ignore = false;
    setLoadError(null);

    (async () => {
      try {
        const [layoutRes, behaviorMap, km] = await Promise.all([
          backend.getPhysicalLayouts(),
          backend.getBehaviors(),
          backend.getKeymap(),
        ]);
        // Re-fetch projected layouts if Rynk refined fallback layouts after reading keymap.
        const finalLayouts =
          backend.protocol === "rynk"
            ? await backend.getPhysicalLayouts()
            : layoutRes;
        if (!ignore) {
          setLayouts(finalLayouts.layouts);
          setSelectedPhysicalLayoutIndex(finalLayouts.activeLayoutIndex);
          setBehaviors(behaviorMap);
          setKeymap(km);
          setRynkRevision((r) => r + 1);
        }
      } catch (err) {
        if (!ignore) {
          console.error("Failed to load live keyboard data", err);
          setLoadError(
            err instanceof Error ? err.message : "Failed to load keymap data"
          );
        }
      }
    })();

    return () => {
      ignore = true;
    };
  }, [backend, canReadLive, reloadToken]);

  useEffect(() => {
    if (!compareSnapshotRel) {
      setComparedSnapshot(null);
      return;
    }
    if (compareSnapshotRel === "__local_file__") {
      return;
    }
    let cancelled = false;
    readSnapshot(compareSnapshotRel, backupsDir)
      .then((snap) => {
        if (!cancelled) setComparedSnapshot(snap);
      })
      .catch(() => {
        if (!cancelled) setComparedSnapshot(null);
      });
    return () => {
      cancelled = true;
    };
  }, [compareSnapshotRel, backupsDir]);

  const handleBackendWriteError = useCallback(
    (err: unknown, fallbackMessage: string): never => {
      if (err instanceof BackendLockedError) {
        toast.warning(err.message);
        requestUnlock();
      } else {
        toast.error(err instanceof Error ? err.message : fallbackMessage);
      }
      throw err;
    },
    [requestUnlock]
  );

  const applyPhysicalLayoutSelection = useCallback(
    async (index: number) => {
      if (!backend) return;
      try {
        const nextKeymap = await backend.setActivePhysicalLayout(index);
        setSelectedPhysicalLayoutIndex(index);
        if (nextKeymap) {
          setKeymap(nextKeymap);
          setRynkRevision((r) => r + 1);
        }
      } catch (err) {
        handleBackendWriteError(err, "Failed to switch physical layout");
      }
    },
    [backend, handleBackendWriteError]
  );

  const doSelectPhysicalLayout = useCallback(
    (i: number) => {
      const oldLayout = selectedPhysicalLayoutIndex;
      if (i === oldLayout) return;
      void undoRedo?.(async () => {
        await applyPhysicalLayoutSelection(i);
        return async () => {
          await applyPhysicalLayoutSelection(oldLayout);
        };
      })?.catch(() => {});
    },
    [undoRedo, selectedPhysicalLayoutIndex, applyPhysicalLayoutSelection]
  );

  const doUpdateBindingAt = useCallback(
    (layerIdx: number, keyPos: number, binding: BehaviorBinding) => {
      if (!keymap || !backend) return;
      const oldBinding = keymap.layers[layerIdx]?.bindings[keyPos];
      if (!oldBinding) return;

      void undoRedo?.(async () => {
        try {
          await backend.setBinding(layerIdx, keyPos, binding);
          setKeymap(
            produce((draft: Keymap | undefined) => {
              if (draft?.layers[layerIdx]) {
                draft.layers[layerIdx].bindings[keyPos] = binding;
              }
            })
          );
          setRynkRevision((r) => r + 1);
        } catch (err) {
          handleBackendWriteError(err, "Failed to update key binding");
        }

        return async () => {
          try {
            await backend.setBinding(layerIdx, keyPos, oldBinding);
            setKeymap(
              produce((draft: Keymap | undefined) => {
                if (draft?.layers[layerIdx]) {
                  draft.layers[layerIdx].bindings[keyPos] = oldBinding;
                }
              })
            );
            setRynkRevision((r) => r + 1);
          } catch (err) {
            handleBackendWriteError(err, "Failed to undo key binding");
          }
        };
      })?.catch(() => {});
    },
    [backend, keymap, undoRedo, handleBackendWriteError]
  );

  const doUpdateRynkActionAt = useCallback(
    (layerIdx: number, keyPos: number, action: KeyAction) => {
      if (!keymap || !backend?.setRynkAction || !backend.getRynkAction) return;
      const oldAction = backend.getRynkAction(layerIdx, keyPos);
      if (oldAction === undefined) return;

      void undoRedo?.(async () => {
        try {
          const projected = await backend.setRynkAction!(layerIdx, keyPos, action);
          setKeymap(
            produce((draft: Keymap | undefined) => {
              if (draft?.layers[layerIdx]) {
                draft.layers[layerIdx].bindings[keyPos] = projected;
              }
            })
          );
          setRynkRevision((r) => r + 1);
        } catch (err) {
          handleBackendWriteError(err, "Failed to write Rynk key action");
        }

        return async () => {
          try {
            const projectedOld = await backend.setRynkAction!(
              layerIdx,
              keyPos,
              oldAction
            );
            setKeymap(
              produce((draft: Keymap | undefined) => {
                if (draft?.layers[layerIdx]) {
                  draft.layers[layerIdx].bindings[keyPos] = projectedOld;
                }
              })
            );
            setRynkRevision((r) => r + 1);
          } catch (err) {
            handleBackendWriteError(err, "Failed to undo Rynk key action");
          }
        };
      })?.catch(() => {});
    },
    [backend, keymap, undoRedo, handleBackendWriteError]
  );

  const doUpdateBinding = useCallback(
    (binding: BehaviorBinding) => {
      if (!keymap || selectedKeyPosition === undefined) return;
      doUpdateBindingAt(selectedLayerIndex, selectedKeyPosition, binding);
    },
    [keymap, selectedLayerIndex, selectedKeyPosition, doUpdateBindingAt]
  );

  const doUpdateRynkAction = useCallback(
    (action: KeyAction) => {
      if (!keymap || selectedKeyPosition === undefined) return;
      doUpdateRynkActionAt(selectedLayerIndex, selectedKeyPosition, action);
    },
    [keymap, selectedLayerIndex, selectedKeyPosition, doUpdateRynkActionAt]
  );

  const selectedBinding = useMemo(() => {
    if (
      keymap == null ||
      selectedKeyPosition == null ||
      !keymap.layers[selectedLayerIndex]
    ) {
      return null;
    }
    return keymap.layers[selectedLayerIndex].bindings[selectedKeyPosition];
  }, [keymap, selectedLayerIndex, selectedKeyPosition]);

  const selectedRynkAction =
    backend?.protocol === "rynk" &&
    backend.getRynkAction &&
    selectedKeyPosition !== undefined &&
    rynkRevision >= 0
      ? backend.getRynkAction(selectedLayerIndex, selectedKeyPosition)
      : undefined;

  const selectedMatrixPos =
    selectedKeyPosition !== undefined &&
    backend?.getKeyMatrixPosition &&
    selectedPhysicalLayoutIndex >= 0
      ? backend.getKeyMatrixPosition(selectedKeyPosition)
      : undefined;

  const allDiffs = useMemo(() => {
    if (!keymap || !comparedSnapshot) return [];
    return diffKeymapAgainstSnapshot(keymap, comparedSnapshot);
  }, [keymap, comparedSnapshot]);

  const currentLayerDiffPositions = useMemo(() => {
    const set = new Set<number>();
    for (const d of allDiffs) {
      if (d.layerIndex === selectedLayerIndex) set.add(d.keyPosition);
    }
    return set;
  }, [allDiffs, selectedLayerIndex]);

  const selectedSnapshotBaseline = useMemo(() => {
    if (selectedKeyPosition === undefined || !comparedSnapshot || !keymap) {
      return undefined;
    }
    const curLayer = keymap.layers[selectedLayerIndex];
    if (!curLayer) return undefined;
    const snapLayer =
      comparedSnapshot.layers.find((l) => l.id === curLayer.id) ??
      comparedSnapshot.layers[selectedLayerIndex];
    const b = snapLayer?.bindings[selectedKeyPosition];
    if (!b) return undefined;
    return {
      behaviorId: b.behavior_id,
      param1: b.param1,
      param2: b.param2,
    };
  }, [selectedKeyPosition, comparedSnapshot, keymap, selectedLayerIndex]);

  const handleSaveSnapshot = () => {
    if (!keymap) return;
    setSaveSnapshotOpen(true);
  };

  const confirmSaveSnapshot = async (note: string) => {
    setSaveSnapshotOpen(false);
    if (!keymap) return;

    const behaviorSummaries: StudioSnapshot["behaviors"] = {};
    for (const [idStr, b] of Object.entries(behaviors)) {
      behaviorSummaries[Number(idStr)] = {
        id: b.id,
        displayName: b.displayName,
      };
    }

    const snap: StudioSnapshot = {
      device: deviceName,
      saved_at: new Date().toISOString(),
      note: note.trim() || undefined,
      behavior_ids: Object.keys(behaviors).map(Number),
      behaviors: behaviorSummaries,
      layers: keymap.layers.map((l) => ({
        id: l.id,
        name: l.name,
        bindings: l.bindings.map((b) => ({
          behavior_id: b.behaviorId,
          param1: b.param1,
          param2: b.param2,
        })),
      })),
    };

    try {
      const saved = await saveSnapshot(note.trim() || "live", snap, backupsDir);
      setSnapshotToast(`Saved ${saved.name}`);
      await onSnapshotSaved?.();
      window.setTimeout(() => setSnapshotToast(null), 4000);
    } catch {
      // Browser-only mode (no local dev bridge): download snapshot directly as JSON.
      const slug = (note.trim() || "live").replace(/[^a-zA-Z0-9_-]+/g, "-");
      const filename = `${deviceName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${slug}.json`;
      downloadJsonFile(filename, snap);
      setSnapshotToast(`Downloaded ${filename}`);
      window.setTimeout(() => setSnapshotToast(null), 4000);
    }
  };

  const handleLoadSnapshotFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as StudioSnapshot;
      if (!Array.isArray(parsed.layers)) {
        throw new Error("Snapshot JSON is missing layers[]");
      }
      setComparedSnapshot(parsed);
      setCompareSnapshotRel("__local_file__");
      toast.info(`Loaded snapshot ${file.name}`);
    } catch (err) {
      toast.error(
        `Invalid snapshot file: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleRestoreLayerFromSnapshot = () => {
    if (!keymap || !comparedSnapshot) return;
    const diffsOnLayer = allDiffs.filter(
      (d) => d.layerIndex === selectedLayerIndex && d.baseline
    );
    if (diffsOnLayer.length === 0) return;
    setConfirmRestoreCount(diffsOnLayer.length);
  };

  const confirmRestoreLayerFromSnapshot = () => {
    setConfirmRestoreCount(null);
    if (!keymap || !comparedSnapshot || !backend) return;
    const layerIdx = selectedLayerIndex;
    const curLayer = keymap.layers[layerIdx];
    if (!curLayer) return;

    const entries: Array<{
      keyPosition: number;
      previous: BehaviorBinding;
      next: BehaviorBinding;
    }> = [];
    for (const d of allDiffs) {
      if (d.layerIndex !== layerIdx || !d.baseline) continue;
      const prevBinding = curLayer.bindings[d.keyPosition];
      if (!prevBinding) continue;
      entries.push({
        keyPosition: d.keyPosition,
        previous: { ...prevBinding },
        next: { ...d.baseline },
      });
    }
    if (entries.length === 0) return;

    void undoRedo?.(async () => {
      const applied: typeof entries = [];
      try {
        for (const entry of entries) {
          await backend.setBinding(layerIdx, entry.keyPosition, entry.next);
          applied.push(entry);
          setKeymap(
            produce((draft: Keymap | undefined) => {
              const layer = draft?.layers[layerIdx];
              if (!layer) return;
              layer.bindings[entry.keyPosition] = entry.next;
            })
          );
          setRynkRevision((r) => r + 1);
        }
      } catch (err) {
        if (err instanceof BackendLockedError) {
          toast.warning(err.message);
          requestUnlock();
        } else {
          toast.error(
            err instanceof Error
              ? err.message
              : "Failed to restore layer bindings from snapshot"
          );
        }
        if (applied.length === 0) {
          throw err;
        }
      }

      const toRevert = [...applied];
      return async () => {
        try {
          for (const entry of toRevert) {
            await backend.setBinding(layerIdx, entry.keyPosition, entry.previous);
            setKeymap(
              produce((draft: Keymap | undefined) => {
                const layer = draft?.layers[layerIdx];
                if (!layer) return;
                layer.bindings[entry.keyPosition] = entry.previous;
              })
            );
            setRynkRevision((r) => r + 1);
          }
        } catch (err) {
          handleBackendWriteError(
            err,
            "Failed to undo layer restore from snapshot"
          );
        }
      };
    })?.catch(() => {});
  };

  const moveLayer = useCallback(
    (start: number, end: number) => {
      if (!backend?.moveLayer) return;
      const doMove = async (startIndex: number, destIndex: number) => {
        try {
          const updated = await backend.moveLayer!(startIndex, destIndex);
          setKeymap(updated);
          setSelectedLayerIndex(destIndex);
        } catch (err) {
          handleBackendWriteError(err, "Failed to move layer");
        }
      };

      void undoRedo?.(async () => {
        await doMove(start, end);
        return () => doMove(end, start);
      })?.catch(() => {});
    },
    [undoRedo, backend, handleBackendWriteError]
  );

  const addLayer = useCallback(() => {
    if (!backend?.addLayer || !backend.removeLayer || !keymap) return;
    async function doAdd(): Promise<number> {
      try {
        const added = await backend!.addLayer!();
        setKeymap(
          produce((draft: Keymap | undefined) => {
            if (!draft) return;
            draft.layers.splice(added.index, 0, added.layer);
            draft.availableLayers = Math.max(0, (draft.availableLayers || 0) - 1);
          })
        );
        setSelectedLayerIndex(added.index);
        return added.index;
      } catch (err) {
        return handleBackendWriteError(err, "Failed to add layer");
      }
    }

    async function doRemove(layerIndex: number) {
      try {
        await backend!.removeLayer!(layerIndex);
        setKeymap(
          produce((draft: Keymap | undefined) => {
            if (!draft) return;
            draft.layers.splice(layerIndex, 1);
            draft.availableLayers = (draft.availableLayers || 0) + 1;
          })
        );
      } catch (err) {
        handleBackendWriteError(err, "Failed to remove layer");
      }
    }

    void undoRedo?.(async () => {
      const index = await doAdd();
      return () => doRemove(index);
    })?.catch(() => {});
  }, [backend, undoRedo, keymap, handleBackendWriteError]);

  const removeLayer = useCallback(() => {
    if (!backend?.removeLayer || !backend.restoreLayer || !keymap) return;

    async function doRemove(layerIndex: number): Promise<void> {
      try {
        await backend!.removeLayer!(layerIndex);
        const currentLayerCount = keymapRef.current?.layers.length ?? 0;
        const remainingCount = Math.max(0, currentLayerCount - 1);
        setKeymap(
          produce((draft: Keymap | undefined) => {
            if (!draft) return;
            draft.layers.splice(layerIndex, 1);
            draft.availableLayers = (draft.availableLayers || 0) + 1;
          })
        );
        setSelectedLayerIndex((prev) => {
          const shifted = prev > layerIndex ? prev - 1 : prev;
          return remainingCount > 0
            ? Math.min(shifted, remainingCount - 1)
            : 0;
        });
      } catch (err) {
        handleBackendWriteError(err, "Failed to remove layer");
      }
    }

    async function doRestore(layerId: number, atIndex: number) {
      try {
        const restored = await backend!.restoreLayer!(layerId, atIndex);
        setKeymap(
          produce((draft: Keymap | undefined) => {
            if (!draft) return;
            draft.layers.splice(atIndex, 0, restored);
            draft.availableLayers = Math.max(0, (draft.availableLayers || 0) - 1);
          })
        );
        setSelectedLayerIndex(atIndex);
      } catch (err) {
        handleBackendWriteError(err, "Failed to restore layer");
      }
    }

    const index = selectedLayerIndex;
    const layerId = keymap.layers[index].id;
    void undoRedo?.(async () => {
      await doRemove(index);
      return () => doRestore(layerId, index);
    })?.catch(() => {});
  }, [backend, undoRedo, selectedLayerIndex, keymap, handleBackendWriteError]);

  const changeLayerName = useCallback(
    (id: number, oldName: string, newName: string) => {
      if (!backend?.setLayerName) return;
      async function changeName(layerId: number, name: string) {
        try {
          await backend!.setLayerName!(layerId, name);
          setKeymap(
            produce((draft: Keymap | undefined) => {
              if (!draft) return;
              const layerIndex = draft.layers.findIndex((l: Layer) => l.id === layerId);
              if (layerIndex >= 0) draft.layers[layerIndex].name = name;
            })
          );
        } catch (err) {
          handleBackendWriteError(err, "Failed to rename layer");
        }
      }

      void undoRedo?.(async () => {
        await changeName(id, newName);
        return async () => {
          await changeName(id, oldName);
        };
      })?.catch(() => {});
    },
    [backend, undoRedo, handleBackendWriteError]
  );

  useEffect(() => {
    if (!keymap?.layers) return;
    const maxIdx = Math.max(0, keymap.layers.length - 1);
    if (selectedLayerIndex > maxIdx) {
      setSelectedLayerIndex(maxIdx);
    }
  }, [keymap, selectedLayerIndex]);

  const caps = backend?.capabilities;
  const isRynk = backend?.protocol === "rynk";

  const handleToggleRynkLock = async () => {
    if (!backend) return;
    if (lockStatus.locked) {
      requestUnlock();
    } else if (backend.lock) {
      try {
        await backend.lock();
        toast.info("Keyboard locked");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to lock keyboard");
      }
    }
  };

  return (
    <div className="h-full grid grid-cols-[220px_1fr] grid-rows-[auto_1fr_minmax(10.5em,auto)] bg-base-300 max-w-full min-w-0 min-h-0 overflow-hidden">
      {/* VMK Safety, Rynk Status & Snapshot Toolbar */}
      <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-base-200 border-b border-base-300 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {firmwareModel && onSwitchToRepoKeymap && (
            <button
              type="button"
              onClick={onSwitchToRepoKeymap}
              className="px-2.5 py-1 rounded bg-base-300 hover:bg-base-100 text-xs font-medium"
            >
              Visual Repo Keymap (toucan.keymap)
            </button>
          )}

          {isRynk && backend && (
            <button
              type="button"
              onClick={() => void handleToggleRynkLock()}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-medium transition-colors ${
                lockStatus.locked
                  ? "bg-amber-950/40 border-amber-500/45 text-amber-300 hover:bg-amber-950/60"
                  : "bg-emerald-950/40 border-emerald-500/45 text-emerald-300 hover:bg-emerald-950/60"
              }`}
              title={
                lockStatus.locked
                  ? "Click to start Rynk unlock_poll ceremony"
                  : "Click to relock the Rynk session"
              }
            >
              {lockStatus.locked ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  Locked · Unlock
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  Unlocked
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setGuardEnabled((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-medium transition-colors ${
              guardEnabled
                ? "bg-emerald-950/40 border-emerald-500/45 text-emerald-300"
                : "bg-base-300 border-base-content/15 text-base-content/70"
            }`}
            title="Prevents accidental overwrite of custom firmware behaviors and safety keys"
          >
            {guardEnabled ? (
              <Shield className="w-3.5 h-3.5" />
            ) : (
              <ShieldOff className="w-3.5 h-3.5" />
            )}
            Custom Overwrite Guard: {guardEnabled ? "ON" : "OFF"}
          </button>

          <button
            type="button"
            disabled={!keymap}
            onClick={handleSaveSnapshot}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-base-300 hover:bg-base-100 text-xs font-medium disabled:opacity-40"
          >
            <Camera className="w-3.5 h-3.5" />
            Save Snapshot
          </button>

          {snapshotToast && (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              {snapshotToast}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isRynk && (
            <div className="hidden lg:flex items-center gap-1.5 text-[11px] font-mono opacity-80 pr-2 border-r border-base-300">
              {backend.info.protocolVersion && (
                <span>{backend.info.protocolVersion}</span>
              )}
              {backend.info.firmwareVersion && (
                <span>· {backend.info.firmwareVersion}</span>
              )}
              {liveStatus.currentLayer !== undefined && (
                <span className="px-1.5 py-0.5 rounded bg-base-300">
                  Active L{liveStatus.currentLayer}
                </span>
              )}
              {liveStatus.wpm !== undefined && liveStatus.wpm > 0 && (
                <span>{liveStatus.wpm} WPM</span>
              )}
              {liveStatus.batteryLabel && liveStatus.batteryLabel !== "N/A" && (
                <span>Bat {liveStatus.batteryLabel}</span>
              )}
              {liveStatus.connectionLabel && (
                <span>{liveStatus.connectionLabel}</span>
              )}
            </div>
          )}

          <GitCompare className="w-3.5 h-3.5 opacity-60" />
          <select
            value={compareSnapshotRel}
            onChange={(e) => setCompareSnapshotRel(e.target.value)}
            className="h-7 px-2 rounded bg-base-100 border border-base-300 text-xs max-w-[200px]"
          >
            <option value="">Compare against snapshot...</option>
            {compareSnapshotRel === "__local_file__" && (
              <option value="__local_file__">Loaded JSON snapshot</option>
            )}
            {snapshots.map((s) => (
              <option key={s.relPath} value={s.relPath}>
                {s.relPath}
              </option>
            ))}
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleLoadSnapshotFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-2 py-1 rounded bg-base-300 hover:bg-base-100 text-2xs font-medium"
            title="Load a snapshot JSON file from disk for comparison"
          >
            <Upload className="w-3 h-3" />
            Load JSON
          </button>

          {comparedSnapshot && (
            <span className="px-2 py-0.5 rounded bg-sky-950/50 border border-sky-400/40 text-sky-300 text-2xs font-mono">
              {allDiffs.length} diff(s)
            </span>
          )}

          {currentLayerDiffPositions.size > 0 && (
            <button
              type="button"
              onClick={handleRestoreLayerFromSnapshot}
              className="flex items-center gap-1 px-2 py-1 rounded bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/40 text-sky-200 text-2xs font-medium"
            >
              <RotateCcw className="w-3 h-3" />
              Restore Layer ({currentLayerDiffPositions.size})
            </button>
          )}
        </div>
      </div>

      {/* Left Sidebar: Layouts, Layers & Capabilities */}
      <div className="p-2.5 flex flex-col gap-3 bg-base-200 border-r border-base-300 row-span-2 overflow-y-auto">
        {layouts && layouts.length > 0 && (
          <PhysicalLayoutPicker
            layouts={layouts}
            selectedPhysicalLayoutIndex={selectedPhysicalLayoutIndex}
            onPhysicalLayoutClicked={doSelectPhysicalLayout}
          />
        )}

        {keymap && (
          <LayerPicker
            layers={keymap.layers}
            selectedLayerIndex={selectedLayerIndex}
            onLayerClicked={setSelectedLayerIndex}
            onLayerMoved={caps?.supportsLayerReorder ? moveLayer : undefined}
            canAdd={Boolean(
              caps?.supportsLayerAddRemove && (keymap.availableLayers || 0) > 0
            )}
            canRemove={Boolean(
              caps?.supportsLayerAddRemove && (keymap.layers?.length || 0) > 1
            )}
            onAddClicked={caps?.supportsLayerAddRemove ? addLayer : undefined}
            onRemoveClicked={
              caps?.supportsLayerAddRemove ? removeLayer : undefined
            }
            onLayerNameChanged={
              caps?.supportsLayerRename ? changeLayerName : undefined
            }
          />
        )}

        {isRynk && caps && (
          <div className="p-2 rounded-lg bg-base-300/60 border border-base-content/10 text-[11px] space-y-1">
            <div className="font-semibold text-xs opacity-90">
              Rynk Capabilities
            </div>
            <div className="font-mono opacity-75">
              {caps.numLayers}L × {caps.numRows}×{caps.numCols} matrix
            </div>
            <div className="flex flex-wrap gap-1 pt-0.5 text-[10px] font-mono">
              {caps.bulkTransferSupported && (
                <span className="px-1.5 py-0.5 rounded bg-base-100">bulk</span>
              )}
              <span className="px-1.5 py-0.5 rounded bg-base-100">
                {caps.storageEnabled ? "flash" : "ram-only"}
              </span>
              {caps.bleEnabled && (
                <span className="px-1.5 py-0.5 rounded bg-base-100">ble</span>
              )}
              {caps.isSplit && (
                <span className="px-1.5 py-0.5 rounded bg-base-100">split</span>
              )}
              {(caps.maxCombos ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-base-100">
                  {caps.maxCombos} combos
                </span>
              )}
              {(caps.maxMacros ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-base-100">
                  {caps.maxMacros} macros
                </span>
              )}
              {(caps.maxMorses ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-base-100">
                  {caps.maxMorses} morse
                </span>
              )}
              {(caps.maxForks ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-base-100">
                  {caps.maxForks} forks
                </span>
              )}
            </div>
            <div className="text-[10px] opacity-60 pt-0.5">
              Layer count is compile-time fixed in RMK; key writes apply live.
            </div>
          </div>
        )}

        <div className="mt-auto pt-2 border-t border-base-300 text-2xs space-y-1 opacity-75">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-1 rounded-[1px] bg-emerald-400" />
            Custom firmware behavior
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-1 rounded-[1px] bg-amber-400" />
            Safety key (Unlock / Boot)
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-1 rounded-[1px] bg-sky-400" />
            Differs from snapshot
          </div>
        </div>
      </div>

      {/* Main Visual Keymap */}
      {layouts && keymap && Object.keys(behaviors).length > 0 ? (
        <div className="vmk-stage-mat p-4 col-start-2 row-start-2 grid items-center justify-center relative min-w-0 min-h-0 overflow-hidden">
          <KeymapComp
            keymap={keymap}
            layout={layouts[selectedPhysicalLayoutIndex]}
            behaviors={behaviors}
            customBehaviors={customBehaviors}
            diffPositions={currentLayerDiffPositions}
            scale={keymapScale}
            selectedLayerIndex={selectedLayerIndex}
            selectedKeyPosition={selectedKeyPosition}
            onKeyPositionClicked={setSelectedKeyPosition}
            toucanHardware={{
              firmwareModel,
              onSelectModule: onSelectHardwareModule,
            }}
          />
          <select
            className="absolute top-3 right-3 h-7 rounded-lg px-2 text-xs bg-surface border border-border text-foreground"
            value={keymapScale}
            onChange={(e) => {
              const value = deserializeLayoutZoom(e.target.value);
              setKeymapScale(value);
            }}
          >
            <option value="auto">Auto</option>
            <option value={0.5}>50%</option>
            <option value={0.75}>75%</option>
            <option value={1}>100%</option>
            <option value={1.25}>125%</option>
            <option value={1.5}>150%</option>
          </select>
        </div>
      ) : (
        <div className="col-start-2 row-start-2 flex flex-col items-center justify-center gap-2 text-sm opacity-75 px-4 text-center">
          {loadError ? (
            <span className="text-red-400">{loadError}</span>
          ) : (
            <span>Waiting for keyboard unlock / keymap data...</span>
          )}
        </div>
      )}

      {/* Bottom Key Binding Editor */}
      <div className="p-3 col-start-2 row-start-3 bg-base-200 border-t border-base-300 overflow-y-auto">
        {keymap && isRynk && selectedRynkAction !== undefined && caps ? (
          <RynkActionEditor
            action={selectedRynkAction}
            layers={keymap.layers.map(({ id, name }, li) => ({
              id,
              name: name || `Layer ${li}`,
            }))}
            capabilities={caps}
            deviceLocked={lockStatus.locked}
            guardEnabled={guardEnabled}
            keyPosition={selectedKeyPosition}
            matrixPos={selectedMatrixPos}
            snapshotBaseline={selectedSnapshotBaseline}
            onRestoreFromSnapshot={doUpdateBinding}
            onRequestUnlock={requestUnlock}
            onActionChanged={doUpdateRynkAction}
          />
        ) : keymap && selectedBinding ? (
          <BehaviorBindingPicker
            binding={selectedBinding}
            behaviors={Object.values(behaviors)}
            customBehaviors={customBehaviors}
            guardEnabled={guardEnabled}
            keyPosition={selectedKeyPosition}
            snapshotBaseline={selectedSnapshotBaseline}
            onRestoreFromSnapshot={doUpdateBinding}
            layers={keymap.layers.map(({ id, name }, li) => ({
              id,
              name: name || li.toLocaleString(),
            }))}
            onBindingChanged={doUpdateBinding}
          />
        ) : (
          <div className="text-xs opacity-65">
            Select a key above to edit its binding. Custom firmware behaviors and
            safety keys are protected by the Custom Overwrite Guard.
          </div>
        )}
      </div>

      <PromptDialog
        open={saveSnapshotOpen}
        title="Save Live Keymap Snapshot"
        description="Optional note for this live keymap snapshot:"
        defaultValue="before-edit"
        placeholder="before-edit"
        confirmLabel="Save Snapshot"
        onSubmit={(note) => {
          void confirmSaveSnapshot(note);
        }}
        onCancel={() => setSaveSnapshotOpen(false)}
      />

      <ConfirmDialog
        open={confirmRestoreCount !== null}
        title="Restore Layer From Snapshot"
        description={
          keymap && confirmRestoreCount !== null
            ? `Restore ${confirmRestoreCount} differing key(s) on layer "${keymap.layers[selectedLayerIndex]?.name ?? selectedLayerIndex}" from snapshot?`
            : undefined
        }
        tone="warning"
        confirmLabel="Restore Layer"
        onConfirm={confirmRestoreLayerFromSnapshot}
        onCancel={() => setConfirmRestoreCount(null)}
      />
    </div>
  );
}
