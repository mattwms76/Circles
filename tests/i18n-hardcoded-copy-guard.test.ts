import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  findHardcodedCopy,
  findHardcodedCopyInSource,
} from "./helpers/hardcoded-copy-scan";

/**
 * Member-visible copy in app/ and components/ is read from the English catalog
 * (lib/i18n/catalog/en) with t() so it can be translated. This guard fails when
 * new English is written straight into JSX. Separators, numbers and the brand
 * name are allowed (see ALLOWED_TOKENS in the scanner).
 */
const SCREEN_FILES = globSync("{app,components}/**/*.tsx").sort();

describe("hard-coded copy guard", () => {
  it("scans the app and component screens", () => {
    expect(SCREEN_FILES.length).toBeGreaterThan(100);
  });

  it("finds no hard-coded member-visible text in app/ or components/", () => {
    const found = SCREEN_FILES.flatMap((file) => findHardcodedCopy(file)).map(
      ({ file, line, text }) => `${file}:${line} ${JSON.stringify(text)}`,
    );
    expect(
      found,
      "Move this copy into lib/i18n/catalog/en and render it with t()",
    ).toEqual([]);
  });

  it("flags JSX text, copy props and rendered literals", () => {
    const source = `
      export function Example({ busy, name }: { busy: boolean; name: string }) {
        return (
          <View accessibilityLabel="Close sheet">
            <Text>Welcome back</Text>
            <TextInput placeholder="Search" title={"Save"} />
            <Text>{busy ? "Saving…" : name}</Text>
            <Button label={\`Invite \${name}\`} />
            <Card item={{ title: "Pinned" }} />
          </View>
        );
      }
    `;
    expect(
      findHardcodedCopyInSource("example.tsx", source).map((f) => f.text),
    ).toEqual([
      "Close sheet",
      "Welcome back",
      "Search",
      "Save",
      "Saving…",
      "Invite",
      "Pinned",
    ]);
  });

  it("allows translated copy, tokens, separators, numbers and the brand name", () => {
    const source = `
      export function Example({ count, mode }: { count: number; mode: string }) {
        return (
          <View testID="circle-row" accessibilityRole="button" accessibilityLabel={t("shell.close")}>
            <Text>Circles</Text>
            <Text> · </Text>
            <Text>{count} · 24</Text>
            <Text>{t("common.cancel")}</Text>
            <Icon name="chevron-right" variant={mode === "Compact" ? "small" : "large"} />
            <Text>{mode === "Saved" ? t("profile.saved") : t("profile.posts")}</Text>
          </View>
        );
      }
    `;
    expect(findHardcodedCopyInSource("example.tsx", source)).toEqual([]);
  });
});
