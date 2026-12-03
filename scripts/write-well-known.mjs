#!/usr/bin/env node
/**
 * Writes the Universal Links / App Links verification files into a static web
 * export (default dist-web/.well-known/) for hosts that serve the web origin
 * from static files. A file is written only when its environment values are
 * set and valid (APPLE_TEAM_ID [+ APPLE_BUNDLE_ID]; ANDROID_CERT_SHA256
 * [+ ANDROID_PACKAGE_NAME]); otherwise it is left out (and any stale copy
 * removed) so the host answers 404 rather than serving an invalid file.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { wellKnownAppLinkFiles } from "../server/_core/app-links.mjs";

export function writeWellKnownFiles(outputDir, env = process.env) {
  const written = [];
  for (const [servedPath, document] of Object.entries(
    wellKnownAppLinkFiles(env),
  )) {
    const target = path.join(outputDir, servedPath);
    if (!document) {
      fs.rmSync(target, { force: true });
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
    written.push(servedPath);
  }
  return written;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const outputDir = path.resolve(process.argv[2] ?? "dist-web");
  const written = writeWellKnownFiles(outputDir);
  console.log(
    written.length
      ? `write-well-known: wrote ${written.join(", ")}`
      : "write-well-known: app link verification is not configured; no files written",
  );
}
