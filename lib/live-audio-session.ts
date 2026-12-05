export type LiveAudioRuntime = {
  startAudioSession(): Promise<void>;
  stopAudioSession(): Promise<void>;
};

/** A delayed old cleanup cannot stop a replacement native audio lease. No provider authority lives here. */
export function createLiveAudioSessionCoordinator() {
  let users = 0;
  let tail = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  return {
    acquire(runtime: LiveAudioRuntime): Promise<() => Promise<void>> {
      return serialize(async () => {
        if (users === 0) await runtime.startAudioSession();
        users += 1;
        let released = false;
        return () =>
          serialize(async () => {
            if (released) return;
            released = true;
            users -= 1;
            if (users === 0) await runtime.stopAudioSession();
          });
      });
    },
  };
}
export const liveAudioSessionCoordinator = createLiveAudioSessionCoordinator();
