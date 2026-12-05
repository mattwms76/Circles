#!/usr/bin/env node
/** Finite synthetic drill; accepts no source DB, provider, SQL, key or target configuration. */
import { withSyntheticApplicationArchive } from "./lib/application-content-synthetic.mjs";
import { importApplicationContentArchive } from "./application-content-recovery.mjs";

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(
      "node --import tsx scripts/rehearse-application-content-recovery.mjs --pg-major 16|17\nCreates/owns a rich synthetic source and restore cluster, encrypts all present declared durable rows/sequences plus original-key ciphertext media, and verifies exact restored catalogs/rows/references. Source and target are destroyed. This CLI does not claim HTTP observation or full unavailable admin/provider/cron lineage; focused tests supply real app-authorized HTTP evidence.\n",
    );
  } else {
    if (
      args.length !== 2 ||
      args[0] !== "--pg-major" ||
      !["16", "17"].includes(args[1])
    )
      throw new Error("content_drill_arguments_invalid");
    const major = Number(args[1]);
    const result = await withSyntheticApplicationArchive(
      major,
      async (fixture) => ({
        export: fixture.exported,
        restore: await importApplicationContentArchive({
          archiveFile: fixture.archiveFile,
          identityFile: fixture.identityFile,
          pgMajor: major,
        }),
      }),
    );
    process.stdout.write(
      JSON.stringify({
        status: "passed_generalized_selected_lineage_synthetic_drill",
        pg_major: major,
        production_access: false,
        full_r5_complete: false,
        resources_removed: true,
        ...result,
      }) + "\n",
    );
  }
} catch (error) {
  process.stderr.write(
    JSON.stringify({
      status: "failed",
      category: /^content_[a-z_]+$/.test(error?.message ?? "")
        ? error.message
        : "content_synthetic_drill_failed",
      production_access: false,
      full_r5_complete: false,
    }) + "\n",
  );
  process.exitCode = 1;
}
