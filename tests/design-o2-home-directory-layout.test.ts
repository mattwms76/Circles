import { describe, expect, it } from "vitest";
import {
  DIRECTORY_WIDE_COVER_WIDTH,
  HOME_MOMENT_TILE_WIDTH,
  isDirectoryWideCard,
  shouldStackHomeIntro,
} from "../lib/directory-ui";
import { d28005PeopleRowActionLayout } from "../lib/people-row";
import { TYPE } from "../lib/ui-scales";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

const source = (path: string) =>
  readLocalizedSource(new URL(`../${path}`, import.meta.url), "utf8");
const home = sourceWithDataHooks("app/(tabs)/index.tsx");
const discover = sourceWithDataHooks("app/(tabs)/discover.tsx");
const circles = sourceWithDataHooks("app/(tabs)/circles.tsx");
const card = sourceWithDataHooks("components/circle-card.tsx");
const storyRail = sourceWithDataHooks("components/stories-rail.tsx");

describe("o2 measured directory layout", () => {
  it("stacks the Home intro based on measured available width including initial unknown width", () => {
    expect(shouldStackHomeIntro(null)).toBe(true);
    expect(shouldStackHomeIntro(288)).toBe(true);
    expect(shouldStackHomeIntro(350)).toBe(true);
    expect(shouldStackHomeIntro(360)).toBe(true);
    expect(shouldStackHomeIntro(361)).toBe(false);
    expect(home).toContain("setIntroWidth(event.nativeEvent.layout.width)");
    expect(home).toContain('flexDirection: stackIntro ? "column" : "row"');
  });

  it("stacks People actions through common phone card widths but not on a tablet", () => {
    for (const width of [288, 335, 350, 380]) {
      expect(d28005PeopleRowActionLayout(width)).toBe("full-width");
    }
    expect(d28005PeopleRowActionLayout(390)).toBe("inline");
    expect(d28005PeopleRowActionLayout(680)).toBe("inline");
    expect(discover).toContain(
      "const nextWidth = event.nativeEvent.layout.width",
    );
  });

  it("adapts the actual card at 600 points without changing 16:9 image fit or Join semantics", () => {
    expect(isDirectoryWideCard(null)).toBe(false);
    expect(isDirectoryWideCard(Number.NaN)).toBe(false);
    expect(isDirectoryWideCard(599)).toBe(false);
    expect(isDirectoryWideCard(600)).toBe(true);
    expect(isDirectoryWideCard(698)).toBe(true);
    expect(DIRECTORY_WIDE_COVER_WIDTH).toBe(220);
    expect(card).toContain("setCardWidth(event.nativeEvent.layout.width)");
    expect(card).toContain('flexDirection: directoryWide ? "row" : "column"');
    expect(card).toContain("aspectRatio: 16 / 9");
    expect(card).toContain('contentFit="cover"');
    expect(card).toContain("!joinFlight.current.start(capturedScope)");
    expect(card).toContain("if (!isCurrentCircleScope(capturedScope)) return");
  });

  it("shows the full circle name while preserving bounded descriptions and complete navigation labels", () => {
    const title = card.slice(
      card.indexOf("accessibilityLabel={`Open ${circle.name}`}"),
      card.indexOf("{circle.description}"),
    );
    expect(title).toContain('variant="sectionTitle"');
    const name = title.slice(0, title.indexOf("{circle.name}"));
    expect(name).not.toContain("numberOfLines");
    expect(title).toContain("numberOfLines={2}");
    expect(title).toContain("minHeight: 44");
  });

  it("keeps extracted Stories tiles 72 points wide with intentional one-line labels and complete accessible identities", () => {
    expect(HOME_MOMENT_TILE_WIDTH).toBe(72);
    expect(storyRail.match(/width: HOME_MOMENT_TILE_WIDTH/g)).toHaveLength(2);
    expect(storyRail.match(/ellipsizeMode="tail"/g)).toHaveLength(2);
    expect(storyRail).toContain("`${group.author.name}’s stories`");
    expect(storyRail).toMatch(
      /viewerId === null\s*\? "Sign in to add a story"\s*: "Add story"/,
    );
    expect(storyRail).toContain("flexShrink: 0");
    expect(home).toContain("<StoriesRail");
    expect(home).toContain("router.push(`/stories/${authorId}`)");
  });

  it("ranks fully wrapping Discover Live titles above 12/18 metadata", () => {
    expect(TYPE.cardTitle).toMatchObject({
      fontSize: 18,
      lineHeight: 25,
      fontWeight: "700",
    });
    expect(TYPE.meta).toMatchObject({ fontSize: 12, lineHeight: 18 });
    expect(discover).toMatch(/<Heading level=\{2\} variant="cardTitle">/);
    const live = discover.slice(discover.indexOf('tab === "Live" &&'));
    expect(live).toContain('variant="meta"');
    expect(live).toContain("gap: SPACE[6]");
    expect(live).not.toContain("numberOfLines");
  });

  it("centres Home terminal disclosure and circle footer without truncating disclosures", () => {
    const disclosure = home.slice(
      home.indexOf(
        'accessibilityLabel="You’re all caught up. Go make a moment."',
      ),
    );
    expect(disclosure).toContain('textAlign: "center"');
    expect(disclosure).toContain("maxWidth: 330");
    expect(disclosure).not.toContain("numberOfLines");
    expect(card).toMatch(
      /s\.between,\s*\{ alignItems: "center", marginTop: SPACE\[6\] \}/,
    );
  });

  it("keeps the original colour scheme throughout owned screens", () => {
    for (const path of ["app/(tabs)/discover.tsx", "lib/people-row.ts"]) {
      expect(source(path)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
    expect(discover).toContain("borderColor: C.controlBorder");
    expect(circles).toContain("borderColor: C.controlBorder");
    expect(storyRail).toContain("color={C.actionText}");
    expect(home).toContain(
      '<Icon name="leaf-outline" color="#A0AB91" size={20} />',
    );
    expect(card).toContain('backgroundColor: "#FFFFFFE8"');
    expect(circles).toContain('backgroundColor: "#506744"');
    expect(circles).toContain(
      "backgroundColor: A26_CIRCLE_HERO_BACKPLATE_COLOR",
    );
    expect(circles).toContain('color: "#EEF6E9"');
    expect(circles).toContain("color: C.onInk");
    expect(source("lib/directory-ui.ts")).toContain(
      'export const A26_CIRCLE_HERO_BACKPLATE_COLOR = "#26351E";',
    );
  });
});
