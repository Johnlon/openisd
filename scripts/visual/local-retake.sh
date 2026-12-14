#!/usr/bin/env bash
# Prepare and verify screenshot references in an evidence directory.
set -euo pipefail
if (( $# < 1 || $# > 2 )); then
  echo "Usage: local-retake.sh <new evidence directory> [reviewed picture directory]" >&2
  exit 2
fi
out=$(realpath -m -- "$1")
reviewed=${2:+$(realpath -- "$2")}
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
repo=$(pwd -P)
case "$out/" in
  "$repo/"*|/tmp/*|/var/tmp/*)
    echo "Use a durable evidence directory outside the checkout" >&2
    exit 2
    ;;
esac
if [[ -e "$out" ]]; then
  echo "Output directory already exists: $out" >&2
  exit 2
fi
if [[ -n "$reviewed" && ! -d "$reviewed" ]]; then
  echo "Reviewed picture directory does not exist: $reviewed" >&2
  exit 2
fi

. scripts/visual/lib.sh
mkdir -- "$out"
mkdir -- "$out/references" "$out/pictures"
# Chromium appends a socket name to its runtime path. Evidence paths can be too long.
mkdir -p -- "$repo/build"
runtime=$(mktemp -d "$repo/build/vr.XXXXXX")
trap 'rm -rf -- "$runtime"' EXIT
export TMPDIR="$runtime" OPENISD_VISUAL_OUTPUT="$out"
run_id=$(date -u +%Y%m%d%H%M%S%N)
base=$(git rev-parse HEAD)
sources=$(visual_sources_hash)
printf '%s\n' "$base" > "$out/COMMIT"
printf '%s\n' "$run_id" > "$out/RUN"
shopt -s nullglob
for f in "$VISUAL_SNAPSHOT_DIR"/*.png; do
  name=${f##*/}
  # Seed from the tracked reference. Preserve any concurrent edits in the checkout.
  if git cat-file -e "$base:$f" 2>/dev/null; then
    git show "$base:$f" > "$out/references/$name"
  fi
done

spec=packages/ui/test/visual/visual.browser.spec.ts
config=scripts/visual/local-retake.config.mjs
run() {
  local mode=$1
  bash scripts/test-browser.sh "$spec" --config "$config" --update-snapshots="$mode" --retries=0 \
    --output "$out/$mode-results" 2>&1 | tee "$out/$mode.log"
}
if [[ -n "$reviewed" ]]; then
  reviewed_pictures=("$reviewed"/*.png)
  if (( ${#reviewed_pictures[@]} == 0 )); then
    echo "No reviewed PNGs in $reviewed" >&2
    exit 2
  fi
  cp -- "${reviewed_pictures[@]}" "$out/references/"
else
  run changed
fi
run none
if [[ -n "$reviewed" ]]; then
  node --input-type=module - "$out/test-results.json" "${reviewed_pictures[@]}" <<'JS'
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';

const [reportPath, ...pictures] = process.argv.slice(2);
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
function* specs(suites) {
  for (const suite of suites) {
    yield* suite.specs;
    yield* specs(suite.suites ?? []);
  }
}
const verified = new Set(Array.from(specs(report.suites), ({title}) => {
  const match = /^visual (mobile|desktop) (.+)$/.exec(title);
  return match ? `${match[1]}-${match[2]}.png` : '';
}));
for (const picture of pictures) {
  if (!verified.has(basename(picture))) throw new Error(`No screenshot test verified ${basename(picture)}`);
}
JS
fi
if [[ "$(git rev-parse HEAD)" != "$base" || "$(visual_sources_hash)" != "$sources" ]]; then
  echo "The checkout changed during capture or verification. The evidence was retained." >&2
  exit 1
fi

for f in "$out/references"/*.png; do
  name=${f##*/}
  if ! cmp -s "$f" <(git show "$base:$VISUAL_SNAPSHOT_DIR/$name" 2>/dev/null); then
    cp -- "$f" "$out/pictures/$name"
  fi
done
changed=("$out/pictures"/*.png)
if (( ${#changed[@]} )); then
  node scripts/visual/png-stamp.mjs stamp "$run_id" "${changed[@]}"
fi
(cd "$out/pictures" && for f in *.png; do sha256sum -- "$f"; done) > "$out/MANIFEST.sha256"
printf '%s\n' "$sources" > "$out/SOURCES.sha256"
echo "Verified ${#changed[@]} updated reference pictures in $out/pictures"
