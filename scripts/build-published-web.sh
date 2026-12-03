#!/bin/sh
# Builds the published web frontend from a clean checkout.
# The hosted static build runs this at the repository root with no preinstalled
# dependencies, so it installs the committed lockfile with the pinned pnpm first.
set -eu

OUTPUT_DIR="dist-web"
PNPM_VERSION="9.12.0"

node_major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$node_major" -lt 20 ]; then
  echo "build-published-web: Node 20 or newer is required (found $(node -v))." >&2
  exit 1
fi

export CI=1
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

if command -v corepack >/dev/null 2>&1; then
  pnpm_run() { corepack "pnpm@${PNPM_VERSION}" "$@"; }
else
  pnpm_run() { npx --yes "pnpm@${PNPM_VERSION}" "$@"; }
fi

echo "build-published-web: node $(node -v), pnpm $(pnpm_run --version)"
pnpm_run install --frozen-lockfile

rm -rf "$OUTPUT_DIR"
CIRCLES_WEB_OUTPUT=single pnpm_run exec expo export \
  --platform web \
  --output-dir "$OUTPUT_DIR"

if [ ! -f "$OUTPUT_DIR/index.html" ]; then
  echo "build-published-web: $OUTPUT_DIR/index.html was not produced." >&2
  exit 1
fi
# Universal Links / App Links verification files, when their env values are set.
node scripts/write-well-known.mjs "$OUTPUT_DIR"
echo "build-published-web: wrote $OUTPUT_DIR"
