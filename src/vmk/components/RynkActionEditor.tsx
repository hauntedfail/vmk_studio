import { useEffect, useMemo, useState } from "react";
import type { BehaviorBinding } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import {
  Code2,
  Lock,
  RotateCcw,
  ShieldAlert,
  Unlock,
} from "lucide-react";
import {
  getRynkKeycodeCatalog,
  type ConsumerKey,
  type HidKeyCode,
  type KeyAction,
  type KeyboardAction,
  type LightAction,
  type SpecialKey,
  type SystemControlKey,
} from "../rynk/loader";
import {
  HID_KEYCODE_TO_BYTE,
  RYNK_FALLBACK_CONSUMER_KEYS,
  RYNK_FALLBACK_SYSTEM_CONTROL_KEYS,
  RYNK_KEYBOARD_ACTIONS,
  RYNK_LIGHT_ACTIONS,
  RYNK_SPECIAL_KEYS,
  formatRynkKeyActionSummary,
  isProtectedRynkKeyAction,
  maskToModifiers,
  modifiersToMask,
  rynkKeyActionToBehaviorBinding,
} from "../rynk/adapter";
import type { FirmwareBackendCapabilities } from "../backends/types";

export interface RynkActionEditorProps {
  action: KeyAction;
  layers: Array<{ id: number; name: string }>;
  capabilities: FirmwareBackendCapabilities;
  deviceLocked: boolean;
  guardEnabled?: boolean;
  keyPosition?: number;
  matrixPos?: { row: number; col: number };
  snapshotBaseline?: BehaviorBinding;
  onRestoreFromSnapshot?: (binding: BehaviorBinding) => void;
  onRequestUnlock?: () => void;
  onActionChanged: (action: KeyAction) => void;
}

type EditorKind =
  | "hid"
  | "consumer"
  | "system"
  | "layer"
  | "tap_hold"
  | "tap"
  | "macro"
  | "morse"
  | "kbctrl"
  | "special"
  | "user"
  | "light"
  | "transparent"
  | "none";

type LayerMode =
  | "LayerOn"
  | "LayerToggle"
  | "LayerToggleOnly"
  | "LayerOff"
  | "DefaultLayer"
  | "PersistentDefaultLayer"
  | "OneShotLayer"
  | "TriLayerLower"
  | "TriLayerUpper";

const MOD_BITS: Array<{ bit: number; label: string }> = [
  { bit: 0x01, label: "L Ctrl" },
  { bit: 0x02, label: "L Shift" },
  { bit: 0x04, label: "L Alt" },
  { bit: 0x08, label: "L GUI" },
  { bit: 0x10, label: "R Ctrl" },
  { bit: 0x20, label: "R Shift" },
  { bit: 0x40, label: "R Alt" },
  { bit: 0x80, label: "R GUI" },
];

function classifyKind(action: KeyAction): EditorKind {
  if (action === "No") return "none";
  if (action === "Transparent") return "transparent";
  if ("Morse" in action) return "morse";
  if ("Tap" in action) return "tap";
  if ("TapHold" in action) return "tap_hold";
  const s = action.Single;
  if (s === "No") return "none";
  if (s === "TriLayerLower" || s === "TriLayerUpper") return "layer";
  if ("Key" in s) {
    if ("Hid" in s.Key) return "hid";
    if ("Consumer" in s.Key) return "consumer";
    return "system";
  }
  if ("KeyWithModifier" in s || "Modifier" in s || "OneShotKey" in s || "OneShotModifier" in s) {
    return "hid";
  }
  if (
    "LayerOn" in s ||
    "LayerOff" in s ||
    "LayerToggle" in s ||
    "LayerToggleOnly" in s ||
    "DefaultLayer" in s ||
    "PersistentDefaultLayer" in s ||
    "OneShotLayer" in s ||
    "LayerOnWithModifier" in s
  ) {
    return "layer";
  }
  if ("TriggerMacro" in s) return "macro";
  if ("KeyboardControl" in s) return "kbctrl";
  if ("Special" in s) return "special";
  if ("User" in s) return "user";
  if ("Light" in s) return "light";
  return "none";
}

function getHidState(action: KeyAction): { key: HidKeyCode; modMask: number } {
  if (typeof action === "object" && "Single" in action) {
    const s = action.Single;
    if (typeof s === "object") {
      if ("Key" in s && "Hid" in s.Key) return { key: s.Key.Hid, modMask: 0 };
      if ("KeyWithModifier" in s) {
        return {
          key: s.KeyWithModifier[0],
          modMask: modifiersToMask(s.KeyWithModifier[1]),
        };
      }
      if ("OneShotKey" in s) return { key: s.OneShotKey, modMask: 0 };
    }
  }
  if (typeof action === "object" && "Tap" in action) {
    const t = action.Tap;
    if (typeof t === "object" && "Key" in t && "Hid" in t.Key) {
      return { key: t.Key.Hid, modMask: 0 };
    }
  }
  return { key: "A", modMask: 0 };
}

function getLayerState(action: KeyAction): { mode: LayerMode; layer: number } {
  if (typeof action === "object" && "Single" in action) {
    const s = action.Single;
    if (s === "TriLayerLower") return { mode: "TriLayerLower", layer: 0 };
    if (s === "TriLayerUpper") return { mode: "TriLayerUpper", layer: 0 };
    if (typeof s === "object") {
      if ("LayerOn" in s) return { mode: "LayerOn", layer: s.LayerOn };
      if ("LayerToggle" in s) return { mode: "LayerToggle", layer: s.LayerToggle };
      if ("LayerToggleOnly" in s) return { mode: "LayerToggleOnly", layer: s.LayerToggleOnly };
      if ("LayerOff" in s) return { mode: "LayerOff", layer: s.LayerOff };
      if ("DefaultLayer" in s) return { mode: "DefaultLayer", layer: s.DefaultLayer };
      if ("PersistentDefaultLayer" in s) {
        return { mode: "PersistentDefaultLayer", layer: s.PersistentDefaultLayer };
      }
      if ("OneShotLayer" in s) return { mode: "OneShotLayer", layer: s.OneShotLayer };
      if ("LayerOnWithModifier" in s) {
        return { mode: "LayerOn", layer: s.LayerOnWithModifier[0] };
      }
    }
  }
  return { mode: "LayerOn", layer: 0 };
}

function getTapHoldState(action: KeyAction): {
  tapKey: HidKeyCode;
  holdType: "modifier" | "layer";
  holdModMask: number;
  holdLayer: number;
  profile: number;
} {
  if (typeof action === "object" && "TapHold" in action) {
    const [tap, hold, profile] = action.TapHold;
    let tapKey: HidKeyCode = "Space";
    if (typeof tap === "object" && "Key" in tap && "Hid" in tap.Key) {
      tapKey = tap.Key.Hid;
    } else if (typeof tap === "object" && "KeyWithModifier" in tap) {
      tapKey = tap.KeyWithModifier[0];
    }
    if (typeof hold === "object" && "LayerOn" in hold) {
      return {
        tapKey,
        holdType: "layer",
        holdModMask: 0x01,
        holdLayer: hold.LayerOn,
        profile,
      };
    }
    if (typeof hold === "object" && "Modifier" in hold) {
      return {
        tapKey,
        holdType: "modifier",
        holdModMask: modifiersToMask(hold.Modifier) || 0x01,
        holdLayer: 1,
        profile,
      };
    }
    return { tapKey, holdType: "modifier", holdModMask: 0x01, holdLayer: 1, profile };
  }
  return {
    tapKey: "Space",
    holdType: "modifier",
    holdModMask: 0x02,
    holdLayer: 1,
    profile: 255,
  };
}

export const RynkActionEditor = ({
  action,
  layers,
  capabilities,
  deviceLocked,
  guardEnabled = true,
  keyPosition,
  matrixPos,
  snapshotBaseline,
  onRestoreFromSnapshot,
  onRequestUnlock,
  onActionChanged,
}: RynkActionEditorProps) => {
  const [unlockedForEdit, setUnlockedForEdit] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const [rawText, setRawText] = useState(() => JSON.stringify(action, null, 2));
  const [rawError, setRawError] = useState<string | null>(null);
  const [hidSearch, setHidSearch] = useState("");

  const catalog = useMemo(() => {
    try {
      return getRynkKeycodeCatalog();
    } catch {
      return {
        hidKeycodes: Object.keys(HID_KEYCODE_TO_BYTE) as HidKeyCode[],
        consumerKeys: RYNK_FALLBACK_CONSUMER_KEYS,
        systemControlKeys: RYNK_FALLBACK_SYSTEM_CONTROL_KEYS,
      };
    }
  }, []);

  const protection = useMemo(() => isProtectedRynkKeyAction(action), [action]);
  const isGuarded = guardEnabled && protection.protected && !unlockedForEdit;

  const currentKind = useMemo(() => classifyKind(action), [action]);
  const [selectedKind, setSelectedKind] = useState<EditorKind>(currentKind);

  useEffect(() => {
    setSelectedKind(classifyKind(action));
    setUnlockedForEdit(false);
    setRawText(JSON.stringify(action, null, 2));
    setRawError(null);
  }, [action, keyPosition]);

  const currentProjected = useMemo(
    () => rynkKeyActionToBehaviorBinding(action),
    [action]
  );

  const diffFromSnapshot =
    snapshotBaseline !== undefined &&
    (snapshotBaseline.behaviorId !== currentProjected.behaviorId ||
      snapshotBaseline.param1 !== currentProjected.param1 ||
      snapshotBaseline.param2 !== currentProjected.param2);

  const filteredHidKeys = useMemo(() => {
    const q = hidSearch.trim().toLowerCase();
    if (!q) return catalog.hidKeycodes;
    return catalog.hidKeycodes.filter((k) => k.toLowerCase().includes(q));
  }, [catalog.hidKeycodes, hidSearch]);

  const hidState = useMemo(() => getHidState(action), [action]);
  const layerState = useMemo(() => getLayerState(action), [action]);
  const tapHoldState = useMemo(() => getTapHoldState(action), [action]);

  const emitHid = (key: HidKeyCode, modMask: number) => {
    if (modMask !== 0) {
      onActionChanged({
        Single: { KeyWithModifier: [key, maskToModifiers(modMask)] },
      });
    } else {
      onActionChanged({ Single: { Key: { Hid: key } } });
    }
  };

  const emitLayer = (mode: LayerMode, layer: number) => {
    const clamped = Math.max(0, Math.min(255, layer));
    switch (mode) {
      case "TriLayerLower":
        onActionChanged({ Single: "TriLayerLower" });
        return;
      case "TriLayerUpper":
        onActionChanged({ Single: "TriLayerUpper" });
        return;
      case "LayerOn":
        onActionChanged({ Single: { LayerOn: clamped } });
        return;
      case "LayerToggle":
        onActionChanged({ Single: { LayerToggle: clamped } });
        return;
      case "LayerToggleOnly":
        onActionChanged({ Single: { LayerToggleOnly: clamped } });
        return;
      case "LayerOff":
        onActionChanged({ Single: { LayerOff: clamped } });
        return;
      case "DefaultLayer":
        onActionChanged({ Single: { DefaultLayer: clamped } });
        return;
      case "PersistentDefaultLayer":
        onActionChanged({ Single: { PersistentDefaultLayer: clamped } });
        return;
      case "OneShotLayer":
        onActionChanged({ Single: { OneShotLayer: clamped } });
        return;
    }
  };

  const emitTapHold = (next: {
    tapKey: HidKeyCode;
    holdType: "modifier" | "layer";
    holdModMask: number;
    holdLayer: number;
    profile: number;
  }) => {
    const hold =
      next.holdType === "layer"
        ? { LayerOn: next.holdLayer }
        : { Modifier: maskToModifiers(next.holdModMask) };
    onActionChanged({
      TapHold: [{ Key: { Hid: next.tapKey } }, hold, next.profile],
    });
  };

  const handleKindChange = (nextKind: EditorKind) => {
    if (nextKind === "macro" && (capabilities.maxMacros ?? 0) === 0) {
      return;
    }
    if (nextKind === "morse" && (capabilities.maxMorses ?? 0) === 0) {
      return;
    }
    setSelectedKind(nextKind);
    switch (nextKind) {
      case "none":
        onActionChanged("No");
        break;
      case "transparent":
        onActionChanged("Transparent");
        break;
      case "hid":
        emitHid(hidState.key === "No" ? "A" : hidState.key, hidState.modMask);
        break;
      case "consumer":
        onActionChanged({ Single: { Key: { Consumer: "PlayPause" } } });
        break;
      case "system":
        onActionChanged({ Single: { Key: { SystemControl: "Sleep" } } });
        break;
      case "layer":
        emitLayer(layerState.mode, layerState.layer);
        break;
      case "tap_hold":
        emitTapHold(tapHoldState);
        break;
      case "tap":
        onActionChanged({ Tap: { Key: { Hid: hidState.key === "No" ? "A" : hidState.key } } });
        break;
      case "macro":
        if ((capabilities.maxMacros ?? 0) === 0) return;
        onActionChanged({ Single: { TriggerMacro: 0 } });
        break;
      case "morse":
        if ((capabilities.maxMorses ?? 0) === 0) return;
        onActionChanged({ Morse: 0 });
        break;
      case "kbctrl":
        onActionChanged({ Single: { KeyboardControl: "CapsWordToggle" } });
        break;
      case "special":
        onActionChanged({ Single: { Special: "GraveEscape" } });
        break;
      case "user":
        onActionChanged({ Single: { User: 0 } });
        break;
      case "light":
        onActionChanged({ Single: { Light: "RgbTog" } });
        break;
    }
  };

  const applyRawJson = () => {
    try {
      const parsed = JSON.parse(rawText) as KeyAction;
      if (
        parsed !== "No" &&
        parsed !== "Transparent" &&
        (typeof parsed !== "object" || parsed === null)
      ) {
        setRawError("KeyAction must be \"No\", \"Transparent\", or a valid variant object.");
        return;
      }
      setRawError(null);
      onActionChanged(parsed);
    } catch (err) {
      setRawError(err instanceof Error ? err.message : "Invalid JSON");
    }
  };

  const currentConsumer: ConsumerKey =
    typeof action === "object" &&
    "Single" in action &&
    typeof action.Single === "object" &&
    "Key" in action.Single &&
    "Consumer" in action.Single.Key
      ? action.Single.Key.Consumer
      : "PlayPause";

  const currentSys: SystemControlKey =
    typeof action === "object" &&
    "Single" in action &&
    typeof action.Single === "object" &&
    "Key" in action.Single &&
    "SystemControl" in action.Single.Key
      ? action.Single.Key.SystemControl
      : "Sleep";

  const currentKbCtrl: KeyboardAction =
    typeof action === "object" &&
    "Single" in action &&
    typeof action.Single === "object" &&
    "KeyboardControl" in action.Single
      ? action.Single.KeyboardControl
      : "CapsWordToggle";

  const currentSpecial: SpecialKey =
    typeof action === "object" &&
    "Single" in action &&
    typeof action.Single === "object" &&
    "Special" in action.Single
      ? action.Single.Special
      : "GraveEscape";

  const currentLight: LightAction =
    typeof action === "object" &&
    "Single" in action &&
    typeof action.Single === "object" &&
    "Light" in action.Single
      ? action.Single.Light
      : "RgbTog";

  const currentMacroIndex =
    typeof action === "object" &&
    "Single" in action &&
    typeof action.Single === "object" &&
    "TriggerMacro" in action.Single
      ? action.Single.TriggerMacro
      : 0;

  const currentMorseIndex =
    typeof action === "object" && "Morse" in action ? action.Morse : 0;

  const currentUserIndex =
    typeof action === "object" &&
    "Single" in action &&
    typeof action.Single === "object" &&
    "User" in action.Single
      ? action.Single.User
      : 0;

  return (
    <div className="flex flex-col gap-2.5">
      {deviceLocked && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded border bg-amber-950/35 border-amber-500/45 text-amber-200 text-xs">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              Rynk session is locked. Reading keymap is allowed; unlock to write changes if firmware gates writes.
            </span>
          </div>
          {onRequestUnlock && (
            <button
              type="button"
              onClick={onRequestUnlock}
              className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-100 font-medium"
            >
              Unlock Keyboard
            </button>
          )}
        </div>
      )}

      {protection.protected && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded border text-xs ${
            protection.kind === "safety"
              ? "bg-amber-950/40 border-amber-500/50 text-amber-200"
              : "bg-emerald-950/40 border-emerald-500/50 text-emerald-200"
          }`}
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{protection.reason}</span>
          </div>
          {guardEnabled && (
            <button
              type="button"
              onClick={() => setUnlockedForEdit((v) => !v)}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-base-100/20 hover:bg-base-100/30 font-medium"
            >
              {unlockedForEdit ? (
                <>
                  <Lock className="w-3.5 h-3.5" /> Re-lock Key
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5" /> Unlock to Edit
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium opacity-75">
            {keyPosition !== undefined ? `Key #${keyPosition}` : "Key"}
            {matrixPos ? ` (r${matrixPos.row}, c${matrixPos.col})` : ""}
          </span>

          <select
            aria-label="Rynk Action Type"
            value={selectedKind}
            disabled={isGuarded}
            onChange={(e) => handleKindChange(e.target.value as EditorKind)}
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            <option value="hid">Key Press (HID)</option>
            <option value="layer">Layer Action</option>
            <option value="tap_hold">Tap-Hold (Mod-Tap / Layer-Tap)</option>
            <option value="consumer">Consumer / Media Key</option>
            <option value="system">System Control</option>
            <option value="tap">Tap Action</option>
            <option value="kbctrl">Keyboard Control</option>
            <option value="special">Special Key</option>
            <option value="macro" disabled={(capabilities.maxMacros ?? 0) === 0}>
              Macro ({capabilities.maxMacros ?? 0} slots)
            </option>
            <option value="morse" disabled={(capabilities.maxMorses ?? 0) === 0}>
              Morse ({capabilities.maxMorses ?? 0} slots)
            </option>
            <option value="user">User Key</option>
            <option value="light">Light Control</option>
            <option value="transparent">Transparent</option>
            <option value="none">None</option>
          </select>

          <span className="text-xs font-mono opacity-70">
            {formatRynkKeyActionSummary(action)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {diffFromSnapshot && onRestoreFromSnapshot && snapshotBaseline && (
            <button
              type="button"
              onClick={() => onRestoreFromSnapshot(snapshotBaseline)}
              className="flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-sky-600/20 hover:bg-sky-600/35 border border-sky-400/40 text-sky-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Key from Snapshot
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRawJson((v) => !v)}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs border transition-colors ${
              showRawJson
                ? "bg-primary/20 border-primary text-primary"
                : "bg-base-300 border-transparent hover:border-base-content/20"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Raw JSON
          </button>
        </div>
      </div>

      {/* Editor body */}
      {showRawJson ? (
        <div className="flex flex-col gap-2 p-2.5 rounded bg-base-300/70 border border-base-content/10 text-xs">
          <textarea
            aria-label="Raw Rynk KeyAction JSON"
            rows={4}
            disabled={isGuarded}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            className="w-full p-2 font-mono text-xs rounded bg-base-100 border border-base-300 disabled:opacity-50"
          />
          {rawError && <span className="text-red-400">{rawError}</span>}
          <div className="flex items-center justify-between">
            <span className="opacity-65">
              Canonical `rmk-types` KeyAction JSON (sent directly over Rynk SetKeyAction).
            </span>
            <button
              type="button"
              disabled={isGuarded}
              onClick={applyRawJson}
              className="h-7 px-3 rounded bg-primary text-primary-content font-medium disabled:opacity-40"
            >
              Apply KeyAction JSON
            </button>
          </div>
        </div>
      ) : selectedKind === "hid" ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            placeholder="Filter HID key..."
            value={hidSearch}
            disabled={isGuarded}
            onChange={(e) => setHidSearch(e.target.value)}
            className="h-8 w-36 px-2 rounded bg-base-100 border border-base-300 disabled:opacity-50"
          />
          <select
            aria-label="HID Keycode"
            value={hidState.key}
            disabled={isGuarded}
            onChange={(e) => emitHid(e.target.value as HidKeyCode, hidState.modMask)}
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50 min-w-[160px]"
          >
            {!filteredHidKeys.includes(hidState.key) && (
              <option value={hidState.key}>{hidState.key}</option>
            )}
            {filteredHidKeys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-1">
            {MOD_BITS.map(({ bit, label }) => {
              const active = (hidState.modMask & bit) !== 0;
              return (
                <button
                  key={bit}
                  type="button"
                  disabled={isGuarded}
                  onClick={() => emitHid(hidState.key, hidState.modMask ^ bit)}
                  className={`px-2 py-1 rounded border text-xs transition-colors disabled:opacity-40 ${
                    active
                      ? "bg-primary text-primary-content border-primary"
                      : "bg-base-300 border-base-content/10 hover:bg-base-100"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      ) : selectedKind === "consumer" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">Consumer Key:</label>
          <select
            aria-label="Consumer Key"
            value={currentConsumer}
            disabled={isGuarded}
            onChange={(e) =>
              onActionChanged({
                Single: { Key: { Consumer: e.target.value as ConsumerKey } },
              })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            {catalog.consumerKeys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      ) : selectedKind === "system" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">System Control:</label>
          <select
            aria-label="System Control Key"
            value={currentSys}
            disabled={isGuarded}
            onChange={(e) =>
              onActionChanged({
                Single: {
                  Key: { SystemControl: e.target.value as SystemControlKey },
                },
              })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            {catalog.systemControlKeys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      ) : selectedKind === "layer" ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Layer Mode"
            value={layerState.mode}
            disabled={isGuarded}
            onChange={(e) => emitLayer(e.target.value as LayerMode, layerState.layer)}
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            <option value="LayerOn">Momentary (LayerOn)</option>
            <option value="LayerToggle">Toggle (LayerToggle)</option>
            <option value="LayerToggleOnly">To Layer Only (LayerToggleOnly)</option>
            <option value="LayerOff">Layer Off</option>
            <option value="OneShotLayer">One-Shot Layer</option>
            <option value="DefaultLayer">Default Layer</option>
            <option value="PersistentDefaultLayer">Persistent Default Layer</option>
            <option value="TriLayerLower">Tri-Layer Lower</option>
            <option value="TriLayerUpper">Tri-Layer Upper</option>
          </select>

          {layerState.mode !== "TriLayerLower" && layerState.mode !== "TriLayerUpper" && (
            <select
              aria-label="Target Layer"
              value={layerState.layer}
              disabled={isGuarded}
              onChange={(e) => emitLayer(layerState.mode, Number(e.target.value))}
              className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
            >
              {layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id}: {l.name}
                </option>
              ))}
            </select>
          )}
        </div>
      ) : selectedKind === "tap_hold" ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="opacity-75">Tap:</label>
          <select
            aria-label="Tap Key"
            value={tapHoldState.tapKey}
            disabled={isGuarded}
            onChange={(e) =>
              emitTapHold({ ...tapHoldState, tapKey: e.target.value as HidKeyCode })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            {catalog.hidKeycodes.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>

          <label className="opacity-75">Hold:</label>
          <select
            aria-label="Hold Type"
            value={tapHoldState.holdType}
            disabled={isGuarded}
            onChange={(e) =>
              emitTapHold({
                ...tapHoldState,
                holdType: e.target.value as "modifier" | "layer",
              })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            <option value="modifier">Modifier</option>
            <option value="layer">Layer</option>
          </select>

          {tapHoldState.holdType === "layer" ? (
            <select
              aria-label="Hold Layer"
              value={tapHoldState.holdLayer}
              disabled={isGuarded}
              onChange={(e) =>
                emitTapHold({ ...tapHoldState, holdLayer: Number(e.target.value) })
              }
              className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
            >
              {layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id}: {l.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {MOD_BITS.slice(0, 4).map(({ bit, label }) => {
                const active = (tapHoldState.holdModMask & bit) !== 0;
                return (
                  <button
                    key={bit}
                    type="button"
                    disabled={isGuarded}
                    onClick={() => {
                      const nextMask = tapHoldState.holdModMask ^ bit;
                      emitTapHold({
                        ...tapHoldState,
                        holdModMask: nextMask || bit,
                      });
                    }}
                    className={`px-2 py-1 rounded border text-xs disabled:opacity-40 ${
                      active
                        ? "bg-primary text-primary-content border-primary"
                        : "bg-base-300 border-base-content/10 hover:bg-base-100"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <label className="opacity-75">Profile:</label>
          <input
            type="number"
            min={0}
            max={255}
            disabled={isGuarded}
            value={tapHoldState.profile}
            onChange={(e) =>
              emitTapHold({
                ...tapHoldState,
                profile: Math.max(0, Math.min(255, Number(e.target.value) || 0)),
              })
            }
            className="h-8 w-20 px-2 font-mono text-xs rounded bg-base-100 border border-base-300 disabled:opacity-50"
            title="255 uses the firmware default MorseProfile"
          />
        </div>
      ) : selectedKind === "tap" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">Tap Key:</label>
          <select
            aria-label="Tap Keycode"
            value={hidState.key}
            disabled={isGuarded}
            onChange={(e) =>
              onActionChanged({
                Tap: { Key: { Hid: e.target.value as HidKeyCode } },
              })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            {catalog.hidKeycodes.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      ) : selectedKind === "macro" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">Macro Slot:</label>
          <input
            type="number"
            min={0}
            max={Math.max(0, (capabilities.maxMacros ?? 1) - 1)}
            disabled={isGuarded || (capabilities.maxMacros ?? 0) === 0}
            value={currentMacroIndex}
            onChange={(e) =>
              onActionChanged({
                Single: {
                  TriggerMacro: Math.max(0, Math.min(255, Number(e.target.value) || 0)),
                },
              })
            }
            className="h-8 w-24 px-2 font-mono rounded bg-base-100 border border-base-300 disabled:opacity-50"
          />
          {(capabilities.maxMacros ?? 0) === 0 && (
            <span className="opacity-65">Firmware reports 0 macro slots.</span>
          )}
        </div>
      ) : selectedKind === "morse" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">Morse Slot:</label>
          <input
            type="number"
            min={0}
            max={Math.max(0, (capabilities.maxMorses ?? 1) - 1)}
            disabled={isGuarded || (capabilities.maxMorses ?? 0) === 0}
            value={currentMorseIndex}
            onChange={(e) =>
              onActionChanged({
                Morse: Math.max(0, Math.min(255, Number(e.target.value) || 0)),
              })
            }
            className="h-8 w-24 px-2 font-mono rounded bg-base-100 border border-base-300 disabled:opacity-50"
          />
          {(capabilities.maxMorses ?? 0) === 0 && (
            <span className="opacity-65">Firmware reports 0 morse slots.</span>
          )}
        </div>
      ) : selectedKind === "kbctrl" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">Keyboard Control:</label>
          <select
            aria-label="Keyboard Control Action"
            value={currentKbCtrl}
            disabled={isGuarded}
            onChange={(e) =>
              onActionChanged({
                Single: { KeyboardControl: e.target.value as KeyboardAction },
              })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            {RYNK_KEYBOARD_ACTIONS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      ) : selectedKind === "special" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">Special Key:</label>
          <select
            aria-label="Special Key"
            value={currentSpecial}
            disabled={isGuarded}
            onChange={(e) =>
              onActionChanged({
                Single: { Special: e.target.value as SpecialKey },
              })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            {RYNK_SPECIAL_KEYS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      ) : selectedKind === "user" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">User Action ID (0-255):</label>
          <input
            type="number"
            min={0}
            max={255}
            disabled={isGuarded}
            value={currentUserIndex}
            onChange={(e) =>
              onActionChanged({
                Single: {
                  User: Math.max(0, Math.min(255, Number(e.target.value) || 0)),
                },
              })
            }
            className="h-8 w-24 px-2 font-mono rounded bg-base-100 border border-base-300 disabled:opacity-50"
          />
          <span className="opacity-65">
            Used by Rust VMK for BLE profile selection, output toggle, and split reset.
          </span>
        </div>
      ) : selectedKind === "light" ? (
        <div className="flex items-center gap-2 text-xs">
          <label className="opacity-75">Light Action:</label>
          <select
            aria-label="Light Action"
            value={currentLight}
            disabled={isGuarded}
            onChange={(e) =>
              onActionChanged({
                Single: { Light: e.target.value as LightAction },
              })
            }
            className="h-8 px-2 text-sm rounded bg-base-100 border border-base-300 disabled:opacity-50"
          >
            {RYNK_LIGHT_ACTIONS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="text-xs opacity-65">
          {selectedKind === "transparent"
            ? "Transparent key falls through to the next active lower layer."
            : "No action assigned to this key."}
        </div>
      )}
    </div>
  );
};
