#!/usr/bin/env bash
# Prints the Worker Preview name for a branch: b-<slug>-<hash>. The hash of the full branch name keeps two branches
# whose slugs would match (feat/a_b and feat/a-b, or a long shared prefix) from sharing one preview.
set -euo pipefail
branch=${1:?usage: preview-name.sh BRANCH}
slug=$(printf '%s' "$branch" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9\n' '-' | sed -E 's/-+/-/g; s/^-|-$//g' | cut -c1-30 | sed -E 's/-$//')
hash=$(printf '%s' "$branch" | sha1sum | cut -c1-6)
printf 'b-%s%s-%s\n' "${slug:+$slug}" "" "$hash" | sed 's/^b--/b-/'
