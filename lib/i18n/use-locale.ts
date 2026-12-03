import { useSyncExternalStore } from "react";

import { getLocale, subscribeLocale, type AppLocale } from "./index";

/** The active locale; re-renders when it changes (development pseudo-locale toggle). */
export function useLocale(): AppLocale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}
