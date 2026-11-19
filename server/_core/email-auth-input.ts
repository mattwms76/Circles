import {
  EMAIL_AUTH_MIN_PASSWORD_LENGTH,
  EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH,
  type EmailDeliveryRequestBody,
  type PasswordResetCompleteBody,
  type PasswordChangeBody,
} from "../../shared/email-auth-contract";
import type { Request } from "express";

import { isLoopbackApiHost, trustedFrontendWebOrigins } from "./cors";
import {
  configuredFrontendOrigins,
  parseExactFrontendOrigin,
} from "./frontend-origins";

import {
  EmailClient,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_LENGTH,
} from "./email-auth-types";
import { emailError } from "./email-auth-errors";

export function requestHeader(req: Request, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  return typeof value === "string" ? value : undefined;
}

export function isAllowedEmailWebOrigin(req: Request, origin: string): boolean {
  const exact = parseExactFrontendOrigin(origin);
  if (!exact) return false;
  if (trustedFrontendWebOrigins().has(exact)) return true;
  return (
    isLoopbackApiHost(req.hostname) && configuredFrontendOrigins().has(exact)
  );
}

export function enforceBrowserOrNativeRequest(
  req: Request,
  client: EmailClient,
): void {
  const origin = requestHeader(req, "origin");
  const secFetchSite = requestHeader(req, "sec-fetch-site");
  const secFetchMode = requestHeader(req, "sec-fetch-mode");
  const secFetchDest = requestHeader(req, "sec-fetch-dest");

  if (client === "native") {
    // Browser requests cannot opt into the origin-less native path. Real native
    // fetch has no Sec-Fetch metadata and must declare client:native explicitly.
    if (origin || secFetchSite || secFetchMode || secFetchDest) {
      throw emailError("REQUEST_NOT_ACCEPTED");
    }
    return;
  }

  if (!origin || !isAllowedEmailWebOrigin(req, origin)) {
    throw emailError("REQUEST_NOT_ACCEPTED");
  }
  if (
    secFetchSite &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "same-site"
  ) {
    throw emailError("REQUEST_NOT_ACCEPTED");
  }
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (
    email.length < 3 ||
    email.length > MAX_EMAIL_LENGTH ||
    /\s/.test(email) ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
  ) {
    return null;
  }
  return email;
}

export function passwordFrom(value: unknown): string | null {
  // Passwords are intentionally not trimmed or normalized. Leading/trailing
  // spaces are credentials, while length keeps body processing bounded.
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > MAX_PASSWORD_LENGTH
  ) {
    return null;
  }
  return value;
}

export function exactBody(
  body: unknown,
  keys: readonly string[],
): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const object = body as Record<string, unknown>;
  const received = Object.keys(object);
  if (
    received.length !== keys.length ||
    received.some((key) => !keys.includes(key))
  ) {
    return null;
  }
  return object;
}

export function parseCredentialBody(
  body: unknown,
  needsClient: boolean,
): { email: string; password: string; client?: EmailClient } {
  const object = exactBody(
    body,
    needsClient ? ["email", "password", "client"] : ["email", "password"],
  );
  const email = object ? normalizeEmail(object.email) : null;
  const password = object ? passwordFrom(object.password) : null;
  const client = object?.client;
  if (
    !object ||
    !email ||
    !password ||
    (needsClient && client !== "web" && client !== "native")
  ) {
    throw emailError("INVALID_CREDENTIALS");
  }
  return {
    email,
    password,
    ...(needsClient ? { client: client as EmailClient } : {}),
  };
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export function optionalDisplayName(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const fullName = (value as Record<string, unknown>).full_name;
  if (typeof fullName !== "string") return null;
  const name = fullName.trim();
  return name.length > 0 && Array.from(name).length <= 120 ? name : null;
}

export function parseClient(value: unknown): EmailClient {
  if (value !== "web" && value !== "native")
    throw emailError("REQUEST_NOT_ACCEPTED");
  return value;
}

export function parseDeliveryBody(body: unknown): EmailDeliveryRequestBody {
  const object = exactBody(body, ["email", "client"]);
  const email = normalizeEmail(object?.email);
  if (!object || !email) throw emailError("REQUEST_NOT_ACCEPTED");
  return { email, client: parseClient(object.client) };
}

export function requireNewPassword(value: unknown): string {
  const password = passwordFrom(value);
  if (!password || password.length < EMAIL_AUTH_MIN_PASSWORD_LENGTH)
    throw emailError("WEAK_PASSWORD");
  return password;
}

export function parseResetBody(body: unknown): PasswordResetCompleteBody {
  const object = exactBody(body, ["accessToken", "password", "client"]);
  const accessToken = object?.accessToken;
  if (
    !object ||
    typeof accessToken !== "string" ||
    accessToken.length < 16 ||
    accessToken.length > EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH ||
    /[\s\u0000-\u001f\u007f]/.test(accessToken)
  ) {
    throw emailError("RESET_LINK_INVALID");
  }
  return {
    accessToken,
    password: requireNewPassword(object.password),
    client: parseClient(object.client),
  };
}

export function parseChangeBody(body: unknown): PasswordChangeBody {
  const object = exactBody(body, [
    "email",
    "currentPassword",
    "newPassword",
    "client",
  ]);
  const email = normalizeEmail(object?.email);
  const currentPassword = passwordFrom(object?.currentPassword);
  if (!object || !email || !currentPassword)
    throw emailError("INVALID_CREDENTIALS");
  return {
    email,
    currentPassword,
    newPassword: requireNewPassword(object.newPassword),
    client: parseClient(object.client),
  };
}
