#!/usr/bin/env bash
# Veröffentlicht dist/ als neuen Commit im Branch `deploy` (Fast-Forward, keine Force-Pushes).
# Plesk/netcup zieht diesen Branch und stellt die fertigen Dateien bereit, auf dem Server ist kein Node nötig.
#
#   bash scripts/publish-dist.sh <REMOTE-URL> [COMMIT-SHA] [BRANCH]
set -euo pipefail

REMOTE="${1:?Aufruf: publish-dist.sh <remote-url> [sha] [branch]}"
SHA="${2:-local}"
BRANCH="${3:-deploy}"

cd "$(dirname "$0")/.."
[ -f dist/index.html ] || { echo "dist/ fehlt, bitte zuerst bauen (npm run build)" >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Bestehenden Branch fortschreiben, sonst neu anlegen
if ! git clone -q --depth 1 --branch "$BRANCH" "$REMOTE" "$WORK" 2>/dev/null; then
  git -C "$WORK" init -q -b "$BRANCH"
  git -C "$WORK" remote add origin "$REMOTE"
fi

find "$WORK" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -a dist/. "$WORK"/

cd "$WORK"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
if git diff --cached --quiet; then
  echo "Keine Änderungen am Build, nichts zu veröffentlichen."
  exit 0
fi
git commit -q -m "Build ${SHA:0:7}"
git push -q origin "$BRANCH"
echo "Veröffentlicht: Branch $BRANCH, Build ${SHA:0:7}"
