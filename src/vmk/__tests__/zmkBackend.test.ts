import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { produce } from "immer";
import type {
  Notification,
  Request,
  RequestResponse,
  RpcConnection,
} from "@zmkfirmware/zmk-studio-ts-client";
import {
  SetLayerBindingResponse,
  type BehaviorBinding,
  type Keymap,
  type Layer,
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

vi.mock("../../rpc/logging", () => ({
  call_rpc: rpcMocks.call_rpc,
}));

import { ZmkFirmwareBackend } from "../backends/zmkBackend";

function makeBinding(param1: number, behaviorId = 1, param2 = 0): BehaviorBinding {
  return { behaviorId, param1, param2 };
}

function makeLayer(id: number, name: string, keyCount = 16): Layer {
  return {
    id,
    name,
    bindings: Array.from({ length: keyCount }, (_, i) => makeBinding(i)),
  };
}

function makeKeymap(layers: Layer[]): Keymap {
  return {
    layers,
    availableLayers: 8,
    maxLayerNameLength: 16,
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

async function connectBackend(): Promise<ZmkFirmwareBackend> {
  rpcMocks.create_rpc_connection.mockResolvedValueOnce(makeMockConnection());
  rpcMocks.call_rpc.mockResolvedValueOnce({
    core: {
      getDeviceInfo: {
        name: "Mock ZMK Board",
        serialNumber: new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
      },
    },
  });

  const backend = await ZmkFirmwareBackend.connect(makeMockTransport(), "USB");
  activeBackends.push(backend);
  return backend;
}

beforeEach(() => {
  rpcMocks.create_rpc_connection.mockReset();
  rpcMocks.call_rpc.mockReset();
});

afterEach(async () => {
  for (const backend of activeBackends.splice(0)) {
    await backend.disconnect();
  }
});

describe("ZmkFirmwareBackend", () => {
  it("does not throw when setBinding runs after Immer freezes a shared layer bindings array", async () => {
    const backend = await connectBackend();
    const initialKeymap = makeKeymap([
      makeLayer(10, "Base"),
      makeLayer(20, "Nav"),
    ]);

    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: { getKeymap: initialKeymap },
    });
    const keymap = await backend.getKeymap();

    // Simulate Keyboard.tsx updating layer 0 with Immer, which structurally shares
    // and deep-freezes layer 1 and its bindings array.
    const afterLayer0Edit = produce(keymap, (draft) => {
      draft.layers[0].bindings[0] = makeBinding(101);
    });
    expect(Object.isFrozen(afterLayer0Edit.layers[1].bindings)).toBe(true);
    expect(Object.isFrozen(keymap.layers[1].bindings)).toBe(true);

    const newBinding = makeBinding(213);
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: {
        setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
      },
    });

    await expect(backend.setBinding(1, 13, newBinding)).resolves.toBeUndefined();
    expect(rpcMocks.call_rpc).toHaveBeenLastCalledWith(
      backend.getRpcConnection(),
      {
        keymap: {
          setLayerBinding: {
            layerId: 20,
            keyPosition: 13,
            binding: newBinding,
          },
        },
      }
    );
  });

  it("supports repeated edits to the same key and layer after Immer freezes state", async () => {
    const backend = await connectBackend();
    const initialKeymap = makeKeymap([
      makeLayer(5, "Base"),
      makeLayer(15, "Sym"),
    ]);

    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: { getKeymap: initialKeymap },
    });
    let state = await backend.getKeymap();

    const edits: Array<{ layerIndex: number; keyPosition: number; binding: BehaviorBinding }> = [
      { layerIndex: 1, keyPosition: 13, binding: makeBinding(301) },
      { layerIndex: 1, keyPosition: 13, binding: makeBinding(302) },
      { layerIndex: 1, keyPosition: 13, binding: makeBinding(303) },
    ];

    for (const edit of edits) {
      state = produce(state, (draft) => {
        draft.layers[edit.layerIndex].bindings[edit.keyPosition] = edit.binding;
      });
      expect(Object.isFrozen(state.layers[1].bindings)).toBe(true);

      rpcMocks.call_rpc.mockResolvedValueOnce({
        keymap: {
          setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
        },
      });

      await expect(
        backend.setBinding(edit.layerIndex, edit.keyPosition, edit.binding)
      ).resolves.toBeUndefined();

      expect(rpcMocks.call_rpc).toHaveBeenLastCalledWith(
        backend.getRpcConnection(),
        {
          keymap: {
            setLayerBinding: {
              layerId: 15,
              keyPosition: 13,
              binding: edit.binding,
            },
          },
        }
      );
    }
  });

  it("keeps layerIds synchronized across addLayer, removeLayer, restoreLayer, and moveLayer", async () => {
    const backend = await connectBackend();
    const layerA = makeLayer(10, "Base");
    const layerB = makeLayer(20, "Lower");
    const layerC = makeLayer(30, "Raise");

    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: { getKeymap: makeKeymap([layerA, layerB]) },
    });
    await backend.getKeymap();

    // addLayer inserts layerC (id 30) at index 1 -> [10, 30, 20]
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: { addLayer: { ok: { index: 1, layer: layerC } } },
    });
    await backend.addLayer();

    const bindingAfterAdd = makeBinding(401);
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: {
        setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
      },
    });
    await backend.setBinding(1, 2, bindingAfterAdd);
    expect(rpcMocks.call_rpc).toHaveBeenLastCalledWith(
      backend.getRpcConnection(),
      {
        keymap: {
          setLayerBinding: {
            layerId: 30,
            keyPosition: 2,
            binding: bindingAfterAdd,
          },
        },
      }
    );

    // removeLayer removes index 0 (id 10) -> [30, 20]
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: { removeLayer: { ok: {} } },
    });
    await backend.removeLayer(0);

    const bindingAfterRemove = makeBinding(402);
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: {
        setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
      },
    });
    await backend.setBinding(1, 3, bindingAfterRemove);
    expect(rpcMocks.call_rpc).toHaveBeenLastCalledWith(
      backend.getRpcConnection(),
      {
        keymap: {
          setLayerBinding: {
            layerId: 20,
            keyPosition: 3,
            binding: bindingAfterRemove,
          },
        },
      }
    );

    // restoreLayer inserts id 10 at index 1 -> [30, 10, 20]
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: { restoreLayer: { ok: layerA } },
    });
    await backend.restoreLayer(10, 1);

    const bindingAfterRestore = makeBinding(403);
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: {
        setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
      },
    });
    await backend.setBinding(1, 4, bindingAfterRestore);
    expect(rpcMocks.call_rpc).toHaveBeenLastCalledWith(
      backend.getRpcConnection(),
      {
        keymap: {
          setLayerBinding: {
            layerId: 10,
            keyPosition: 4,
            binding: bindingAfterRestore,
          },
        },
      }
    );

    // moveLayer returns reordered keymap [20, 30, 10]
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: { moveLayer: { ok: makeKeymap([layerB, layerC, layerA]) } },
    });
    await backend.moveLayer(2, 0);

    const bindingAfterMove = makeBinding(404);
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: {
        setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
      },
    });
    await backend.setBinding(0, 5, bindingAfterMove);
    expect(rpcMocks.call_rpc).toHaveBeenLastCalledWith(
      backend.getRpcConnection(),
      {
        keymap: {
          setLayerBinding: {
            layerId: 20,
            keyPosition: 5,
            binding: bindingAfterMove,
          },
        },
      }
    );

    // Also verify index 2 maps to id 10 after moveLayer
    const bindingAfterMoveTail = makeBinding(405);
    rpcMocks.call_rpc.mockResolvedValueOnce({
      keymap: {
        setLayerBinding: SetLayerBindingResponse.SET_LAYER_BINDING_RESP_OK,
      },
    });
    await backend.setBinding(2, 6, bindingAfterMoveTail);
    expect(rpcMocks.call_rpc).toHaveBeenLastCalledWith(
      backend.getRpcConnection(),
      {
        keymap: {
          setLayerBinding: {
            layerId: 10,
            keyPosition: 6,
            binding: bindingAfterMoveTail,
          },
        },
      }
    );
  });
});
