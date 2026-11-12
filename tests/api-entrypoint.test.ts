import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isApiEntrypoint } from "../server/_core/index";

const coreDir = path.resolve(__dirname, "../server/_core");
const moduleUrl = pathToFileURL(path.join(coreDir, "index.ts")).href;

describe("API entrypoint detection", () => {
  it("starts when index.ts is executed directly", () => {
    expect(isApiEntrypoint(path.join(coreDir, "index.ts"), moduleUrl)).toBe(
      true,
    );
  });

  it("starts when the local development wrapper imports index.ts", () => {
    expect(isApiEntrypoint(path.join(coreDir, "local-dev.ts"), moduleUrl)).toBe(
      true,
    );
  });

  it("does not start for test runners or unrelated importers", () => {
    expect(isApiEntrypoint(undefined, moduleUrl)).toBe(false);
    expect(
      isApiEntrypoint(
        path.resolve(__dirname, "../node_modules/vitest/vitest.mjs"),
        moduleUrl,
      ),
    ).toBe(false);
    expect(isApiEntrypoint(path.join(coreDir, "oauth.ts"), moduleUrl)).toBe(
      false,
    );
  });

  it("keeps the bundled production entry independent of the source wrapper", () => {
    const bundled = pathToFileURL("/srv/app/dist/index.js").href;
    expect(isApiEntrypoint("/srv/app/dist/index.js", bundled)).toBe(true);
    expect(isApiEntrypoint("/srv/app/server/_core/local-dev.ts", bundled)).toBe(
      false,
    );
  });
});
