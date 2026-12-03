import { useSyncExternalStore } from "react";
import {
  getConnectivity,
  subscribeConnectivity,
  type ConnectivityState,
} from "../lib/connectivity";

/**
 * Reads the shared connectivity hint. `unknown` means "not probed yet" and must never be treated
 * as offline: the first paint would otherwise claim a problem that does not exist.
 */
export function useConnectivity(): ConnectivityState {
  return useSyncExternalStore(
    subscribeConnectivity,
    getConnectivity,
    getConnectivity,
  );
}
