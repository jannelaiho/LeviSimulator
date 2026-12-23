#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'MOCK'
#!/bin/sh
case "$*" in
  'api repos/up/stream/pulls/7')
    jq -n --arg sha "$HEAD_SHA" '{changed_files:4,user:{login:"stranger"},head:{sha:$sha,repo:{full_name:(env.HEAD_REPO // "stranger/stream")}}}' ;;
  'api --paginate repos/up/stream/pulls/7/files?per_page=100 --jq .[].filename | @json')
    printf '%s\n' '"game/src/a.ts"' '"tools/run-e2e.sh"' '".github/workflows/x.yml"' '"evil\ninjected"' ;;
  *) echo "unexpected gh command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" HEAD_SHA=1111111111111111111111111111111111111111

out=$(sh "$root/tools/fork-pr.sh" inspect 7 --repo up/stream)
grep -Fq 'from: stranger/stream at 1111' <<<"$out"
grep -Fq '"evil\ninjected"' <<<"$out"  # JSON-quoted, one line
! grep -Fq WARNING <<<"$out" || { echo "FAIL inspect warned without a reason: $out" >&2; exit 1; }
grep -Fq '    ".github/workflows/x.yml"' <<<"$(sed -n '/look hard/,$p' <<<"$out")"
grep -Fq '    "tools/run-e2e.sh"' <<<"$(sed -n '/look hard/,$p' <<<"$out")"
if sed -n '/look hard/,$p' <<<"$out" | grep -Fq 'game/src/a.ts'; then echo 'FAIL an ordinary source file was flagged' >&2; exit 1; fi

! grep -Fq 'the normal flow applies' <<<"$out" || { echo 'FAIL a fork was taken for a branch of the repository' >&2; exit 1; }
HEAD_REPO=Up/Stream sh "$root/tools/fork-pr.sh" inspect 7 --repo up/stream | grep -F 'the normal flow applies' >/dev/null

# The approval names a head; a moved head, a missing approval or a non-empty target is refused before anything is fetched.
if sh "$root/tools/fork-pr.sh" export 7 --repo up/stream --approved-head 2222222222222222222222222222222222222222 --dir "$tmp/x" 2>"$tmp/err"; then
  echo 'FAIL export accepted a head the owner did not approve' >&2; exit 1
fi
grep -Fq 'the owner approves the new head first' "$tmp/err"
if sh "$root/tools/fork-pr.sh" export 7 --repo up/stream --dir "$tmp/x" 2>"$tmp/err"; then
  echo 'FAIL export ran without an approved head' >&2; exit 1
fi

# The whole tree is exported, also when it is started from game/ and with a relative folder.
git init -q --bare "$tmp/github.com/up/stream"
git init -q "$tmp/work"
mkdir "$tmp/work/game"
echo rules >"$tmp/work/CLAUDE.md"
echo code >"$tmp/work/game/a.ts"
git -C "$tmp/work" add -A
git -C "$tmp/work" -c user.name=Tester -c user.email=test@example.invalid commit -q -m tree
git -C "$tmp/work" push -q "$tmp/github.com/up/stream" HEAD:refs/pull/7/head
git -C "$tmp/work" remote add origin "$tmp/github.com/up/stream"
(
  cd "$tmp/work/game"
  HEAD_SHA=$(git rev-parse HEAD)
  export HEAD_SHA
  sh "$root/tools/fork-pr.sh" export 7 --repo up/stream --approved-head "$HEAD_SHA" --dir ../../exported >/dev/null
)
diff -r --exclude=.git "$tmp/work" "$tmp/exported"

# The sandbox: no credentials, no host files writable, no host sockets or processes, no network. The setup is skipped, and
# says so, where the kernel cannot isolate that way (it exits 125 and nothing was run).
mkdir "$tmp/tree" "$tmp/host"
echo '# tree' >"$tmp/tree/CLAUDE.md"
python3 - "$tmp/host/sock" <<'PY' &
import socket, sys, time
s = socket.socket(socket.AF_UNIX); s.bind(sys.argv[1]); s.listen(1); time.sleep(20)
PY
listener=$!
python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));s.listen(1);open("'"$tmp"'/port","w").write(str(s.getsockname()[1]));import time;time.sleep(20)' &
tcp=$!
SECRETPROBE=1 sleep 20 &
envproc=$!
trap 'kill $listener $tcp $envproc 2>/dev/null || true; rm -rf "$tmp"' EXIT
sleep 0.5
port=$(cat "$tmp/port")
status=0
sh "$root/tools/fork-pr.sh" sandbox "$tmp/tree" -- true 2>"$tmp/err" || status=$?
if [ "$status" = 125 ] || grep -Eq 'unshare( is not available|:)' "$tmp/err"; then
  echo "SKIP sandbox: $(head -1 "$tmp/err")"
elif [ "$status" != 0 ]; then
  echo "FAIL sandbox does not start (exit $status): $(cat "$tmp/err")" >&2; exit 1
else
  probe=$(GH_TOKEN=secret sh "$root/tools/fork-pr.sh" sandbox "$tmp/tree" -- sh -c '
    echo "token=[${GH_TOKEN:-}] pwd=$(pwd)"
    touch "'"$root"'/tools/planted" 2>/dev/null && echo "repo-writable"
    touch /mnt/x && echo "tree-writable"
    mount -o remount,bind,rw / 2>/dev/null && echo "remount-worked"
    for f in /proc/sys/kernel/core_pattern /proc/sys/kernel/hostname /sys/kernel/mm/transparent_hugepage/enabled; do
      [ -e "$f" ] && ( : >>"$f" ) 2>/dev/null && echo "kernel-settings-writable"
    done
    umount /tmp 2>/dev/null && echo "umount-worked"
    umount /root 2>/dev/null && echo "umount-worked"
    touch /dev/shm/forkpr-probe 2>/dev/null
    [ -e "'"$tmp"'/host/sock" ] && echo "host-socket-visible"
    grep -l SECRETPROBE /proc/[0-9]*/environ 2>/dev/null | head -1 | sed "s/^/host-env-readable:/"
    python3 -c "import socket;socket.create_connection((\"127.0.0.1\",'"$port"'),2);print(\"host-loopback-reachable\")" 2>/dev/null
    python3 -c "import socket;s=socket.socket();s.bind((\"127.0.0.1\",0));s.listen(1);c=socket.create_connection(s.getsockname(),2);print(\"own-loopback-ok\")"
  ')
  rm -f "$root/tools/planted"
  [ ! -e /dev/shm/forkpr-probe ] || { rm -f /dev/shm/forkpr-probe; echo 'FAIL sandbox wrote to the host /dev/shm' >&2; exit 1; }
  for want in 'token=[] pwd=/mnt' tree-writable own-loopback-ok; do
    grep -Fq "$want" <<<"$probe" || { echo "FAIL sandbox lacks '$want': $probe" >&2; exit 1; }
  done
  for leak in kernel-settings-writable remount-worked umount-worked repo-writable host-socket-visible host-env-readable host-loopback-reachable; do
    if grep -Fq "$leak" <<<"$probe"; then echo "FAIL sandbox leaks: $leak" >&2; exit 1; fi
  done
fi
echo 'PASS fork-pr inspects read-only, exports only the approved head and sandboxes without credentials, host files, sockets or network'
