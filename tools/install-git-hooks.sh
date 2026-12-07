#!/bin/sh

set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
git -C "$repo_root" rev-parse --git-dir >/dev/null 2>&1 || exit 0
git -C "$repo_root" config --local core.hooksPath .githooks
