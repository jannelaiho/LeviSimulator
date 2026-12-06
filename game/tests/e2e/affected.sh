#!/bin/sh
# The e2e tests a change needs: sh tests/e2e/affected.sh [base]   (base: default origin/main; a release tag for a release)
# Ends with ONLY="..." (pass it to run.sh), FULL or NONE. The map is covers.json; the logic is affected.mjs.
exec node "$(dirname "$0")/affected.mjs" "$@"
