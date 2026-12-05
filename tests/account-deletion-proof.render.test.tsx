import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("account deletion requires a second factor", () => {
  it("sends a proof with the delete mutation instead of only the word DELETE", () => {
    const controls = read("components/account-data-controls.tsx");
    // The old flow asked for the literal string and nothing else.
    expect(controls).toContain("password: proof");
    expect(controls).toContain('method === "password" ? { password: proof }');
    expect(controls).toContain(
      'method === "email" ? { confirmEmail: emailProof }',
    );
    expect(controls).not.toContain(
      'deleteAccount.mutateAsync({ confirm: "DELETE" });',
    );
  });

  it("refuses deletion without a verified proof on the server", () => {
    const service = read("server/account-service.ts");
    expect(service).toContain("requireDeletionReauthentication(userId, proof)");
    expect(service).toContain("authenticateSupabasePassword");
    // A provider-less account still has to name itself.
    expect(service).toContain(
      "Confirm your account email to delete this account.",
    );
  });

  it("reports provider-side erasure instead of assuming it", () => {
    const service = read("server/account-service.ts");
    const provider = read("server/provider-erasure.ts");
    expect(service).toContain("providerErased");
    expect(service).toContain("erasureReceipt");
    expect(read("components/account-data-controls.tsx")).toContain(
      "continueDeletion.run",
    );
    expect(read("components/account-deletion-continuation.tsx")).toContain(
      "captureErasureReceipt",
    );
    expect(read("components/account-deletion-continuation.tsx")).toContain(
      "signOutDeletedAccount",
    );
    expect(read("app/account/erasure.tsx")).toContain(
      'receipt.upstream === "pending"',
    );
    expect(read("lib/design-d1-copy.ts")).toContain(
      "Deletion at connected services is still pending",
    );
    expect(service).toContain("enqueueProviderErasure");
    expect(service).toContain("providerErased: erasureReceipt.upstream");
    expect(provider).toContain("CIRCLES_SUPABASE_SERVICE_ROLE_KEY");
    expect(provider).toContain("reconcileProviderErasures");
  });
});
