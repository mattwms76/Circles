export type Remediation11ProfileEditorSnapshot = {
  scope: string;
  generation: number;
  revision: number;
};

/** Event-only ownership: changing a draft or closing an editor retires old saves. */
export function createRemediation11ProfileEditorOwnership() {
  let generation = 0;
  let current: Remediation11ProfileEditorSnapshot | null = null;
  const matchesSession = (snapshot: Remediation11ProfileEditorSnapshot) =>
    current?.scope === snapshot.scope &&
    current.generation === snapshot.generation;

  return {
    open(scope: string): Remediation11ProfileEditorSnapshot {
      current = { scope, generation: ++generation, revision: 0 };
      return { ...current };
    },
    capture(
      session: Remediation11ProfileEditorSnapshot,
    ): Remediation11ProfileEditorSnapshot | null {
      return matchesSession(session) && current ? { ...current } : null;
    },
    changeDraft(session: Remediation11ProfileEditorSnapshot): void {
      if (matchesSession(session) && current) {
        current = { ...current, revision: current.revision + 1 };
      }
    },
    isCurrent(snapshot: Remediation11ProfileEditorSnapshot): boolean {
      return (
        matchesSession(snapshot) && current?.revision === snapshot.revision
      );
    },
    close(session?: Remediation11ProfileEditorSnapshot): void {
      if (!session || matchesSession(session)) current = null;
    },
  };
}
