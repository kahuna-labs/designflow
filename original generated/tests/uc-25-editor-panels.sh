#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
test_bundle="${TMPDIR:-/tmp}/uc-25-editor-panels-$$.mjs"
trap 'rm -f "$test_bundle"' EXIT HUP INT TERM

"$repo_root/node_modules/.bin/esbuild" \
  "$repo_root/tests/uc-25-editor-panels.test.mts" \
  --bundle \
  --platform=node \
  --format=esm \
  --target=node20 \
  --log-level=warning \
  --outfile="$test_bundle"
node --test "$test_bundle"
