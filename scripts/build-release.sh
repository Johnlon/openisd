#!/usr/bin/env bash
# Build the production dist for GitHub Pages deployment.
# Output goes to packages/ui/dist/ — published to gh-pages by .github/workflows/deploy.yml.
set -euo pipefail
# Must run in Git Bash on Windows (MSYSTEM set) or WSL (microsoft in /proc/version).
# PowerShell/cmd have no /proc, so they are still rejected.
{ [ -n "${MSYSTEM:-}" ] || [ "$(uname -s)" = Linux ]; } || { echo "ERROR: must run in Git Bash on Windows, WSL or Linux, not PowerShell/cmd" >&2; exit 1; }

cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

echo "========================================"
echo "  Release build — $(date '+%H:%M:%S')"
echo "========================================"

# Building a selected candidate is a fast packaging step. Lint and other broad checks are
# available separately and are not prerequisites for local previews or test publishing.
npm run build:local

echo "========================================"
echo "  Build complete — $(date '+%H:%M:%S')"
echo "========================================"
