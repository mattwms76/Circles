import { registerGoogleAuthInvalidator } from "./google-auth-fence";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Linking from "expo-linking";
import { randomUUID } from "expo-crypto";
import { apiCall } from "./_core/api";
import * as Auth from "./_core/auth";
import { credentialAdmission } from "./credential-admission";
import { cancelAndDrainEmailAuthRequests } from "./email-auth-client";
import { persistNativeBearerAfterEmailAuthDrain } from "../hooks/native-login-transition";
import {
  AUTH_CAPABILITY_PATTERN,
  GOOGLE_AUTH_ROUTES,
  GOOGLE_FLOW_TTL_MS,
  type GoogleAuthAvailability,
  type GoogleAuthPurpose,
  type GoogleAuthRedeemResult,
  type GoogleAuthStartResult,
} from "../shared/auth-lifecycle";
const KEY = "circles.google.pending.v1";
export type PendingGoogleFlow = {
  version: 1;
  id: string;
  actorId: number | null;
  credentialGeneration: number;
  purpose: GoogleAuthPurpose;
  deviceSecret: string | null;
  /** Consumed server state is callback affinity, never session authority. */
  returnState?: string;
  expiresAt: number;
};
export type GoogleClientBoundary = {
  getActor: () => number | null;
  isMounted: () => boolean;
};
let generation = 0;
let storageTail: Promise<void> = Promise.resolve();
let bearerWrite: Promise<unknown> = Promise.resolve();
const activeRequests = new Set<AbortController>();
function storageOperation<T>(work: () => Promise<T>): Promise<T> {
  const result = storageTail.then(work);
  storageTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
async function readRaw() {
  return Platform.OS === "web"
    ? window.sessionStorage.getItem(KEY)
    : SecureStore.getItemAsync(KEY);
}
async function saveRaw(value: string) {
  if (Platform.OS === "web") window.sessionStorage.setItem(KEY, value);
  else
    await SecureStore.setItemAsync(KEY, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
}
async function deleteRaw() {
  if (Platform.OS === "web") window.sessionStorage.removeItem(KEY);
  else await SecureStore.deleteItemAsync(KEY);
}
export function parsePendingGoogleFlow(
  value: string | null,
): PendingGoogleFlow | null {
  if (!value || value.length > 2048) return null;
  try {
    const flow = JSON.parse(value) as PendingGoogleFlow;
    if (
      flow.version !== 1 ||
      typeof flow.id !== "string" ||
      flow.id.length > 64 ||
      !["sign_in", "link", "delete"].includes(flow.purpose) ||
      !(
        flow.actorId === null ||
        (Number.isSafeInteger(flow.actorId) && flow.actorId > 0)
      ) ||
      (flow.returnState !== undefined &&
        !AUTH_CAPABILITY_PATTERN.test(flow.returnState)) ||
      !Number.isSafeInteger(flow.credentialGeneration) ||
      !Number.isFinite(flow.expiresAt) ||
      flow.expiresAt <= Date.now() ||
      flow.expiresAt > Date.now() + GOOGLE_FLOW_TTL_MS ||
      !(
        flow.deviceSecret === null ||
        (typeof flow.deviceSecret === "string" &&
          AUTH_CAPABILITY_PATTERN.test(flow.deviceSecret))
      )
    )
      return null;
    return flow;
  } catch {
    return null;
  }
}
function current(flow: PendingGoogleFlow, boundary: GoogleClientBoundary) {
  return (
    boundary.isMounted() &&
    boundary.getActor() === flow.actorId &&
    credentialAdmission.isGenerationAdmitted(flow.credentialGeneration) &&
    flow.expiresAt > Date.now()
  );
}
async function sameStored(flow: PendingGoogleFlow) {
  const stored = parsePendingGoogleFlow(await readRaw());
  return stored?.id === flow.id;
}
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  activeRequests.add(controller);
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    return await apiCall<T>(path, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    activeRequests.delete(controller);
  }
}
export async function getGoogleAuthAvailability(): Promise<GoogleAuthAvailability> {
  const value = await request<GoogleAuthAvailability>(
    GOOGLE_AUTH_ROUTES.status,
  );
  if (
    typeof value?.enabled !== "boolean" ||
    typeof value.ready !== "boolean" ||
    value.protocol !== "google_oidc" ||
    !["disabled", "configuration", "schema", null].includes(value.reason)
  )
    throw new Error("Google sign-in availability could not be checked.");
  return value;
}
/** Call before logout/account replacement. Invalidates memory synchronously, then drains owned storage. */
export async function cancelAndDrainGoogleAuth(): Promise<void> {
  ++generation;
  for (const controller of activeRequests) controller.abort();
  const pendingBearerWrite = bearerWrite;
  await storageOperation(deleteRaw);
  await pendingBearerWrite;
}
export async function startGoogleAuth(
  purpose: GoogleAuthPurpose,
  boundary: GoogleClientBoundary,
): Promise<void> {
  await Auth.initializeCredentialAdmission();
  const ownGeneration = ++generation;
  const actorId = boundary.getActor();
  const credentialGeneration = credentialAdmission.getSnapshot().generation;
  if (
    !boundary.isMounted() ||
    !credentialAdmission.isGenerationAdmitted(credentialGeneration) ||
    (purpose !== "sign_in" && actorId === null)
  )
    throw new Error("Google sign-in is unavailable for this account.");
  const client = Platform.OS === "web" ? "web" : "native";
  const result = await request<GoogleAuthStartResult>(
    GOOGLE_AUTH_ROUTES.start,
    { method: "POST", body: JSON.stringify({ client, purpose }) },
  );
  if (
    ownGeneration !== generation ||
    !boundary.isMounted() ||
    boundary.getActor() !== actorId ||
    !credentialAdmission.isGenerationAdmitted(credentialGeneration)
  )
    return;
  const url = new URL(result.authorizationUrl);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (client === "web"
      ? url.origin !== "https://accounts.google.com"
      : url.origin !== result.authorizationOrigin ||
        url.pathname !== GOOGLE_AUTH_ROUTES.authorize ||
        new URL(result.authorizationOrigin).origin !==
          result.authorizationOrigin)
  )
    throw new Error("Google sign-in returned an unsafe destination.");
  if (
    client === "native" &&
    (!result.deviceSecret || !AUTH_CAPABILITY_PATTERN.test(result.deviceSecret))
  )
    throw new Error("Google sign-in could not bind this device.");
  const returnState = url.searchParams.get("state");
  if (!returnState || !AUTH_CAPABILITY_PATTERN.test(returnState))
    throw new Error("Google flow binding unavailable.");
  const flow: PendingGoogleFlow = {
    version: 1,
    id: randomUUID(),
    actorId,
    credentialGeneration,
    purpose,
    deviceSecret: result.deviceSecret ?? null,
    returnState,
    expiresAt: Date.now() + GOOGLE_FLOW_TTL_MS,
  };
  const saved = await storageOperation(async () => {
    if (ownGeneration !== generation || !current(flow, boundary)) return false;
    await saveRaw(JSON.stringify(flow));
    return true;
  });
  if (!saved || ownGeneration !== generation || !current(flow, boundary))
    return;
  // No in-memory fallback: storage failure prevents opening a flow that cannot be safely redeemed.
  if (client === "web") window.location.assign(result.authorizationUrl);
  else await Linking.openURL(result.authorizationUrl);
}
export async function readGoogleFlow(
  boundary: GoogleClientBoundary,
): Promise<PendingGoogleFlow | null> {
  await Auth.initializeCredentialAdmission();
  const ownGeneration = generation;
  const flow = parsePendingGoogleFlow(await storageOperation(readRaw));
  return flow && ownGeneration === generation && current(flow, boundary)
    ? flow
    : null;
}
/** Callback-only metadata read: callers must validate exact returned state and actual
 * auth.me actor before proof delivery, session confirmation or navigation. */
export async function readGoogleCallbackFlow(
  isMounted: () => boolean,
): Promise<PendingGoogleFlow | null> {
  await Auth.initializeCredentialAdmission();
  const ownGeneration = generation;
  const flow = parsePendingGoogleFlow(await storageOperation(readRaw));
  return flow &&
    isMounted() &&
    ownGeneration === generation &&
    credentialAdmission.isGenerationAdmitted(flow.credentialGeneration)
    ? flow
    : null;
}
export async function clearGoogleFlowIfCurrent(
  flow: PendingGoogleFlow,
): Promise<void> {
  await storageOperation(async () => {
    if (await sameStored(flow)) await deleteRaw();
  });
}
/** Only the initiating native flow may redeem/persist a Circles session. A Google token is never admitted. */
export async function completeNativeGoogleAuth(
  handoff: string,
  flow: PendingGoogleFlow,
  boundary: GoogleClientBoundary,
  retainReturnedActor?: (actorId: number) => void,
): Promise<GoogleAuthRedeemResult | null> {
  if (
    !AUTH_CAPABILITY_PATTERN.test(handoff) ||
    !flow.deviceSecret ||
    !current(flow, boundary) ||
    !(await sameStored(flow))
  )
    return null;
  const ownGeneration = generation;
  const result = await request<GoogleAuthRedeemResult>(
    GOOGLE_AUTH_ROUTES.redeem,
    {
      method: "POST",
      body: JSON.stringify({
        client: "native",
        handoff,
        deviceSecret: flow.deviceSecret,
      }),
    },
  );
  if (
    ownGeneration !== generation ||
    !current(flow, boundary) ||
    !(await sameStored(flow))
  )
    return null;
  if (result.purpose !== flow.purpose)
    throw new Error(
      "Google sign-in result did not match the initiating action.",
    );
  if (result.purpose === "sign_in") {
    if (
      typeof result.sessionToken !== "string" ||
      result.sessionToken.length > 16384 ||
      !result.sessionToken ||
      !Number.isSafeInteger(result.userId) ||
      result.userId < 1
    )
      throw new Error("Google sign-in did not issue a Circles session.");
    // The callback's independent poll may observe this actor as soon as the
    // bearer write completes. Retain only the validated device-bound result's
    // actor before that write; this callback grants no credentials itself.
    retainReturnedActor?.(result.userId);
    const write = persistNativeBearerAfterEmailAuthDrain({
      drainEmailAuthRequests: cancelAndDrainEmailAuthRequests,
      setNativeBearer: Auth.setSessionToken,
      bearer: result.sessionToken,
      isCurrent: async () =>
        ownGeneration === generation &&
        current(flow, boundary) &&
        (await sameStored(flow)),
    });
    bearerWrite = write.then(
      () => undefined,
      () => undefined,
    );
    const saved = await write;
    if (!saved || ownGeneration !== generation || !current(flow, boundary))
      return null;
  } else if (
    result.purpose === "delete" &&
    !AUTH_CAPABILITY_PATTERN.test(result.deletionProof)
  )
    throw new Error("Google deletion proof unavailable.");
  else if (result.purpose === "link" && result.linked !== true)
    throw new Error("Google linking was not confirmed.");
  return result;
}
/** Retains deletion proof only in this actor-owned short-lived pending record, not a profile/global cache. */
export async function saveGoogleDeletionProof(
  flow: PendingGoogleFlow,
  proof: string,
  boundary: GoogleClientBoundary,
): Promise<void> {
  if (
    !AUTH_CAPABILITY_PATTERN.test(proof) ||
    flow.purpose !== "delete" ||
    !current(flow, boundary)
  )
    return;
  await storageOperation(async () => {
    if (current(flow, boundary) && (await sameStored(flow)))
      await saveRaw(
        JSON.stringify({ ...flow, deviceSecret: null, deletionProof: proof }),
      );
  });
}
export async function readGoogleDeletionProof(
  boundary: GoogleClientBoundary,
): Promise<string | null> {
  const value = await storageOperation(readRaw);
  const flow = parsePendingGoogleFlow(value);
  if (!flow || !current(flow, boundary) || flow.purpose !== "delete")
    return null;
  const proof = (JSON.parse(value!) as { deletionProof?: unknown })
    .deletionProof;
  return typeof proof === "string" && AUTH_CAPABILITY_PATTERN.test(proof)
    ? proof
    : null;
}

registerGoogleAuthInvalidator(cancelAndDrainGoogleAuth);
