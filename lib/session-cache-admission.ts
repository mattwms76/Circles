/** Never expose a replacement actor until both account-state/cache fences settle. */
export async function admitActorAfterPrivateCacheCleanup(options: {
  resetActorState: () => Promise<void>;
  clearPrivateImageCaches: () => Promise<void>;
  isCurrent: () => boolean;
  admit: () => void;
}): Promise<boolean> {
  await Promise.all([
    options.resetActorState(),
    options.clearPrivateImageCaches(),
  ]);
  if (!options.isCurrent()) return false;
  options.admit();
  return true;
}
