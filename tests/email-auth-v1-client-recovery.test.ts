import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH,
  EMAIL_AUTH_RESEND_COOLDOWN_MS,
  EMAIL_AUTH_SESSION_LIFETIME_HOURS,
  type AccountSecurityStatus,
} from "../shared/email-auth-contract";
import {
  accountSecurityQueryHash,
  consumeEmailLinkFragment,
  createEmailLinkMemoryStore,
  deriveAccountSecurityState,
  emailDeliveryInputError,
  emailResendSecondsRemaining,
  logoutEverywhereThenLocally,
  newPasswordInputError,
  parseEmailLinkFragment,
  resetLinkState,
} from "../lib/email-auth-recovery";
import { logoutAndPurgeClientSession } from "../lib/client-session";

const linked: AccountSecurityStatus = {
  emailSignInLinked: true,
  accountEmail: "member@example.test",
  canChangePassword: true,
  emailAuthAvailable: true,
  sessionLifetimeHours: EMAIL_AUTH_SESSION_LIFETIME_HOURS,
};

describe("email auth v1 recovery decisions", () => {
  it("allows the first delivery, including epoch zero, and enforces the full shared cooldown", () => {
    expect(emailResendSecondsRemaining(null, 0)).toBe(0);
    expect(emailResendSecondsRemaining(0, 0)).toBe(60);
    expect(emailResendSecondsRemaining(100, 100)).toBe(60);
    expect(emailResendSecondsRemaining(100, 101)).toBe(60);
    expect(emailResendSecondsRemaining(100, 1100)).toBe(59);
    expect(
      emailResendSecondsRemaining(100, 100 + EMAIL_AUTH_RESEND_COOLDOWN_MS - 1),
    ).toBe(1);
    expect(
      emailResendSecondsRemaining(100, 100 + EMAIL_AUTH_RESEND_COOLDOWN_MS),
    ).toBe(0);
    expect(emailResendSecondsRemaining(100, 90000)).toBe(0);
  });

  it.each([
    ["short", "short", "8 characters"],
    ["x".repeat(1025), "x".repeat(1025), "too long"],
    ["long-password", "different-password", "don’t match"],
  ])(
    "validates the password bounds and exact confirmation",
    (password, confirmation, copy) => {
      expect(newPasswordInputError(password, confirmation)).toContain(copy);
    },
  );

  it("accepts both contract boundaries and never trims passwords", () => {
    for (const password of ["x".repeat(8), "x".repeat(1024), " password "])
      expect(newPasswordInputError(password, password)).toBeNull();
    expect(newPasswordInputError(" password ", "password")).toContain(
      "don’t match",
    );
  });

  it("validates delivery email without a password or disclosing account existence", () => {
    expect(emailDeliveryInputError(" member@example.test ")).toBeNull();
    expect(emailDeliveryInputError("")).toBe("Enter a valid email address.");
    expect(emailDeliveryInputError("not-email")).toBe(
      "Enter a valid email address.",
    );
    expect(
      emailDeliveryInputError(`${"x".repeat(320)}@example.test`),
    ).not.toBeNull();
  });

  it("reads the hash once, strips it before parsing, and keeps only the pathname", () => {
    const order: string[] = [];
    const browser = {
      location: {
        get hash() {
          order.push("read");
          return "#access_token=in-memory&type=recovery";
        },
        pathname: "/account/reset",
      },
      history: {
        replaceState: vi.fn(() => {
          order.push("strip");
        }),
      },
    };
    expect(consumeEmailLinkFragment(browser)).toEqual({
      accessToken: "in-memory",
      type: "recovery",
      hasProviderError: false,
    });
    expect(order).toEqual(["read", "strip"]);
    expect(browser.history.replaceState).toHaveBeenCalledWith(
      null,
      "",
      "/account/reset",
    );
  });

  it.each([
    "error=access_denied",
    "error_code=otp_expired",
    "error_description=private%20provider%20detail",
  ])("rejects %s without returning raw provider errors", (error) => {
    const fragment = parseEmailLinkFragment(
      `#access_token=discarded&type=recovery&${error}`,
    );
    expect(fragment).toEqual({
      accessToken: null,
      type: "recovery",
      hasProviderError: true,
    });
    expect(resetLinkState(fragment, false)).toBe("invalid");
    expect(JSON.stringify(fragment)).not.toContain("private provider detail");
  });

  it("does not turn type=recovery into authority or require an unverifiable recovery claim", () => {
    expect(
      resetLinkState(parseEmailLinkFragment("#type=recovery"), false),
    ).toBe("invalid");
    expect(
      resetLinkState(
        parseEmailLinkFragment("#access_token=in-memory&type=signup"),
        false,
      ),
    ).toBe("form");
    expect(
      resetLinkState(parseEmailLinkFragment("#access_token=in-memory"), false),
    ).toBe("form");
    expect(resetLinkState(parseEmailLinkFragment(""), true)).toBe("success");
    expect(
      parseEmailLinkFragment(
        `#access_token=${"x".repeat(EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH + 1)}`,
      ).accessToken,
    ).toBeNull();
  });

  it("retains a token only in a screen-local memory store through Strict Mode replay, never after reload", () => {
    const browser = {
      location: {
        hash: "#access_token=in-memory&type=recovery",
        pathname: "/account/reset",
      },
      history: { replaceState: vi.fn() },
    };
    const store = createEmailLinkMemoryStore();
    const onChange = vi.fn();
    const unsubscribe = store.subscribe(onChange);
    store.capture(browser);
    expect(store.getSnapshot().accessToken).toBe("in-memory");
    unsubscribe();
    const unsubscribeAgain = store.subscribe(onChange);
    store.capture(browser);
    expect(browser.history.replaceState).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    store.clearToken();
    expect(store.getSnapshot().accessToken).toBeNull();
    expect(createEmailLinkMemoryStore().getSnapshot().accessToken).toBeNull();
    unsubscribeAgain();
    const source = readFileSync(
      new URL("../lib/email-auth-recovery.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(
      /localStorage|sessionStorage|SecureStore|AsyncStorage|console\./,
    );
  });

  it("discards even in-memory access tokens on the confirmation-only page", () => {
    const store = createEmailLinkMemoryStore(false);
    store.capture({
      location: {
        hash: "#access_token=discarded&type=signup",
        pathname: "/account/confirmed",
      },
      history: { replaceState: vi.fn() },
    });
    expect(store.getSnapshot()).toMatchObject({
      accessToken: null,
      captured: true,
      hasProviderError: false,
    });
  });

  it("derives security only for the current authenticated account", () => {
    expect(deriveAccountSecurityState(linked, false)).toBeNull();
    expect(deriveAccountSecurityState(undefined, true)).toBeNull();
    expect(deriveAccountSecurityState(linked, true)).toEqual({
      linked: true,
      accountEmail: "member@example.test",
      showConnect: false,
      showChangePassword: true,
    });
    expect(
      deriveAccountSecurityState(
        {
          ...linked,
          emailSignInLinked: false,
          canChangePassword: false,
          accountEmail: null,
        },
        true,
      ),
    ).toEqual({
      linked: false,
      accountEmail: "",
      showConnect: true,
      showChangePassword: false,
    });
    expect(
      deriveAccountSecurityState({ ...linked, emailAuthAvailable: false }, true)
        ?.showChangePassword,
    ).toBe(false);
    expect(
      deriveAccountSecurityState({ ...linked, canChangePassword: false }, true)
        ?.showChangePassword,
    ).toBe(false);
  });

  it("separates account-affine query cache identity without sending an actor input", () => {
    const key = [["auth", "security"], { type: "query" }];
    expect(accountSecurityQueryHash(7, key)).not.toBe(
      accountSecurityQueryHash(8, key),
    );
    expect(accountSecurityQueryHash(7, key)).toBe(
      accountSecurityQueryHash(7, key),
    );
  });
});

describe("email auth v1 logout-all ordering", () => {
  it("awaits server revocation before entering the existing local purge fences", async () => {
    const events: string[] = [];
    const queryClient = new QueryClient();
    queryClient.setQueryData(["private", 7], "old account draft");
    await logoutEverywhereThenLocally(
      async () => {
        events.push("server");
        return { success: true };
      },
      async () => {
        events.push("local");
        await logoutAndPurgeClientSession(
          async () => {
            events.push("cookie-confirmation");
          },
          queryClient,
          {
            clearLocalCredentials: async () => {
              events.push("credentials");
            },
            clearPrivateImageCaches: async () => {
              events.push("images");
            },
            resetProtectedNavigation: () => {
              events.push("navigation");
            },
          },
          {
            confirmPersisted: () => {
              events.push("barrier");
              return true;
            },
            clearAfterConfirmedLogout: () => {
              events.push("reopen");
              return true;
            },
          },
        );
      },
    );
    expect(events.slice(0, 3)).toEqual(["server", "local", "barrier"]);
    expect(events.at(-1)).toBe("reopen");
    expect(events).toContain("navigation");
    expect(queryClient.getQueryData(["private", 7])).toBeUndefined();
    queryClient.clear();
  });

  it("does not purge locally when the server fails", async () => {
    const local = vi.fn();
    await expect(
      logoutEverywhereThenLocally(async () => {
        throw new Error("synthetic outage");
      }, local),
    ).rejects.toThrow("synthetic outage");
    expect(local).not.toHaveBeenCalled();
  });

  it("propagates a local recovery failure after successful revocation instead of claiming completion", async () => {
    const local = vi.fn(async () => {
      throw new Error("secure cleanup incomplete");
    });
    await expect(
      logoutEverywhereThenLocally(async () => ({ success: true }), local),
    ).rejects.toThrow("secure cleanup incomplete");
    expect(local).toHaveBeenCalledOnce();
  });

  it("advertises both public manifest paths with their intended titles", () => {
    const manifest = JSON.parse(
      readFileSync(
        new URL("../public/manus-routes.json", import.meta.url),
        "utf8",
      ),
    );
    expect(manifest.routes).toContainEqual({
      path: "/account/reset",
      title: "Reset password",
    });
    expect(manifest.routes).toContainEqual({
      path: "/account/security",
      title: "Account security",
    });
    expect(
      new Set(manifest.routes.map((route: { path: string }) => route.path))
        .size,
    ).toBe(manifest.routes.length);
  });
});
