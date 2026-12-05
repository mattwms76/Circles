import type { LiveApi } from "../components/live-media-shared";

/** Affinity is checked by the API; this client fence also prevents old async work from dispatching. */
export function createActorBoundLiveApi(
  api: LiveApi,
  actor: { id: number | null; credentialGeneration: number },
  isCredentialCurrent: (generation: number) => boolean,
): LiveApi {
  const guard = () => {
    if (actor.id === null || !isCredentialCurrent(actor.credentialGeneration))
      throw new Error(
        "Live session credentials changed. Reopen this live moment.",
      );
  };
  const bind =
    <I extends object, O>(method: (input: I) => Promise<O>) =>
    async (input: I): Promise<O> => {
      guard();
      const result = await method({ ...input, viewerScope: actor.id });
      guard();
      return result;
    };
  return {
    live: {
      join: { mutate: bind((input) => api.live.join.mutate(input)) },
      relay: { query: bind((input) => api.live.relay.query(input)) },
      peerAuthority: {
        query: bind((input) => api.live.peerAuthority.query(input)),
      },
      leave: { mutate: bind((input) => api.live.leave.mutate(input)) },
      end: { mutate: bind((input) => api.live.end.mutate(input)) },
      heartbeat: { mutate: bind((input) => api.live.heartbeat.mutate(input)) },
      signals: { query: bind((input) => api.live.signals.query(input)) },
      signal: { mutate: bind((input) => api.live.signal.mutate(input)) },
    },
  };
}
