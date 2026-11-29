import { useContext, useEffect, useMemo, useState } from "react";

import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import type { AvailableDevice } from "./tauri/index";
import { LockStateContext } from "./rpc/LockStateContext";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import { ConnectionContext } from "./rpc/ConnectionContext";
import { BackendContext } from "./vmk/backends/BackendContext";
import { useModalRef } from "./misc/useModalRef";
import { GenericModal } from "./GenericModal";
import { ExternalLink } from "./misc/ExternalLink";
import { toast } from "@/components/ui/toast";
import { Lock, Unlock } from "lucide-react";

export type TransportFactory = {
  label: string;
  connect?: () => Promise<RpcTransport>;
  pick_and_connect?: {
    list: () => Promise<Array<AvailableDevice>>;
    connect: (dev: AvailableDevice) => Promise<RpcTransport>;
  };
};

export interface UnlockModalProps {
  rynkOpen?: boolean;
  onCloseRynk?: () => void;
}

export const UnlockModal = ({ rynkOpen = false, onCloseRynk }: UnlockModalProps) => {
  const conn = useContext(ConnectionContext);
  const lockState = useContext(LockStateContext);
  const { backend, lockStatus } = useContext(BackendContext);
  const [pollError, setPollError] = useState<string | null>(null);

  const isRynk = backend?.protocol === "rynk";
  const zmkOpen = useMemo(
    () =>
      !isRynk &&
      Boolean(conn.conn) &&
      lockState !== LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED,
    [isRynk, conn.conn, lockState]
  );

  const openRynkModal = Boolean(isRynk && rynkOpen && lockStatus.locked);
  const open = zmkOpen || openRynkModal;

  const dialog = useModalRef(open, openRynkModal, openRynkModal);

  useEffect(() => {
    if (!openRynkModal || !backend?.pollUnlock) {
      setPollError(null);
      return;
    }

    if (lockStatus.permanentlyLocked) {
      return;
    }

    let cancelled = false;
    setPollError(null);

    const pollLoop = async () => {
      while (!cancelled) {
        try {
          const next = await backend.pollUnlock!();
          if (cancelled) return;
          if (!next.locked) {
            toast.success("Keyboard unlocked for Rynk writes");
            onCloseRynk?.();
            return;
          }
          if (next.permanentlyLocked) {
            return;
          }
        } catch (err) {
          if (cancelled) return;
          setPollError(
            err instanceof Error ? err.message : "Unlock polling failed"
          );
          return;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
    };

    void pollLoop();

    return () => {
      cancelled = true;
    };
  }, [openRynkModal, backend, lockStatus.permanentlyLocked, onCloseRynk]);

  if (openRynkModal) {
    const positions = lockStatus.keyPositions ?? [];
    const remaining = lockStatus.remainingKeys ?? positions.length;

    return (
      <GenericModal
        ref={dialog}
        onClose={onCloseRynk}
        className="max-w-md w-full space-y-3"
      >
        <div className="flex items-center gap-2">
          <Lock className="w-5 h-5 text-amber-400" />
          <h1 className="text-lg font-semibold">Unlock Rynk Keyboard</h1>
        </div>

        {lockStatus.permanentlyLocked ? (
          <div className="space-y-2 text-sm">
            <p className="text-amber-300">
              This firmware is permanently locked for host writes because no{" "}
              <code className="font-mono text-xs">[host].unlock_keys</code>{" "}
              challenge keys are configured.
            </p>
            <p className="text-xs opacity-75">
              You can still inspect the live keymap in read-only mode. Configure{" "}
              <code className="font-mono">[host].unlock_keys</code> in{" "}
              <code className="font-mono">keyboard.toml</code> or rebuild with unlock keys enabled.
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="opacity-85">
              Hold all challenge keys simultaneously on your keyboard to unlock live writes:
            </p>
            <div className="flex flex-wrap gap-2">
              {positions.map(([row, col], idx) => (
                <span
                  key={`${row}-${col}-${idx}`}
                  className="px-2.5 py-1 rounded-lg bg-base-200 border border-border font-mono text-xs"
                >
                  Row {row}, Col {col}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs text-sky-300">
              <Unlock className="w-3.5 h-3.5 animate-pulse" />
              <span>
                Waiting for keys… {remaining} key{remaining === 1 ? "" : "s"} remaining
              </span>
            </div>
          </div>
        )}

        {pollError && (
          <p className="text-xs text-red-400 bg-red-950/30 border border-red-500/40 rounded px-2.5 py-1.5">
            {pollError}
          </p>
        )}

        <div className="flex justify-end pt-2 border-t border-base-300">
          <button
            type="button"
            onClick={onCloseRynk}
            className="px-3 py-1.5 rounded bg-base-200 hover:bg-base-300 text-xs font-medium"
          >
            Cancel
          </button>
        </div>
      </GenericModal>
    );
  }

  return (
    <GenericModal ref={dialog}>
      <h1 className="text-xl">Unlock To Continue</h1>
      <p>
        For security reasons, your keyboard requires unlocking before using ZMK
        Studio.
      </p>
      <p>
        If studio unlocking hasn't been added to your keymap or a combo, see the{" "}
        <ExternalLink href="https://zmk.dev/docs/keymaps/behaviors/studio-unlock">
          Studio Unlock Behavior
        </ExternalLink>{" "}
        documentation for more information.
      </p>
    </GenericModal>
  );
};
