#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
test_bundle="$repo_root/tests/.uc-21-responsive-layout-$$.cjs"
trap 'rm -f "$test_bundle"' EXIT HUP INT TERM

"$repo_root/node_modules/.bin/esbuild" \
  "$repo_root/tests/uc-21-responsive-layout.test.mts" \
  --bundle \
  --platform=node \
  --external:paper \
  --define:import.meta.url='"file:///uc-21-responsive-layout-test.js"' \
  --format=cjs \
  --target=node20 \
  --log-level=warning \
  --outfile="$test_bundle"
node --test "$test_bundle"
