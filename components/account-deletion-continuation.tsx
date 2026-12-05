import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useCircles } from "../hooks/circles-context";
import { credentialAdmission } from "../lib/credential-admission";
import { captureErasureReceipt } from "../lib/erasure-receipt-handoff";
import { deliverAccountData } from "../lib/account-data-delivery";
import type { ProviderErasureReceipt } from "../shared/auth-lifecycle";
import { Button, T } from "./circles-ui";
import { StatusMessage } from "./status-message";
import { featureText as pf } from "../lib/profile-feature-copy";

type Owner = { actorId: number; credentialGeneration: number };
type DeleteResult = { erasureReceipt: ProviderErasureReceipt };
type Continuation = (
  owner: Owner,
  request: () => Promise<DeleteResult>,
) => Promise<void>;
const Context = createContext<{ run: Continuation; locked: boolean } | null>(
  null,
);
export function useAccountDeletionContinuation() {
  return useContext(Context);
}

/** Stable provider lifetime owns only this deletion's minimal receipt. Ordinary
 * export/mount fences remain strict. Only A -> its expected guest may complete;
 * B, competing logout, provider unmount and superseding operations cannot. */
export function AccountDeletionContinuationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user, authState, signOutDeletedAccount } = useCircles();
  const router = useRouter();
  const actor = useRef<number | null | undefined>(user?.id ?? null);
  const lifetime = useRef<object | null>(null);
  const sequence = useRef(0);
  const flight = useRef(false);
  const ownerRef = useRef<Owner | null>(null);
  const ownLogout = useRef<number | null>(null);
  const [ownLogoutGeneration, setOwnLogoutGeneration] = useState<number | null>(
    null,
  );
  const [retained, setRetained] = useState<{
    owner: Owner;
    value: ProviderErasureReceipt;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useLayoutEffect(() => {
    const mount = {};
    lifetime.current = mount;
    return () => {
      lifetime.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    actor.current = user?.id ?? (authState === "guest" ? null : undefined);
    if (
      ownerRef.current &&
      typeof actor.current === "number" &&
      actor.current !== ownerRef.current.actorId
    )
      ++sequence.current;
  }, [user?.id, authState]);
  if (retained && user && user.id !== retained.owner.actorId) setRetained(null);
  const run = useCallback<Continuation>(
    async (owner, request) => {
      if (
        flight.current ||
        !lifetime.current ||
        actor.current !== owner.actorId ||
        !credentialAdmission.isGenerationAdmitted(owner.credentialGeneration)
      )
        throw new Error("Deletion account changed.");
      const mount = lifetime.current;
      const operation = ++sequence.current;
      ownerRef.current = owner;
      const current = () =>
        lifetime.current === mount &&
        sequence.current === operation &&
        credentialAdmission.isGenerationAdmitted(owner.credentialGeneration) &&
        (actor.current === owner.actorId || actor.current === null);
      flight.current = true;
      ownLogout.current = null;
      setOwnLogoutGeneration(null);
      setPending(true);
      setError(null);
      setRetained(null);
      let locallyDeleted = false;
      try {
        const result = await request();
        if (!current()) return;
        locallyDeleted = true;
        setRetained({ owner, value: result.erasureReceipt });
        try {
          await captureErasureReceipt(
            result.erasureReceipt,
            owner.actorId,
            owner.credentialGeneration,
            current,
          );
        } catch {
          if (!current()) return;
          await deliverAccountData(
            JSON.stringify(result.erasureReceipt),
            "circles-erasure-receipt.json",
          );
        }
        if (!current()) return;
        // This exact logout is the only permitted generation change for the
        // private fallback. There is no await between ownership and initiation.
        ownLogout.current = owner.credentialGeneration + 1;
        setOwnLogoutGeneration(owner.credentialGeneration + 1);
        router.replace("/account/erasure");
        if (!signOutDeletedAccount)
          throw new Error("Deletion sign-out unavailable.");
        await signOutDeletedAccount({
          expectedActor: owner.actorId,
          credentialGeneration: owner.credentialGeneration,
        });
        if (
          lifetime.current === mount &&
          sequence.current === operation &&
          (actor.current === null || actor.current === owner.actorId) &&
          credentialAdmission.getSnapshot().generation === ownLogout.current
        ) {
          // Restore only this public receipt route after the normal protected
          // navigation purge. Never navigate a replacement account.
          router.replace("/account/erasure");
          setRetained(null);
        }
      } catch (cause) {
        if (!locallyDeleted) throw cause;
        if (lifetime.current === mount && sequence.current === operation)
          setError(
            pf(
              "Local account deletion completed, but receipt delivery or sign-out could not be confirmed. Save the private receipt below and finish secure sign-out; upstream erasure may remain pending.",
            ),
          );
      } finally {
        flight.current = false;
        if (lifetime.current === mount) setPending(false);
      }
    },
    [signOutDeletedAccount, router],
  );
  const generation = credentialAdmission.getSnapshot().generation;
  const safeFallback =
    retained &&
    (user?.id === retained.owner.actorId || (!user && authState === "guest")) &&
    (generation === retained.owner.credentialGeneration ||
      (!user && generation === ownLogoutGeneration));
  async function finishRetainedSignOut() {
    if (
      !retained ||
      !signOutDeletedAccount ||
      !lifetime.current ||
      flight.current
    )
      return;
    const mount = lifetime.current;
    const now = credentialAdmission.getSnapshot().generation;
    const owner = retained.owner;
    if (
      (actor.current !== null && actor.current !== owner.actorId) ||
      (now !== owner.credentialGeneration && now !== ownLogout.current)
    )
      return;
    const operation = ++sequence.current;
    const current = () =>
      lifetime.current === mount &&
      sequence.current === operation &&
      credentialAdmission.getSnapshot().generation === now &&
      (actor.current === null || actor.current === owner.actorId);
    flight.current = true;
    setPending(true);
    try {
      // A retry can have its own logout generation. Rebind the one-time public
      // handoff to that generation before initiating its secure local purge.
      await captureErasureReceipt(retained.value, owner.actorId, now, current);
      if (!current()) return;
      ownLogout.current = now + 1;
      setOwnLogoutGeneration(now + 1);
      router.replace("/account/erasure");
      await signOutDeletedAccount({
        expectedActor: owner.actorId,
        credentialGeneration: now,
      });
      if (
        lifetime.current === mount &&
        sequence.current === operation &&
        (actor.current === null || actor.current === owner.actorId) &&
        credentialAdmission.getSnapshot().generation === ownLogout.current
      ) {
        router.replace("/account/erasure");
        setRetained(null);
      }
    } catch {
      if (lifetime.current === mount && sequence.current === operation)
        setError(
          pf(
            "Local account deletion completed, but receipt delivery or sign-out could not be confirmed. Save the private receipt below and finish secure sign-out; upstream erasure may remain pending.",
          ),
        );
    } finally {
      flight.current = false;
      if (lifetime.current === mount) setPending(false);
    }
  }
  return (
    <Context.Provider value={{ run, locked: pending || retained !== null }}>
      {children}
      {safeFallback && (
        <View style={{ padding: 24, gap: 8 }}>
          <StatusMessage
            tone="info"
            message={pf(
              "Local account deletion completed. Keep this private receipt to check upstream erasure; it is not a sign-in credential.",
            )}
          />
          <T selectable>{retained.value.receipt}</T>
          <Button
            title={pf("Save private erasure receipt")}
            secondary
            disabled={pending}
            onPress={() => {
              const now = credentialAdmission.getSnapshot().generation;
              if (
                !lifetime.current ||
                flight.current ||
                (actor.current !== null &&
                  actor.current !== retained.owner.actorId) ||
                (now !== retained.owner.credentialGeneration &&
                  now !== ownLogout.current)
              )
                return;
              void deliverAccountData(
                JSON.stringify(retained.value),
                "circles-erasure-receipt.json",
              ).catch(() => {
                if (lifetime.current)
                  setError(
                    pf(
                      "The receipt could not be delivered. Keep it private and try again.",
                    ),
                  );
              });
            }}
          />
          <Button
            title={pf("Finish secure sign-out")}
            secondary
            disabled={pending}
            onPress={() => void finishRetainedSignOut()}
          />
          <StatusMessage message={error} tone="error" />
        </View>
      )}
    </Context.Provider>
  );
}
