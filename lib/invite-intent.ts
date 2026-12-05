import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import {
  isCircleInviteToken,
  circleInvitePath,
} from "../shared/circle-invites";
import { credentialAdmission } from "./credential-admission";
const KEY = "circles.invite.intent.v1";
export type InviteIntent = {
  token: string;
  actorId: number | null;
  credentialGeneration: number;
  expiresAt: number;
};
let tail: Promise<unknown> = Promise.resolve();
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const value = tail.then(work);
  tail = value.catch(() => undefined);
  return value;
}
export function parseInviteIntent(
  value: string | null,
  now = Date.now(),
): InviteIntent | null {
  if (!value || value.length > 512) return null;
  try {
    const item = JSON.parse(value) as InviteIntent;
    return isCircleInviteToken(item.token) &&
      (item.actorId === null ||
        (Number.isSafeInteger(item.actorId) && item.actorId > 0)) &&
      Number.isSafeInteger(item.credentialGeneration) &&
      item.credentialGeneration >= 0 &&
      Number.isFinite(item.expiresAt) &&
      item.expiresAt > now &&
      item.expiresAt <= now + 10 * 60_000
      ? item
      : null;
  } catch {
    return null;
  }
}
async function readRaw() {
  return Platform.OS === "web"
    ? window.sessionStorage.getItem(KEY)
    : SecureStore.getItemAsync(KEY);
}
async function removeRaw() {
  if (Platform.OS === "web") window.sessionStorage.removeItem(KEY);
  else await SecureStore.deleteItemAsync(KEY);
}
/** Only a deliberate auth press records intent; passive links never join or publish. */
export async function rememberInviteAuthIntent(
  token: string,
  actorId: number | null,
  isCurrent: () => boolean,
) {
  if (!isCircleInviteToken(token) || !isCurrent()) return;
  const credentialGeneration = credentialAdmission.getSnapshot().generation;
  await serialized(async () => {
    if (
      !isCurrent() ||
      !credentialAdmission.isGenerationAdmitted(credentialGeneration)
    )
      return;
    const value = JSON.stringify({
      token,
      actorId,
      credentialGeneration,
      expiresAt: Date.now() + 10 * 60_000,
    });
    if (Platform.OS === "web") window.sessionStorage.setItem(KEY, value);
    else
      await SecureStore.setItemAsync(KEY, value, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
  });
}
/** A Google callback can resume only its initiating guest and credential generation. */
export async function takeInviteAuthReturn(
  flow: {
    actorId: number | null;
    credentialGeneration: number;
    purpose: string;
  },
  isCurrent: () => boolean,
): Promise<string | null> {
  return serialized(async () => {
    if (flow.purpose !== "sign_in" || flow.actorId !== null || !isCurrent())
      return null;
    const intent = parseInviteIntent(await readRaw());
    if (
      !isCurrent() ||
      !intent ||
      intent.actorId !== flow.actorId ||
      intent.credentialGeneration !== flow.credentialGeneration ||
      !credentialAdmission.isGenerationAdmitted(flow.credentialGeneration)
    )
      return null;
    await removeRaw();
    return isCurrent() ? circleInvitePath(intent.token) : null;
  });
}

/** Primary legacy auth can carry only the deliberate guest's same-generation invitation path. */
export async function readInviteOAuthContinuation(
  isCurrent: () => boolean,
): Promise<`/invite/${string}` | null> {
  return serialized(async () => {
    if (!isCurrent()) return null;
    const intent = parseInviteIntent(await readRaw());
    if (
      !isCurrent() ||
      !intent ||
      intent.actorId !== null ||
      !credentialAdmission.isGenerationAdmitted(intent.credentialGeneration)
    )
      return null;
    return circleInvitePath(intent.token) as `/invite/${string}`;
  });
}
