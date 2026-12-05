import React, { SetStateAction, useContext, useEffect, useState } from "react";
import { ConnectionContext } from "./ConnectionContext";

import { call_rpc } from "./logging";

import { Request, RequestResponse } from "@zmkfirmware/zmk-studio-ts-client";
import { LockStateContext } from "./LockStateContext";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";

export function useConnectedDeviceData<T>(
  req: Omit<Request, "requestId">,
  response_mapper: (resp: RequestResponse) => T | undefined,
  requireUnlock?: boolean,
  enabled = true
): [T | undefined, React.Dispatch<SetStateAction<T | undefined>>] {
  let connection = useContext(ConnectionContext);
  let lockState = useContext(LockStateContext);
  let [data, setData] = useState<T | undefined>(undefined);

  useEffect(
    () => {
      if (
        !enabled ||
        !connection.conn ||
        (requireUnlock &&
          lockState != LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED)
      ) {
        setData(undefined);
        return;
      }

      async function startRequest() {
        setData(undefined);
        if (!connection.conn) {
          return;
        }

        try {
          let response = response_mapper(await call_rpc(connection.conn, req));

          if (!ignore) {
            setData(response);
          }
        } catch {
          if (!ignore) {
            setData(undefined);
          }
        }
      }

      let ignore = false;
      startRequest();

      return () => {
        ignore = true;
      };
    },
    requireUnlock
      ? [connection, requireUnlock, lockState, enabled]
      : [connection, requireUnlock, enabled]
  );

  return [data, setData];
}
