import { createContext } from "react";
import type {
  BackendLiveStatus,
  BackendLockStatus,
  FirmwareBackend,
} from "./types";

export interface BackendContextValue {
  backend: FirmwareBackend | null;
  lockStatus: BackendLockStatus;
  unsaved: boolean;
  liveStatus: BackendLiveStatus;
  requestUnlock: () => void;
}

export const DEFAULT_LOCK_STATUS: BackendLockStatus = {
  locked: true,
  unlocking: false,
};

export const BackendContext = createContext<BackendContextValue>({
  backend: null,
  lockStatus: DEFAULT_LOCK_STATUS,
  unsaved: false,
  liveStatus: {},
  requestUnlock: () => {},
});
