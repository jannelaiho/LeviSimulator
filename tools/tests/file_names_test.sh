#!/usr/bin/env bash
set -euo pipefail

# A Mac and Windows keep only one of two files whose names differ only in upper and lower case.
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)

clashes() { awk '{ low = tolower($0) } low in seen { print seen[low] " and " $0 } { seen[low] = $0 }'; }

[[ $(printf 'a/lightPool.mjs\nb/lightpool.mjs\na/lightpool.mjs\n' | clashes) == 'a/lightPool.mjs and a/lightpool.mjs' ]] || { echo 'FAIL a pair that differs only in case was not found' >&2; exit 1; }

files=$(git -C "$root" ls-files)
[[ -n $files ]] || { echo 'FAIL git listed no files' >&2; exit 1; }
found=$(clashes <<<"$files")
[[ -z $found ]] || { printf '%s\nFAIL these files overwrite each other on a Mac: rename one of each pair\n' "$found" >&2; exit 1; }
echo 'PASS no two files have names that differ only in upper and lower case'
