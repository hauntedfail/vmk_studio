import { ArrowRight, CheckCircle2, HardDrive, Plug, ShieldCheck, Usb } from "lucide-react";
import type { VmkWorkspaceStatus } from "../types";

interface LiveKeymapGuideProps {
  browserOnly: boolean;
  workspaceStatus: VmkWorkspaceStatus | null;
  onOpenConnect: () => void;
  onOpenBuildAndFlash: () => void;
  onOpenOfflinePatcher: () => void;
}

export const LiveKeymapGuide = ({
  browserOnly,
  workspaceStatus,
  onOpenConnect,
  onOpenBuildAndFlash,
  onOpenOfflinePatcher,
}: LiveKeymapGuideProps) => {
  const leftArt = workspaceStatus?.artifacts.left;
  const rightArt = workspaceStatus?.artifacts.right;
  const pendingHalves: string[] = [];
  if (leftArt?.exists && !leftArt.lastFlash?.matchesBuilt) {
    pendingHalves.push("Left");
  }
  if (rightArt?.exists && !rightArt.lastFlash?.matchesBuilt) {
    pendingHalves.push("Right");
  }
  const bothUpToDate =
    Boolean(leftArt?.exists && leftArt.lastFlash?.matchesBuilt) &&
    Boolean(rightArt?.exists && rightArt.lastFlash?.matchesBuilt);

  return (
    <div className="h-full overflow-y-auto flex items-center justify-center p-6 sm:p-10 bg-background">
      <div className="max-w-2xl w-full space-y-8">
        {/* Hero */}
        <div className="text-center space-y-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-surface border border-border flex items-center justify-center shadow-sm">
            <Usb className="w-6 h-6 text-[#FC4C01]" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Connect your keyboard
            </h1>
            <p className="text-sm text-muted-foreground max-w-lg mx-auto leading-relaxed">
              Live keymap editing reads directly from your keyboard and saves
              back to flash. Nothing is editable until a keyboard is connected,
              so your layout is never lost or overwritten.
            </p>
          </div>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenConnect}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#FC4C01] text-white text-sm font-medium hover:opacity-90 transition-opacity shadow-sm"
            >
              <Plug className="w-4 h-4" />
              Connect Keyboard
            </button>
            {browserOnly ? (
              <button
                type="button"
                onClick={onOpenOfflinePatcher}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-surface border border-border text-foreground text-sm font-medium hover:bg-muted transition-colors"
              >
                <HardDrive className="w-4 h-4 text-muted-foreground" />
                Patch .uf2 Offline
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenBuildAndFlash}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-surface border border-border text-foreground text-sm font-medium hover:bg-muted transition-colors"
              >
                <HardDrive className="w-4 h-4 text-muted-foreground" />
                Flash Firmware (USB)
              </button>
            )}
          </div>
        </div>

        {/* 3-Step Guide */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="vmk-card rounded-2xl p-4 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              01 · Connect Left Half
            </div>
            <div className="text-xs font-semibold text-foreground">
              USB-C or Bluetooth
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              The left half hosts live keymap editing. The right half links
              wirelessly to the left and does not appear as a separate device.
            </p>
          </div>

          <div className="vmk-card rounded-2xl p-4 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              02 · Edit &amp; Save Live
            </div>
            <div className="text-xs font-semibold text-foreground">
              Direct hardware state
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Changes take effect on the keyboard immediately and persist once
              saved — no disconnected drafts that disappear on reconnect.
            </p>
          </div>

          <div className="vmk-card rounded-2xl p-4 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              03 · Firmware Updates
            </div>
            <div className="text-xs font-semibold text-foreground">
              Works without connecting
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {browserOnly
                ? "Need to patch a .uf2 config block offline? Open UF2 Patcher to modify and download a ready-to-copy firmware image."
                : "Flashing either half uses USB bootloader mode (XIAO-BOOT) directly in Build & Flash — no live keymap session required."}
            </p>
          </div>
        </div>

        {/* Quiet Hardware Firmware Parity Footer (Desktop / Local mode) */}
        {!browserOnly && workspaceStatus?.repoExists && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-surface border border-border text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              {bothUpToDate ? (
                <CheckCircle2 className="w-4 h-4 text-[#30D158] shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#FC4C01] shrink-0" />
              )}
              <span className="text-foreground/90 truncate">
                {bothUpToDate
                  ? `Both halves match local build ${workspaceStatus.gitTag || workspaceStatus.gitHead || ""}`.trim()
                  : pendingHalves.length > 0
                    ? `Built firmware ready to flash (${pendingHalves.join(" & ")} half)`
                    : `Local firmware workspace ${workspaceStatus.gitTag || workspaceStatus.gitHead || "ready"}`}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenBuildAndFlash}
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0"
            >
              Build &amp; Flash
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
