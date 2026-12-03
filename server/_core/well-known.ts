import type { Express } from "express";

import {
  wellKnownAppLinkFiles,
  type AppLinkEnvironment,
} from "./app-links.mjs";

/**
 * Serves the Universal Links / App Links verification files on the web origin
 * (route `/.well-known/*` to this container; see docs/published-hosting.md).
 * JSON with application/json, never a redirect; 404 while the team id or
 * signing fingerprints are not configured, so verification never sees an
 * invalid file. The environment is read per request.
 */
export function registerWellKnownRoutes(
  app: Express,
  env: AppLinkEnvironment = process.env,
): void {
  for (const path of Object.keys(wellKnownAppLinkFiles(env))) {
    app.get(path, (_req, res) => {
      const document =
        wellKnownAppLinkFiles(env)[
          path as keyof ReturnType<typeof wellKnownAppLinkFiles>
        ];
      if (!document) {
        res.status(404).type("text/plain").send("Not found");
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.status(200).type("application/json").send(JSON.stringify(document));
    });
  }
}
