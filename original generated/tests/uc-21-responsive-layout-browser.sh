#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
timeout 75s node --experimental-websocket --test \
  "$repo_root/tests/uc-21-responsive-layout.browser.test.mjs"
