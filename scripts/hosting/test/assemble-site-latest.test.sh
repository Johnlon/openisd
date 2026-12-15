#!/usr/bin/env bash
# assemble-site.sh asks GitHub which release is Latest. Only a confirmed "none" (HTTP 404) may give
# openisd.app the releases list as its root; any other failure of that lookup must stop the assembly,
# so the deployment that is live stays live. A fake gh answers; nothing is published or fetched.
set -uo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
S="$(mktemp -d "${TMPDIR:?TMPDIR must be set}/assemble-latest-test.XXXXXX")"
trap 'rm -rf "$S"' EXIT
fails=0
ok()   { echo "ok   $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }

# fake gh: no releases; the Latest lookup answers as $LATEST_MODE says.
mkdir -p "$S/bin"
cat > "$S/bin/gh" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  *releases/latest*)
    case "$LATEST_MODE" in
      found)   echo v20990101T0000Z ;;
      absent)  echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
      failing) echo 'gh: Server Error (HTTP 502)' >&2; exit 1 ;;
      offline) echo 'error connecting to api.github.com' >&2; exit 1 ;;
    esac ;;
  *releases*) ;;
  *) echo "fake gh: unexpected $*" >&2; exit 9 ;;
esac
EOF
chmod +x "$S/bin/gh"

run() { LATEST_MODE="$1" PATH="$S/bin:$PATH" bash "$REPO/scripts/hosting/assemble-site.sh" "$S/out-$1" 2>&1; }

out="$(run absent)"; rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "no release is marked Latest yet" && [ -f "$S/out-absent/prod/index.html" ] \
  && ok "no Latest release (404): the root is the releases list" || fail "absent: rc=$rc: $out"

for mode in failing offline; do
  out="$(run $mode)"; rc=$?
  [ $rc != 0 ] && echo "$out" | grep -q "cannot tell which release is Latest" && ! echo "$out" | grep -q "no release is marked Latest" \
    && [ ! -e "$S/out-$mode/prod/index.html" ] \
    && ok "Latest lookup $mode: assembly stops, nothing staged at the root" || fail "$mode: rc=$rc: $out"
done

out="$(run found)"; rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "Latest release v20990101T0000Z is not a build of ours" \
  && ok "a Latest tag is used as the root release" || fail "found: rc=$rc: $out"

echo
if [ "$fails" = 0 ]; then echo "assemble-site-latest.test.sh: all passed"; else echo "assemble-site-latest.test.sh: $fails FAILED"; exit 1; fi
