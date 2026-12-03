#!/usr/bin/env bash
# Selbsttest der Galerie-Schnittstelle (public/api/index.php) gegen den eingebauten PHP-Server. Braucht php, curl und python3 mit Pillow.
#   bash scripts/api-selftest.sh
set -euo pipefail
cd "$(dirname "$0")/.."
rm -f /tmp/artizzzt-rate-* 2>/dev/null || true
T="$(mktemp -d)"; trap 'kill $PID 2>/dev/null || true; rm -rf "$T"' EXIT
PORT=${PORT:-8791}
ARTIZZZT_DATA="$T/data" php -d upload_max_filesize=14M -d post_max_size=20M -S 127.0.0.1:$PORT -t public >"$T/server.log" 2>&1 & PID=$!
sleep 1
API="http://127.0.0.1:$PORT/api/index.php"
python3 - "$T" <<'PY'
import sys, os
from PIL import Image
t = sys.argv[1]
Image.new('RGBA', (64, 48), (200, 30, 30, 255)).save(f'{t}/a.png'); Image.new('RGBA', (16, 12), (30, 30, 200, 255)).save(f'{t}/thumb.png')
Image.frombytes('RGB', (2400, 2400), os.urandom(2400 * 2400 * 3)).save(f'{t}/big.png')   # rauschend: ≈ 17 MB
open(f'{t}/no.png', 'wb').write(b'GIF89a-not-a-png')
PY
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; exit 1; }
code() { curl -s -o "$T/out" -w '%{http_code}' "$@"; }
json() { python3 -c "import json,sys; d=json.load(open('$T/out')); print(eval(sys.argv[1]))" "$1"; }

[ "$(code -X POST -d 'base=ab' "$API?a=claim")" = 400 ] && ok "Name zu kurz abgelehnt" || bad "Name zu kurz"
[ "$(code -X POST -d 'base=Otto' "$API?a=claim")" = 200 ] && ok "Name angelegt" || bad "claim"
NAME=$(json "d['name']"); [[ "$NAME" =~ ^otto-[0-9]{4}$ ]] && ok "Name $NAME (klein, vier Ziffern)" || bad "Namensformat $NAME"
[ "$(code "$API?a=exists&name=$NAME")" = 200 ] && [ "$(json "d['exists']")" = True ] && ok "exists" || bad "exists"
[ "$(code "$API?a=list&name=../x-1234")" = 400 ] && ok "Pfad im Namen abgelehnt" || bad "Traversal"
[ "$(code "$API?a=list&name=nobody-0000")" = 404 ] && ok "unbekannte Galerie: 404" || bad "404"

put() { code -X POST -F "name=$NAME" -F "id=$1" -F "meta={\"id\":\"$1\",\"name\":\"$2\",\"updatedAt\":$3,\"createdAt\":$3,\"widthM\":1,\"heightM\":1,\"pxW\":64,\"pxH\":48,\"wall\":\"virtual\",\"rect\":{}}" -F "png=@${4:-$T/a.png}" -F "thumb=@$T/thumb.png" ${5:+-F "sketch=@$5"} "$API?a=put"; }
[ "$(put poster-0001 "Rot Eins" 1000)" = 200 ] && ok "Poster hochgeladen" || { cat "$T/out"; bad "put"; }
[ "$(put poster-0002 "Rot Zwei" 2000 "$T/a.png" "$T/a.png")" = 200 ] && ok "Poster mit Skizze" || bad "put sketch"
code "$API?a=list&name=$NAME" >/dev/null; [ "$(json "d['count']")" = 2 ] && [ "$(json "d['posters'][0]['id']")" = poster-0002 ] && [ "$(json "d['posters'][0]['hasSketch']")" = True ] && ok "Liste neueste zuerst, Skizze erkannt" || bad "list"
code "$API?a=get&name=$NAME&id=poster-0001&file=png" >/dev/null && cmp -s "$T/out" "$T/a.png" && ok "PNG identisch zurück" || bad "get png"
Image_px() { python3 -c "from PIL import Image; im=Image.open('$T/out').convert('RGBA'); print(im.getpixel((int(sys.argv[1]),int(sys.argv[2]))))" "$@" 2>/dev/null; }
python3 -c "from PIL import Image; im=Image.new('RGBA',(8,8),(0,0,0,0)); im.putpixel((1,1),(200,30,30,255)); im.save('$T/t.png')"
code -X POST -F "name=$NAME" -F "id=poster-trans" -F 'meta={"id":"poster-trans","name":"Transparent","updatedAt":500}' -F "png=@$T/t.png" -F "thumb=@$T/thumb.png" "$API?a=put" >/dev/null
code "$API?a=get&name=$NAME&id=poster-trans&file=final" >/dev/null
python3 - "$T" <<'PY' && ok "final.png: Papierfarbe an transparenten Stellen, Farbe bleibt" || bad "final"
import sys
from PIL import Image
im = Image.open(sys.argv[1] + '/out').convert('RGB')
assert im.getpixel((5, 5)) == (0xf4, 0xf1, 0xea), im.getpixel((5, 5)); assert im.getpixel((1, 1)) == (200, 30, 30), im.getpixel((1, 1))
PY
curl -s -D - -o /dev/null "$API?a=get&name=$NAME&id=poster-trans&file=final&download=1" | grep -qi 'attachment; filename="Transparent.png"' && ok "Download mit Dateiname" || bad "disposition"
[ "$(code -X POST -d "name=$NAME&id=poster-trans" "$API?a=delete")" = 200 ] || bad "cleanup"
[ "$(code "$API?a=get&name=$NAME&id=poster-0001&file=sketch")" = 404 ] && ok "keine Skizze: 404" || bad "sketch 404"
[ "$(put poster-0003 "Kein PNG" 3000 "$T/no.png")" = 415 ] && ok "Nicht-PNG abgelehnt" || bad "415"
[ "$(put poster-0004 "Zu groß" 4000 "$T/big.png")" = 413 ] && ok "über 12 MB abgelehnt" || { echo "Code $(put poster-0004 x 1 "$T/big.png")"; bad "413"; }
[ "$(put "../evil" "x" 5000)" = 400 ] && ok "ungültige Poster-Id abgelehnt" || bad "bad id"
for i in $(seq 3 52); do put "poster-$(printf %04d $i)" "P$i" $((i * 1000)) >/dev/null; done
code "$API?a=list&name=$NAME" >/dev/null; [ "$(json "d['count']")" = 50 ] && ok "höchstens 50 Poster" || bad "limit 50 ($(json "d['count']"))"
[ "$(json "[p['id'] for p in d['posters']].count('poster-0001')")" = 0 ] && ok "ältestes automatisch gelöscht" || bad "oldest"
[ "$(code -X POST -d "name=$NAME&id=poster-0052" "$API?a=delete")" = 200 ] && ok "einzeln gelöscht" || bad "delete"
[ "$(code "$API?a=get&name=$NAME&id=poster-0052&file=png")" = 404 ] && ok "danach 404" || bad "after delete"
curl -s -o "$T/z.zip" -w '%{http_code}' "$API?a=zip&name=$NAME" | grep -q 200 && python3 -c "import zipfile,sys; z=zipfile.ZipFile('$T/z.zip'); n=z.namelist(); assert len(n)==49 and len(set(n))==49, len(n)" && ok "ZIP mit 49 PNG" || bad "zip"
echo "alle Tests bestanden"
