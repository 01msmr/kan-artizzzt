#!/usr/bin/env bash
# Baut die App und kopiert dist/ in den Webroot (für den Webhook nach `git pull` auf main).
#
#   bash scripts/deploy.sh [ZIELVERZEICHNIS]
#
# Standardziel: ./httpdocs, wenn das Repo direkt im Domain-Ordner liegt (Plesk: /artizzzt.msmr.co/ enthält httpdocs),
# sonst ../httpdocs (Repo als Geschwisterordner von httpdocs).
#
# Umgebungsvariablen (optional):
#   DEPLOY_TARGET   Zielverzeichnis statt Argument
#   NODE_BIN_DIR    Ordner mit node/npm, falls nicht im PATH (z. B. Plesk: /opt/plesk/node/22/bin)
#
# Schlägt der Build fehl, bleibt die alte Seite unverändert (erst bauen, dann kopieren).
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd -P)"
if [ -n "${1:-}" ]; then TARGET_ARG="$1"
elif [ -n "${DEPLOY_TARGET:-}" ]; then TARGET_ARG="$DEPLOY_TARGET"
elif [ -d httpdocs ]; then TARGET_ARG="httpdocs"
else TARGET_ARG="../httpdocs"; fi

if [ -n "${NODE_BIN_DIR:-}" ]; then export PATH="$NODE_BIN_DIR:$PATH"; fi
command -v node >/dev/null || { echo "node nicht gefunden (NODE_BIN_DIR setzen)" >&2; exit 1; }
command -v npm >/dev/null || { echo "npm nicht gefunden (NODE_BIN_DIR setzen)" >&2; exit 1; }
MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$MAJOR" -ge 18 ] || { echo "Node >= 18 nötig, gefunden: $(node -v)" >&2; exit 1; }

[ -d "$TARGET_ARG" ] || { echo "Zielverzeichnis fehlt: $TARGET_ARG" >&2; exit 1; }
TARGET="$(cd "$TARGET_ARG" && pwd -P)"
# Schutz: nie ein Wurzel-/Home-Verzeichnis oder ein Ordner leeren, der das Repo enthält
case "$TARGET" in
  "/"|"${HOME:-/nonexistent}"|"$ROOT") echo "Unsicheres Ziel: $TARGET" >&2; exit 1 ;;
esac
case "$ROOT/" in
  "$TARGET/"*) echo "Ziel enthält das Repo: $TARGET" >&2; exit 1 ;;
esac

echo "Node $(node -v), npm $(npm -v), Ziel: $TARGET"
npm ci --no-audit --no-fund
npm run build

# .well-known (Let's Encrypt) und cgi-bin bleiben erhalten, alles andere wird ersetzt
find "$TARGET" -mindepth 1 -maxdepth 1 ! -name '.well-known' ! -name 'cgi-bin' -exec rm -rf {} +
cp -a dist/. "$TARGET"/
echo "Deploy fertig: $(date -u +%FT%TZ) $(git rev-parse --short HEAD 2>/dev/null || true)"
