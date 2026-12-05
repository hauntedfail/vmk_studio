import { useCallback, useEffect, useMemo, useState } from "react";

import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";
import { UserCancelledError } from "@zmkfirmware/zmk-studio-ts-client/transport/errors";
import type { AvailableDevice } from "./tauri/index";
import { Bluetooth, Cable, Loader2, RefreshCw, Usb, X } from "lucide-react";
import { Key, ListBox, ListBoxItem, Selection } from "react-aria-components";
import { useModalRef } from "./misc/useModalRef";
import { ExternalLink } from "./misc/ExternalLink";
import { GenericModal } from "./GenericModal";
import { toast } from "@/components/ui/toast";
import type { RynkByteLink } from "./vmk/rynk/loader";
import {
  RynkUserCancelledError,
  type RynkTransportOption,
} from "./vmk/rynk/transports";

export type TransportFactory = {
  label: string;
  isWireless?: boolean;
  connect?: () => Promise<RpcTransport>;
  pick_and_connect?: {
    list: () => Promise<Array<AvailableDevice>>;
    connect: (dev: AvailableDevice) => Promise<RpcTransport>;
  };
};

export interface ConnectModalProps {
  open?: boolean;
  browserOnly?: boolean;
  transports: TransportFactory[];
  onTransportCreated: (t: RpcTransport, label?: string) => void;
  rynkTransports?: RynkTransportOption[];
  onRynkLinkCreated?: (link: RynkByteLink) => void | Promise<void>;
  onDismiss?: () => void;
}

function ZmkDeviceList({
  open,
  transports,
  onTransportCreated,
}: {
  open: boolean;
  transports: TransportFactory[];
  onTransportCreated: (t: RpcTransport, label?: string) => void;
}) {
  const [devices, setDevices] = useState<
    Array<[TransportFactory, AvailableDevice]>
  >([]);
  const [selectedDev, setSelectedDev] = useState(new Set<Key>());
  const [refreshing, setRefreshing] = useState(false);

  const loadDevices = useCallback(async () => {
    setRefreshing(true);
    const entries: Array<[TransportFactory, AvailableDevice]> = [];
    for (const t of transports.filter((tr) => tr.pick_and_connect)) {
      const found = await t.pick_and_connect?.list();
      if (!found) continue;
      entries.push(
        ...found.map<[TransportFactory, AvailableDevice]>((d) => [t, d])
      );
    }
    setDevices(entries);
    setRefreshing(false);
  }, [transports]);

  useEffect(() => {
    setSelectedDev(new Set());
    setDevices([]);
    if (open) {
      void loadDevices();
    }
  }, [open, loadDevices]);

  const onRefresh = useCallback(() => {
    setSelectedDev(new Set());
    setDevices([]);
    void loadDevices();
  }, [loadDevices]);

  const onSelect = useCallback(
    async (keys: Selection) => {
      if (keys === "all") return;
      const dev = devices.find(([, d]) => keys.has(d.id));
      if (dev) {
        dev[0]
          .pick_and_connect!.connect(dev[1])
          .then((tr) => onTransportCreated(tr, dev[0].label))
          .catch((e) =>
            toast.error("Connection failed", {
              description: e instanceof Error ? e.message : String(e),
            })
          );
      }
    },
    [devices, onTransportCreated]
  );

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[1fr_auto] items-center">
        <label className="text-xs font-medium opacity-80">
          Select a ZMK Studio Keyboard:
        </label>
        <button
          type="button"
          className="p-1 rounded hover:bg-base-300 disabled:bg-base-100 disabled:opacity-75"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw
            className={`size-4 transition-transform ${
              refreshing ? "animate-spin" : ""
            }`}
          />
        </button>
      </div>
      <ListBox
        aria-label="ZMK Device"
        items={devices}
        onSelectionChange={onSelect}
        selectionMode="single"
        selectedKeys={selectedDev}
        className="flex flex-col gap-1 pt-1 max-h-40 overflow-y-auto"
      >
        {([t, d]) => (
          <ListBoxItem
            className="grid grid-cols-[1.25em_1fr] items-center rounded bg-base-200 hover:bg-base-300 cursor-pointer px-2 py-1.5 text-sm"
            id={d.id}
            aria-label={d.label}
          >
            {t.isWireless && (
              <Bluetooth className="w-4 h-4 text-sky-400" />
            )}
            <span className="col-start-2">{d.label}</span>
          </ListBoxItem>
        )}
      </ListBox>
      {devices.length === 0 && !refreshing && (
        <p className="text-xs opacity-65">
          No ZMK Studio devices detected. Plug in over USB or select Rynk above.
        </p>
      )}
    </div>
  );
}

function ZmkSimplePicker({
  transports,
  onTransportCreated,
}: {
  transports: TransportFactory[];
  onTransportCreated: (t: RpcTransport, label?: string) => void;
}) {
  const [selectedTransport, setSelectedTransport] = useState<
    TransportFactory | undefined
  >(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedTransport?.connect) return;
    let ignore = false;
    setError(null);

    (async () => {
      try {
        const transport = await selectedTransport.connect?.();
        if (!ignore) {
          if (transport) {
            onTransportCreated(transport, selectedTransport.label);
          }
          setSelectedTransport(undefined);
        }
      } catch (e) {
        if (!ignore) {
          console.error(e);
          if (e instanceof Error && !(e instanceof UserCancelledError)) {
            setError(e.message);
          }
          setSelectedTransport(undefined);
        }
      }
    })();

    return () => {
      ignore = true;
    };
  }, [selectedTransport, onTransportCreated]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {transports.map((t) => (
          <button
            key={t.label}
            className="inline-flex items-center gap-1.5 bg-base-200 hover:bg-base-300 border border-border rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
            type="button"
            onClick={() => setSelectedTransport(t)}
          >
            {t.isWireless ? (
              <Bluetooth className="w-3.5 h-3.5 text-sky-400" />
            ) : (
              <Cable className="w-3.5 h-3.5 opacity-75" />
            )}
            ZMK via {t.label}
          </button>
        ))}
      </div>
      {error && (
        <p className="text-xs text-red-400 bg-red-950/30 border border-red-500/40 rounded px-2.5 py-1.5">
          {error}
        </p>
      )}
    </div>
  );
}

export const ConnectModal = ({
  open,
  browserOnly = false,
  transports,
  onTransportCreated,
  rynkTransports = [],
  onRynkLinkCreated,
  onDismiss,
}: ConnectModalProps) => {
  const dialog = useModalRef(open || false, Boolean(onDismiss), true);
  const [connectingRynkId, setConnectingRynkId] = useState<string | null>(null);
  const [rynkError, setRynkError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRynkError(null);
      setConnectingRynkId(null);
    }
  }, [open]);

  const haveZmkTransports = useMemo(() => transports.length > 0, [transports]);
  const useSimpleZmkPicker = useMemo(
    () => transports.every((t) => !t.pick_and_connect),
    [transports]
  );
  const availableRynkTransports = useMemo(
    () => rynkTransports.filter((t) => t.available),
    [rynkTransports]
  );

  const handleRynkClick = async (opt: RynkTransportOption) => {
    if (!onRynkLinkCreated || connectingRynkId) return;
    setRynkError(null);
    setConnectingRynkId(opt.id);
    try {
      const link = await opt.open();
      await onRynkLinkCreated(link);
    } catch (err) {
      if (!(err instanceof RynkUserCancelledError)) {
        setRynkError(
          err instanceof Error ? err.message : "Failed to connect via Rynk"
        );
      }
    } finally {
      setConnectingRynkId(null);
    }
  };

  return (
    <GenericModal ref={dialog} className="max-w-xl w-full" onClose={onDismiss}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <img src="/vmk.png" alt="VMK Studio" className="h-7 w-7 rounded" />
            <div>
              <h1 className="text-lg font-semibold leading-tight">
                Connect for Live Keymap
              </h1>
              <p className="text-xs opacity-65">
                Connect the left (main) half via USB or Bluetooth. Not needed for USB bootloader flashing.
              </p>
            </div>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-1 rounded hover:bg-base-300"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* RMK / Rust VMK (Rynk) */}
        {onRynkLinkCreated && (
          <section className="space-y-2 p-3 rounded-xl bg-base-200/70 border border-border">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">RMK / Rust VMK (Rynk)</h2>
                <p className="text-xs opacity-70">
                  Live keymap read/write over Rynk v0.3 via WebUSB, WebHID (BLE bond), Web Bluetooth, or Web Serial.
                </p>
              </div>
              <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-mono uppercase">
                Rynk
              </span>
            </div>

            {availableRynkTransports.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {rynkTransports.map((opt) => {
                  const isBusy = connectingRynkId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!opt.available || connectingRynkId !== null}
                      onClick={() => void handleRynkClick(opt)}
                      title={
                        opt.available
                          ? opt.description
                          : `${opt.label} is not supported by this browser`
                      }
                      className="flex flex-col items-start gap-0.5 px-3 py-2 rounded-lg text-left border border-border bg-surface hover:bg-base-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                        ) : opt.isWireless ? (
                          <Bluetooth className="w-3.5 h-3.5 text-sky-400" />
                        ) : (
                          <Usb className="w-3.5 h-3.5 text-accent" />
                        )}
                        {isBusy ? "Connecting…" : opt.label}
                      </span>
                      <span className="text-[11px] opacity-65 leading-snug">
                        {opt.available
                          ? opt.description
                          : "Unavailable in this browser"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs opacity-75">
                Browser hardware access (WebUSB, WebHID, or Web Serial) requires a
                Chromium browser such as Chrome or Edge over HTTPS or localhost.
              </p>
            )}

            {rynkError && (
              <p className="text-xs text-red-400 bg-red-950/30 border border-red-500/40 rounded px-2.5 py-1.5">
                {rynkError}
              </p>
            )}
          </section>
        )}

        {/* ZMK Studio */}
        <section className="space-y-2 p-3 rounded-xl bg-base-200/40 border border-border">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">ZMK Studio</h2>
              <p className="text-xs opacity-70">
                Live keymap editing over USB or Bluetooth. Split keyboards show only the left (main) half here.
              </p>
            </div>
            <span className="px-2 py-0.5 rounded bg-base-300 text-[10px] font-mono uppercase opacity-80">
              ZMK
            </span>
          </div>

          {haveZmkTransports ? (
            useSimpleZmkPicker ? (
              <ZmkSimplePicker
                transports={transports}
                onTransportCreated={onTransportCreated}
              />
            ) : (
              <ZmkDeviceList
                open={open || false}
                transports={transports}
                onTransportCreated={onTransportCreated}
              />
            )
          ) : (
            <div className="flex flex-col gap-1 text-xs opacity-75">
              <p>
                ZMK Studio live connection requires{" "}
                <ExternalLink href="https://caniuse.com/web-serial">
                  Web Serial
                </ExternalLink>{" "}
                (Chrome/Edge) or the VMK Studio desktop app.
              </p>
            </div>
          )}
        </section>

        {onDismiss && (
          <div className="pt-3 border-t border-base-300 flex items-center justify-between gap-2">
            <span className="text-xs opacity-65">
              {browserOnly
                ? "Need to patch a .uf2 offline? Close this dialog and open UF2 Patcher (Build & Flash requires the desktop app)."
                : "Flashing firmware? Close this dialog and use Build & Flash directly."}
            </span>
            <button
              type="button"
              onClick={onDismiss}
              className="px-3 py-1.5 rounded bg-base-200 hover:bg-base-300 text-xs font-medium"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </GenericModal>
  );
};
