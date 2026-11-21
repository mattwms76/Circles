import { Platform } from "react-native";

/**
 * Registers this device for Expo push notifications. Native only: web has no Expo
 * device token (the realtime stream covers freshness there) and Expo Go on Android
 * cannot receive remote pushes — both are skipped quietly. Permission is requested
 * once from the system prompt; a refusal leaves the app fully functional on polling.
 * Returns the registered token, or null when registration did not happen.
 *
 * expo-notifications is imported lazily: loading it pulls in Expo core, which
 * expects the native runtime's __DEV__ global and must not load in tests or on web.
 */
export async function registerForPushNotifications(
  register: (input: {
    token: string;
    platform: "ios" | "android";
  }) => Promise<unknown>,
): Promise<string | null> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  try {
    const Notifications = await import("expo-notifications");
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;
    if (!granted && existing.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      granted = requested.granted;
    }
    if (!granted) return null;
    const tokenResponse = await Notifications.getExpoPushTokenAsync();
    const token = tokenResponse.data;
    if (!token) return null;
    await register({ token, platform: Platform.OS });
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
  unregister: (input: { token: string }) => Promise<unknown>,
  timeoutMs = 4_000,
): Promise<boolean> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return true;
  const attempt = (async () => {
    const Notifications = await import("expo-notifications");
    const existing = await Notifications.getPermissionsAsync();
    if (!existing.granted) return true;
    const tokenResponse = await Notifications.getExpoPushTokenAsync();
    const token = tokenResponse.data;
    if (!token) return true;
    await unregister({ token });
    return true;
  })().catch(() => false);
  const deadline = new Promise<boolean>((resolve) =>
    setTimeout(() => resolve(false), timeoutMs),
  );
  return Promise.race([attempt, deadline]);
}
