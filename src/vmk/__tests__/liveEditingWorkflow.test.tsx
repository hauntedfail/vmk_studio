// @vitest-environment happy-dom

import { useState } from "react";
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
import {
  SetLayerBindingResponse,
  type BehaviorBinding,
  type Keymap,
  type Layer,
  type PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { RpcTransport } from "@zmkfirmware/zmk-studio-ts-client/transport/index";

const rpcMocks = vi.hoisted(() => ({
  create_rpc_connection: vi.fn(),
  call_rpc: vi.fn(),
}));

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
  connect: vi.fn(),
}));

vi.mock("@zmkfirmware/zmk-studio-ts-client/transport/errors", () => ({
  UserCancelledError: class UserCancelledError extends Error {},
}));

vi.mock("../../rpc/logging", () => ({
  call_rpc: rpcMocks.call_rpc,
}));

import App from "../../App";
import Keyboard from "../../keyboard/Keyboard";
import { BehaviorBindingPicker } from "../../behaviors/BehaviorBindingPicker";
import { UndoRedoContext, useUndoRedo, type DoCallback } from "../../undoRedo";
import { Toaster, toast } from "@/components/ui/toast";
import { BackendContext } from "../backends/BackendContext";
import { ZmkFirmwareBackend } from "../backends/zmkBackend";
import type { StudioSnapshot } from "../types";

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

const BLUETOOTH_BEHAVIOR: GetBehaviorDetailsResponse = {
  id: 2,
  displayName: "Bluetooth",
  metadata: [
    {
      param1: [{ name: "Clear Current", constant: 0 }],
      param2: [],
    },
    {
      param1: [{ name: "Select Profile", constant: 1 }],
      param2: [{ name: "Profile", range: { min: 0, max: 4 } }],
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

function makePhysicalLayout(keyCount = 16): PhysicalLayout {
  return {
    name: "Test 4x4",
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

function makeMockConnection(): RpcConnection {
  return {
    label: "mock-zmk",
    request_response_readable: new ReadableStream<RequestResponse>({
      start() {
        // Keep open until cancelled/aborted.
      },
    }),
    request_writable: new WritableStream<Request>(),
    notification_readable: new ReadableStream<Notification>({
      start() {
        // Keep open until cancelled/aborted.
      },
    }),
    current_request: 0,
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

const activeBackends: ZmkFirmwareBackend[] = [];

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
  localStorage.clear();
});

afterEach(async () => {
  cleanup();
  toast.dismiss();
  vi.restoreAllMocks();
  for (const backend of activeBackends.splice(0)) {
    await backend.disconnect();
  }
});

describe("Live editing real-DOM workflows", () => {
  it("edits layer 0 and then layer 1 key 13 (&bt BT_SEL 0 -> 2) without Immer-frozen crashes", async () => {
    const behaviorsById: Record<number, GetBehaviorDetailsResponse> = {
      1: KEY_PRESS_BEHAVIOR,
      2: BLUETOOTH_BEHAVIOR,
    };
    const physicalLayout = makePhysicalLayout(16);
    const initialKeymap: Keymap = {
      layers: [
        makeLayer(10, "BASE"),
        makeLayer(20, "NAV", {
          13: { behaviorId: 2, param1: 1, param2: 0 },
        }),
      ],
      availableLayers: 8,
      maxLayerNameLength: 16,
    };

    rpcMocks.create_rpc_connection.mockResolvedValueOnce(makeMockConnection());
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
            behaviors: {
              listAllBehaviors: {
                behaviors: [1, 2],
              },
            },
          };
        }
        if (req.behaviors?.getBehaviorDetails) {
          const id = req.behaviors.getBehaviorDetails.behaviorId;
          return {
            behaviors: {
              getBehaviorDetails: behaviorsById[id],
            },
          };
        }
        if (req.keymap?.getKeymap) {
          return {
            keymap: {
              getKeymap: initialKeymap,
            },
          };
        }
        if (req.keymap?.setLayerBinding) {
          return {
            keymap: {
              setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
            },
          };
        }
        throw new Error(`Unexpected RPC request: ${JSON.stringify(req)}`);
      }
    );

    const toastErrorSpy = vi.spyOn(toast, "error");
    const backend = await ZmkFirmwareBackend.connect(makeMockTransport(), "USB");
    activeBackends.push(backend);

    function LiveKeyboardHarness() {
      const [doIt] = useUndoRedo();
      return (
        <BackendContext.Provider
          value={{
            backend,
            lockStatus: { locked: false, unlocking: false },
            unsaved: false,
            liveStatus: {},
            requestUnlock: () => {},
          }}
        >
          <UndoRedoContext.Provider value={doIt}>
            <Toaster position="bottom-right" />
            <Keyboard deviceName={backend.info.name} />
          </UndoRedoContext.Provider>
        </BackendContext.Provider>
      );
    }

    const { container } = render(<LiveKeyboardHarness />);

    await waitFor(() => {
      expect(
        container.querySelector('button[title^="Key #0:"]')
      ).not.toBeNull();
    });

    // Step 1: Click key 0 on Layer 0 (BASE) and change its binding so Immer
    // produces a new keymap and deep-freezes Layer 1's shared bindings array.
    const key0Button = container.querySelector<HTMLButtonElement>(
      'button[title^="Key #0:"]'
    );
    expect(key0Button).not.toBeNull();
    fireEvent.click(key0Button!);

    await waitFor(() => {
      expect(screen.getByText("Pos #0")).toBeTruthy();
    });

    const editorContainer = screen.getByText("Pos #0").closest(".flex-col");
    expect(editorContainer).not.toBeNull();

    const behaviorSelect = editorContainer!.querySelector("select");
    expect(behaviorSelect).not.toBeNull();
    fireEvent.change(behaviorSelect!, { target: { value: "2" } });

    await waitFor(() => {
      const selects = editorContainer!.querySelectorAll("select");
      expect(selects.length).toBe(2);
    });

    const param1Select = editorContainer!.querySelectorAll("select")[1];
    fireEvent.change(param1Select, { target: { value: "0" } });

    await waitFor(() => {
      expect(rpcMocks.call_rpc).toHaveBeenCalledWith(
        backend.getRpcConnection(),
        {
          keymap: {
            setLayerBinding: {
              layerId: 10,
              keyPosition: 0,
              binding: { behaviorId: 2, param1: 0, param2: 0 },
            },
          },
        }
      );
    });

    // Step 2: Switch to Layer 1 (NAV).
    const navOption = screen.getByRole("option", { name: "NAV" });
    fireEvent.click(navOption);

    await waitFor(() => {
      const key13 = container.querySelector<HTMLButtonElement>(
        'button[title^="Key #13:"]'
      );
      expect(key13?.title).toContain("Bluetooth");
    });

    // Step 3: Click key 13 (&bt BT_SEL 0) and change profile from 0 to 2.
    const key13Button = container.querySelector<HTMLButtonElement>(
      'button[title^="Key #13:"]'
    );
    expect(key13Button).not.toBeNull();
    fireEvent.click(key13Button!);

    await waitFor(() => {
      expect(screen.getByText("Pos #13")).toBeTruthy();
      expect(screen.getByText(/id=2 p1=0x1 p2=0x0/)).toBeTruthy();
    });

    const profileInput = screen.getByPlaceholderText("0–4") as HTMLInputElement;
    expect(profileInput.value).toBe("0");
    fireEvent.change(profileInput, { target: { value: "2" } });

    await waitFor(() => {
      expect(rpcMocks.call_rpc).toHaveBeenCalledWith(
        backend.getRpcConnection(),
        {
          keymap: {
            setLayerBinding: {
              layerId: 20,
              keyPosition: 13,
              binding: { behaviorId: 2, param1: 1, param2: 2 },
            },
          },
        }
      );
    });

    // Verify no error toast appeared and UI updated to p2=0x2.
    expect(toastErrorSpy).not.toHaveBeenCalled();
    expect(document.querySelector('[data-slot="toast"]')).toBeNull();
    await waitFor(() => {
      expect(screen.getByText(/id=2 p1=0x1 p2=0x2/)).toBeTruthy();
    });

    const updatedKey13 = container.querySelector<HTMLButtonElement>(
      'button[title^="Key #13:"]'
    );
    expect(updatedKey13?.title).toContain("param2=2 (0x2)");
    expect(profileInput.value).toBe("2");
  });

  it("handles undo/redo and recovers cleanly when doCb or undoCb rejects", async () => {
    let api: {
      doIt: (dc: DoCallback) => Promise<void>;
      undo: () => Promise<void>;
      redo: () => Promise<void>;
      reset: () => void;
    } | null = null;

    function UndoRedoHarness() {
      const [doIt, undo, redo, canUndo, canRedo, reset] = useUndoRedo();
      const [value, setValue] = useState(0);
      api = { doIt, undo, redo, reset };
      return (
        <div>
          <span data-testid="can-undo">{String(canUndo)}</span>
          <span data-testid="can-redo">{String(canRedo)}</span>
          <span data-testid="value">{value}</span>
          <button
            type="button"
            onClick={() => {
              void doIt(async () => {
                setValue((v) => v + 1);
                return async () => {
                  setValue((v) => v - 1);
                };
              });
            }}
          >
            Increment
          </button>
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => {
              void undo();
            }}
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={() => {
              void redo();
            }}
          >
            Redo
          </button>
        </div>
      );
    }

    render(<UndoRedoHarness />);
    expect(screen.getByTestId("can-undo").textContent).toBe("false");
    expect(screen.getByTestId("can-redo").textContent).toBe("false");

    // (a) Successful do -> undo -> redo cycle
    fireEvent.click(screen.getByRole("button", { name: "Increment" }));
    await waitFor(() => {
      expect(screen.getByTestId("value").textContent).toBe("1");
      expect(screen.getByTestId("can-undo").textContent).toBe("true");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(screen.getByTestId("value").textContent).toBe("0");
      expect(screen.getByTestId("can-undo").textContent).toBe("false");
      expect(screen.getByTestId("can-redo").textContent).toBe("true");
    });

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => {
      expect(screen.getByTestId("value").textContent).toBe("1");
      expect(screen.getByTestId("can-undo").textContent).toBe("true");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    // Reset before failure-recovery checks
    api!.reset();
    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("false");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    // (b) Failing doCb rejects -> canUndo stays false (not stuck locked) and
    // a subsequent doCb still succeeds and pushes to the undo stack.
    await expect(
      api!.doIt(async () => {
        throw new Error("RPC write failed");
      })
    ).rejects.toThrow("RPC write failed");

    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("false");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    let failFirstUndo = true;
    let undoAttempts = 0;
    await api!.doIt(async () => {
      return async () => {
        undoAttempts += 1;
        if (failFirstUndo) {
          failFirstUndo = false;
          throw new Error("Transient undo RPC failure");
        }
      };
    });

    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("true");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    // (c) Failing undoCb rejects -> stack stays intact, unlocked (canUndo true),
    // and retrying undo succeeds.
    await expect(api!.undo()).rejects.toThrow("Transient undo RPC failure");
    expect(undoAttempts).toBe(1);

    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("true");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    await api!.undo();
    expect(undoAttempts).toBe(2);

    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("false");
      expect(screen.getByTestId("can-redo").textContent).toBe("true");
    });
  });

  it("handles Bluetooth constant and range selection in BehaviorBindingPicker + ParameterValuePicker", async () => {
    const onBindingChanged = vi.fn();

    const { container } = render(
      <BehaviorBindingPicker
        binding={{ behaviorId: 1, param1: 0x070004, param2: 0 }}
        behaviors={[KEY_PRESS_BEHAVIOR, BLUETOOTH_BEHAVIOR]}
        layers={[{ id: 10, name: "BASE" }]}
        onBindingChanged={onBindingChanged}
      />
    );

    const behaviorSelect = container.querySelector("select") as HTMLSelectElement;
    expect(behaviorSelect.value).toBe("1");

    // Switch behavior from Key Press (1) to Bluetooth (2).
    fireEvent.change(behaviorSelect, { target: { value: "2" } });

    await waitFor(() => {
      expect(container.querySelectorAll("select").length).toBe(2);
    });

    const constantSelect = container.querySelectorAll(
      "select"
    )[1] as HTMLSelectElement;
    expect(constantSelect.value).toBe("");
    expect(within(constantSelect).getByText("Select...")).toBeTruthy();
    expect(onBindingChanged).not.toHaveBeenCalled();

    // Selecting the very first constant option (0 = Clear Current) emits immediately.
    fireEvent.change(constantSelect, { target: { value: "0" } });

    await waitFor(() => {
      expect(onBindingChanged).toHaveBeenCalledWith({
        behaviorId: 2,
        param1: 0,
        param2: 0,
      });
    });

    onBindingChanged.mockClear();

    // Select constant 1 (Select Profile) -> range input starts empty (""), not fake 0.
    fireEvent.change(constantSelect, { target: { value: "1" } });

    const rangeInput = (await screen.findByPlaceholderText(
      "0–4"
    )) as HTMLInputElement;
    expect(rangeInput.value).toBe("");
    expect(onBindingChanged).not.toHaveBeenCalled();

    // Clearing the range input does NOT emit NaN.
    fireEvent.change(rangeInput, { target: { value: "" } });
    expect(onBindingChanged).not.toHaveBeenCalled();

    // Entering 3 emits the valid Bluetooth profile binding.
    fireEvent.change(rangeInput, { target: { value: "3" } });

    await waitFor(() => {
      expect(onBindingChanged).toHaveBeenCalledWith({
        behaviorId: 2,
        param1: 1,
        param2: 3,
      });
    });

    // Clearing after entering a valid number also never emits NaN.
    onBindingChanged.mockClear();
    fireEvent.change(rangeInput, { target: { value: "" } });
    expect(onBindingChanged).not.toHaveBeenCalled();
  });

  it("guards protected safety keys until explicitly unlocked", async () => {
    const onBindingChanged = vi.fn();

    const { container } = render(
      <BehaviorBindingPicker
        binding={{ behaviorId: 3, param1: 0, param2: 0 }}
        behaviors={[
          KEY_PRESS_BEHAVIOR,
          STUDIO_UNLOCK_BEHAVIOR,
          TRANSPARENT_BEHAVIOR,
        ]}
        layers={[{ id: 10, name: "BASE" }]}
        guardEnabled={true}
        onBindingChanged={onBindingChanged}
      />
    );

    expect(screen.getByText("Protected Safety Binding")).toBeTruthy();

    const behaviorSelect = container.querySelector("select") as HTMLSelectElement;
    expect(behaviorSelect.disabled).toBe(true);

    const unlockButton = screen.getByRole("button", {
      name: /Unlock Key to Edit/i,
    });
    fireEvent.click(unlockButton);

    await waitFor(() => {
      expect(behaviorSelect.disabled).toBe(false);
    });

    fireEvent.change(behaviorSelect, { target: { value: "4" } });

    await waitFor(() => {
      expect(onBindingChanged).toHaveBeenCalledWith({
        behaviorId: 4,
        param1: 0,
        param2: 0,
      });
    });
  });

  it("renders browser-only tabs and ConnectModal browserOnly footer when /api/vmk/status returns 404", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    } as Response);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    render(<App />);

    // Wait for browser-only mode to activate after /api/vmk/status fails.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Keymap" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "UF2 Patcher" })).toBeTruthy();
    });

    expect(screen.queryByRole("button", { name: /Behaviors/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Build & Flash/i })).toBeNull();

    // Open ConnectModal from the LiveKeymapGuide button.
    const connectButton = screen.getByRole("button", {
      name: /Connect Keyboard/i,
    });
    fireEvent.click(connectButton);

    await waitFor(() => {
      const dialog = document.querySelector("dialog[open]");
      expect(dialog).not.toBeNull();
      expect(
        within(dialog as HTMLElement).getByText(
          /open UF2 Patcher \(Build & Flash requires the desktop app\)/i
        )
      ).toBeTruthy();
    });

    expect(screen.queryByText(/use Build & Flash directly/i)).toBeNull();
  });

  it("serializes doIt behind a pending undo and clears redo history cleanly", async () => {
    let api: {
      doIt: (dc: DoCallback) => Promise<void>;
      undo: () => Promise<void>;
      redo: () => Promise<void>;
    } | null = null;

    function SerializedUndoHarness() {
      const [doIt, undo, redo, canUndo, canRedo] = useUndoRedo();
      api = { doIt, undo, redo };
      return (
        <div>
          <span data-testid="can-undo">{String(canUndo)}</span>
          <span data-testid="can-redo">{String(canRedo)}</span>
        </div>
      );
    }

    render(<SerializedUndoHarness />);

    const events: string[] = [];
    let markUndoAStarted: () => void = () => {};
    const undoAStarted = new Promise<void>((resolve) => {
      markUndoAStarted = resolve;
    });
    let releaseUndoA: () => void = () => {};
    const undoAGate = new Promise<void>((resolve) => {
      releaseUndoA = resolve;
    });

    await api!.doIt(async () => {
      events.push("doA");
      return async () => {
        events.push("undoA-start");
        markUndoAStarted();
        await undoAGate;
        events.push("undoA-end");
      };
    });

    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("true");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    // Start slow undo for edit A and wait until undoA is actively pending.
    const undoPromise = api!.undo();
    await undoAStarted;
    expect(events).toEqual(["doA", "undoA-start"]);

    // Queue edit B while undoA is still pending; B must wait for undoA to finish.
    const doBPromise = api!.doIt(async () => {
      events.push("doB");
      return async () => {
        events.push("undoB");
      };
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual(["doA", "undoA-start"]);

    releaseUndoA();
    await Promise.all([undoPromise, doBPromise]);

    expect(events).toEqual(["doA", "undoA-start", "undoA-end", "doB"]);
    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("true");
      expect(screen.getByTestId("can-redo").textContent).toBe("false");
    });

    // Next undo must revert B (not A) and move B to the redo stack.
    await api!.undo();
    expect(events).toEqual(["doA", "undoA-start", "undoA-end", "doB", "undoB"]);
    await waitFor(() => {
      expect(screen.getByTestId("can-undo").textContent).toBe("false");
      expect(screen.getByTestId("can-redo").textContent).toBe("true");
    });
  });

  it("inserts an added layer at its returned index and routes key edits to its layerId", async () => {
    const behaviorsById: Record<number, GetBehaviorDetailsResponse> = {
      1: KEY_PRESS_BEHAVIOR,
      4: TRANSPARENT_BEHAVIOR,
    };
    const physicalLayout = makePhysicalLayout(16);
    const initialKeymap: Keymap = {
      layers: [makeLayer(10, "BASE"), makeLayer(20, "NAV")],
      availableLayers: 8,
      maxLayerNameLength: 16,
    };

    rpcMocks.create_rpc_connection.mockResolvedValueOnce(makeMockConnection());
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
            behaviors: {
              listAllBehaviors: {
                behaviors: [1, 4],
              },
            },
          };
        }
        if (req.behaviors?.getBehaviorDetails) {
          const id = req.behaviors.getBehaviorDetails.behaviorId;
          return {
            behaviors: {
              getBehaviorDetails: behaviorsById[id],
            },
          };
        }
        if (req.keymap?.getKeymap) {
          return {
            keymap: {
              getKeymap: initialKeymap,
            },
          };
        }
        if (req.keymap?.addLayer) {
          return {
            keymap: {
              addLayer: {
                ok: {
                  index: 0,
                  layer: makeLayer(30, "PREPENDED"),
                },
              },
            },
          };
        }
        if (req.keymap?.setLayerBinding) {
          return {
            keymap: {
              setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
            },
          };
        }
        throw new Error(`Unexpected RPC request: ${JSON.stringify(req)}`);
      }
    );

    const backend = await ZmkFirmwareBackend.connect(makeMockTransport(), "USB");
    activeBackends.push(backend);

    function AddLayerHarness() {
      const [doIt] = useUndoRedo();
      return (
        <BackendContext.Provider
          value={{
            backend,
            lockStatus: { locked: false, unlocking: false },
            unsaved: false,
            liveStatus: {},
            requestUnlock: () => {},
          }}
        >
          <UndoRedoContext.Provider value={doIt}>
            <Keyboard deviceName={backend.info.name} />
          </UndoRedoContext.Provider>
        </BackendContext.Provider>
      );
    }

    const { container } = render(<AddLayerHarness />);

    await waitFor(() => {
      expect(
        container.querySelector('button[title^="Key #0:"]')
      ).not.toBeNull();
    });

    const layerList = screen.getByRole("listbox", { name: "Keymap Layer" });
    expect(
      within(layerList)
        .getAllByRole("option")
        .map((el) => el.textContent?.trim())
    ).toEqual(["BASE", "NAV"]);

    const layerHeaderButtons =
      screen.getByText("Layers").parentElement?.querySelectorAll("button") ??
      [];
    expect(layerHeaderButtons.length).toBeGreaterThanOrEqual(2);
    const addLayerButton = layerHeaderButtons[
      layerHeaderButtons.length - 1
    ] as HTMLButtonElement;
    expect(addLayerButton.disabled).toBe(false);
    fireEvent.click(addLayerButton);

    await waitFor(() => {
      const options = within(layerList).getAllByRole("option");
      expect(options.map((el) => el.textContent?.trim())).toEqual([
        "PREPENDED",
        "BASE",
        "NAV",
      ]);
      expect(options[0].getAttribute("aria-selected")).toBe("true");
    });

    // Editing key 0 on newly selected layer 0 must target layerId 30.
    const key0Button = container.querySelector<HTMLButtonElement>(
      'button[title^="Key #0:"]'
    );
    expect(key0Button).not.toBeNull();
    fireEvent.click(key0Button!);

    await waitFor(() => {
      expect(screen.getByText("Pos #0")).toBeTruthy();
    });

    const editorContainer = screen.getByText("Pos #0").closest(".flex-col");
    expect(editorContainer).not.toBeNull();

    const behaviorSelect = editorContainer!.querySelector(
      "select"
    ) as HTMLSelectElement | null;
    expect(behaviorSelect).not.toBeNull();
    fireEvent.change(behaviorSelect!, { target: { value: "4" } });

    await waitFor(() => {
      expect(rpcMocks.call_rpc).toHaveBeenCalledWith(
        backend.getRpcConnection(),
        {
          keymap: {
            setLayerBinding: {
              layerId: 30,
              keyPosition: 0,
              binding: { behaviorId: 4, param1: 0, param2: 0 },
            },
          },
        }
      );
    });
  });

  it("keeps partially applied snapshot restores undoable when a later key fails", async () => {
    const behaviorsById: Record<number, GetBehaviorDetailsResponse> = {
      1: KEY_PRESS_BEHAVIOR,
    };
    const physicalLayout = makePhysicalLayout(16);
    const initialLayer = makeLayer(10, "BASE");
    const initialKeymap: Keymap = {
      layers: [initialLayer],
      availableLayers: 8,
      maxLayerNameLength: 16,
    };

    const setBindingCalls: Array<{
      layerId: number;
      keyPosition: number;
      binding: BehaviorBinding;
    }> = [];

    rpcMocks.create_rpc_connection.mockResolvedValueOnce(makeMockConnection());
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
            behaviors: {
              listAllBehaviors: {
                behaviors: [1],
              },
            },
          };
        }
        if (req.behaviors?.getBehaviorDetails) {
          const id = req.behaviors.getBehaviorDetails.behaviorId;
          return {
            behaviors: {
              getBehaviorDetails: behaviorsById[id],
            },
          };
        }
        if (req.keymap?.getKeymap) {
          return {
            keymap: {
              getKeymap: initialKeymap,
            },
          };
        }
        if (req.keymap?.setLayerBinding) {
          const { layerId, keyPosition, binding } = req.keymap.setLayerBinding;
          if (!binding) {
            throw new Error("Missing binding in setLayerBinding request");
          }
          setBindingCalls.push({
            layerId,
            keyPosition,
            binding: { ...binding },
          });
          if (keyPosition === 1 && binding.param1 === 0x070007) {
            return {
              keymap: {
                setLayerBinding:
                  SetLayerBindingResponse.SET_LAYER_BINDING_RESP_INVALID_PARAMETERS,
              },
            };
          }
          return {
            keymap: {
              setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
            },
          };
        }
        throw new Error(`Unexpected RPC request: ${JSON.stringify(req)}`);
      }
    );

    const toastErrorSpy = vi.spyOn(toast, "error");
    const backend = await ZmkFirmwareBackend.connect(makeMockTransport(), "USB");
    activeBackends.push(backend);

    function SnapshotRestoreHarness() {
      const [doIt, undo, , canUndo] = useUndoRedo();
      return (
        <BackendContext.Provider
          value={{
            backend,
            lockStatus: { locked: false, unlocking: false },
            unsaved: false,
            liveStatus: {},
            requestUnlock: () => {},
          }}
        >
          <UndoRedoContext.Provider value={doIt}>
            <button
              type="button"
              disabled={!canUndo}
              onClick={() => {
                void undo();
              }}
            >
              Undo
            </button>
            <Toaster position="bottom-right" />
            <Keyboard deviceName={backend.info.name} />
          </UndoRedoContext.Provider>
        </BackendContext.Provider>
      );
    }

    const { container } = render(<SnapshotRestoreHarness />);

    await waitFor(() => {
      expect(
        container.querySelector('button[title^="Key #0:"]')
      ).not.toBeNull();
    });

    const snapshot: StudioSnapshot = {
      device: "Mock ZMK Board",
      saved_at: "2026-12-05T00:00:00.000Z",
      behavior_ids: [1],
      behaviors: {
        1: {
          id: KEY_PRESS_BEHAVIOR.id,
          displayName: KEY_PRESS_BEHAVIOR.displayName,
          metadata: KEY_PRESS_BEHAVIOR.metadata,
        },
      },
      layers: [
        {
          id: 10,
          name: "BASE",
          bindings: initialLayer.bindings.map((b, i) => ({
            behavior_id: b.behaviorId,
            param1: i === 0 ? 0x070006 : i === 1 ? 0x070007 : b.param1,
            param2: b.param2,
          })),
        },
      ],
    };

    const snapshotJson = JSON.stringify(snapshot);
    const snapshotFile = new File([snapshotJson], "snap.json", {
      type: "application/json",
    });
    Object.defineProperty(snapshotFile, "text", {
      value: async () => snapshotJson,
    });

    const fileInput = container.querySelector<HTMLInputElement>(
      'input[type="file"][accept="application/json,.json"]'
    );
    expect(fileInput).not.toBeNull();
    fireEvent.change(fileInput!, {
      target: { files: [snapshotFile] },
    });

    const restoreButton = await screen.findByRole("button", {
      name: /Restore Layer \(2\)/i,
    });
    fireEvent.click(restoreButton);

    const dialog = await screen.findByRole("dialog");
    const confirmButton = within(dialog).getByRole("button", {
      name: "Restore Layer",
    });
    fireEvent.click(confirmButton);

    const undoButton = screen.getByRole("button", {
      name: "Undo",
    }) as HTMLButtonElement;

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalled();
      expect(undoButton.disabled).toBe(false);
    });

    // Key 0 applied (C / 0x70006), while Key 1 failed and stayed unchanged (B / 0x70005).
    const key0AfterRestore = container.querySelector<HTMLButtonElement>(
      'button[title^="Key #0:"]'
    );
    const key1AfterRestore = container.querySelector<HTMLButtonElement>(
      'button[title^="Key #1:"]'
    );
    expect(key0AfterRestore?.title).toContain("0x70006");
    expect(key0AfterRestore?.textContent).toContain("C");
    expect(key1AfterRestore?.title).toContain("0x70005");
    expect(key1AfterRestore?.textContent).toContain("B");

    // Clicking Undo must revert only key 0 back to its original binding (A / 0x70004).
    const callsBeforeUndo = setBindingCalls.length;
    fireEvent.click(undoButton);

    await waitFor(() => {
      expect(setBindingCalls.length).toBe(callsBeforeUndo + 1);
      expect(undoButton.disabled).toBe(true);
    });

    expect(setBindingCalls.slice(callsBeforeUndo)).toEqual([
      {
        layerId: 10,
        keyPosition: 0,
        binding: { behaviorId: 1, param1: 0x070004, param2: 0 },
      },
    ]);

    await waitFor(() => {
      const key0AfterUndo = container.querySelector<HTMLButtonElement>(
        'button[title^="Key #0:"]'
      );
      expect(key0AfterUndo?.title).toContain("0x70004");
      expect(key0AfterUndo?.textContent).toContain("A");
    });
  });
});
