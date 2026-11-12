import { Platform } from "react-native";
import { getApiRequestUrl } from "@/constants/oauth";
import * as Auth from "./auth";
import { credentialAdmission } from "../sec27-credential-admission";
import { isEmailAuthFailureCode } from "../email-auth-recovery";

export class ApiFailureCodeError extends Error {
  constructor(readonly code: string) {
    super("The request failed.");
    this.name = "ApiFailureCodeError";
  }
}

async function dispatchApiCall<T>(
  endpoint: string,
  options: RequestInit = {},
  logoutRecovery = false,
): Promise<T> {
  if (!logoutRecovery) await Auth.initializeCredentialAdmission();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");

  // Determine the auth method:
  // - Native platform: use stored session token as Bearer auth
  // - Web (including iframe): use cookie-based auth (browser handles automatically)
  //   Cookie is set on backend domain via POST /api/auth/session after receiving token via postMessage
  if (Platform.OS !== "web") {
    console.log("[API] Native request prepared");
    if (!headers.has("Authorization")) {
      const sessionToken = await Auth.getSessionToken();
      if (sessionToken) {
        headers.set("Authorization", `Bearer ${sessionToken}`);
        console.log("[API] Authorization header added");
      }
    }
  } else {
    console.log("[API] Web request prepared");
  }

  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = getApiRequestUrl(cleanEndpoint);
  try {
    console.log("[API] Making request...");
    const request: RequestInit = {
      ...options,
      headers,
      credentials: "include",
    };
    const isExactLogoutRecovery =
      logoutRecovery &&
      cleanEndpoint === "/api/auth/logout" &&
      options.method === "POST";
    const response = await fetch(
      url,
      isExactLogoutRecovery
        ? request
        : credentialAdmission.prepareRequest(request),
    );

    console.log("[API] Response received");
    if (!response.ok) {
      const errorText = await response.text();
      console.error("[API] Error response received");
      let errorMessage = errorText;
      let failureCode: unknown;
      try {
        const errorJson = JSON.parse(errorText);
        errorMessage = errorJson.error || errorJson.message || errorText;
        failureCode = errorJson.code;
      } catch {
        // Not JSON, use text as is
      }
      if (isEmailAuthFailureCode(failureCode)) {
        throw new ApiFailureCodeError(failureCode);
      }
      throw new Error(
        errorMessage || `API call failed: ${response.statusText}`,
      );
    }

    const contentType = response.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      const data = await response.json();
      console.log("[API] JSON response received");
      return data as T;
    }

    const text = await response.text();
    console.log("[API] Text response received");
    return (text ? JSON.parse(text) : {}) as T;
  } catch (error) {
    console.error("[API] Request failed");
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Unknown error occurred");
  }
}

export async function apiCall<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  return dispatchApiCall<T>(endpoint, options);
}

// OAuth callback handler - exchange code for session token
// Calls /api/oauth/mobile endpoint which returns JSON with app_session_id and user
export async function exchangeOAuthCode(
  code: string,
  state: string,
): Promise<{ sessionToken: string; user: any }> {
  console.log("[API] exchangeOAuthCode called");
  // Use GET with query params
  const params = new URLSearchParams({ code, state });
  const endpoint = `/api/oauth/mobile?${params.toString()}`;
  console.log("[API] Calling OAuth mobile endpoint");
  const result = await apiCall<{ app_session_id: string; user: any }>(endpoint);

  // Convert app_session_id to sessionToken for compatibility
  const sessionToken = result.app_session_id;
  console.log("[API] OAuth exchange completed");

  return {
    sessionToken,
    user: result.user,
  };
}

// Logout
export async function logout(nativeBearer?: string | null): Promise<void> {
  if (
    Platform.OS !== "web" &&
    nativeBearer === null &&
    !credentialAdmission.getSnapshot().admitted
  ) {
    throw new Error(
      "Native session revocation cannot be confirmed without its recovery credential.",
    );
  }
  const receipt = await dispatchApiCall<{ success?: unknown }>(
    "/api/auth/logout",
    {
      method: "POST",
      headers: nativeBearer
        ? { Authorization: `Bearer ${nativeBearer}` }
        : undefined,
    },
    true,
  );
  if (receipt?.success !== true) {
    throw new Error("Remote session revocation was not explicitly confirmed.");
  }
}

// Get current authenticated user (web uses cookie-based auth)
export async function getMe(): Promise<{
  id: number;
  openId: string;
  name: string | null;
  email: string | null;
  loginMethod: string | null;
  lastSignedIn: string;
} | null> {
  try {
    const result = await apiCall<{ user: any }>("/api/auth/me");
    return result.user || null;
  } catch {
    console.error("[API] getMe failed");
    return null;
  }
}

// Establish session cookie on the backend (3000-xxx domain)
// Called after receiving token via postMessage to get a proper Set-Cookie from the backend
export async function establishSession(token: string): Promise<boolean> {
  try {
    console.log("[API] establishSession: setting cookie on backend...");
    await Auth.initializeCredentialAdmission();
    const generation = credentialAdmission.getSnapshot().generation;
    if (!credentialAdmission.isGenerationAdmitted(generation)) return false;
    const url = getApiRequestUrl("/api/auth/session");

    const response = await fetch(
      url,
      credentialAdmission.prepareRequest({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include", // Admission is required before session establishment.
      }),
    );

    if (!response.ok) {
      console.error("[API] establishSession failed");
      return false;
    }

    console.log("[API] establishSession: cookie set successfully");
    return true;
  } catch {
    console.error("[API] establishSession error");
    return false;
  }
}
