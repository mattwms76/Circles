import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { SPACE, TYPE } from "../lib/ui-scales";
import {
  createInitialRecordingLifecycle,
  shouldMountRecorderCamera,
} from "../lib/recording-lifecycle";
import { C, resolveColorValue } from "../lib/circles-theme";
import { liveMediaStatusPresentation } from "../components/live-ui";
import { contrastRatio } from "../lib/ui-accessibility";
import { d28LiveStatusOverlayStyles } from "../lib/live-status-overlay";
import { createScreenSource } from "./helpers/create-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  Appearance: { getColorScheme: () => "light" },
}));

const source = (path: string) => readLocalizedSource(path, "utf8");
// The create screen and the composer pieces split out of it are one contract.
const create = [
  createScreenSource(),
  source("components/composer-pill.tsx"),
].join("\n");
const detail = sourceWithDataHooks("app/live/[id].tsx");
const native = source("components/video-recorder.native.tsx");
function jsxElements(path: string, tag: string) {
  const file = ts.createSourceFile(
    path,
    source(path),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const nodes: ts.JsxElement[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isJsxElement(node) &&
      node.openingElement.tagName.getText(file) === tag
    )
      nodes.push(node);
    ts.forEachChild(node, visit);
  }
  visit(file);
  return { file, nodes };
}
describe("o5 Create and Live design remediation", () => {
  it.each(["app/live/index.tsx", "app/live/[id].tsx"])(
    "gives %s title its own uncapped full-width row",
    (path) => {
      const { nodes, file } = jsxElements(path, "Heading");
      const title = nodes.find((node) =>
        node.children.some(
          (child) =>
            ts.isJsxExpression(child) &&
            child.expression?.getText(file) === "live.title",
        ),
      );
      expect(title).toBeDefined();
      expect(title!.openingElement.getText(file)).toContain('width: "100%"');
      expect(title!.openingElement.getText(file)).not.toContain(
        "numberOfLines",
      );
      expect(title!.parent.getText(file)).toContain("SPACE[12]");
      expect(source(path)).toContain('overflowWrap: "anywhere"');
    },
  );
  it("aligns composer chrome and form to a 620px column and keeps dismissal guards", () => {
    expect(create.match(/maxWidth: 620/g)?.length).toBeGreaterThanOrEqual(2);
    expect(create).toContain("padding: SPACE[20]");
    expect(create).toContain('label="Close composer"');
    expect(create).toContain("if (draftEditingLocked()) return;");
  });
  it("uses theme-correct selected pills and meaningful composer boundaries", () => {
    expect(create).toContain("borderColor: selected ? C.ink : C.controlBorder");
    expect(create.match(/selected \? C.onInk : C.secondary/g)).toHaveLength(2);
    expect(create).toMatch(/borderStyle: "dashed",\s+borderColor: "#CFD3C5"/);
    expect(native).toContain("durationChoiceTextSelected: { color: C.onInk }");
    expect(detail).toMatch(
      /maxHeight: 126,[\s\S]{0,200}textAlignVertical: "top"/,
    );
    // Live composer matches chat control edge tokens (D26-18).
    expect(detail).toContain("borderColor: C.controlBorder");
  });
  it("keeps capture specifications native-only and web guidance inside the chooser", () => {
    expect(create).toMatch(
      /\(mode === "post" \|\| mode === "story"\)\s*&&\s*Platform\.OS !== "web"/,
    );
    expect(create).not.toContain(
      "Record a 30- or 60-second clip in the iOS or Android app.",
    );
    const upload = create.search(/accessibilityLabel=\{\s+asset/);
    expect(upload).toBeGreaterThan(-1);
    expect(create.indexOf("Choose a photo or existing MP4.")).toBeGreaterThan(
      upload,
    );
    expect(create.match(/JPEG, PNG, WebP or MP4/g)).toHaveLength(1);
    expect(create).toContain("720p where supported");
  });
  it("delegates detailed error announcements to the recovery card without duplicating copy", () => {
    expect(liveMediaStatusPresentation("Transport failure", true).message).toBe(
      "Video unavailable",
    );
    expect(
      liveMediaStatusPresentation("Joining live stream…", true).message,
    ).toBe("Joining live stream…");
    expect(liveMediaStatusPresentation("Live", true).message).toBeNull();
    expect(liveMediaStatusPresentation("Transport failure").message).toBe(
      "Transport failure",
    );
    expect(detail).toContain("errorRecoveryInRoute");
    const { file, nodes } = jsxElements("app/live/[id].tsx", "View");
    const card = nodes.find(
      (node) =>
        node.getText(file).includes('title="Rejoin live video"') &&
        node.openingElement.getText(file).includes("backgroundColor: C.soft"),
    );
    expect(card?.openingElement.getText(file)).toContain("gap: SPACE[12]");
    expect(card?.openingElement.getText(file)).toContain("padding: SPACE[16]");
    expect(card?.getText(file)).not.toContain("announce={false}");
    for (const path of [
      "components/live-media.web.tsx",
      "components/live-media.native.tsx",
    ])
      expect(source(path)).toContain(
        '!(errorRecoveryInRoute && statusPresentation.tone === "error")',
      );
  });
  it("keeps non-ready badges in flow while retaining bounded ready-video overlay", () => {
    expect(detail).toContain(
      "? d28LiveStatusOverlayStyles.container\n                      : d28LiveStatusOverlayStyles.inlineContainer",
    );
    expect(d28LiveStatusOverlayStyles.container.position).toBe("absolute");
    expect(d28LiveStatusOverlayStyles.inlineContainer).toEqual({
      paddingHorizontal: SPACE[14],
      paddingBottom: SPACE[12],
      alignItems: "flex-start",
    });
    expect(detail).toContain(
      "{String(mediaBadgeLabel)} · {Number(live.viewers)} watching",
    );
  });
  it("shows browser playback controls only for live media without changing transport refs or autoplay", () => {
    const web = source("components/live-media.web.tsx");
    expect(web).toContain('controls={status === "Live"}');
    expect(web).toContain("ref={remoteVideoRef}");
    expect(web).toContain("autoPlay");
    expect(web).toContain("playsInline");
  });
  it.each(["light", "dark"] as const)(
    "resolves an opaque status backplate with legible %s foregrounds",
    (scheme) => {
      for (const status of ["Preparing camera…", "Unavailable"]) {
        const presentation = liveMediaStatusPresentation(status);
        expect(presentation.backplateColor).toBe(C.paper);
        expect(
          contrastRatio(
            resolveColorValue(presentation.foregroundColor, scheme),
            resolveColorValue(presentation.backplateColor, scheme),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      }
      expect(TYPE.badge.fontSize).toBeGreaterThanOrEqual(12);
    },
  );
  it("source-only: finalizing retains mounted camera with just one finishing panel; preparing is distinct", () => {
    expect(
      shouldMountRecorderCamera({
        ...createInitialRecordingLifecycle(),
        phase: "finalizing",
      }),
    ).toBe(true);
    expect(
      shouldMountRecorderCamera({
        ...createInitialRecordingLifecycle(),
        phase: "preparing",
      }),
    ).toBe(false);
    expect(native.match(/Finishing your video…/g)).toHaveLength(1);
    expect(native).toContain('{lifecycle.phase === "preparing" && (');
    expect(native).not.toContain('(lifecycle.phase === "finalizing" ||');
    expect(native).toContain("Preparing your preview…");
  });
  it("source-only: native preview alone owns the card gutter; shared preview stays unpadded", () => {
    const { file, nodes } = jsxElements(
      "components/video-recorder.native.tsx",
      "View",
    );
    const inset = nodes.find((node) =>
      node.openingElement.getText(file).includes("styles.previewInset"),
    );
    expect(inset?.getText(file)).toContain("<RecordedVideoPreview");
    expect(native).toContain("previewInset: { padding: SPACE[16] }");
    const preview = source("components/recorded-video-preview.tsx");
    expect(preview).toContain(
      '<View style={{ gap: 12 }} testID="recorded-video-preview">',
    );
    expect(preview).toContain('flexWrap: "wrap"');
    expect(preview).not.toMatch(/padding(?:Horizontal)?:/);
  });
  it("uses the shared authoritative avatar consumer with no local microtype overrides", () => {
    expect(sourceWithDataHooks("app/live/index.tsx")).toContain("size={39}");
    expect(detail).toContain("size={43}");
    for (const path of ["app/live/index.tsx", "app/live/[id].tsx"]) {
      expect(source(path)).toContain("<UserAvatar");
      expect(source(path)).not.toContain("fontSize: 7");
    }
  });
});
