import { describe, expect, it } from "vitest";
import { LOCALE_HEADER, productionLocale } from "../shared/locale";
import {
  genericApiMessage,
  genericPushCopy,
  requestLocale,
  SERVER_COPY,
} from "../server/locale-copy";
import { UNAUTHED_ERR_MSG, NOT_ADMIN_ERR_MSG } from "../shared/const";

describe("bounded generic server localization", () => {
  it("never accepts pseudo-locale, arrays, regions or unbounded hints on the wire", () => {
    expect(productionLocale("es")).toBe("es");
    for (const value of [
      undefined,
      null,
      "en-XA",
      "es-MX",
      "ES",
      ["es"],
      "es".repeat(1000),
      {},
    ])
      expect(productionLocale(value)).toBe("en");
    expect(requestLocale({ [LOCALE_HEADER]: "es" })).toBe("es");
    expect(requestLocale({ [LOCALE_HEADER]: ["es", "en"] })).toBe("en");
  });
  it("keeps generic push free of identifiers, event kinds and private previews", () => {
    expect(genericPushCopy("es")).toEqual({
      title: "Circles",
      body: "Abre Circles para consultar las novedades.",
    });
    expect(genericPushCopy("en-XA")).toEqual({
      title: "Circles",
      body: SERVER_COPY.en.push,
    });
    expect(Object.keys(genericPushCopy("es"))).toEqual(["title", "body"]);
  });
  it("preserves stable authentication identifiers and leaves business error contracts unchanged", () => {
    expect(genericApiMessage(UNAUTHED_ERR_MSG, "es")).toContain("10001");
    expect(genericApiMessage(NOT_ADMIN_ERR_MSG, "es")).toContain("10002");
    expect(genericApiMessage("EMAIL_INVALID_CREDENTIALS", "es")).toBe(
      "EMAIL_INVALID_CREDENTIALS",
    );
    expect(genericApiMessage("Account changed. Please try again.", "es")).toBe(
      "Account changed. Please try again.",
    );
  });
});
