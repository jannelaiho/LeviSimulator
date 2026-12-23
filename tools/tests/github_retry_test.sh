#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
. "$root/tools/gh-list.sh"

while IFS= read -r text; do
  [ -n "$text" ] || continue
  github_down "$text" || { echo "FAIL not seen as an outage: $text" >&2; exit 1; }
done <<'OUTAGES'
gh: Service Unavailable (HTTP 503)
gh: HTTP 502
error connecting to api.github.com
Get "https://api.github.com/repos/o/r": dial tcp: lookup api.github.com: i/o timeout
Get "https://api.github.com/repos/o/r": net/http: TLS handshake timeout
Get "https://api.github.com/repos/o/r": read tcp 10.0.0.1:1->2.2.2.2:443: read: operation timed out
Get "https://api.github.com/repos/o/r": EOF
Get "https://api.github.com/repos/o/r": http2: client connection lost
Get "https://api.github.com/repos/o/r": Bad Gateway
fatal: unable to access 'https://github.com/o/r.git/': CONNECT tunnel failed, response 502
unexpected EOF
fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 503
fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com
fatal: unable to access 'https://github.com/o/r.git/': Empty reply from server
fatal: unable to access 'https://github.com/o/r.git/': OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to github.com:443
fatal: the remote end hung up unexpectedly
OUTAGES
while IFS= read -r text; do
  [ -n "$text" ] || continue
  ! github_down "$text" || { echo "FAIL a refusal was seen as an outage: $text" >&2; exit 1; }
done <<'REFUSALS'
gh: Not Found (HTTP 404)
gh: Validation Failed: connection timed out is not a label (HTTP 422)
gh: Pull Request is not mergeable (HTTP 405)
gh: API rate limit exceeded (HTTP 403)
fatal: unable to access 'https://github.com/o/r.git/': The requested URL returned error: 403
fatal: couldn't find remote ref refs/heads/fix/chat-timeout
fatal: couldn't find remote ref refs/heads/fix/connection-lost
Get "https://api.github.com/": tls: failed to verify certificate: x509: certificate signed by unknown authority
jq: error: syntax error
REFUSALS

export GH_RETRY_SECONDS=0 GH_LIST_WHO=me
echo 0 >"$tmp/tries"
flaky() {
  local n=$(($(cat "$tmp/tries") + 1))
  echo "$n" >"$tmp/tries"
  [ "$n" -gt "$1" ] || { echo "${2:-gh: HTTP 503}" >&2; return 1; }
  echo "answer $n"
}
[ "$(github_retry 'ask' flaky 5 2>/dev/null)" = 'answer 6' ]
status=0
echo 0 >"$tmp/tries"
github_retry 'ask' flaky 6 >"$tmp/out" 2>"$tmp/err" || status=$?
[ "$status" = 75 ]
[ "$(cat "$tmp/tries")" = 6 ]
[ ! -s "$tmp/out" ]
[ "$(tail -n 1 "$tmp/err")" = 'me: GitHub was down: could not ask (gh: HTTP 503)' ]
status=0
echo 0 >"$tmp/tries"
github_retry 'ask' flaky 1 'gh: Forbidden (HTTP 403)' 2>"$tmp/err" || status=$?
[ "$status" = 1 ]
[ "$(cat "$tmp/tries")" = 1 ]
[ "$(tail -n 1 "$tmp/err")" = 'me: could not ask (gh: Forbidden (HTTP 403))' ]
noisy() { echo 'a note' >&2; echo answer; }
[ "$(github_retry 'ask' noisy 2>"$tmp/err")" = answer ]
[ "$(cat "$tmp/err")" = 'a note' ]

mkdir "$tmp/stopped"
for signal in HUP:129 INT:130 TERM:143; do
  status=0
  # job control gives the script a process group of its own, so "kill 0" stops it and its subshells as Ctrl-C would
  set -m
  TMPDIR=$tmp/stopped sh -c '. "$1"; answer=$(github_retry ask kill -"$2" 0)' \
    sh "$root/tools/gh-list.sh" "${signal%:*}" >/dev/null 2>&1 &
  wait $! 2>/dev/null || status=$?
  set +m
  [ "$status" = "${signal#*:}" ] || { echo "FAIL ${signal%:*} ended with $status" >&2; exit 1; }
  [ -z "$(ls -A "$tmp/stopped")" ] || { echo "FAIL ${signal%:*} left $(ls -A "$tmp/stopped")" >&2; exit 1; }
done
printf '%s\n' 'PASS github_retry tells an outage from a refusal, retries only the outage and names the failed call last'
