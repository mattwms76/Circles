import { useEffect } from "react";
import * as ReactNative from "react-native";
import { credentialAdmission } from "../../lib/credential-admission";
import type { useCirclesState } from "./use-circles-state";

export function useCirclesEnvironment(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    | "credentialAdmissionSnapshot"
    | "setCredentialAdmissionSnapshot"
    | "setWindowWidth"
  >,
) {
  const {
    credentialAdmissionSnapshot,
    setCredentialAdmissionSnapshot,
    setWindowWidth,
  } = ctx;
  useEffect(() => {
    if (!("Dimensions" in ReactNative)) return;
    const subscription = ReactNative.Dimensions.addEventListener(
      "change",
      ({ window }: { window: { width: number } }) =>
        setWindowWidth(Math.max(0, window.width)),
    );
    return () => subscription.remove();
  }, [setWindowWidth]);
  useEffect(() => {
    const unsubscribe = credentialAdmission.subscribe(() => {
      setCredentialAdmissionSnapshot(credentialAdmission.getSnapshot());
    });
    return unsubscribe;
  }, [setCredentialAdmissionSnapshot]);
  const credentialAdmissionBlocks =
    credentialAdmissionSnapshot.hydrated &&
    !credentialAdmissionSnapshot.admitted;

  return { credentialAdmissionBlocks };
}
