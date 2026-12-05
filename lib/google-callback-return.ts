import { profileSessionStorage } from "./profile-session-storage";
import { credentialAdmission } from "./credential-admission";
import { isCircleInviteToken } from "../shared/circle-invites";
const KEY = "circles.google.return.v1";
type ReturnRecord = {
  actorId: number;
  credentialGeneration: number;
  expiresAt: number;
  path: string;
};
function safePath(path: string) {
  return (
    path === "/(tabs)" ||
    path === "/account/security" ||
    (path.startsWith("/invite/") && isCircleInviteToken(path.slice(8)))
  );
}
export async function saveGoogleCallbackReturn(
  actorId: number,
  path: string,
  credentialGeneration: number,
  isCurrent: () => boolean,
) {
  if (
    !Number.isSafeInteger(actorId) ||
    actorId < 1 ||
    !safePath(path) ||
    !isCurrent() ||
    !credentialAdmission.isGenerationAdmitted(credentialGeneration)
  )
    return;
  await profileSessionStorage.set(
    KEY,
    JSON.stringify({
      actorId,
      path,
      credentialGeneration,
      expiresAt: Date.now() + 120_000,
    }),
  );
}
export async function takeGoogleCallbackReturn(
  actorId: number | null,
  isCurrent: () => boolean,
): Promise<string | null> {
  const value = await profileSessionStorage.get(KEY);
  if (!isCurrent() || !value || value.length > 512) return null;
  try {
    const record = JSON.parse(value) as ReturnRecord;
    if (
      record.expiresAt <= Date.now() ||
      record.expiresAt > Date.now() + 120_000 ||
      !safePath(record.path) ||
      !credentialAdmission.isGenerationAdmitted(record.credentialGeneration)
    ) {
      await profileSessionStorage.removeIfEqual(KEY, value);
      return null;
    }
    // A guest callback is about to confirm auth. Never consume its actor-bound return early.
    if (actorId === null) return null;
    await profileSessionStorage.removeIfEqual(KEY, value);
    return isCurrent() && actorId === record.actorId ? record.path : null;
  } catch {
    await profileSessionStorage.removeIfEqual(KEY, value);
    return null;
  }
}
