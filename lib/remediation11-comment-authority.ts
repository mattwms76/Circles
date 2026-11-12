import { createBatch1OperationInstance } from "./batch1-mutation-feedback";

/** A definitive server denial retires local resource authority, not just a page. */
export function isRemediation11CommentAuthorityDenial(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, data } = error as { code?: unknown; data?: unknown };
  if (code === "UNAUTHORIZED" || code === "FORBIDDEN") return true;
  if (!data || typeof data !== "object") return false;
  const nestedCode = (data as { code?: unknown }).code;
  return nestedCode === "UNAUTHORIZED" || nestedCode === "FORBIDDEN";
}

/** Distinct revisions also retire pending feedback across A → B → A re-entry. */
export function createRemediation11CommentOperationInstance() {
  const instance = createBatch1OperationInstance();
  let revision = 0;
  return {
    ...instance,
    createIdentity(accountId: number | null, resourceId: string) {
      return instance.createIdentity(accountId, resourceId, ++revision);
    },
  };
}
