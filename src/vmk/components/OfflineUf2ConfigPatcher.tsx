import { useCallback, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileUp,
  HardDrive,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { toast } from "@/components/ui/toast";
import {
  VMK_UF2_ENDPOINTS,
  VMK_UF2_GESTURE_OS_MODES,
  VMK_UF2_HOLD_TAP_FLAVORS,
  VMK_UF2_RANGES,
  VmkUf2ConfigError,
  diffVmkUf2Settings,
  formatHex32,
  parseVmkUf2Image,
  patchVmkUf2Image,
  suggestPatchedFilename,
  type ParsedVmkUf2Image,
  type PatchedVmkUf2Result,
  type VmkUf2ConfigSettings,
  type VmkUf2GestureOsMode,
  type VmkUf2HoldTapFlavor,
} from "../uf2ConfigCodec";

interface OfflineUf2ConfigPatcherProps {
  /** True when Studio runs in pure browser mode without a local repository. */
  standalone?: boolean;
}

const INPUT_CLS =
  "h-8 px-2.5 rounded-lg bg-recess border border-border text-xs font-mono text-foreground focus:outline-none focus:border-[#FC4C01]";

const FLAVOR_LABELS: Record<VmkUf2HoldTapFlavor, string> = {
  "hold-preferred": "Hold Preferred",
  balanced: "Balanced",
  "tap-preferred": "Tap Preferred",
  "tap-unless-interrupted": "Tap Unless Interrupted",
};

const GESTURE_OS_LABELS: Record<VmkUf2GestureOsMode, string> = {
  "follow-cg": "Follow CG Swap (Default)",
  "force-mac": "Always macOS Shortcuts",
  "force-win": "Always Windows / Linux Shortcuts",
};

const SETTING_LABELS: Record<keyof VmkUf2ConfigSettings, string> = {
  cgToggleEnabled: "CG Swap Enabled",
  cgSaveDelayMs: "CG Save Delay",
  cgDefaultEndpointsMask: "CG Default Endpoints",
  zoomMarkerEnabled: "Pinch Zoom F20 Marker",
  gestureOsMode: "Gesture OS Mode",
  doubleTapEnabled: "2-Finger Double-Tap",
  doubleTapRequireCg: "Double-Tap Require CG Swap",
  doubleTapWindowMs: "Double-Tap Window",
  disconnectGuardEnabled: "Split Disconnect Guard",
  mtFlavor: "&mt Flavor",
  mtTappingTermMs: "&mt Tapping Term",
  mtQuickTapMs: "&mt Quick-Tap",
  mtRequirePriorIdleMs: "&mt Prior Idle",
  mtRetroTap: "&mt Retro-Tap",
  ltFlavor: "&lt Flavor",
  ltTappingTermMs: "&lt Tapping Term",
  ltQuickTapMs: "&lt Quick-Tap",
  ltRequirePriorIdleMs: "&lt Prior Idle",
  ltRetroTap: "&lt Retro-Tap",
  watchdogEnabled: "Hardware Watchdog",
  watchdogTimeoutMs: "Watchdog Timeout",
  relayDropZeroRel: "Relay Drop Zero-Delta",
};

function NumberControl({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  unit = "ms",
  allowNegativeOne = false,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  allowNegativeOne?: boolean;
  onChange: (value: number) => void;
}) {
  const clamp = (raw: number) => {
    const rounded = Math.round(raw);
    if (allowNegativeOne && rounded < 0) return -1;
    return Math.min(max, Math.max(min, rounded));
  };

  return (
    <div className="space-y-2 py-2.5 border-b border-border last:border-b-0">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-medium text-foreground">{label}</div>
          {hint && (
            <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {allowNegativeOne && (
            <button
              type="button"
              onClick={() => onChange(value === -1 ? 150 : -1)}
              className={`h-8 px-2 rounded-lg border text-[11px] font-mono transition-colors ${
                value === -1
                  ? "bg-muted border-border text-foreground"
                  : "bg-recess border-border text-muted-foreground hover:text-foreground"
              }`}
              title="Toggle disabled (-1)"
            >
              {value === -1 ? "Off (-1)" : "Disable"}
            </button>
          )}
          <input
            type="number"
            value={value}
            min={min}
            max={max}
            step={step}
            onChange={(e) => {
              const parsed = parseInt(e.target.value, 10);
              if (!Number.isNaN(parsed)) {
                onChange(clamp(parsed));
              }
            }}
            className={`${INPUT_CLS} w-20 text-right tabular-nums`}
          />
          {unit && (
            <span className="text-[11px] font-mono text-muted-foreground w-7">
              {unit}
            </span>
          )}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(clamp(parseInt(e.target.value, 10)))}
        className="w-full h-1 cursor-pointer"
      />
    </div>
  );
}

function SwitchControl({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 border-b border-border last:border-b-0">
      <div className="min-w-0">
        <div className="text-xs font-medium text-foreground">{label}</div>
        {hint && (
          <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
          checked ? "bg-[#FC4C01]" : "bg-recess border border-border"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </button>
    </div>
  );
}

function triggerBrowserDownload(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const OfflineUf2ConfigPatcher = ({
  standalone = false,
}: OfflineUf2ConfigPatcherProps) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawUf2, setRawUf2] = useState<Uint8Array | null>(null);
  const [parsed, setParsed] = useState<ParsedVmkUf2Image | null>(null);
  const [draft, setDraft] = useState<VmkUf2ConfigSettings | null>(null);
  const [loadError, setLoadError] = useState<{
    code?: string;
    message: string;
  } | null>(null);
  const [lastPatch, setLastPatch] = useState<{
    filename: string;
    result: PatchedVmkUf2Result;
  } | null>(null);

  const loadFile = useCallback(async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const image = parseVmkUf2Image(bytes);
      setFileName(file.name);
      setRawUf2(bytes);
      setParsed(image);
      setDraft({ ...image.settings });
      setLoadError(null);
      setLastPatch(null);
      toast.success(`Loaded ${file.name}`, {
        description: `${image.metadata.halfRole === "left-central" ? "Left / Central" : "Right / Peripheral"} · ${image.metadata.boardTag} · ${image.metadata.firmwareVersion.label}`,
      });
    } catch (err) {
      setFileName(file.name);
      setRawUf2(null);
      setParsed(null);
      setDraft(null);
      setLastPatch(null);
      if (err instanceof VmkUf2ConfigError) {
        setLoadError({ code: err.code, message: err.message });
      } else {
        setLoadError({
          message: err instanceof Error ? err.message : String(err),
        });
      }
      toast.error("UF2 validation failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }, []);

  const changedFields = useMemo(() => {
    if (!parsed || !draft) return [];
    return diffVmkUf2Settings(parsed.settings, draft);
  }, [parsed, draft]);

  const isDirty = changedFields.length > 0;
  const isCentral = parsed?.metadata.halfRole === "left-central";

  const handlePatchAndDownload = () => {
    if (!rawUf2 || !parsed || !draft || !fileName) return;
    try {
      const result = patchVmkUf2Image(rawUf2, draft);
      const outName = suggestPatchedFilename(fileName);
      triggerBrowserDownload(result.patchedUf2, outName);
      setLastPatch({ filename: outName, result });
      toast.success(`Downloaded ${outName}`, {
        description: `Patched ${result.changedByteCount} byte(s) inside config block · CRC ${formatHex32(result.patchedCrc32)}`,
      });
    } catch (err) {
      toast.error("Failed to patch UF2", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleResetDraft = () => {
    if (!parsed) return;
    setDraft({ ...parsed.settings });
    setLastPatch(null);
    toast.info("Reset settings to loaded UF2 values");
  };

  const toggleEndpointBit = (bit: number) => {
    if (!draft) return;
    const mask = 1 << bit;
    const nextMask =
      (draft.cgDefaultEndpointsMask & mask) !== 0
        ? draft.cgDefaultEndpointsMask & ~mask
        : draft.cgDefaultEndpointsMask | mask;
    setDraft({ ...draft, cgDefaultEndpointsMask: nextMask });
  };

  const innerContent = (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Offline UF2 Firmware Config Patcher
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Inspect and patch ZMK-backed <code className="font-mono">vmk-toucan2</code>{" "}
              <code className="font-mono">.uf2</code> images directly in your browser — no local repository or toolchain required. Only the 96-byte CRC-32-protected flash config block is modified; every other byte is preserved bit-for-bit.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-recess border border-border text-[11px] font-mono text-muted-foreground">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FC4C01]" />
            Browser-Only · Zero Repo
          </span>
        </div>
      </div>

      {/* File Drop / Upload Card */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) {
            void loadFile(file);
          }
        }}
        className={`vmk-card rounded-2xl p-5 border-2 border-dashed transition-colors ${
          dragging ? "border-[#FC4C01] bg-[#FC4C01]/5" : "border-border"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".uf2,application/octet-stream"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void loadFile(file);
            }
            e.target.value = "";
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-recess border border-border flex items-center justify-center shrink-0">
              <FileUp className="w-5 h-5 text-[#FC4C01]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-medium text-foreground truncate">
                {fileName ? `Loaded: ${fileName}` : "Drop a Toucan 2 .uf2 firmware image here"}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Supports <code className="font-mono">toucan_left_zg_studio.uf2</code> (central) and{" "}
                <code className="font-mono">toucan_right.uf2</code> (peripheral) built with{" "}
                <code className="font-mono">CONFIG_VMK_UF2_CONFIG=y</code>.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#FC4C01] text-white text-xs font-medium hover:opacity-90 shrink-0"
          >
            <FileUp className="w-3.5 h-3.5" />
            {parsed ? "Load Another UF2" : "Choose .uf2 File"}
          </button>
        </div>
      </div>

      {/* Validation Error Banner */}
      {loadError && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-semibold text-red-300">
              UF2 Guard Check Failed
              {loadError.code ? (
                <span className="ml-2 px-1.5 py-0.5 rounded bg-red-500/20 font-mono text-[10px]">
                  {loadError.code}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-red-200/90 break-words">
              {loadError.message}
            </p>
          </div>
        </div>
      )}

      {/* Loaded Image Metadata & Guards */}
      {parsed && draft && (
        <>
          <div className="vmk-card rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <HardDrive className="w-4 h-4 text-[#FC4C01]" />
                <span>Verified Image Guards &amp; Config Block</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[#FC4C01]/15 text-[#FC4C01] border border-[#FC4C01]/30">
                  {isCentral ? "Left / Central" : "Right / Peripheral"}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-recess border border-border text-muted-foreground">
                  {parsed.metadata.patched ? "Previously Patched" : "Factory Defaults"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px] font-mono">
              <div className="p-2.5 rounded-xl bg-recess border border-border">
                <div className="text-muted-foreground">Board Guard</div>
                <div className="text-foreground mt-0.5">
                  {parsed.metadata.boardTag} ({formatHex32(parsed.metadata.boardId)})
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-recess border border-border">
                <div className="text-muted-foreground">Family / Version</div>
                <div className="text-foreground mt-0.5">
                  {formatHex32(parsed.metadata.familyId)} · {parsed.metadata.firmwareVersion.label}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-recess border border-border">
                <div className="text-muted-foreground">Format / Schema</div>
                <div className="text-foreground mt-0.5">
                  fmt v{parsed.metadata.formatVersion} · schema v{parsed.metadata.schemaVersion} ({parsed.metadata.blockSize} B)
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-recess border border-border">
                <div className="text-muted-foreground">Flash Addr / CRC-32</div>
                <div className="text-foreground mt-0.5 truncate">
                  {formatHex32(parsed.metadata.flashAddress)} · {formatHex32(parsed.metadata.computedCrc32)}
                </div>
              </div>
            </div>

            <div className="text-[11px] font-mono text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
              <span>
                UF2 size: {(parsed.metadata.uf2TotalBytes / 1024).toFixed(1)} KiB ({parsed.metadata.uf2BlockCount} blocks)
              </span>
              <span>
                Config spans UF2 block(s): {parsed.metadata.spannedUf2Blocks.join(", ")}
              </span>
            </div>
          </div>

          {isCentral ? (
            <>
              {/* Central: CG Swap & OS Gestures */}
              <div className="vmk-card rounded-2xl p-5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground pb-1">
                  <Sparkles className="w-4 h-4 text-[#FC4C01]" />
                  <span>Ctrl ↔ GUI Swap &amp; OS-Aware Gestures</span>
                </div>
                <SwitchControl
                  label="Enable Per-Endpoint Ctrl ↔ GUI Swap"
                  hint="Consumed by src/cg_toggle.c. Disabling forces Ctrl/GUI swap off on all endpoints."
                  checked={draft.cgToggleEnabled}
                  onChange={(v) => setDraft({ ...draft, cgToggleEnabled: v })}
                />
                <NumberControl
                  label="CG Toggle Flash Save Debounce"
                  hint="Delay before persisting per-endpoint swap bits to settings storage."
                  value={draft.cgSaveDelayMs}
                  min={VMK_UF2_RANGES.cgSaveDelayMs.min}
                  max={VMK_UF2_RANGES.cgSaveDelayMs.max}
                  step={250}
                  onChange={(v) => setDraft({ ...draft, cgSaveDelayMs: v })}
                />
                <div className="py-2.5 border-b border-border space-y-2">
                  <div>
                    <div className="text-xs font-medium text-foreground">
                      Default Per-Endpoint Ctrl ↔ GUI Swap (Fresh Flash / No Saved State)
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Initial swap state per endpoint before any runtime toggle is saved to Zephyr NVS settings.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {VMK_UF2_ENDPOINTS.map((ep) => {
                      const active =
                        (draft.cgDefaultEndpointsMask & (1 << ep.bit)) !== 0;
                      return (
                        <button
                          key={ep.bit}
                          type="button"
                          onClick={() => toggleEndpointBit(ep.bit)}
                          className={`h-7 px-2.5 rounded-lg border text-[11px] font-mono transition-colors ${
                            active
                              ? "bg-[#FC4C01]/15 border-[#FC4C01]/50 text-[#FC4C01]"
                              : "bg-recess border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {ep.label}: {active ? "Swap ON" : "Off"}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <SwitchControl
                  label="Pinch Zoom Companion Marker (F20)"
                  hint="Consumed by src/cg_zoom.c. Emit F20 marker before pinch zoom chords for the macOS smoother helper."
                  checked={draft.zoomMarkerEnabled}
                  onChange={(v) => setDraft({ ...draft, zoomMarkerEnabled: v })}
                />
                <div className="flex flex-wrap items-center justify-between gap-4 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground">
                      Navigation &amp; 3-Finger Swipe OS Mode
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Consumed by src/cg_nav.c and src/cg_swipe.c. Follow active endpoint CG swap or force macOS / Windows shortcuts.
                    </p>
                  </div>
                  <select
                    value={draft.gestureOsMode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        gestureOsMode: e.target.value as VmkUf2GestureOsMode,
                      })
                    }
                    className={INPUT_CLS}
                  >
                    {VMK_UF2_GESTURE_OS_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {GESTURE_OS_LABELS[mode]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Central: Hold-Tap (&mt and &lt) */}
              <div className="vmk-card rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Zap className="w-4 h-4 text-[#FC4C01]" />
                  <span>Hold-Tap &amp; Quick-Tap (src/behavior_hold_tap_qmk.c)</span>
                </div>

                {/* Mod-Tap (&mt) */}
                <div className="rounded-xl bg-recess/50 border border-border p-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
                    <span className="text-xs font-semibold font-mono text-foreground">
                      &amp;mt (Mod-Tap)
                    </span>
                    <select
                      value={draft.mtFlavor}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          mtFlavor: e.target.value as VmkUf2HoldTapFlavor,
                        })
                      }
                      className={INPUT_CLS}
                    >
                      {VMK_UF2_HOLD_TAP_FLAVORS.map((f) => (
                        <option key={f} value={f}>
                          {FLAVOR_LABELS[f]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <NumberControl
                    label="Tapping Term"
                    value={draft.mtTappingTermMs}
                    min={VMK_UF2_RANGES.htTappingTermMs.min}
                    max={VMK_UF2_RANGES.htTappingTermMs.max}
                    step={5}
                    onChange={(v) => setDraft({ ...draft, mtTappingTermMs: v })}
                  />
                  <NumberControl
                    label="Quick-Tap Window"
                    hint="-1 disables quick-tap repeat on &mt."
                    value={draft.mtQuickTapMs}
                    min={VMK_UF2_RANGES.htQuickTapMs.min}
                    max={VMK_UF2_RANGES.htQuickTapMs.max}
                    step={5}
                    allowNegativeOne
                    onChange={(v) => setDraft({ ...draft, mtQuickTapMs: v })}
                  />
                  <NumberControl
                    label="Require Prior Idle"
                    hint="-1 disables prior-idle tap bias."
                    value={draft.mtRequirePriorIdleMs}
                    min={VMK_UF2_RANGES.htPriorIdleMs.min}
                    max={VMK_UF2_RANGES.htPriorIdleMs.max}
                    step={5}
                    allowNegativeOne
                    onChange={(v) =>
                      setDraft({ ...draft, mtRequirePriorIdleMs: v })
                    }
                  />
                  <SwitchControl
                    label="Retro-Tap (&mt)"
                    hint="Emit tap key if held past tapping term with no other key pressed."
                    checked={draft.mtRetroTap}
                    onChange={(v) => setDraft({ ...draft, mtRetroTap: v })}
                  />
                </div>

                {/* Layer-Tap (&lt) */}
                <div className="rounded-xl bg-recess/50 border border-border p-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
                    <span className="text-xs font-semibold font-mono text-foreground">
                      &amp;lt (Layer-Tap)
                    </span>
                    <select
                      value={draft.ltFlavor}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          ltFlavor: e.target.value as VmkUf2HoldTapFlavor,
                        })
                      }
                      className={INPUT_CLS}
                    >
                      {VMK_UF2_HOLD_TAP_FLAVORS.map((f) => (
                        <option key={f} value={f}>
                          {FLAVOR_LABELS[f]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <NumberControl
                    label="Tapping Term"
                    value={draft.ltTappingTermMs}
                    min={VMK_UF2_RANGES.htTappingTermMs.min}
                    max={VMK_UF2_RANGES.htTappingTermMs.max}
                    step={5}
                    onChange={(v) => setDraft({ ...draft, ltTappingTermMs: v })}
                  />
                  <NumberControl
                    label="Quick-Tap Window"
                    hint="-1 disables quick-tap repeat on &lt."
                    value={draft.ltQuickTapMs}
                    min={VMK_UF2_RANGES.htQuickTapMs.min}
                    max={VMK_UF2_RANGES.htQuickTapMs.max}
                    step={5}
                    allowNegativeOne
                    onChange={(v) => setDraft({ ...draft, ltQuickTapMs: v })}
                  />
                  <NumberControl
                    label="Require Prior Idle"
                    hint="-1 disables prior-idle tap bias."
                    value={draft.ltRequirePriorIdleMs}
                    min={VMK_UF2_RANGES.htPriorIdleMs.min}
                    max={VMK_UF2_RANGES.htPriorIdleMs.max}
                    step={5}
                    allowNegativeOne
                    onChange={(v) =>
                      setDraft({ ...draft, ltRequirePriorIdleMs: v })
                    }
                  />
                  <SwitchControl
                    label="Retro-Tap (&lt)"
                    hint="Emit tap key if held past tapping term with no other key pressed."
                    checked={draft.ltRetroTap}
                    onChange={(v) => setDraft({ ...draft, ltRetroTap: v })}
                  />
                </div>
              </div>

              {/* Central: Double-Tap & Split Guard */}
              <div className="vmk-card rounded-2xl p-5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground pb-1">
                  <Cpu className="w-4 h-4 text-[#FC4C01]" />
                  <span>Trackpad Double-Tap &amp; Split Disconnect Guard</span>
                </div>
                <SwitchControl
                  label="Two-Finger Double-Tap Processor"
                  hint="Consumed by src/input_processor_double_tap.c. Turn off to pass right-clicks straight through with zero delay."
                  checked={draft.doubleTapEnabled}
                  onChange={(v) => setDraft({ ...draft, doubleTapEnabled: v })}
                />
                <SwitchControl
                  label="Require CG Swap for Double-Tap (macOS Only)"
                  hint="When enabled, double-tap Smart Zoom only intercepts when Ctrl/GUI swap is active."
                  checked={draft.doubleTapRequireCg}
                  onChange={(v) =>
                    setDraft({ ...draft, doubleTapRequireCg: v })
                  }
                />
                <NumberControl
                  label="Double-Tap Window"
                  value={draft.doubleTapWindowMs}
                  min={VMK_UF2_RANGES.doubleTapWindowMs.min}
                  max={VMK_UF2_RANGES.doubleTapWindowMs.max}
                  step={10}
                  onChange={(v) =>
                    setDraft({ ...draft, doubleTapWindowMs: v })
                  }
                />
                <SwitchControl
                  label="Peripheral Disconnect Input Guard"
                  hint="Consumed by src/split_input_guard.c. Releases stuck peripheral mouse buttons if the split BLE link drops."
                  checked={draft.disconnectGuardEnabled}
                  onChange={(v) =>
                    setDraft({ ...draft, disconnectGuardEnabled: v })
                  }
                />
              </div>
            </>
          ) : (
            /* Peripheral: Relay Filter */
            <div className="vmk-card rounded-2xl p-5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground pb-1">
                <Cpu className="w-4 h-4 text-[#FC4C01]" />
                <span>Right / Peripheral Trackpad Relay</span>
              </div>
              <SwitchControl
                label="Drop Zero-Delta Relative Events (Relay Filter)"
                hint="Consumed by src/split_input_relay.c. Filters no-op relative deltas before queuing over split BLE."
                checked={draft.relayDropZeroRel}
                onChange={(v) => setDraft({ ...draft, relayDropZeroRel: v })}
              />
              <p className="text-[11px] text-muted-foreground pt-1">
                Central-side options (Ctrl ↔ GUI swap, hold-tap timing, trackpad double-tap, and split disconnect guard) are stored in the Left / Central UF2 image.
              </p>
            </div>
          )}

          {/* Both Halves: Hardware Watchdog */}
          <div className="vmk-card rounded-2xl p-5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground pb-1">
              <ShieldCheck className="w-4 h-4 text-[#FC4C01]" />
              <span>nRF52840 Hardware Watchdog (src/vmk_watchdog.c)</span>
            </div>
            <SwitchControl
              label="Enable Hardware Watchdog"
              hint="Automatically resets the controller if the Zephyr system workqueue stalls while awake."
              checked={draft.watchdogEnabled}
              onChange={(v) => setDraft({ ...draft, watchdogEnabled: v })}
            />
            <NumberControl
              label="Watchdog Timeout"
              hint="Fed at half this interval while awake; paused in sleep and debugger halt."
              value={draft.watchdogTimeoutMs}
              min={VMK_UF2_RANGES.watchdogTimeoutMs.min}
              max={VMK_UF2_RANGES.watchdogTimeoutMs.max}
              step={500}
              onChange={(v) => setDraft({ ...draft, watchdogTimeoutMs: v })}
            />
          </div>

          {/* Last Patch Verification Summary */}
          {lastPatch && (
            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Patched UF2 Verified &amp; Downloaded: {lastPatch.filename}</span>
              </div>
              <div className="text-[11px] font-mono text-emerald-200/90 flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  CRC-32: {formatHex32(lastPatch.result.originalCrc32)} →{" "}
                  {formatHex32(lastPatch.result.patchedCrc32)}
                </span>
                <span>
                  Changed bytes in 96 B config block: {lastPatch.result.changedByteCount}
                </span>
                <span>
                  Bytes mutated outside config block: {lastPatch.result.outsideBlockMutatedCount}
                </span>
              </div>
            </div>
          )}

          {/* Action Bar */}
          <div className="vmk-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground min-w-0">
              {isDirty ? (
                <span>
                  <span className="text-foreground font-medium">
                    {changedFields.length} setting(s) modified:
                  </span>{" "}
                  {changedFields.map((k) => SETTING_LABELS[k]).join(", ")}
                </span>
              ) : (
                <span>No edits yet — values match the loaded UF2 image.</span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!isDirty}
                onClick={handleResetDraft}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-recess border border-border text-xs text-foreground hover:bg-muted disabled:opacity-35"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <button
                type="button"
                onClick={handlePatchAndDownload}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#FC4C01] text-white text-xs font-medium hover:opacity-90"
              >
                <Download className="w-3.5 h-3.5" />
                Patch &amp; Download UF2
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );

  if (standalone) {
    return (
      <div className="h-full overflow-y-auto p-6 bg-background">
        {innerContent}
      </div>
    );
  }

  return innerContent;
};
