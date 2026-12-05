import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { credentialAdmission } from "../lib/credential-admission";
import type { OutboxActor } from "../lib/text-outbox";

export function useWriteActor(actorId: number | undefined) {
  const [admission, setAdmission] = useState(() =>
    credentialAdmission.getSnapshot(),
  );
  const current = useRef<OutboxActor | null>(null);
  useEffect(
    () =>
      credentialAdmission.subscribe(() =>
        setAdmission(credentialAdmission.getSnapshot()),
      ),
    [],
  );
  useLayoutEffect(() => {
    current.current =
      actorId && admission.hydrated && admission.admitted
        ? { actorId, credentialGeneration: admission.generation }
        : null;
    return () => {
      current.current = null;
    };
  }, [actorId, admission.generation, admission.hydrated, admission.admitted]);
  const capture = useCallback(() => {
    const actor = current.current;
    return actor &&
      credentialAdmission.isGenerationAdmitted(actor.credentialGeneration)
      ? { ...actor }
      : null;
  }, []);
  const isCurrent = useCallback((actor: OutboxActor) => {
    const value = current.current;
    return (
      value?.actorId === actor.actorId &&
      value.credentialGeneration === actor.credentialGeneration &&
      credentialAdmission.isGenerationAdmitted(actor.credentialGeneration)
    );
  }, []);
  return useMemo(
    () => ({
      capture,
      isCurrent,
      generation: admission.generation,
      admitted: admission.admitted && admission.hydrated,
    }),
    [
      capture,
      isCurrent,
      admission.generation,
      admission.admitted,
      admission.hydrated,
    ],
  );
}
