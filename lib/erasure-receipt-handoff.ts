import { profileSessionStorage } from "./profile-session-storage";
import {
  AUTH_CAPABILITY_PATTERN,
  type ProviderErasureReceipt,
} from "../shared/auth-lifecycle";
const KEY = "circles.erasure.handoff.v1";
type Handoff = {
  actorId: number;
  credentialGeneration: number;
  expiresAt: number;
  value: ProviderErasureReceipt;
};
export async function captureErasureReceipt(
  value: ProviderErasureReceipt,
  actorId: number,
  credentialGeneration: number,
  isCurrent: () => boolean,
) {
  if (
    !AUTH_CAPABILITY_PATTERN.test(value.receipt) ||
    !value.localDeleted ||
    !isCurrent()
  )
    throw new Error("Erasure receipt unavailable");
  const serialized = JSON.stringify({
    actorId,
    credentialGeneration,
    expiresAt: Date.now() + 10 * 60_000,
    value,
  });
  await profileSessionStorage.set(KEY, serialized);
  if (!isCurrent()) await profileSessionStorage.removeIfEqual(KEY, serialized);
}
/** Called by the dedicated route only. The one logout generation is consumed once, not globally cached. */
export async function receiveErasureReceipt(
  actorId: number | null,
  credentialGeneration: number,
  isCurrent: () => boolean,
): Promise<ProviderErasureReceipt | null> {
  const raw = await profileSessionStorage.get(KEY);
  if (!raw || raw.length > 2048 || !isCurrent()) return null;
  try {
    const handoff = JSON.parse(raw) as Handoff;
    if (
      actorId === handoff.actorId &&
      credentialGeneration === handoff.credentialGeneration
    )
      return null;
    await profileSessionStorage.removeIfEqual(KEY, raw);
    if (
      !isCurrent() ||
      actorId !== null ||
      credentialGeneration !== handoff.credentialGeneration + 1 ||
      handoff.expiresAt <= Date.now() ||
      handoff.expiresAt > Date.now() + 10 * 60_000 ||
      !AUTH_CAPABILITY_PATTERN.test(handoff.value?.receipt) ||
      handoff.value.localDeleted !== true
    )
      return null;
    return handoff.value;
  } catch {
    await profileSessionStorage.removeIfEqual(KEY, raw);
    return null;
  }
}
