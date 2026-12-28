#!/usr/bin/env bash
# workflow-notes.sh must list pull requests with workflow notes and skip empty or "Nothing" ones.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat >"$tmp/prs.json" <<'JSON'
[{"number":1,"title":"feat: sleds","url":"u1","body":"## Workflow notes\n\n<!-- hint -->\n- look.mjs has no --date option\n\n## Not verified\n- x\n"},
{"number":2,"title":"fix: tidy","url":"u2","body":"## Workflow notes\n\nNothing.\n"},
{"number":3,"title":"fix: old","url":"u3","body":"## What changed\nx\n"},
{"number":4,"title":"fix: hidden","url":"u4","body":"## Workflow notes\n\n<!-- a\nsecond -->\n"}]
JSON
out=$(bash "$root/tools/workflow-notes.sh" --json "$tmp/prs.json")
grep -q 'feat: sleds' <<<"$out" || { echo "missing sleds: $out" >&2; exit 1; }
grep -q 'look.mjs has no --date' <<<"$out" || { echo "missing note: $out" >&2; exit 1; }
if grep -Eq 'fix: (tidy|old|hidden)|second|Not verified' <<<"$out"; then echo "leaked: $out" >&2; exit 1; fi

# A week can merge more than the 1000 results GitHub's search returns, so the tool must ask day by day and refuse a short answer.
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$CALLS"
n=$(wc -l <"$CALLS")
jq -n --argjson n "$n" --argjson total "${TOTAL:-2}" --argjson partial "${PARTIAL:-false}" '{total_count: $total, incomplete_results: $partial, items: [
  {number: $n, title: "day \($n)", html_url: "u", body: "## Workflow notes\n- note \($n)\n"},
  {number: ($n + 1), title: "day \($n + 1)", html_url: "u", body: "## Workflow notes\n- note \($n + 1)\n"}]}'
SH
cat >"$tmp/bin/date" <<'SH'
#!/bin/sh
[ "$*" = +%s ] || exec /bin/date "$@"
echo x >>"$CALLS.clock"
echo $(($(/bin/date +%s) + $(wc -l <"$CALLS.clock")))
SH
chmod +x "$tmp/bin/gh" "$tmp/bin/date"
export CALLS="$tmp/calls"
sweep() { : >"$CALLS"; PATH="$tmp/bin:$PATH" bash "$root/tools/workflow-notes.sh" --repo o/r --days 3; }
out=$(sweep)
[ "$(grep -c '^- ' <<<"$out")" = 4 ] || { echo "expected 4 pull requests, each once: $out" >&2; exit 1; }
ranges=$(sed -E 's/.*merged:([^ ]+).*/\1/' "$CALLS")
[ "$(sort -u <<<"$ranges" | wc -l)" -eq 3 ] || { echo "expected 3 days: $ranges" >&2; exit 1; }
[ "$(sed 's/.*\.\.//' <<<"$ranges" | head -2)" = "$(sed 's/\.\..*//' <<<"$ranges" | tail -2)" ] || { echo "gap between days: $ranges" >&2; exit 1; }
end=$(tail -1 <<<"$ranges" | sed 's/.*\.\.//' | jq -R fromdate)
[ $(($(date +%s) - end)) -lt 600 ] || { echo "the last day does not end now: $ranges" >&2; exit 1; }
if TOTAL=1200 sweep >"$tmp/out" 2>&1; then echo "accepted a short answer" >&2; exit 1; fi
grep -q 'incomplete list (2 of 1200)' "$tmp/out" || { cat "$tmp/out" >&2; exit 1; }
if PARTIAL=true sweep >"$tmp/out" 2>&1; then echo "accepted a partial answer" >&2; exit 1; fi
grep -q 'incomplete list' "$tmp/out" || { cat "$tmp/out" >&2; exit 1; }
echo ok
