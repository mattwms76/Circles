import { resolveNotificationResponseRoute } from "./push-routing";
import { Platform } from "react-native";

const INSTALLATION_SECRET_KEY = "circles.push.installation.v1";
let installationCredential: Promise<string> | null = null;
let installationQueue: Promise<unknown> = Promise.resolve();
function serializeInstallation<T>(operation: () => Promise<T>): Promise<T> {
  const result = installationQueue.then(operation, operation);
  installationQueue = result.catch(() => undefined);
  return result;
}
/** Persist before network writes, never clear with account/session credentials. */
async function getInstallationCredential(): Promise<string> {
  if (!installationCredential) {
    installationCredential = (async () => {
      const SecureStore = await import("expo-secure-store");
      const existing = await SecureStore.getItemAsync(INSTALLATION_SECRET_KEY);
      if (existing) {
        if (!/^[a-f0-9]{64}$/.test(existing))
          throw new Error("Invalid installation credential");
        return existing;
      }
      const Crypto = await import("expo-crypto");
      const bytes = await Crypto.getRandomBytesAsync(32);
      const secret = Array.from(bytes, (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      await SecureStore.setItemAsync(INSTALLATION_SECRET_KEY, secret, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      return secret;
    })().catch((error) => {
      installationCredential = null;
      throw error;
    });
  }
  return installationCredential;
}

/**
 * Registers this device for Expo push notifications. Native only: web has no Expo
 * device token (the realtime stream covers freshness there) and Expo Go on Android
 * cannot receive remote pushes — both are skipped quietly. Sign-in only re-registers a
 * device that already has permission; the system prompt is shown from
 * {@link enablePushNotifications}, after the member opts in. A refusal leaves the app fully
 * functional on polling.
 * Returns the registered token, or null when registration did not happen.
 *
 * expo-notifications is imported lazily: loading it pulls in Expo core, which
 * expects the native runtime's __DEV__ global and must not load in tests or on web.
 */
async function registerInstallation(
  register: (input: {
    token: string;
    platform: "ios" | "android";
    installationSecret: string;
    previousUserId: number | null;
  }) => Promise<unknown>,
  userId: number,
  askPermission: boolean,
): Promise<string | null> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  try {
    const Notifications = await import("expo-notifications");
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;
    // The system prompt only appears after the member chooses to turn notifications on.
    if (!granted && askPermission && existing.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return null;
    const tokenResponse = await Notifications.getExpoPushTokenAsync();
    const token = tokenResponse.data;
    if (!token) return null;
    const installationSecret = await getInstallationCredential();
    const SecureStore = await import("expo-secure-store");
    const previous = await SecureStore.getItemAsync(
      `${INSTALLATION_SECRET_KEY}.owner`,
    );
    const previousUserId = previous ? Number(previous) : null;
    await register({
      token,
      platform: Platform.OS,
      installationSecret,
      previousUserId,
    });
    await SecureStore.setItemAsync(
      `${INSTALLATION_SECRET_KEY}.owner`,
      String(userId),
      { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY },
    );
    return token;
  } catch {
    // Push is an enhancement; sign-in and polling are unaffected.
    return null;
  }
}

/**
 * Removes this device's push token from the signed-in account so message previews stop
 * reaching the phone after sign-out. Must run while the session is still valid (before
 * logout begins). It never prompts for permission: with no permission there is no token to
 * remove. Returns true when the server confirmed the removal (or there was nothing to
 * remove); false when it could not be confirmed, so the caller can retry or warn.
 * Never throws and never blocks longer than `timeoutMs`.
 */
export async function unregisterForPushNotifications(
  unregister: (input: {
    token: string;
    installationSecret: string;
  }) => Promise<unknown>,
  timeoutMs = 4_000,
): Promise<boolean> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return true;
  const attempt = serializeInstallation(async () => {
    const Notifications = await import("expo-notifications");
    const existing = await Notifications.getPermissionsAsync();
    if (!existing.granted) return true;
    const tokenResponse = await Notifications.getExpoPushTokenAsync();
    const token = tokenResponse.data;
    if (!token) return true;
    const installationSecret = await getInstallationCredential();
    await unregister({ token, installationSecret });
    return true;
  }).catch(() => false);
  const deadline = new Promise<boolean>((resolve) =>
    setTimeout(() => resolve(false), timeoutMs),
  );
  return Promise.race([attempt, deadline]);
}

/** Serialize writes and durable owner receipts across account switches. Never prompts. */
export function registerForPushNotifications(
  register: Parameters<typeof registerInstallation>[0],
  userId: number,
): Promise<string | null> {
  return serializeInstallation(() =>
    registerInstallation(register, userId, false),
  );
}

/** Asks for permission (if the system still allows it) and registers this device. */
export function enablePushNotifications(
  register: Parameters<typeof registerInstallation>[0],
  userId: number,
): Promise<string | null> {
  return serializeInstallation(() =>
    registerInstallation(register, userId, true),
  );
}

export type PushPermissionState =
  "unsupported" | "granted" | "undetermined" | "denied";

/** Whether this device can show push notifications, without ever prompting. */
export async function getPushPermissionState(): Promise<PushPermissionState> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return "unsupported";
  try {
    const Notifications = await import("expo-notifications");
    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) return "granted";
    return existing.canAskAgain ? "undetermined" : "denied";
  } catch {
    return "unsupported";
  }
}

const handledNotificationIds = new Set<string>();

/**
 * Listens for push notification taps on native devices and invokes `onRoute` with the validated
 * internal destination. Cold-start taps (`getLastNotificationResponseAsync`) are deduplicated by
 * notification identifier so re-mounting never navigates twice for the same tap.
 */
export function subscribeToPushResponses(
  onRoute: (route: string) => void,
): () => void {
  if (Platform.OS !== "ios" && Platform.OS !== "android") {
    return () => undefined;
  }
  let active = true;
  let subscription: { remove: () => void } | null = null;

  const deliver = (response: unknown) => {
    if (!active) return;
    const { identifier, route } = resolveNotificationResponseRoute(response);
    if (!route) return;
    if (identifier) {
      if (handledNotificationIds.has(identifier)) return;
      handledNotificationIds.add(identifier);
    }
    onRoute(route);
  };

  void import("expo-notifications")
    .then(async (Notifications) => {
      if (!active) return;
      subscription = Notifications.addNotificationResponseReceivedListener(
        (response) => deliver(response),
      );
      if (
        typeof Notifications.getLastNotificationResponseAsync === "function"
      ) {
        const initial = await Notifications.getLastNotificationResponseAsync();
        if (initial) deliver(initial);
      }
    })
    .catch(() => {
      // Push tap routing is an enhancement; the app remains navigable if unavailable.
    });

  return () => {
    active = false;
    subscription?.remove();
    subscription = null;
  };
}
