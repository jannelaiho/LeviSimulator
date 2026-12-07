#!/bin/sh

set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
git_root=$(git -C "$repo_root" rev-parse --show-toplevel 2>/dev/null) || exit 0
[ "$git_root" = "$repo_root" ] || exit 0
git -C "$repo_root" config extensions.worktreeConfig true
git -C "$repo_root" config --worktree core.hooksPath .githooks
