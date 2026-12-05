import { useCallback, useEffect, useRef } from "react";
import { credentialAdmission } from "../lib/credential-admission";

/** Affinity only: the API still derives and authorizes the actor from its session. */
export function useSafetyActionScope(
  actorId: number | null,
  resource: string,
  enabled = true,
) {
  const active = useRef<{
    actorId: number;
    resource: string;
    token: symbol;
  } | null>(null);
  useEffect(() => {
    if (!actorId || !enabled) {
      active.current = null;
      return;
    }
    const scope = { actorId, resource, token: Symbol("safety mount") };
    active.current = scope;
    return () => {
      if (active.current === scope) active.current = null;
    };
  }, [actorId, resource, enabled]);
  const capture = useCallback(() => {
    const scope = active.current;
    const admission = credentialAdmission.getSnapshot();
    return scope && admission.admitted
      ? { ...scope, generation: admission.generation }
      : null;
  }, []);
  const isCurrent = useCallback((scope: ReturnType<typeof capture>) => {
    return (
      !!scope &&
      active.current?.token === scope.token &&
      credentialAdmission.isGenerationAdmitted(scope.generation)
    );
  }, []);
  return { capture, isCurrent };
}
