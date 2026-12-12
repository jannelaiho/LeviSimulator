#!/bin/sh
# Restore lockfile-pinned game dependencies in a fresh or changed worktree.
set -eu

# From the script's own path, not the working directory: a session may start outside the repository.
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$root"

lock_hash=$(
  node -e '
    const { createHash } = require("node:crypto");
    const { readFileSync } = require("node:fs");
    const hash = createHash("sha256");
    for (const path of process.argv.slice(1)) hash.update(readFileSync(path));
    process.stdout.write(hash.digest("hex"));
  ' game/package.json game/package-lock.json
)

modules=game/node_modules
marker=$modules/.copilot-dependency-hash
if [ -x "$modules/.bin/tsc" ] &&
  [ -x "$modules/.bin/biome" ] &&
  [ -f "$marker" ] &&
  [ "$(cat "$marker")" = "$lock_hash" ]; then
  exit 0
fi

echo "Restoring game dependencies from package-lock.json..." >&2
npm ci --prefix game --no-audit --no-fund >&2
printf '%s\n' "$lock_hash" >"$marker"
