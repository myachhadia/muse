#!/usr/bin/env bash
# Fails if a design PR touches a file the design bot does not own.
# Usage: scripts/check-design-scope.sh origin/main
# Set DESIGN_FREEZE=1 only while a FREEZE row is open in docs/design/STATUS.md.
set -euo pipefail
base="${1:-origin/main}"
bad=0
while IFS= read -r f; do
  case "$f" in
    docs/design/*|rack/muse-facelift.css|rack/fonts/*) ;;
    rack/app.css) if [ "${DESIGN_FREEZE:-0}" != "1" ]; then echo "NOT ALLOWED outside a FREEZE window: $f"; bad=1; fi ;;
    *) echo "NOT ALLOWED: $f"; bad=1 ;;
  esac
done < <(git diff --name-only "$(git merge-base "$base" HEAD)"...HEAD)
if [ "$bad" -ne 0 ]; then echo "FAIL: design PR touches files outside the design allowlist (see docs/design/HANDOFF.md section 6)."; exit 1; fi
echo OK
