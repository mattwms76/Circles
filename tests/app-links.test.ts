import express from "express";
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  APP_LINK_PATH_PREFIXES,
  DEFAULT_APP_ID,
  androidAssetLinks,
  appleAppSiteAssociation,
} from "../server/_core/app-links.mjs";
import { registerWellKnownRoutes } from "../server/_core/well-known";
import { writeWellKnownFiles } from "../scripts/write-well-known.mjs";

const FINGERPRINT_A = Array.from({ length: 32 }, () => "ab").join(":");
const FINGERPRINT_B = Array.from({ length: 32 }, (_, i) =>
  i.toString(16).padStart(2, "0").toUpperCase(),
).join(":");

const CONFIGURED = {
  APPLE_TEAM_ID: "ABCDE12345",
  ANDROID_CERT_SHA256: `${FINGERPRINT_A}, ${FINGERPRINT_B}`,
};

async function loadConfig(host: string | undefined) {
  if (host === undefined) vi.stubEnv("EXPO_PUBLIC_APP_LINK_HOST", undefined);
  else vi.stubEnv("EXPO_PUBLIC_APP_LINK_HOST", host);
  vi.resetModules();
  return (await import("../app.config")).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("app link configuration", () => {
  it("uses one filter for the custom scheme and a separate verified https filter", async () => {
    const config = await loadConfig("links.example.test");
    expect(config.ios?.bundleIdentifier).toBe(DEFAULT_APP_ID);
    expect(config.android?.package).toBe(DEFAULT_APP_ID);
    expect(config.ios?.associatedDomains).toEqual([
      "applinks:links.example.test",
    ]);
    const filters = config.android?.intentFilters ?? [];
    expect(filters).toHaveLength(2);
    expect(filters[0]).toEqual({
      action: "VIEW",
      data: [{ scheme: config.scheme }],
      category: ["BROWSABLE", "DEFAULT"],
    });
    expect(filters[1]).toEqual({
      action: "VIEW",
      autoVerify: true,
      data: APP_LINK_PATH_PREFIXES.map((pathPrefix) => ({
        scheme: "https",
        host: "links.example.test",
        pathPrefix,
      })),
      category: ["BROWSABLE", "DEFAULT"],
    });
    for (const filter of filters) {
      for (const entry of [filter.data ?? []].flat()) {
        expect(entry.host).not.toBe("*");
      }
    }
  });

  it("defaults the link host to vibie.social", async () => {
    const config = await loadConfig(undefined);
    expect(config.ios?.associatedDomains).toEqual(["applinks:vibie.social"]);
    expect(config.android?.intentFilters?.[1]?.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ host: "vibie.social" }),
      ]),
    );
  });

  it("emits no associated domains or https filter when the host is empty", async () => {
    const config = await loadConfig("");
    expect(config.ios?.associatedDomains).toBeUndefined();
    const filters = config.android?.intentFilters ?? [];
    expect(filters).toHaveLength(1);
    expect(filters[0]?.autoVerify).toBeUndefined();
    expect(JSON.stringify(filters)).not.toContain("https");
  });

  it.each([
    "*",
    "*.vibie.social",
    "https://vibie.social",
    "vibie.social/x",
    "localhost",
    "vibie.social:443",
  ])("rejects an invalid link host %s", async (host) => {
    await expect(loadConfig(host)).rejects.toThrow(
      /EXPO_PUBLIC_APP_LINK_HOST must be a bare host name/,
    );
  });
});

describe("verification documents", () => {
  it("builds apple-app-site-association for /circle, /live, /chat and /invite", () => {
    const aasa = appleAppSiteAssociation({
      APPLE_TEAM_ID: "ABCDE12345",
      APPLE_BUNDLE_ID: "social.vibie.app",
    });
    const appId = "ABCDE12345.social.vibie.app";
    expect(aasa).toEqual({
      applinks: {
        apps: [],
        details: [
          {
            appIDs: [appId],
            components: [
              { "/": "/circle/*" },
              { "/": "/live/*" },
              { "/": "/chat/*" },
              { "/": "/invite/*" },
            ],
            appID: appId,
            paths: ["/circle/*", "/live/*", "/chat/*", "/invite/*"],
          },
        ],
      },
    });
    expect(
      appleAppSiteAssociation({ APPLE_TEAM_ID: "ABCDE12345" })?.applinks
        .details[0]?.appID,
    ).toBe(`ABCDE12345.${DEFAULT_APP_ID}`);
  });

  it("builds assetlinks.json with normalised, de-duplicated fingerprints", () => {
    expect(
      androidAssetLinks({
        ANDROID_CERT_SHA256: `${FINGERPRINT_A},${FINGERPRINT_A.toUpperCase()}, ${FINGERPRINT_B}`,
        ANDROID_PACKAGE_NAME: "social.vibie.app",
      }),
    ).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "social.vibie.app",
          sha256_cert_fingerprints: [
            FINGERPRINT_A.toUpperCase(),
            FINGERPRINT_B,
          ],
        },
      },
    ]);
  });

  it("produces nothing when values are missing or invalid", () => {
    expect(appleAppSiteAssociation({})).toBeNull();
    expect(appleAppSiteAssociation({ APPLE_TEAM_ID: "short" })).toBeNull();
    expect(
      appleAppSiteAssociation({
        APPLE_TEAM_ID: "ABCDE12345",
        APPLE_BUNDLE_ID: "bad id",
      }),
    ).toBeNull();
    expect(androidAssetLinks({})).toBeNull();
    expect(androidAssetLinks({ ANDROID_CERT_SHA256: " , " })).toBeNull();
    expect(
      androidAssetLinks({ ANDROID_CERT_SHA256: `${FINGERPRINT_A},AB:CD` }),
    ).toBeNull();
    expect(
      androidAssetLinks({
        ANDROID_CERT_SHA256: FINGERPRINT_A,
        ANDROID_PACKAGE_NAME: "1bad.package",
      }),
    ).toBeNull();
  });
});

describe("/.well-known routes", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  });

  async function serve(env: Record<string, string | undefined>) {
    const app = express();
    registerWellKnownRoutes(app, env);
    server = await new Promise<Server>((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("serves both files as JSON without redirecting", async () => {
    const base = await serve(CONFIGURED);
    for (const servedPath of [
      "/.well-known/apple-app-site-association",
      "/.well-known/assetlinks.json",
    ]) {
      const response = await fetch(`${base}${servedPath}`, {
        redirect: "manual",
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(
        /^application\/json\b/,
      );
      expect(response.headers.get("location")).toBeNull();
      expect(await response.json()).toBeTruthy();
    }
    const aasa = await (
      await fetch(`${base}/.well-known/apple-app-site-association`)
    ).json();
    expect(aasa.applinks.details[0].appIDs).toEqual([
      `ABCDE12345.${DEFAULT_APP_ID}`,
    ]);
  });

  it("answers 404 while the values are not configured", async () => {
    const base = await serve({});
    for (const servedPath of [
      "/.well-known/apple-app-site-association",
      "/.well-known/assetlinks.json",
    ]) {
      const response = await fetch(`${base}${servedPath}`, {
        redirect: "manual",
      });
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).not.toMatch(/json/);
    }
  });

  it("is registered on the API server before CORS and the routers", () => {
    const source = fs.readFileSync("server/_core/index.ts", "utf8");
    const register = source.indexOf("registerWellKnownRoutes(app);");
    expect(register).toBeGreaterThan(0);
    expect(register).toBeLessThan(
      source.indexOf("app.use(createCorsMiddleware())"),
    );
  });
});

describe("static web export", () => {
  it("writes configured files and removes unconfigured ones", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "well-known-"));
    try {
      expect(writeWellKnownFiles(dir, CONFIGURED)).toEqual([
        "/.well-known/apple-app-site-association",
        "/.well-known/assetlinks.json",
      ]);
      const aasa = JSON.parse(
        fs.readFileSync(
          path.join(dir, ".well-known/apple-app-site-association"),
          "utf8",
        ),
      );
      expect(aasa.applinks.details[0].paths).toEqual([
        "/circle/*",
        "/live/*",
        "/chat/*",
        "/invite/*",
      ]);
      expect(writeWellKnownFiles(dir, { APPLE_TEAM_ID: "ABCDE12345" })).toEqual(
        ["/.well-known/apple-app-site-association"],
      );
      expect(fs.existsSync(path.join(dir, ".well-known/assetlinks.json"))).toBe(
        false,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs from the published web build after the export", () => {
    const script = fs.readFileSync("scripts/build-published-web.sh", "utf8");
    expect(script).toContain('node scripts/write-well-known.mjs "$OUTPUT_DIR"');
    expect(script.indexOf("write-well-known")).toBeGreaterThan(
      script.indexOf("expo export"),
    );
  });
});
