import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement, memo, useEffect, useState } from "react";
import { act } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SOURCE_LOCALE, setLocale, t } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";
import { allText, renderTree } from "./helpers/render-tree";

const flatListProps = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("react-native", () => ({
  View: "View",
  Platform: { OS: "ios" },
  FlatList: (props: Record<string, unknown>) => {
    flatListProps.push(props);
    return null;
  },
}));

afterEach(() => {
  act(() => setLocale(SOURCE_LOCALE));
  flatListProps.length = 0;
});

// react-navigation renders each screen inside a StaticContainer that skips
// re-renders unless the route/navigation props change; model it here.
const StaticScreenBoundary = memo(
  function StaticScreenBoundary({ children }: { children: React.ReactNode }) {
    return <>{children}</>;
  },
  () => true,
);

const mounts = { count: 0 };

function Caption() {
  return createElement("Text", null, t("feed.photoSharedBy", { name: "Ada" }));
}

function NoSubscription() {
  return null;
}

function makeScreen(subscribes: boolean) {
  const subscribe = subscribes ? useLocale : NoSubscription;
  return function Screen() {
    subscribe();
    const [draft] = useState(() => `draft-${Math.random()}`);
    useEffect(() => {
      mounts.count += 1;
    }, []);
    return createElement("View", { testID: draft }, createElement(Caption));
  };
}

describe("switching language re-renders in place", () => {
  it("updates t() copy inside a memoised screen boundary without remounting it", async () => {
    mounts.count = 0;
    const Screen = makeScreen(true);
    const renderer = await renderTree(
      <StaticScreenBoundary>
        <Screen />
      </StaticScreenBoundary>,
    );
    const draftBefore = renderer.root.findByType("View" as never).props.testID;
    expect(allText(renderer)).toBe("Photo shared by Ada");

    await act(async () => setLocale("es"));
    expect(allText(renderer)).toBe("Foto compartida por Ada");
    // Same instance: state kept, mount effect not re-run (no remount).
    expect(renderer.root.findByType("View" as never).props.testID).toBe(
      draftBefore,
    );
    expect(mounts.count).toBe(1);
  });

  it("would keep stale copy if a screen did not subscribe (why routes call useLocale)", async () => {
    const Screen = makeScreen(false);
    const renderer = await renderTree(
      <StaticScreenBoundary>
        <Screen />
      </StaticScreenBoundary>,
    );
    await act(async () => setLocale("es"));
    expect(allText(renderer)).toBe("Photo shared by Ada");
  });

  it("passes the locale to FlatList as extraData so list cells re-render", async () => {
    const { VirtualList } = await import("../components/virtual-list");
    function ListScreen() {
      useLocale();
      return (
        <VirtualList
          data={["a"]}
          keyExtractor={(item) => item}
          renderItem={() => <Caption />}
        />
      );
    }
    await renderTree(
      <StaticScreenBoundary>
        <ListScreen />
      </StaticScreenBoundary>,
    );
    expect(flatListProps.at(-1)?.extraData).toBe("en");
    await act(async () => setLocale("es"));
    expect(flatListProps.at(-1)?.extraData).toBe("es");
  });
});

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

describe("route tree wiring", () => {
  it("does not key the root navigation tree by locale", () => {
    const layout = readFileSync("app/_layout.tsx", "utf8");
    expect(layout).not.toMatch(/key=\{locale\}/);
    expect(layout).toContain("<PlatformMaintenanceNotice>");
    expect(layout).toContain("useLocale();");
  });

  it("every route screen subscribes to the locale", () => {
    const missing = routeFiles("app")
      .filter(
        (file) =>
          !file.endsWith("app/_layout.tsx") &&
          !file.endsWith("app/+native-intent.tsx"),
      )
      .filter((file) => {
        const source = readFileSync(file, "utf8");
        if (/^export default (\w+);$/m.test(source)) {
          // Re-exported component (e.g. the profile tab): check its source.
          const from = source.match(/from "@\/(components\/[\w-]+)"/)?.[1];
          return !(
            from && readFileSync(`${from}.tsx`, "utf8").includes("useLocale();")
          );
        }
        return !source.includes("useLocale();");
      });
    expect(missing).toEqual([]);
  });
});
