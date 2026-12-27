#!/bin/sh
# Run the local release preflight against the latest origin/main.
set -e

usage() {
  cat >&2 <<'EOF'
usage: tools/release.sh [--e2e-selection <regex>]

Default: run the release preflight against origin/main.
--e2e-selection: tests whose files changed when test:affected prints FULL; smoke tests are added automatically.
EOF
}

e2e_selection=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --e2e-selection)
      [ "$#" -ge 2 ] || usage
      e2e_selection=$2
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage
      exit 2
      ;;
  esac
  shift
done

root=$(git rev-parse --show-toplevel)
# Without gc.auto=0, git 2.56 may delete the worktree below while it is being made.
git -C "$root" -c gc.auto=0 fetch origin --prune
if [ -n "$(git -C "$root" status --porcelain --untracked-files=no)" ]; then
  echo "release: the checkout has uncommitted changes" >&2
  exit 1
fi

tmp=$(mktemp -d)
wt=$tmp/wt
pid=
cleanup() {
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  git -C "$root" worktree remove --force "$wt" 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT INT TERM

git -C "$root" worktree add --detach "$wt" origin/main
cd "$wt/game"

sh "$wt/tools/ensure-game-deps.sh"
npm run format
git -C "$wt" diff --quiet || {
  echo "release: format made changes" >&2
  exit 1
}
npm run check
npx tsc --noEmit -p .
npx tsc -p worker --noEmit
npm run build
UNIT_PART= npm run test:unit

cd "$wt"
release_data=$(gh api "repos/{owner}/{repo}/releases?per_page=100")
last_tag=$(printf '%s\n' "$release_data" |
  jq -r '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .tag_name // empty')
if [ -n "$last_tag" ]; then
  # a release published since the fetch above has a tag this checkout lacks
  git -C "$wt" fetch origin "refs/tags/$last_tag:refs/tags/$last_tag" || {
    echo "release: could not fetch the tag $last_tag of the last published release" >&2
    exit 1
  }
  affected_base=$last_tag
else
  affected_base=$(git -C "$wt" rev-list --max-parents=0 origin/main | head -n 1)
fi
affected_output=$(
  cd "$wt/game"
  npm run test:affected -- "$affected_base"
)
printf '%s\n' "$affected_output"

selection=$(printf '%s\n' "$affected_output" | sed -n 's/^ONLY="\([^"]*\)".*/\1/p' | tail -n 1)
last_line=$(printf '%s\n' "$affected_output" | tail -n 1)

if [ "$last_line" = "FULL" ]; then
  if [ -z "$e2e_selection" ]; then
    echo "release: test:affected returned FULL; choose tests covering the changed files and rerun with --e2e-selection <regex>" >&2
    exit 1
  fi
  selection="$e2e_selection|sanity|ios|touch|social|reconnect"
elif [ -n "$e2e_selection" ]; then
  echo "release: --e2e-selection is only valid when test:affected returns FULL" >&2
  exit 2
elif [ "$last_line" = "NONE" ] || [ -z "$selection" ]; then
  selection="sanity|ios|touch|social|reconnect"
fi

if [ -n "$selection" ]; then
  cd "$wt/game"
  npx wrangler dev --local --port 8799 --ip 127.0.0.1 --persist-to "$tmp/data" --var FEED_DEBUG:1 &
  pid=$!

  i=0
  while [ "$i" -lt 30 ]; do
    if curl --fail --silent --max-time 2 http://127.0.0.1:8799/api/health >/dev/null 2>&1; then
      break
    fi
    i=$((i + 1))
    sleep 1
  done
  if [ "$i" -ge 30 ]; then
    echo "release: local Worker did not become ready" >&2
    exit 1
  fi

  ONLY="$selection" sh tests/e2e/gate.sh npm run test:e2e -- http://127.0.0.1:8799 3
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=
fi

sha=$(git -C "$wt" rev-parse origin/main)
current_main=$(git -C "$root" ls-remote origin refs/heads/main | cut -f1)
if [ "$current_main" != "$sha" ]; then
  echo "release: origin/main moved during preflight; run the preflight again" >&2
  exit 1
fi

echo "release: preflight passed for $sha"
echo "release: after the draft update workflow succeeds, review the notes and publish the draft on GitHub"
