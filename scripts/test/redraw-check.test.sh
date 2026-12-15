#!/usr/bin/env bash
# A redrawn baseline picture must be listed with a reason and be on the approved screen-change list
# (scripts/visual/redraw-check.mjs). A scratch git repository holds a sample picture; each case changes it differently.
set -uo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRATCH="$(mktemp -d "${TMPDIR:?TMPDIR must be set}/redraw-test.XXXXXX")" && [ -d "$SCRATCH" ] || { echo "redraw-check.test: no scratch directory; nothing tested" >&2; exit 2; }
trap 'rm -rf "$SCRATCH"' EXIT
fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }
g() { git -C "$SCRATCH" -c user.name=test -c user.email=test@example.invalid -c commit.gpgsign=false "$@"; }
PIC=packages/ui/test/visual/x.browser.spec.ts-snapshots/screen.png
R=packages/ui/test/visual/redraws.txt
A=approved_screen_changes.txt
mkdir -p "$SCRATCH/$(dirname "$PIC")" || exit 2
printf 'picture one' > "$SCRATCH/$PIC"; printf '' > "$SCRATCH/$R"
g init -q -b main && g add -A && g commit -q -m base && g tag base || exit 2
run() { node "$REPO/scripts/visual/redraw-check.mjs" --repo "$SCRATCH" --base base --head HEAD --reasons "$R" --approved "$A" 2>&1; }
sha() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }
reset() { g reset -q --hard base; }
commit() { g add -A && g commit -q -m change; }

out="$(run)"; [ $? = 0 ] && ok "no picture changed: passes" || bad "no change should pass: $out"

reset; printf 'picture TWO' > "$SCRATCH/$PIC"; commit
out="$(run)"; rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "no line in $R" && echo "$out" | grep -q "not on the approved" && ok "redrawn picture, no reason, not approved: refused" || bad "redraw with nothing recorded should fail, rc=$rc: $out"

reset; printf 'picture TWO' > "$SCRATCH/$PIC"; printf '%s\tfont changed\n' "$PIC" > "$SCRATCH/$R"; commit
out="$(run)"; rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "not on the approved" && ok "reason given but picture not approved: refused" || bad "unapproved should fail, rc=$rc: $out"

reset; printf 'picture TWO' > "$SCRATCH/$PIC"; printf '%s\t%s\tlabel moved\n' "$PIC" "$(sha 'picture TWO')" > "$SCRATCH/$A"; commit
out="$(run)"; rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "no line in $R" && ok "approved but no reason line: refused" || bad "missing reason should fail, rc=$rc: $out"

reset; printf 'picture TWO' > "$SCRATCH/$PIC"; printf '%s\t \n' "$PIC" > "$SCRATCH/$R"; printf '%s\t%s\tx\n' "$PIC" "$(sha 'picture TWO')" > "$SCRATCH/$A"; commit
out="$(run)"; rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "no reason" && ok "empty reason: refused" || bad "empty reason should fail, rc=$rc: $out"

reset; printf 'picture TWO' > "$SCRATCH/$PIC"; printf '%s\tfont changed\n' "$PIC" > "$SCRATCH/$R"; printf '%s\t%s\tlabel moved\n' "$PIC" "$(sha 'picture OTHER')" > "$SCRATCH/$A"; commit
out="$(run)"; rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "not on the approved" && ok "approval is for a different picture than the one committed: refused" || bad "wrong hash should fail, rc=$rc: $out"

reset; printf 'picture TWO' > "$SCRATCH/$PIC"; printf '%s\tfont changed\n' "$PIC" > "$SCRATCH/$R"; printf '%s\t%s\tlabel moved\n' "$PIC" "$(sha 'picture TWO')" > "$SCRATCH/$A"; commit
out="$(run)"; rc=$?
[ $rc = 0 ] && ok "reason listed and picture approved: passes" || bad "complete redraw should pass, rc=$rc: $out"

reset; printf 'new' > "$SCRATCH/$(dirname "$PIC")/new.png"; commit
out="$(run)"; rc=$?
[ $rc = 1 ] && ok "a new picture is refused like a changed one" || bad "new picture should fail, rc=$rc: $out"

reset; g rm -q "$PIC"; commit
out="$(run)"; rc=$?
[ $rc = 1 ] && ok "a deleted picture is refused unless listed and approved" || bad "deleted picture should fail, rc=$rc: $out"

# --approved-file: the approved list read from disk (the evidence repo), not from this repo's commit.
OUTSIDE="$SCRATCH.approved.tsv"
reset; printf 'picture TWO' > "$SCRATCH/$PIC"; printf '%s\tfont changed\n' "$PIC" > "$SCRATCH/$R"; commit
printf '%s\t%s\tlabel moved\n' "$PIC" "$(sha 'picture TWO')" > "$OUTSIDE"
out="$(node "$REPO/scripts/visual/redraw-check.mjs" --repo "$SCRATCH" --base base --head HEAD --reasons "$R" --approved-file "$OUTSIDE" 2>&1)"; rc=$?
[ $rc = 0 ] && ok "--approved-file: a picture approved in a list outside the repo passes" || bad "--approved-file approved should pass, rc=$rc: $out"
printf '%s\t%s\tlabel moved\n' "$PIC" "$(sha 'picture OTHER')" > "$OUTSIDE"
out="$(node "$REPO/scripts/visual/redraw-check.mjs" --repo "$SCRATCH" --base base --head HEAD --reasons "$R" --approved-file "$OUTSIDE" 2>&1)"; rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "not on the approved" && ok "--approved-file: another picture's approval is refused" || bad "--approved-file wrong hash should fail, rc=$rc: $out"
rm -f "$OUTSIDE"
out="$(node "$REPO/scripts/visual/redraw-check.mjs" --repo "$SCRATCH" --base base --head HEAD --reasons "$R" --approved-file "$OUTSIDE" 2>&1)"; rc=$?
[ $rc = 1 ] && ok "--approved-file: a missing list is an empty list" || bad "--approved-file missing list should fail, rc=$rc: $out"

[ "$fails" = 0 ] && echo "redraw-check.test: all passed" || { echo "redraw-check.test: $fails failed"; exit 1; }
