import { isIPv6 } from "node:net";
import type { Request } from "express";
import { logWarning } from "../log";
import {
  configuredTrustedProxyPolicy,
  previewLimiterIdentityFromRequest,
} from "./runtimeSecurity";

/**
 * The one definition of "who is this client" for every rate limit and admission gate.
 *
 * It uses `req.ip`, which Express derives from the deployment's `trust proxy` setting (see
 * createApiServer: one reviewed hop, never a blanket trust). A caller-supplied
 * `X-Forwarded-For` is never read directly, because that would let a public client pick its own
 * identity and sidestep the limit.
 *
 * Two normalisations stop an attacker rotating addresses for free:
 *  - an IPv4-mapped IPv6 address (`::ffff:203.0.113.7`) is the same client as `203.0.113.7`;
 *  - an IPv6 address is reduced to its /64 network, because one subscriber normally controls
 *    the whole /64.
 *
 * If the server is in production, no trusted proxy is configured, and a request still carries
 * `X-Forwarded-For`, every client behind that proxy shares the proxy's address and therefore one
 * budget. That is a deployment mistake, so it is logged once instead of being silently wrong.
 */

const UNKNOWN_CLIENT = "unknown";
// Distinct proxy peers already reported. Bounded so a misconfigured deployment cannot
// flood the log; a handful of samples is enough to configure the trusted proxy policy.
const MAX_REPORTED_PROXY_PEERS = 8;
const reportedProxyPeers = new Set<string>();

/** Test hook. */
export function resetClientIdentityWarning(): void {
  reportedProxyPeers.clear();
}

function expandIpv6(address: string): number[] | null {
  const zone = address.indexOf("%");
  const bare = zone === -1 ? address : address.slice(0, zone);
  const halves = bare.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;
  const groups = [
    ...head,
    ...Array(halves.length === 2 ? missing : 0).fill("0"),
    ...tail,
  ];
  const numbers = groups.map((group) => Number.parseInt(group, 16));
  return numbers.length === 8 &&
    numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff)
    ? numbers
    : null;
}

/** Canonical, bounded identity for a raw peer address. Pure, so it is easy to test. */
export function normalizeClientAddress(raw: string | undefined | null): string {
  if (!raw) return UNKNOWN_CLIENT;
  let address = raw.trim().slice(0, 128);
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped) address = mapped[1]!;
  if (isIPv6(address)) {
    const groups = expandIpv6(address);
    if (!groups) return UNKNOWN_CLIENT;
    return `${groups
      .slice(0, 4)
      .map((group) => group.toString(16))
      .join(":")}::/64`;
  }
  return address || UNKNOWN_CLIENT;
}

function warnIfForwardingIsUntrusted(req: Request): void {
  if (process.env.NODE_ENV !== "production") return;
  if (!req.headers["x-forwarded-for"]) return;
  if (configuredTrustedProxyPolicy()) return;
  // The socket peer of a forwarded request is the proxy hop, not the end user. Reporting it is
  // what an operator needs to set CIRCLES_TRUSTED_PROXY_CIDRS; the forwarded client address is
  // never logged.
  const proxyPeer = normalizeClientAddress(req.socket?.remoteAddress);
  if (
    reportedProxyPeers.has(proxyPeer) ||
    reportedProxyPeers.size >= MAX_REPORTED_PROXY_PEERS
  ) {
    return;
  }
  reportedProxyPeers.add(proxyPeer);
  logWarning("client_identity.untrusted_forwarded_for", {
    effect: "all_clients_share_the_proxy_address",
    fix: "configure_the_trusted_proxy_policy",
    proxyPeer,
  });
}

/** Network identity of the request's client: the network address, normalised. */
export function clientNetworkAddress(req: Request): string {
  warnIfForwardingIsUntrusted(req);
  return normalizeClientAddress(req.ip || req.socket?.remoteAddress);
}

/**
 * Identity for per-client budgets: the authenticated Preview limiter identity when the request
 * carries a valid one from the trusted Preview proxy, otherwise the network address.
 */
export function clientLimiterIdentity(req: Request): string {
  const previewIdentity = previewLimiterIdentityFromRequest(req);
  if (previewIdentity) return `preview:${previewIdentity}`;
  return `ip:${clientNetworkAddress(req)}`;
}
