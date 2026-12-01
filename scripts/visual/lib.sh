#!/usr/bin/env bash
# Shared by the visual-baseline scripts. Source it.
#   VISUAL_SNAPSHOT_DIR  where the baselines live, relative to the repo root
VISUAL_SNAPSHOT_DIR="${VISUAL_SNAPSHOT_DIR:-packages/ui/test/visual/visual.browser.spec.ts-snapshots}"
VISUAL_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

VISUAL_SOURCES_LIST="$VISUAL_SCRIPTS/sources.txt"

# visual_source_paths: the pathspecs of sources.txt, one per line.
visual_source_paths() { sed -e '/^#/d' -e '/^[[:space:]]*$/d' "$VISUAL_SOURCES_LIST"; }

# visual_sources_hash: one hash of every source file (tracked or new, not ignored)'s content and path, from the working tree.
visual_sources_hash() {
  local paths; mapfile -t paths < <(visual_source_paths)
  git ls-files -z --cached --others --exclude-standard -- "${paths[@]}" | sort -z | while IFS= read -r -d '' f; do
    printf '%s  %s\n' "$(git hash-object -- "$f")" "$f"
  done | sha256sum | cut -d' ' -f1
}
