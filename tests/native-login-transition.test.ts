import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import {
  completeNativeLoginTransition,
  confirmNativeLoginAfterEmailAuthDrain,
} from "../hooks/native-login-transition";

function makeNativeLoginTransitionQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

describe("provider native-login completion transition", () => {
  it("resets guest UI, removes stale account state, and verifies the freshly persisted bearer", async () => {
    const queryClient = makeNativeLoginTransitionQueryClient();
    const privateFeedKey = ["trpc", "social.feed", { filter: "for-you" }];
    const guestAuthKey = ["trpc", "auth.me"];
    queryClient.setQueryData(privateFeedKey, ["synthetic private entry"]);
    queryClient.getMutationCache().build(queryClient, {
      mutationKey: ["trpc", "social.sendMessage"],
      mutationFn: async () => undefined,
    });

    let resolveStaleGuest!: (value: { id: number } | null) => void;
    let staleGuestRequestWasAborted = false;
    const staleGuestRequest = queryClient.fetchQuery({
      queryKey: guestAuthKey,
      queryFn: ({ signal }) =>
        new Promise<{ id: number } | null>((resolve) => {
          resolveStaleGuest = resolve;
          signal.addEventListener("abort", () => {
            staleGuestRequestWasAborted = true;
          });
        }),
    });
    void staleGuestRequest.catch(() => undefined);

    const transitionSteps: string[] = [];
    const verifiedUser = { id: 42, name: "Synthetic user" };
    const completedUser = await completeNativeLoginTransition({
      queryClient,
      resetLoginModal: () => transitionSteps.push("modal"),
      resetSigning: () => transitionSteps.push("signing"),
      clearCachedUser: async () => {
        transitionSteps.push("cached-user");
      },
      clearPrivateImageCaches: async () => {
        transitionSteps.push("private-images");
      },
      invalidateAuth: async () => {
        transitionSteps.push("invalidate-auth");
        expect(staleGuestRequestWasAborted).toBe(true);
        expect(queryClient.getQueryData(privateFeedKey)).toBeUndefined();
        expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
      },
      refetchAuth: async () => {
        transitionSteps.push("refetch-auth");
        return { data: verifiedUser };
      },
    });

    expect(completedUser).toEqual(verifiedUser);
    expect(transitionSteps).toEqual([
      "modal",
      "signing",
      "cached-user",
      "private-images",
      "invalidate-auth",
      "refetch-auth",
    ]);

    resolveStaleGuest({ id: 7 });
    await Promise.resolve();
    expect(queryClient.getQueryData(guestAuthKey)).toBeUndefined();
  });

  it("does not establish an authenticated identity when the fresh auth.me result remains guest", async () => {
    const queryClient = makeNativeLoginTransitionQueryClient();
    const calls: string[] = [];

    const completedUser = await completeNativeLoginTransition({
      queryClient,
      resetLoginModal: () => calls.push("modal"),
      resetSigning: () => calls.push("signing"),
      clearCachedUser: async () => {
        calls.push("cached-user");
      },
      clearPrivateImageCaches: async () => {
        calls.push("private-images");
      },
      invalidateAuth: async () => {
        calls.push("invalidate-auth");
      },
      refetchAuth: async () => {
        calls.push("refetch-auth");
        return { data: null };
      },
    });

    expect(completedUser).toBeNull();
    expect(calls).toEqual([
      "modal",
      "signing",
      "cached-user",
      "private-images",
      "invalidate-auth",
      "refetch-auth",
    ]);
  });
  it("a scoped callback stops before clearing replacement caches when account ownership changes during query cancellation", async () => {
    const queryClient = makeNativeLoginTransitionQueryClient();
    queryClient.setQueryData(["replacement-private"], ["B"]);
    let current = true;
    vi.spyOn(queryClient, "cancelQueries").mockImplementation(async () => {
      current = false;
    });
    const clearCachedUser = vi.fn();
    const clearPrivateImageCaches = vi.fn();
    const refetchAuth = vi.fn();
    await expect(
      completeNativeLoginTransition({
        queryClient,
        isCurrent: () => current,
        resetLoginModal: () => {},
        resetSigning: () => {},
        clearCachedUser,
        clearPrivateImageCaches,
        invalidateAuth: vi.fn(),
        refetchAuth,
      }),
    ).rejects.toThrow("continuation changed");
    expect(queryClient.getQueryData(["replacement-private"])).toEqual(["B"]);
    expect(clearCachedUser).not.toHaveBeenCalled();
    expect(clearPrivateImageCaches).not.toHaveBeenCalled();
    expect(refetchAuth).not.toHaveBeenCalled();
  });
  it("a superseded callback cannot capture or clean up B's bearer after its email drain", async () => {
    let current = true;
    const getNativeBearer = vi.fn();
    const clearLocalCredentials = vi.fn();
    const remoteLogout = vi.fn();
    expect(
      await confirmNativeLoginAfterEmailAuthDrain({
        isCurrent: () => current,
        drainEmailAuthRequests: async () => {
          current = false;
        },
        getNativeBearer,
        completeTransition: vi.fn(),
        clearLocalCredentials,
        remoteLogout,
      }),
    ).toEqual({ authenticatedUser: null, cleanup: null });
    expect(getNativeBearer).not.toHaveBeenCalled();
    expect(clearLocalCredentials).not.toHaveBeenCalled();
    expect(remoteLogout).not.toHaveBeenCalled();
  });
});
