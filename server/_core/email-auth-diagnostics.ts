import type { RequestHandler } from "express";
import { logWarning } from "../log";
import { canIssueSessionCookie, isSecureRequest } from "./cookies";
import { trustedFrontendWebOrigins } from "./cors";
import { configuredTrustedProxyPolicy } from "./runtimeSecurity";

/**
 * TEMPORARY sign-in diagnostics for the Render deployment. Records the shape of an incoming
 * sign-in request so the checks that refuse it can be identified. Logs header NAMES, counts and
 * booleans only: never header values that identify a person, the forwarded client address,
 * the body, or credentials. Remove once sign-in works on Render.
 */
export function emailSignInDiagnostics(): RequestHandler {
  return (req, _res, next) => {
    if (req.method === "POST" && req.path === "/api/auth/email/sign-in") {
      try {
        const origin = req.headers.origin;
        const xff = req.headers["x-forwarded-for"];
        const xffCount =
          typeof xff === "string"
            ? xff.split(",").filter((part) => part.trim()).length
            : 0;
        const proto = req.headers["x-forwarded-proto"];
        const policy = configuredTrustedProxyPolicy();
        const peer = req.socket?.remoteAddress ?? "";
        logWarning("email_auth.signin_diagnostics", {
          headerNames: Object.keys(req.headers).sort().join(","),
          hasOrigin: typeof origin === "string",
          originAllowed:
            typeof origin === "string" &&
            trustedFrontendWebOrigins().has(origin),
          secFetchSite: typeof req.headers["sec-fetch-site"] === "string",
          secFetchMode: typeof req.headers["sec-fetch-mode"] === "string",
          secFetchDest: typeof req.headers["sec-fetch-dest"] === "string",
          xffCount,
          xForwardedProto: typeof proto === "string" ? proto : null,
          proxyPeer: peer,
          trustedPolicyConfigured: policy !== null,
          peerTrusted: policy?.trustsAddress(peer) ?? false,
          secureRequest: isSecureRequest(req),
          canIssueCookie: canIssueSessionCookie(req),
        });
      } catch {
        logWarning("email_auth.signin_diagnostics_failed");
      }
    }
    next();
  };
}
