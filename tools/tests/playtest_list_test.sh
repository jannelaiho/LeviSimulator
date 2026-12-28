#!/usr/bin/env bash
# playtest-list.sh must list pull requests with untested items and skip those that say "Nothing".
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat >"$tmp/prs.json" <<'JSON'
[{"number":1,"title":"feat: sleds","url":"u1","body":"## What changed\n\n<!-- hint -->\nTow friends on a sled.\n\n## Not verified\n\n<!-- x -->\n- Real phone touch\n\n## Release notes\n"},
{"number":3,"title":"fix: bullets","url":"u3","body":"## What changed\nx\n\n## Not verified\n\n<!-- a -> b\nsecond -->\n- Nothing\n"},
{"number":2,"title":"fix: tidy","url":"u2","body":"## What changed\nx\n\n## Not verified\n\nNothing.\n"}]
JSON
out=$(bash "$root/tools/playtest-list.sh" --json "$tmp/prs.json")
grep -q 'feat: sleds' <<<"$out" || { echo "missing sleds: $out" >&2; exit 1; }
grep -q 'Check: Real phone touch' <<<"$out" || { echo "missing check: $out" >&2; exit 1; }
grep -q 'Try: Tow friends on a sled.' <<<"$out" || { echo "missing try: $out" >&2; exit 1; }
if grep -q 'fix: bullets' <<<"$out" || grep -q 'second' <<<"$out"; then echo "leaked: $out" >&2; exit 1; fi
if grep -q 'fix: tidy' <<<"$out"; then echo "listed a verified PR: $out" >&2; exit 1; fi
sh "$root/tools/playtest-list.sh" --help | grep -q '^Usage:' || { echo 'sh could not run it' >&2; exit 1; }
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$CALLS"
n=$(wc -l <"$CALLS")
jq -n --argjson n "$n" --argjson total "${TOTAL:-1}" '{total_count: $total, incomplete_results: false, items: [
  {number: $n, title: "day \($n)", html_url: "u", body: "## Not verified\n- thing \($n)\n"}]}'
SH
chmod +x "$tmp/bin/gh"
export CALLS="$tmp/calls"
list() { : >"$CALLS"; PATH="$tmp/bin:$PATH" bash "$root/tools/playtest-list.sh" --repo o/r --since "$1"; }
first_from() { sed -E 's/.*merged:([^ ]+)\.\..*/\1/;q' "$CALLS"; }
day=$(jq -nr 'now - 9 * 86400 | todate[:10]')
out=$(list "$day")
[ "$(first_from)" = "${day}T00:00:00Z" ] || { echo "a date skipped part of its own day: $(cat "$CALLS")" >&2; exit 1; }
[ "$(grep -c '^- ' <<<"$out")" -ge 9 ] || { echo "expected at least nine days, one pull request each: $out" >&2; exit 1; }
list "${day}T14:30:00Z" >/dev/null
[ "$(first_from)" = "${day}T14:30:01Z" ] || { echo "a time does not start just after it: $(cat "$CALLS")" >&2; exit 1; }
if TOTAL=1200 list "$day" >"$tmp/out" 2>&1; then echo "accepted a short answer" >&2; exit 1; fi
grep -q 'playtest-list: GitHub gave an incomplete list (1 of 1200)' "$tmp/out" || { cat "$tmp/out" >&2; exit 1; }
for bad in '2026-12-23 14:30' 2026-12-23T14:30 2026-12-23T14:30:00+02:00 yesterday; do
  code=0
  err=$(bash "$root/tools/playtest-list.sh" --json "$tmp/prs.json" --since "$bad" 2>&1 >/dev/null) || code=$?
  [[ $code == 2 && $err == *"$bad"* ]] || { echo "took '$bad' (exit $code): $err" >&2; exit 1; }
done
echo ok
