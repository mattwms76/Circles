import { readLocalizedSource } from "./localized-source";

/**
 * app/create.tsx is a thin shell: the Create screen's state lives in hooks/create/* (composed by
 * use-create-composer.ts) and its markup in components/create/*. Source-text contract tests that
 * used to read the one big route file read the concatenation, state first, so ordering assertions
 * still cover the same code.
 */
const STATE_ORDER = [
  "use-create-base.ts",
  "use-create-lifecycle.ts",
  "use-create-focus.ts",
  "use-create-guards.ts",
  "use-create-media.ts",
  "use-create-submit.ts",
  "use-create-publish.ts",
  "use-create-text-queue.ts",
  "use-create-composer.ts",
];

export const CREATE_SOURCE_FILES = [
  "hooks/use-create-data.ts",
  ...STATE_ORDER.map((name) => `hooks/create/${name}`),
  // Render order, so "from X to Y" slices in the contract tests read the same as before.
  ...[
    "create-screen-view.tsx",
    "create-header.tsx",
    "create-mode-picker.tsx",
    "create-availability-notices.tsx",
    "create-profile-row.tsx",
    "create-text-fields.tsx",
    "create-circle-settings.tsx",
    "create-media-section.tsx",
    "create-live-notice.tsx",
    "create-publish-actions.tsx",
    "create-recorder-modal.tsx",
  ].map((name) => `components/create/${name}`),
  "app/create.tsx",
];

export function createScreenSource(): string {
  return CREATE_SOURCE_FILES.map((path) => readLocalizedSource(path)).join(
    "\n",
  );
}
