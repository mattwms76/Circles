import { describe, expect, it, vi } from "vitest";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
const appearance = vi.hoisted(() => ({ scheme: "dark" as "dark" | "light" }));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Appearance: { getColorScheme: () => appearance.scheme },
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => string) =>
    snapshot(),
}));
const theme = await import("../lib/circles-theme");
describe("native session theme (mocked Appearance, not native-device rendering)", () => {
  it("resolves dark synchronously at module evaluation", () => {
    expect(theme.NATIVE_COLOR_SCHEME).toBe("dark");
    expect(theme.C).toEqual(CIRCLES_PALETTES.dark);
    expect(theme.C.bg).toBe("#171C18");
  });
  it("keeps module-level colours and scheme reporting stable after a system change", () => {
    appearance.scheme = "light";
    expect(theme.C.ink).toBe(CIRCLES_PALETTES.dark.ink);
    expect(theme.getAppliedColorScheme()).toBe("dark");
    expect(theme.useAppliedColorScheme()).toBe("dark");
  });
  it("does not claim unsupported in-session native changes", () => {
    theme.setAppliedColorScheme("light");
    expect(theme.getAppliedColorScheme()).toBe("dark");
  });
  it("exposes explicit raw preview colours without mutating the applied palette", () => {
    expect(theme.resolveColor("ink", "light")).toBe(CIRCLES_PALETTES.light.ink);
    expect(theme.useResolvedColor("ink")).toBe(CIRCLES_PALETTES.dark.ink);
    expect(theme.C).toEqual(CIRCLES_PALETTES.dark);
  });
});
