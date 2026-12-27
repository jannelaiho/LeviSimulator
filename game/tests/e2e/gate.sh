#!/bin/sh
# Browser gate: limits how many browsers run test scripts at once on this machine, across every checkout, worktree
# and agent. Each browser runs a WebGL game; too many at once starve each other and cause false failures.
#
#   sh tests/e2e/gate.sh node my-look.mjs                                   one slot (one browser)
#   sh tests/e2e/gate.sh npm run test:e2e -- http://127.0.0.1:8787 3      a suite run: one slot per worker (3)
#
# A suite run (the command names run.sh or test:e2e) takes as many slots as it has workers: its last argument when
# that is a number, else $E2E_WORKERS, else 3. It takes them all at once or waits, so two suites never hold half each.
# Waiters queue: one goes ahead only when the free slots also cover everyone who has waited longer, so a suite
# waiting for three slots is not starved by look scripts taking each slot as it frees. How long the command waited
# for its slots is logged on stderr, and so is the start of a wait.
#
# E2E_GATE_SLOTS  how many browsers may run at once on the machine (default 5)
# A look run (look.mjs, look-menus.mjs, tools/profile-frame.sh) or shader check (art-shaders.mjs) takes every slot on software WebGL (no GPU, such as a cloud container; E2E_RENDER overrides).
# E2E_GATE_NEED   slots this command takes (default: 1, or the worker count of a suite run); capped at E2E_GATE_SLOTS
# E2E_GATE_LIMIT  seconds the command may run, counted from when it gets its slots (default: no limit). Past it the command and
#                 the processes under it are ended (not one whose own parent had already exited), a line on stderr says so, and the gate exits 124. Use this, not `timeout`
#                 around the gate, which counts the wait too.
# A gate inside a gate runs its command at once, on the slots the outer one holds.
# E2E_GATE_DIR    where the slot locks live (default: a directory under the system temp dir, shared by all checkouts)
SLOTS=${E2E_GATE_SLOTS:-5}
L=${E2E_GATE_DIR:-${TMPDIR:-/tmp}/levi-e2e-gate}
mkdir -p "$L" || exit 1
limit=${E2E_GATE_LIMIT:-}
# so that a gate inside this command does not count the same limit again
unset E2E_GATE_LIMIT
case $limit in
  *[!0-9]* | 0*)
    echo "gate: E2E_GATE_LIMIT must be whole seconds above 0, not '$limit'" >&2
    exit 2
    ;;
esac

R=$L/run-$$
# those of the given processes that still run and everything under them, also in process groups of their own
tree() {
  ps -A -o pid= -o ppid= | awk -v roots="$*" '
    { kids[$2] = kids[$2] " " $1; runs[$1] = 1 }
    function walk(p, a, n, i) { if (seen[p]++) return; print p; n = split(kids[p], a, " "); for (i = 1; i <= n; i++) walk(a[i]) }
    END { n = split(roots, r, " "); for (i = 1; i <= n; i++) if (r[i] in runs) walk(r[i]) }'
}
signal() {
  s=$1
  shift
  for p in "$@"; do kill "-$s" "$p" 2>/dev/null; done
}
watch() {
  end=$(($(date +%s) + limit))
  while [ ! -s "$R" ]; do
    kill -0 $$ 2>/dev/null || return
    sleep 1 2>/dev/null
  done
  cmd=$(cat "$R" 2>/dev/null)
  while [ "$(date +%s)" -lt "$end" ]; do
    kill -0 "$cmd" 2>/dev/null || return
    sleep 1 2>/dev/null
  done
  all=$(tree "$cmd")
  [ -n "$all" ] || return
  : > "$R.over"
  echo "gate: ended the command after its limit of $limit s (E2E_GATE_LIMIT, the wait for slots not counted)" >&2
  signal TERM $all
  i=0
  while [ "$i" -lt 10 ] && [ -n "$all" ]; do
    sleep 1 2>/dev/null
    # again each time: a clean-up may start something new
    all=$(tree $all)
    i=$((i + 1))
  done
  signal KILL $all
}
run() {
  [ -n "$limit" ] || { "$@"; return; }
  rm -f "$R" "$R.over"
  watch > /dev/null &
  watcher=$!
  sh -c 'echo $$ > "$0" && exec "$@"' "$R" "$@"
  status=$?
  # the slots are free only once what was ended is gone
  if [ -e "$R.over" ]; then
    wait "$watcher"
    status=124
  fi
  rm -f "$R" "$R.over"
  return "$status"
}

# already inside this gate: waiting for slots that the outer command holds would never end
if [ "${E2E_GATE_HELD:-}" = "$L" ]; then
  [ -n "$limit" ] || exec "$@"
  run "$@"
  exit $?
fi

need=1
suite=0
for a in "$@"; do
  case $a in *run.sh | test:e2e) suite=1 ;; esac
  last=$a
done
if [ "$suite" = 1 ]; then
  case $last in
    '' | *[!0-9]*) need=${E2E_WORKERS:-3} ;;
    *) need=$last ;;
  esac
fi
# the shader check opens a browser for each look and one for the world without a look
case " $* " in
  *art-shaders.mjs*" --style"*) need=1 ;;
  *art-shaders.mjs*) need=3 ;;
esac
# software WebGL draws on the processor and takes several GB: two look runs at once time out or run out of memory
case " $* " in
  *" look.mjs "* | *"/look.mjs "* | *look-menus.mjs* | *look-pairs.mjs* | *art-shaders.mjs* | *profile-frame.sh*)
    render=${E2E_RENDER:-}
    [ -n "$render" ] || { [ "$(uname)" = Darwin ] && render=gpu || render=software; }
    [ "$render" = software ] && need=$SLOTS
    ;;
esac
need=${E2E_GATE_NEED:-$need}
[ "$need" -lt 1 ] && need=1
[ "$need" -gt "$SLOTS" ] && need=$SLOTS

# slots held, by number (the gate directory may contain spaces); this waiter's place in the queue
held=""
Q=$L/queue
mkdir -p "$Q" || exit 1
me=$Q/$(date +%s)-$$
# written aside and moved into place, so another gate never reads an entry before its count is in it
echo "$need" > "$Q/.$$.tmp" && mv "$Q/.$$.tmp" "$me" || exit 1
release() {
  for i in $held; do rm -rf "$L/slot$i"; done
  held=""
  rm -f "$me" "$R" "$R.over"
}
trap release EXIT
trap 'exit 130' INT TERM

# a lock directory or queue entry whose owner is gone is stale
alive() { [ -n "$1" ] && kill -0 "$1" 2>/dev/null; }

# the slots that older live waiters need, ahead of this one (queue entries are <start s>-<pid>, oldest first by name)
ahead() {
  sum=0
  for f in "$Q"/*; do
    [ -f "$f" ] || continue
    [ "$f" = "$me" ] && break
    p=${f##*-}
    if alive "$p"; then
      n=$(cat "$f" 2>/dev/null)
      case $n in '' | *[!0-9]*) n=0 ;; esac
      sum=$((sum + ${n:-0}))
    else rm -f "$f"; fi
  done
  echo "$sum"
}

t0=$(date +%s)
told=0
while :; do
  # one pass at a time across the machine: a pass takes every slot it needs or none (stale passes are cleared)
  if mkdir "$L/pass" 2>/dev/null; then
    echo $$ > "$L/pass/pid"
    free=""
    nfree=0
    i=1
    while [ "$i" -le "$SLOTS" ]; do
      d=$L/slot$i
      if [ -d "$d" ] && ! alive "$(cat "$d/pid" 2>/dev/null)"; then rm -rf "$d"; fi
      if [ ! -d "$d" ]; then
        free="$free $i"
        nfree=$((nfree + 1))
      fi
      i=$((i + 1))
    done
    got=0
    if [ $(($(ahead) + need)) -le "$nfree" ]; then
      for i in $free; do
        [ "$got" -ge "$need" ] && break
        if mkdir "$L/slot$i" 2>/dev/null; then
          echo $$ > "$L/slot$i/pid"
          held="$held $i"
          got=$((got + 1))
        fi
      done
    fi
    if [ "$got" -lt "$need" ]; then
      for i in $held; do rm -rf "$L/slot$i"; done
      held=""
    fi
    rm -rf "$L/pass"
    if [ "$got" -ge "$need" ]; then
      rm -f "$me"
      echo "gate: waited $(($(date +%s) - t0)) s for $need of $SLOTS browser slots" >&2
      E2E_GATE_HELD=$L
      export E2E_GATE_HELD
      run "$@"
      exit $?
    fi
  else
    # a pass whose owner is gone, or that never wrote its pid a minute on, is stale
    p=$(cat "$L/pass/pid" 2>/dev/null)
    if [ -n "$p" ]; then
      alive "$p" || rm -rf "$L/pass"
    elif [ -n "$(find "$L" -maxdepth 1 -name pass -mmin +1 2>/dev/null)" ]; then
      rm -rf "$L/pass"
    fi
    # someone else's pass: try again soon, or two waiters in step keep missing each other's free moments
    sleep 1
    continue
  fi
  if [ "$told" = 0 ]; then
    echo "gate: waiting for $need of $SLOTS browser slots, other browser runs hold them or wait ahead" >&2
    told=1
  fi
  sleep 4
done
