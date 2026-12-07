#!/bin/sh
# Run the local release preflight, or publish an already-reviewed release with --publish.
# Publishing creates or updates a GitHub Release. The release workflow deploys it.
set -e

usage() {
  cat >&2 <<'EOF'
usage: tools/release.sh [--publish --notes-file <file>]

Default: run the release preflight against origin/main.
--publish: preflight, then publish the current draft release or create a release for origin/main.
EOF
}

publish=false
notes=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --publish)
      publish=true
      ;;
    --notes-file)
      [ "$#" -ge 2 ] || usage
      notes=$2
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

if [ "$publish" = true ] && [ -z "$notes" ]; then
  echo "release: --publish requires --notes-file <file>" >&2
  exit 2
fi
if [ -n "$notes" ] && [ -f "$notes" ]; then
  notes_dir=$(dirname "$notes")
  notes_base=$(basename "$notes")
  notes=$(cd "$notes_dir" && pwd)/$notes_base
fi

root=$(git rev-parse --show-toplevel)
git -C "$root" fetch origin --prune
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

npm run format
git -C "$wt" diff --quiet || {
  echo "release: format made changes" >&2
  exit 1
}
npm run check
npx tsc --noEmit -p .
npx tsc -p worker --noEmit
npm run build
npm run test:unit

cd "$wt"
release_data=$(gh api "repos/jannelaiho/LeviSimulator/releases?per_page=100")
last_tag=$(printf '%s\n' "$release_data" |
  jq -r '[.[] | select(.draft == false and .prerelease == false)] | sort_by(.published_at) | last | .tag_name // empty')
affected_output=$(
  cd "$wt/game"
  npm run test:affected -- ${last_tag:-origin/main}
)
printf '%s\n' "$affected_output"

selection=$(printf '%s\n' "$affected_output" | sed -n 's/^ONLY="\([^"]*\)".*/\1/p' | tail -n 1)
last_line=$(printf '%s\n' "$affected_output" | tail -n 1)

if [ "$last_line" = "FULL" ]; then
  selection="sanity|ios|touch|feed|social"
elif [ "$last_line" = "NONE" ] || [ -z "$selection" ]; then
  selection=
fi

if [ -n "$selection" ]; then
  cd "$wt/game"
  npx wrangler dev --port 8799 --ip 127.0.0.1 --persist-to "$tmp/data" --var FEED_DEBUG:1 &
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

if [ "$publish" = true ]; then
  [ -f "$notes" ] || {
    echo "release: notes file not found: $notes" >&2
    exit 1
  }
  current_main=$(git -C "$root" ls-remote origin refs/heads/main | cut -f1)
  if [ "$current_main" != "$sha" ]; then
    echo "release: origin/main moved during preflight; run the preflight again" >&2
    exit 1
  fi

  draft_tag=$(printf '%s\n' "$release_data" |
    jq -r '[.[] | select(.draft == true) | select(.tag_name | test("^v[0-9]{4}\\.[0-9]{2}\\.[0-9]{2}\\.[0-9]+$"))] | sort_by(.created_at) | last | .tag_name // empty')
  if [ -n "$draft_tag" ]; then
    tag=$draft_tag
    still_draft=$(gh api "repos/jannelaiho/LeviSimulator/releases/tags/$tag" --jq .draft)
    if [ "$still_draft" != true ]; then
      echo "release: $tag was published while the checks were running" >&2
      exit 1
    fi
    git -C "$wt" push --force origin "$sha:refs/tags/$tag"
    gh release edit "$tag" --repo jannelaiho/LeviSimulator --draft=false --target "$sha" --title "$tag" --notes-file "$notes"
  else
    date_tag=$(date -u +%Y.%m.%d)
    number=1
    while git -C "$root" ls-remote --tags origin "refs/tags/v${date_tag}.${number}" | grep -q .; do
      number=$((number + 1))
    done
    tag="v${date_tag}.${number}"
    gh release create "$tag" --repo jannelaiho/LeviSimulator --target "$sha" --title "$tag" --notes-file "$notes"
  fi
  echo "release: published $tag at $sha"
  echo "release: deploy workflow run will be listed as a release event"
else
  echo "release: preflight passed for $sha"
  echo "release: to publish, run:"
  echo "  tools/release.sh --publish --notes-file <notes-file>"
fi
