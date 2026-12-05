// @vitest-environment happy-dom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type {
  Notification,
  Request,
  RequestResponse,
  RpcConnection,
} from "@zmkfirmware/zmk-studio-ts-client";
import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import {
  SetLayerBindingResponse,
  type BehaviorBinding,
  type Keymap,
  type Layer,
  type PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";

const rpcMocks = vi.hoisted(() => {
  if (typeof navigator !== "undefined" && !("serial" in navigator)) {
    Object.defineProperty(navigator, "serial", {
      value: {},
      configurable: true,
    });
  }
  return {
    create_rpc_connection: vi.fn(),
    call_rpc: vi.fn(),
    serial_connect: vi.fn(),
  };
});

vi.mock("@zmkfirmware/zmk-studio-ts-client", () => ({
  create_rpc_connection: rpcMocks.create_rpc_connection,
}));

vi.mock("@zmkfirmware/zmk-studio-ts-client/core", () => ({
  LockState: {
    ZMK_STUDIO_CORE_LOCK_STATE_LOCKED: 0,
    ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED: 1,
    UNRECOGNIZED: -1,
  },
}));

vi.mock("@zmkfirmware/zmk-studio-ts-client/keymap", () => ({
  SetLayerBindingResponse: {
    SET_LAYER_BINDING_RESP_OK: 0,
    SET_LAYER_BINDING_RESP_INVALID_LOCATION: 1,
    SET_LAYER_BINDING_RESP_INVALID_BEHAVIOR: 2,
    SET_LAYER_BINDING_RESP_INVALID_PARAMETERS: 3,
    UNRECOGNIZED: -1,
  },
  SetLayerPropsResponse: {
    SET_LAYER_PROPS_RESP_OK: 0,
    SET_LAYER_PROPS_RESP_ERR_GENERIC: 1,
    SET_LAYER_PROPS_RESP_ERR_INVALID_ID: 2,
    UNRECOGNIZED: -1,
  },
}));

vi.mock("@zmkfirmware/zmk-studio-ts-client/transport/gatt", () => ({
  connect: vi.fn(),
}));

vi.mock("@zmkfirmware/zmk-studio-ts-client/transport/serial", () => ({
  connect: rpcMocks.serial_connect,
}));

vi.mock("@zmkfirmware/zmk-studio-ts-client/transport/errors", () => ({
  UserCancelledError: class UserCancelledError extends Error {},
}));

vi.mock("../../rpc/logging", () => ({
  call_rpc: rpcMocks.call_rpc,
}));

import App from "../../App";
import { AppHeader } from "../../AppHeader";
import { BehaviorBindingPicker } from "../../behaviors/BehaviorBindingPicker";
import { HidUsagePicker } from "../../behaviors/HidUsagePicker";
import { PhysicalLayoutPicker } from "../../keyboard/PhysicalLayoutPicker";
import { useModalRef } from "../../misc/useModalRef";
import { ConnectionContext } from "../../rpc/ConnectionContext";
import { LockStateContext } from "../../rpc/LockStateContext";
import { toast } from "@/components/ui/toast";
import { BackendContext } from "../backends/BackendContext";
import type {
  FirmwareBackend,
  FirmwareBackendCapabilities,
} from "../backends/types";
import { RynkActionEditor } from "../components/RynkActionEditor";

const KEY_PRESS_BEHAVIOR: GetBehaviorDetailsResponse = {
  id: 1,
  displayName: "Key Press",
  metadata: [
    {
      param1: [
        {
          name: "Key",
          hidUsage: {
            keyboardMax: 0xe7,
            consumerMax: 0x3ff,
          },
        },
      ],
      param2: [],
    },
  ],
};

const STUDIO_UNLOCK_BEHAVIOR: GetBehaviorDetailsResponse = {
  id: 3,
  displayName: "Studio Unlock",
  metadata: [{ param1: [], param2: [] }],
};

const TRANSPARENT_BEHAVIOR: GetBehaviorDetailsResponse = {
  id: 4,
  displayName: "Transparent",
  metadata: [{ param1: [], param2: [] }],
};

function makePhysicalLayout(name = "Test 4x4", keyCount = 16): PhysicalLayout {
  return {
    name,
    keys: Array.from({ length: keyCount }, (_, i) => ({
      width: 100,
      height: 100,
      x: (i % 4) * 100,
      y: Math.floor(i / 4) * 100,
      r: 0,
      rx: 0,
      ry: 0,
    })),
  };
}

function makeLayer(
  id: number,
  name: string,
  overrides: Record<number, BehaviorBinding> = {}
): Layer {
  return {
    id,
    name,
    bindings: Array.from({ length: 16 }, (_, i) => {
      if (overrides[i]) return { ...overrides[i] };
      // HID keyboard page (0x07), usages 0x04 ('A') .. 0x13 ('P')
      return { behaviorId: 1, param1: 0x070004 + i, param2: 0 };
    }),
  };
}

function makeMockConnection(): {
  conn: RpcConnection;
  emitNotification: (n: Notification) => void;
} {
  let controller: ReadableStreamDefaultController<Notification> | null = null;
  const conn: RpcConnection = {
    label: "mock-zmk",
    request_response_readable: new ReadableStream<RequestResponse>({
      start() {
        // Keep open until cancelled/aborted.
      },
    }),
    request_writable: new WritableStream<Request>(),
    notification_readable: new ReadableStream<Notification>({
      start(c) {
        controller = c;
      },
    }),
    current_request: 0,
  };
  return {
    conn,
    emitNotification(n: Notification) {
      controller?.enqueue(n);
    },
  };
}

function makeMockTransport(): RpcTransport {
  return {
    label: "mock-transport",
    abortController: new AbortController(),
    readable: new ReadableStream<Uint8Array>(),
    writable: new WritableStream<Uint8Array>(),
  };
}

function makeMockBackend(): FirmwareBackend {
  const capabilities: FirmwareBackendCapabilities = {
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
  return {
    protocol: "zmk",
    info: { name: "Mock ZMK", protocol: "zmk", transportLabel: "USB" },
    capabilities,
    getLockStatus: vi.fn(async () => ({ locked: false, unlocking: false })),
    getPhysicalLayouts: vi.fn(async () => ({
      layouts: [makePhysicalLayout()],
      activeLayoutIndex: 0,
    })),
    setActivePhysicalLayout: vi.fn(async () => null),
    getBehaviors: vi.fn(async () => ({ 1: KEY_PRESS_BEHAVIOR })),
    getKeymap: vi.fn(async () => ({
      layers: [makeLayer(10, "BASE")],
      availableLayers: 8,
      maxLayerNameLength: 16,
    })),
    setBinding: vi.fn(async () => {}),
    resetSettings: vi.fn(async () => {}),
    subscribe: vi.fn(() => () => {}),
    disconnect: vi.fn(async () => {}),
  };
}

beforeAll(() => {
  if (typeof globalThis.localStorage?.clear !== "function") {
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear() {
        store.clear();
      },
      getItem(key: string) {
        return store.has(key) ? store.get(key)! : null;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      removeItem(key: string) {
        store.delete(key);
      },
      setItem(key: string, value: string) {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(globalThis, "localStorage", {
      value: memoryStorage,
      configurable: true,
    });
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "localStorage", {
        value: memoryStorage,
        configurable: true,
      });
    }
  }

  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }

  if (typeof HTMLDialogElement !== "undefined") {
    HTMLDialogElement.prototype.showModal = function showModal(
      this: HTMLDialogElement
    ) {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close(
      this: HTMLDialogElement
    ) {
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  }

  if (typeof Element !== "undefined") {
    Element.prototype.animate = function animate(): Animation {
      const anim: Record<string, unknown> = {
        cancel() {},
        finish() {},
        pause() {},
        play() {},
        reverse() {},
        persist() {},
        commitStyles() {},
        updatePlaybackRate() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {
          return false;
        },
        currentTime: 0,
        startTime: 0,
        playbackRate: 1,
        playState: "finished",
        pending: false,
        replaceState: "active",
        id: "",
        effect: null,
        timeline: null,
        onfinish: null,
        oncancel: null,
        onremove: null,
      };
      anim.ready = Promise.resolve(anim);
      anim.finished = Promise.resolve(anim);
      return anim as unknown as Animation;
    };
  }
});

beforeEach(() => {
  rpcMocks.create_rpc_connection.mockReset();
  rpcMocks.call_rpc.mockReset();
  rpcMocks.serial_connect.mockReset();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  toast.dismiss();
  vi.restoreAllMocks();
});

describe("Live UI audit regressions (Unit 1)", () => {
  it("BehaviorBindingPicker P0: switching from a protected key to an unprotected key never overwrites the target key", async () => {
    const onBindingChanged = vi.fn();
    const behaviors = [
      KEY_PRESS_BEHAVIOR,
      STUDIO_UNLOCK_BEHAVIOR,
      TRANSPARENT_BEHAVIOR,
    ];
    const layers = [{ id: 10, name: "BASE" }];

    const { container, rerender } = render(
      <BehaviorBindingPicker
        keyPosition={0}
        binding={{ behaviorId: 3, param1: 0, param2: 0 }}
        behaviors={behaviors}
        layers={layers}
        guardEnabled={true}
        onBindingChanged={onBindingChanged}
      />
    );

    expect(screen.getByText("Protected Safety Binding")).toBeTruthy();
    const select = container.querySelector("select") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(select.value).toBe("3");

    // Switch selection to an unprotected key (&kp B) while guard remains enabled.
    rerender(
      <BehaviorBindingPicker
        keyPosition={1}
        binding={{ behaviorId: 1, param1: 0x070005, param2: 0 }}
        behaviors={behaviors}
        layers={layers}
        guardEnabled={true}
        onBindingChanged={onBindingChanged}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Pos #1")).toBeTruthy();
      expect(select.disabled).toBe(false);
      expect(select.value).toBe("1");
    });

    // Stale state from key 0 (&studio_unlock) must never commit onto key 1.
    expect(onBindingChanged).toHaveBeenCalledTimes(0);

    // Explicitly changing key 1 to &trans (zero-arg) must still commit once.
    fireEvent.change(select, { target: { value: "4" } });

    await waitFor(() => {
      expect(onBindingChanged).toHaveBeenCalledTimes(1);
      expect(onBindingChanged).toHaveBeenCalledWith({
        behaviorId: 4,
        param1: 0,
        param2: 0,
      });
    });
  });

  it("BehaviorBindingPicker P1: Raw Inspector rejects invalid numbers instead of writing 0 and accepts valid decimal/hex", () => {
    const onBindingChanged = vi.fn();
    const { container } = render(
      <BehaviorBindingPicker
        keyPosition={2}
        binding={{ behaviorId: 1, param1: 0x070004, param2: 0 }}
        behaviors={[KEY_PRESS_BEHAVIOR, TRANSPARENT_BEHAVIOR]}
        layers={[{ id: 10, name: "BASE" }]}
        guardEnabled={true}
        onBindingChanged={onBindingChanged}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Raw Inspector/i }));

    const applyButton = screen.getByRole("button", {
      name: /Apply Raw Binding/i,
    });
    const rawSection = applyButton.parentElement as HTMLElement;
    const rawInputs = Array.from(
      rawSection.querySelectorAll<HTMLInputElement>("input[type='text']")
    );
    expect(rawInputs).toHaveLength(3);
    const [behaviorIdInput, param1Input, param2Input] = rawInputs;

    for (const badValue of ["", "abc", "-1", "0x100000000"]) {
      fireEvent.change(param1Input, { target: { value: badValue } });
      fireEvent.click(applyButton);

      expect(onBindingChanged).not.toHaveBeenCalled();
      const alert = within(rawSection).getByRole("alert");
      expect(alert.textContent).toMatch(/valid non-negative integers/i);
    }

    // Valid decimal behaviorId + hex param1 + decimal param2 should commit and clear error.
    fireEvent.change(behaviorIdInput, { target: { value: "1" } });
    fireEvent.change(param1Input, { target: { value: "0x070005" } });
    fireEvent.change(param2Input, { target: { value: "0" } });
    fireEvent.click(applyButton);

    expect(onBindingChanged).toHaveBeenCalledTimes(1);
    expect(onBindingChanged).toHaveBeenCalledWith({
      behaviorId: 1,
      param1: 0x070005,
      param2: 0,
    });
    expect(within(rawSection).queryByRole("alert")).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("HidUsagePicker P2: dual pickers generate unique non-empty label IDs", () => {
    const { container } = render(
      <div>
        <HidUsagePicker
          label="Tap"
          value={0x070004}
          usagePages={[{ id: 7, max: 0xe7 }]}
          onValueChanged={vi.fn()}
        />
        <HidUsagePicker
          label="Hold"
          value={0x070005}
          usagePages={[{ id: 7, max: 0xe7 }]}
          onValueChanged={vi.fn()}
        />
      </div>
    );

    const labels = Array.from(container.querySelectorAll("label"));
    const tapLabel = labels.find((el) => el.textContent?.includes("Tap"));
    const holdLabel = labels.find((el) => el.textContent?.includes("Hold"));

    expect(tapLabel).toBeDefined();
    expect(holdLabel).toBeDefined();
    expect(tapLabel!.id).toBeTruthy();
    expect(holdLabel!.id).toBeTruthy();
    expect(tapLabel!.id).not.toBe("hid-usage-picker");
    expect(holdLabel!.id).not.toBe("hid-usage-picker");
    expect(tapLabel!.id).not.toBe(holdLabel!.id);
  });

  it("PhysicalLayoutPicker P1: handles empty layouts and out-of-range index safely and renders non-clipped popover", async () => {
    // Empty layouts returns null without throwing.
    const emptyRender = render(
      <PhysicalLayoutPicker layouts={[]} selectedPhysicalLayoutIndex={0} />
    );
    expect(emptyRender.container.innerHTML).toBe("");
    emptyRender.unmount();

    // Out-of-range selectedPhysicalLayoutIndex falls back to layouts[0] without throwing.
    const layouts = [
      makePhysicalLayout("ANSI 4x4", 4),
      makePhysicalLayout("ISO 4x4", 4),
    ];
    render(
      <PhysicalLayoutPicker
        layouts={layouts}
        selectedPhysicalLayoutIndex={99}
        onPhysicalLayoutClicked={vi.fn()}
      />
    );

    const triggerButton = screen.getByRole("button");
    expect(triggerButton.textContent).toContain("ANSI 4x4");

    fireEvent.click(triggerButton);

    await waitFor(() => {
      const listbox = document.querySelector('[role="listbox"]');
      expect(listbox).not.toBeNull();
    });

    const listbox = document.querySelector('[role="listbox"]') as HTMLElement;
    const popover = listbox.closest(".react-aria-Popover") ?? listbox.parentElement;
    expect(popover).not.toBeNull();
    expect(popover!.classList.contains("max-h-4")).toBe(false);
    expect(/\bmax-h-4\b/.test(popover!.className)).toBe(false);
    expect(popover!.className).toContain("max-h-[40vh]");
  });

  it("AppHeader P1: skips legacy checkUnsavedChanges RPC when BackendContext has an active backend", async () => {
    const backend = makeMockBackend();
    const { conn } = makeMockConnection();

    render(
      <BackendContext.Provider
        value={{
          backend,
          lockStatus: { locked: false, unlocking: false },
          unsaved: false,
          liveStatus: {},
          requestUnlock: vi.fn(),
        }}
      >
        <ConnectionContext.Provider value={{ conn }}>
          <LockStateContext.Provider
            value={LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED}
          >
            <AppHeader
              activeTab="keymap"
              onSelectTab={vi.fn()}
              theme="dark"
              onChangeTheme={vi.fn()}
              connectedDeviceLabel={backend.info.name}
            />
          </LockStateContext.Provider>
        </ConnectionContext.Provider>
      </BackendContext.Provider>
    );

    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(rpcMocks.call_rpc).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        keymap: expect.objectContaining({ checkUnsavedChanges: true }),
      })
    );
    expect(rpcMocks.call_rpc).not.toHaveBeenCalled();
  });

  it("App P1: preserves undo stack and shows error toast when discardChanges fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    } as Response);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const toastErrorSpy = vi.spyOn(toast, "error");

    const { conn, emitNotification } = makeMockConnection();
    const behaviorsById: Record<number, GetBehaviorDetailsResponse> = {
      1: KEY_PRESS_BEHAVIOR,
      4: TRANSPARENT_BEHAVIOR,
    };
    const physicalLayout = makePhysicalLayout("Mock 4x4", 16);
    const initialKeymap: Keymap = {
      layers: [makeLayer(10, "BASE")],
      availableLayers: 8,
      maxLayerNameLength: 16,
    };

    rpcMocks.serial_connect.mockResolvedValueOnce(makeMockTransport());
    rpcMocks.create_rpc_connection.mockResolvedValueOnce(conn);
    rpcMocks.call_rpc.mockImplementation(
      async (_conn: RpcConnection, req: Request) => {
        if (req.core?.getDeviceInfo) {
          return {
            core: {
              getDeviceInfo: {
                name: "Mock ZMK Board",
                serialNumber: new Uint8Array([0x01, 0x02, 0x03, 0x04]),
              },
            },
          };
        }
        if (req.core?.getLockState) {
          return {
            core: {
              getLockState: LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED,
            },
          };
        }
        if (req.keymap?.checkUnsavedChanges) {
          return { keymap: { checkUnsavedChanges: false } };
        }
        if (req.keymap?.getPhysicalLayouts) {
          return {
            keymap: {
              getPhysicalLayouts: {
                activeLayoutIndex: 0,
                layouts: [physicalLayout],
              },
            },
          };
        }
        if (req.behaviors?.listAllBehaviors) {
          return {
            behaviors: { listAllBehaviors: { behaviors: [1, 4] } },
          };
        }
        if (req.behaviors?.getBehaviorDetails) {
          const id = req.behaviors.getBehaviorDetails.behaviorId;
          return {
            behaviors: { getBehaviorDetails: behaviorsById[id] },
          };
        }
        if (req.keymap?.getKeymap) {
          return { keymap: { getKeymap: initialKeymap } };
        }
        if (req.keymap?.setLayerBinding) {
          emitNotification({
            keymap: { unsavedChangesStatusChanged: true },
          });
          return {
            keymap: {
              setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
            },
          };
        }
        if (req.keymap?.discardChanges) {
          throw new Error("Simulated discard failure");
        }
        throw new Error(`Unexpected RPC request: ${JSON.stringify(req)}`);
      }
    );

    const { container } = render(<App />);

    // Open Connect modal and connect to mock ZMK USB device.
    const connectButton = await screen.findByRole("button", {
      name: /Connect Keyboard/i,
    });
    fireEvent.click(connectButton);

    const zmkUsbButton = await screen.findByRole("button", {
      name: /ZMK via USB/i,
    });
    fireEvent.click(zmkUsbButton);

    // Wait for live keyboard to load.
    await waitFor(() => {
      expect(
        container.querySelector('button[title^="Key #0:"]')
      ).not.toBeNull();
    });

    // Make 1 edit on Key #0 so Undo becomes enabled and changes are unsaved.
    const key0Button = container.querySelector<HTMLButtonElement>(
      'button[title^="Key #0:"]'
    );
    fireEvent.click(key0Button!);

    await waitFor(() => {
      expect(screen.getByText("Pos #0")).toBeTruthy();
    });

    const editorContainer = screen.getByText("Pos #0").closest(".flex-col");
    const behaviorSelect = editorContainer!.querySelector(
      "select"
    ) as HTMLSelectElement;
    fireEvent.change(behaviorSelect, { target: { value: "4" } });

    const getHeaderActionButton = (iconLabel: string): HTMLButtonElement => {
      const svg = document.querySelector(`[aria-label="${iconLabel}"]`);
      const btn = svg?.closest("button");
      if (!btn) {
        throw new Error(`Header action button "${iconLabel}" not found`);
      }
      return btn;
    };

    await waitFor(() => {
      expect(getHeaderActionButton("Undo").disabled).toBe(false);
      expect(getHeaderActionButton("Discard").disabled).toBe(false);
    });

    // Trigger Discard while discardChanges RPC rejects.
    fireEvent.click(getHeaderActionButton("Discard"));

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalledWith("Simulated discard failure");
    });

    // Undo button must remain enabled (undo stack was NOT wiped by failed discard).
    expect(getHeaderActionButton("Undo").disabled).toBe(false);

    // Clicking Undo must still revert Key #0 back to its original binding.
    fireEvent.click(getHeaderActionButton("Undo"));
    await waitFor(() => {
      expect(rpcMocks.call_rpc).toHaveBeenCalledWith(conn, {
        keymap: {
          setLayerBinding: {
            layerId: 10,
            keyPosition: 0,
            binding: { behaviorId: 1, param1: 0x070004, param2: 0 },
          },
        },
      });
    });
  });

  it("RynkActionEditor P1: disables and guards macro and morse options when maxMacros/maxMorses are 0", () => {
    const onActionChanged = vi.fn();
    const capabilities: FirmwareBackendCapabilities = {
      protocol: "rynk",
      supportsExplicitSave: false,
      supportsDiscardChanges: false,
      supportsStorageReset: true,
      supportsLayerAddRemove: false,
      supportsLayerReorder: false,
      supportsLayerRename: false,
      supportsPhysicalLayoutSelect: false,
      supportsLockPoll: true,
      supportsRelock: true,
      supportsLiveReadWhileLocked: true,
      storageEnabled: true,
      bulkTransferSupported: false,
      maxMacros: 0,
      maxMorses: 0,
    };

    render(
      <RynkActionEditor
        action={{ Single: { Key: { Hid: "A" } } }}
        layers={[{ id: 0, name: "BASE" }]}
        capabilities={capabilities}
        deviceLocked={false}
        onActionChanged={onActionChanged}
      />
    );

    const kindSelect = screen.getByLabelText(
      "Rynk Action Type"
    ) as HTMLSelectElement;
    const macroOption = kindSelect.querySelector(
      'option[value="macro"]'
    ) as HTMLOptionElement | null;
    const morseOption = kindSelect.querySelector(
      'option[value="morse"]'
    ) as HTMLOptionElement | null;

    expect(macroOption).not.toBeNull();
    expect(morseOption).not.toBeNull();
    expect(macroOption!.disabled).toBe(true);
    expect(morseOption!.disabled).toBe(true);

    // Programmatic change events targeting disabled macro/morse values must still be ignored.
    fireEvent.change(kindSelect, { target: { value: "macro" } });
    fireEvent.change(kindSelect, { target: { value: "morse" } });

    expect(onActionChanged).not.toHaveBeenCalled();
  });

  it("useModalRef P2: removes every registered cancel event listener on close and unmount", () => {
    function ModalRefHarness({ open }: { open: boolean }) {
      const ref = useModalRef(open, false, false);
      return <dialog ref={ref}>Modal body</dialog>;
    }

    const { container, rerender, unmount } = render(
      <ModalRefHarness open={false} />
    );
    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog).not.toBeNull();

    const addSpy = vi.spyOn(dialog, "addEventListener");
    const removeSpy = vi.spyOn(dialog, "removeEventListener");

    // Open -> registers a cancel listener.
    rerender(<ModalRefHarness open={true} />);
    const addedAfterOpen = addSpy.mock.calls.filter(([evt]) => evt === "cancel");
    expect(addedAfterOpen).toHaveLength(1);
    const firstListener = addedAfterOpen[0][1];

    // Close -> removes the exact same cancel listener reference.
    rerender(<ModalRefHarness open={false} />);
    const removedAfterClose = removeSpy.mock.calls.filter(
      ([evt]) => evt === "cancel"
    );
    expect(removedAfterClose).toHaveLength(1);
    expect(removedAfterClose[0][1]).toBe(firstListener);

    // Re-open and unmount -> removes the second cancel listener with exact same reference.
    rerender(<ModalRefHarness open={true} />);
    const addedAfterReopen = addSpy.mock.calls.filter(
      ([evt]) => evt === "cancel"
    );
    expect(addedAfterReopen).toHaveLength(2);
    const secondListener = addedAfterReopen[1][1];

    unmount();
    const removedAfterUnmount = removeSpy.mock.calls.filter(
      ([evt]) => evt === "cancel"
    );
    expect(removedAfterUnmount).toHaveLength(2);
    expect(removedAfterUnmount[1][1]).toBe(secondListener);
  });
});
