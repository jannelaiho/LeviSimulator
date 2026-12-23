#!/bin/sh
set -eu
# One-command page-load profile: builds an unminified copy of the game, serves it, records a CPU profile from
# navigation to the first full picture behind the title, prints when that was, and prints the inclusive and self times under loadWorld.
#
#   tools/profile-load.sh [--tier high|medium|low] [--root loadWorld] [--top 25] [--out profile.cpuprofile]   (a relative --out is relative to game/)
#
# Under software WebGL (off macOS) drawing is slow but world building is JS, so the loadWorld numbers still compare.
# Run it again on main to compare: it uses the checkout it is run from.
cd "$(dirname "$0")/../game"
dist=$(mktemp -d "${TMPDIR:-/tmp}/levi-profile-load.XXXXXX")
trap 'rm -rf "$dist"' EXIT
npx vite build --bypass-lock --minify false --outDir "$dist" --emptyOutDir >/dev/null
sh tests/e2e/gate.sh node tests/e2e/profile-load.mjs "$dist" "$@"
