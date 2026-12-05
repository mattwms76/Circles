import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { credentialAdmission } from "../lib/credential-admission";

export type UiOperation = {
  actorId: number | null;
  resource: string;
  mount: number;
  credentialGeneration: number;
};

/** Capture at the initiating press; recheck after every await, before transport and side effects. */
export function useScopedUiOperation(actorId: number | null, resource: string) {
  const active = useRef<{
    actorId: number | null;
    resource: string;
    mount: number;
  } | null>(null);
  const sequence = useRef(0);
  useLayoutEffect(() => {
    active.current = { actorId, resource, mount: ++sequence.current };
    return () => {
      active.current = null;
    };
  }, [actorId, resource]);
  const capture = useCallback((): UiOperation | null => {
    const value = active.current;
    const credential = credentialAdmission.getSnapshot();
    if (!value || !credential.admitted || !credential.hydrated) return null;
    return { ...value, credentialGeneration: credential.generation };
  }, []);
  const isCurrent = useCallback((operation: UiOperation): boolean => {
    const value = active.current;
    return (
      !!value &&
      value.actorId === operation.actorId &&
      value.resource === operation.resource &&
      value.mount === operation.mount &&
      credentialAdmission.isGenerationAdmitted(operation.credentialGeneration)
    );
  }, []);
  return useMemo(() => ({ capture, isCurrent }), [capture, isCurrent]);
}
