#!/bin/sh
set -eu

usage() {
  cat <<'EOF'
Run the browser-test gate for a pull request.

Usage:
  tools/pr.sh
  tools/pr.sh --fix REVIEWED_SHA

The default runs T0 and the affected E2E tests plus smoke once for the pull request.
--fix runs only E2E tests mapped to changes since REVIEWED_SHA, without smoke or T0;
CI handles the repeated general checks.
EOF
}

fix=false
reviewed_sha=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --fix)
      [ "$#" -ge 2 ] || {
        usage >&2
        exit 2
      }
      fix=true
      reviewed_sha=$2
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
done

root=$(git rev-parse --show-toplevel)
if [ "$fix" = true ]; then
  git -C "$root" cat-file -e "$reviewed_sha^{commit}"
  sh "$root/tools/run-e2e.sh" --affected --base "$reviewed_sha" --no-smoke
else
  sh "$root/tools/check.sh"
  sh "$root/tools/run-e2e.sh" --affected
fi
