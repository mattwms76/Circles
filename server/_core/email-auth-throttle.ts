import { createHash } from "node:crypto";
import type { Request } from "express";
import { consumeRateLimit } from "../rate-limit";
import { clientNetworkAddress } from "./client-identity";

/**
 * Sign-in / sign-up / reset admission control.
 *
 * The default in production is `SharedEmailAuthThrottle`, which counts in the shared rate-limit
 * store (database table; see server/rate-limit.ts), so the budgets hold across server instances
 * and restarts. Only non-production auto mode may use the temporary in-memory fallback.
 * `EmailAuthThrottle` is the synchronous in-process variant with its own capacity bound; it
 * remains for tests and as an injectable dependency.
 */

const EMAIL_AUTH_ACCOUNT_THROTTLE_LIMIT = 8;
const EMAIL_AUTH_NETWORK_THROTTLE_LIMIT = 32;
const EMAIL_AUTH_GLOBAL_THROTTLE_LIMIT = 256;
const EMAIL_AUTH_THROTTLE_WINDOW_MS = 60_000;
const EMAIL_AUTH_THROTTLE_MAX_ENTRIES = 4_096;

type EmailAuthAdmissionKeys = {
  accountKey: string;
  networkKey: string;
};

function digestAdmissionValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function emailAdmissionKeys(
  req: Request,
  email: string,
): EmailAuthAdmissionKeys {
  return {
    // Do not retain an email address or source address as a map key. Account
    // and network budgets are intentionally independent so address rotation
    // cannot bypass an account limit, and email rotation cannot bypass an
    // abusive network limit.
    accountKey: digestAdmissionValue(email),
    networkKey: digestAdmissionValue(clientNetworkAddress(req)),
  };
}

/** Legacy single-key helper retained for direct test callers. */
export function throttleKey(req: Request, email: string): string {
  const keys = emailAdmissionKeys(req, email);
  return `${keys.networkKey}:${keys.accountKey}`;
}

type ThrottleEntry = { startedAt: number; attempts: number };

export type EmailAuthAdmission = {
  checkAndRecordAdmission(
    keys: EmailAuthAdmissionKeys,
    now: number,
  ): boolean | Promise<boolean>;
};

type EmailAuthThrottleLimits = {
  accountLimit: number;
  networkLimit: number;
  globalLimit: number;
  maxEntries: number;
};

const defaultThrottleLimits: EmailAuthThrottleLimits = {
  accountLimit: EMAIL_AUTH_ACCOUNT_THROTTLE_LIMIT,
  networkLimit: EMAIL_AUTH_NETWORK_THROTTLE_LIMIT,
  globalLimit: EMAIL_AUTH_GLOBAL_THROTTLE_LIMIT,
  maxEntries: EMAIL_AUTH_THROTTLE_MAX_ENTRIES,
};

/**
 * Finite process-local admission control. It never evicts an active budget to
 * make room for a new key: capacity is a fail-closed rejection. This is a
 * defense-in-depth gate only; enabled multi-instance deployments still require
 * independently configured provider/edge and shared distributed controls.
 */
export class EmailAuthThrottle {
  private readonly accountEntries = new Map<string, ThrottleEntry>();
  private readonly networkEntries = new Map<string, ThrottleEntry>();
  private globalStartedAt = 0;
  private globalAttempts = 0;
  private readonly limits: EmailAuthThrottleLimits;

  constructor(limits: Partial<EmailAuthThrottleLimits> = {}) {
    this.limits = { ...defaultThrottleLimits, ...limits };
  }

  private pruneExpired(entries: Map<string, ThrottleEntry>, now: number): void {
    for (const [storedKey, entry] of entries) {
      if (now - entry.startedAt >= EMAIL_AUTH_THROTTLE_WINDOW_MS) {
        entries.delete(storedKey);
      }
    }
  }

  private resetExpiredGlobalBudget(now: number): void {
    if (
      this.globalAttempts > 0 &&
      now - this.globalStartedAt >= EMAIL_AUTH_THROTTLE_WINDOW_MS
    ) {
      this.globalStartedAt = 0;
      this.globalAttempts = 0;
    }
  }

  checkAndRecordAdmission(keys: EmailAuthAdmissionKeys, now: number): boolean {
    if (
      !Number.isFinite(now) ||
      !keys.accountKey ||
      !keys.networkKey ||
      this.limits.accountLimit < 1 ||
      this.limits.networkLimit < 1 ||
      this.limits.globalLimit < 1 ||
      this.limits.maxEntries < 1
    ) {
      return false;
    }
    this.pruneExpired(this.accountEntries, now);
    this.pruneExpired(this.networkEntries, now);
    this.resetExpiredGlobalBudget(now);

    const account = this.accountEntries.get(keys.accountKey);
    const network = this.networkEntries.get(keys.networkKey);
    const requiresAccountEntry = !account;
    const requiresNetworkEntry = !network;
    if (
      (account?.attempts ?? 0) >= this.limits.accountLimit ||
      (network?.attempts ?? 0) >= this.limits.networkLimit ||
      this.globalAttempts >= this.limits.globalLimit ||
      (requiresAccountEntry &&
        this.accountEntries.size >= this.limits.maxEntries) ||
      (requiresNetworkEntry &&
        this.networkEntries.size >= this.limits.maxEntries)
    ) {
      return false;
    }

    if (requiresAccountEntry) {
      this.accountEntries.set(keys.accountKey, { startedAt: now, attempts: 0 });
    }
    if (requiresNetworkEntry) {
      this.networkEntries.set(keys.networkKey, { startedAt: now, attempts: 0 });
    }
    this.accountEntries.get(keys.accountKey)!.attempts += 1;
    this.networkEntries.get(keys.networkKey)!.attempts += 1;
    if (this.globalAttempts === 0) this.globalStartedAt = now;
    this.globalAttempts += 1;
    return true;
  }

  /** Compatibility for callers that have only one test key. */
  checkAndRecord(key: string, now: number): boolean {
    return this.checkAndRecordAdmission(
      { accountKey: key, networkKey: key },
      now,
    );
  }

  size(): number {
    return Math.max(this.accountEntries.size, this.networkEntries.size);
  }
}

/**
 * Admission control backed by the shared rate-limit store. Three independent budgets (per network,
 * per account, one global) as in `EmailAuthThrottle`. The shared store can only count, not peek,
 * so the budgets are consumed narrowest-first and stop at the first refusal:
 *
 *  - network first: it is the requester's own budget, so a network that is already refused cannot
 *    go on charging the account budget of whatever email it names;
 *  - account next;
 *  - global last, charged only for a request both narrower budgets admitted. A refused flood
 *    therefore never consumes the budget every other client shares: one network can spend at most
 *    its own network limit of the global budget per window.
 *
 * A refused request leaves every later budget untouched, as in the in-memory variant. Without a
 * peek, the budgets before the refusing one are still charged; with this order those are only the
 * requester's own network budget and the account it named.
 */
export class SharedEmailAuthThrottle implements EmailAuthAdmission {
  private readonly limits: EmailAuthThrottleLimits;

  constructor(
    limits: Partial<EmailAuthThrottleLimits> = {},
    private readonly environment?: NodeJS.ProcessEnv,
  ) {
    this.limits = { ...defaultThrottleLimits, ...limits };
  }

  async checkAndRecordAdmission(
    keys: EmailAuthAdmissionKeys,
    now: number,
  ): Promise<boolean> {
    if (!Number.isFinite(now) || !keys.accountKey || !keys.networkKey) {
      return false;
    }
    const budgets = [
      {
        scope: "email-auth-network",
        key: keys.networkKey,
        limit: this.limits.networkLimit,
      },
      {
        scope: "email-auth-account",
        key: keys.accountKey,
        limit: this.limits.accountLimit,
      },
      {
        scope: "email-auth-global",
        key: "all",
        limit: this.limits.globalLimit,
      },
    ];
    for (const budget of budgets) {
      const decision = await consumeRateLimit(
        { ...budget, windowMs: EMAIL_AUTH_THROTTLE_WINDOW_MS },
        { now, environment: this.environment },
      );
      if (!decision.allowed) return false;
    }
    return true;
  }
}
