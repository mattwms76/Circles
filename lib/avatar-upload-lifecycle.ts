export type AvatarUpload = { url: string; actorId: number };
/** Owns only NEW, unclaimed uploads. Existing avatars never enter this controller. */
export function createAvatarUploadLifecycle(
  discard: (upload: AvatarUpload) => Promise<unknown>,
) {
  let current: AvatarUpload | null = null;
  let generation = 0;
  let closed = false;
  const pending = new Set<Promise<unknown>>();
  function dispose(upload: AvatarUpload) {
    const work = discard(upload).catch(() => undefined);
    pending.add(work);
    void work.finally(() => pending.delete(work));
  }
  return {
    begin() {
      return ++generation;
    },
    adopt(upload: AvatarUpload, ticket: number): boolean {
      if (closed || ticket !== generation) {
        dispose(upload);
        return false;
      }
      if (current && current.url !== upload.url) dispose(current);
      current = upload;
      return true;
    },
    /** Successful save claims this reference; stale saves must not claim a replacement. */
    claimed(url: string) {
      if (current?.url === url) current = null;
    },
    clear() {
      ++generation;
      if (current) dispose(current);
      current = null;
    },
    close() {
      closed = true;
      ++generation;
      if (current) dispose(current);
      current = null;
    },
    reopen() {
      closed = false;
    },
    async drain() {
      await Promise.all([...pending]);
    },
  };
}
