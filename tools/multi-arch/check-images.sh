#!/usr/bin/env bash
# Fails if any image used by the compose files is not published for both
# linux/amd64 and linux/arm64. Images we build ourselves (fairsvia-*) are
# skipped: CI builds those for both platforms. Read-only: queries registries,
# pulls nothing. Usage: tools/multi-arch/check-images.sh  (from the repo root)
set -euo pipefail
cd "$(dirname "$0")/../.."

mapfile -t images < <(
  grep -hE '^\s+image:\s' infra/docker-compose*.yml infra/monitoring/*.yml \
    | sed -E 's/^\s+image:\s*//; s/\s*#.*$//; s/"//g' \
    | grep -v '^fairsvia-' | sort -u
)

fail=0
for img in "${images[@]}"; do
  platforms=$(docker buildx imagetools inspect "$img" 2>/dev/null \
    | grep -oE 'Platform:\s+linux/(amd64|arm64)' | awk '{print $2}' | sort -u | tr '\n' ' ')
  if [[ $platforms == *linux/amd64* && $platforms == *linux/arm64* ]]; then
    printf 'ok    %s\n' "$img"
  else
    printf 'FAIL  %s  (has: %s)\n' "$img" "${platforms:-nothing / not found}"
    fail=1
  fi
done

if (( fail )); then
  echo "Some images are not published for both amd64 and arm64 (see docs/multi-arch.md)." >&2
  exit 1
fi
echo "All ${#images[@]} images are published for linux/amd64 and linux/arm64."
