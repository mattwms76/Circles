import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../lib/i18n";
import { offlineCopyKeys, offlineText } from "../lib/text-outbox-copy";
afterEach(() => setLocale("en"));
describe("complete offline/typing copy", () => {
  it("has non-empty English and Spanish text for every dedicated key", () => {
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      for (const key of offlineCopyKeys)
        expect(offlineText(key).trim()).not.toBe("");
    }
  });
  it("localizes the explicit send authorization and local-only discard warning", () => {
    setLocale("en");
    expect(offlineText("textLimit")).toContain("explicitly authorizes");
    expect(offlineText("discardWarning")).toContain("does not cancel");
    setLocale("es");
    expect(offlineText("textLimit")).toContain("autorizas");
    expect(offlineText("discardWarning")).toContain("no la cancela");
    expect(offlineText("pending")).toBe("pendiente");
  });
});
