#!/bin/sh
# PreToolUse: refuse Edit/Write on generated data, secrets and lock files.
# Exit 2 blocks the call and sends stderr to the agent.
input=$(cat)
path=$(printf '%s' "$input" | sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
case "$path" in
  */game/public/world/*)
    echo "Blocked: game/public/world is generated. Change the tool in tools/ that writes it." >&2; exit 2 ;;
  */.env|*/.env.*|*/.dev.vars|*/.dev.vars.*)
    echo "Blocked: secret file. Never read, edit or commit it." >&2; exit 2 ;;
  */package-lock.json|*/yarn.lock|*/pnpm-lock.yaml)
    echo "Blocked: lock files change only through the package manager." >&2; exit 2 ;;
esac
exit 0
