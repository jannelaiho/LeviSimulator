#!/bin/sh
# Runs inside the namespaces that tools/fork-pr.sh sandbox creates: not meant to be run by hand.
# Arguments: HOME DIR COMMAND [ARG...]. Everything but the exported tree and scratch space becomes read-only,
# and credentials, sockets and the real home vanish.
set -eu
home=$1 dir=$2
shift 2
[ -d /mnt ] || { echo 'fork-pr: sandbox needs an existing /mnt to hold the exported tree' >&2; exit 125; }

mount --make-rprivate / || exit 125
mount --bind "$dir" /mnt || exit 125
# Scratch space and the places credentials and sockets live are replaced by empty tmpfs mounts.
for fresh in "$home" /tmp /run /var/run /var/tmp /root /dev/shm; do
  [ -d "$fresh" ] && [ ! -L "$fresh" ] || continue
  mount -t tmpfs tmpfs "$fresh" || exit 125
done
# Every other real filesystem becomes read-only, so PR code cannot plant hooks or edit tools in any checkout.
# A mount that is not read-only afterwards is an error; kernel pseudo filesystems are left alone.
awk '{ for (i = 1; i <= NF; i++) if ($i == "-") { print $5 "\t" $(i + 1); break } }' /proc/self/mountinfo |
  while IFS="	" read -r mp fstype; do
    case "$fstype" in proc|sysfs|devpts|devtmpfs|cgroup|cgroup2|mqueue|tmpfs|securityfs|debugfs|tracefs|pstore|bpf|fusectl|configfs) continue ;; esac
    case "$mp" in /mnt|/mnt/*) continue ;; esac # /mnt now shows the tree; mounts below it are covered
    mount -o remount,bind,ro "$mp" || { printf 'fork-pr: cannot make %s read-only\n' "$mp" >&2; exit 125; }
  done
# Kernel settings files are writable by uid 0 without any capability, and the command maps to uid 0 of the host when
# this runs as root. Make the settings trees read-only so a pull request cannot change host-wide behaviour
# (core_pattern would run its code as root on the next crash).
for settings in /proc/sys /proc/sysrq-trigger /proc/irq /proc/bus /sys; do
  [ -e "$settings" ] || continue
  mount --bind "$settings" "$settings" 2>/dev/null && mount -o remount,bind,ro "$settings" 2>/dev/null && continue
  # /sys may not be bindable here (a new network namespace owns its own view); empty it instead.
  [ "$settings" = /sys ] && mount -t tmpfs -o ro tmpfs /sys && continue
  printf 'fork-pr: cannot make %s read-only\n' "$settings" >&2
  exit 125
done
python3 -c '
import fcntl, socket, struct
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
fcntl.ioctl(s, 0x8914, struct.pack("16sH", b"lo", 1 | 0x40))' || exit 125
cd /mnt
# The command runs in a nested user namespace as an unprivileged user: the mounts above are locked against it, and it
# holds no capabilities, so it cannot remount, unmount or mount anything to undo them.
exec unshare --user --mount --map-user=1000 --map-group=1000 env -i PATH="$PATH" HOME="$home" TMPDIR=/tmp LANG=C.UTF-8 TERM=dumb CI=1 \
  ${PLAYWRIGHT_BROWSERS_PATH:+PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH"} "$@"
