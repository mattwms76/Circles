import type { QueryClient } from "@tanstack/react-query";
import React from "react";
import * as ReactNative from "react-native";
import type { StatusTone } from "@/lib/status-announcement";

export type GlobalNotice = {
  message: string;
  tone: StatusTone;
};

export function currentWindowWidth(): number {
  // Minimal source-equivalent test mocks can omit Dimensions; Expo supplies it
  // on device and web, where it follows rotations and responsive Preview size.
  if (!("Dimensions" in ReactNative)) return 0;
  const width = ReactNative.Dimensions.get("window").width;
  return Number.isFinite(width) ? Math.max(0, width) : 0;
}

export type CirclesProviderProps = {
  children: React.ReactNode;
  queryClient: QueryClient;
  resetProtectedNavigation: () => void;
};
