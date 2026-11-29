# Deployment: https://artizzzt.msmr.co (netcup, Plesk)

Der Webhook zieht `main`. Danach baut der Server die App selbst und kopiert `dist/` in den Webroot.

```
Push auf main ──► Webhook: git pull ──► bash scripts/deploy.sh ──► npm ci, npm run build ──► dist/ → httpdocs/
```

`scripts/deploy.sh` baut zuerst und kopiert erst bei Erfolg. Schlägt der Build fehl, bleibt die alte Seite unverändert.
`.well-known` (Let's Encrypt) und `cgi-bin` im Webroot bleiben erhalten, alles andere wird ersetzt.
`public/.htaccess` (landet in `dist/`) leitet auf HTTPS um und setzt Cache-Header.

## Einrichtung in Plesk

1. **Node-Version:** Unter *Node.js* für `artizzzt.msmr.co` eine **LTS-Version (22 oder neuer)** wählen, nicht die angezeigte `27.0.0-alpha`
   (Alpha-Builds sind für `npm ci`/Vite ein unnötiges Risiko). Die Node.js-*Anwendung* muss **nicht** aktiviert werden. Wir brauchen nur das `node`-Binary für den Build, die Seite ist statisch.
   Pfad des Binarys per SSH prüfen, z. B. `ls /opt/plesk/node/`; daraus ergibt sich `NODE_BIN_DIR=/opt/plesk/node/22/bin`.
2. **Repo-Ordner:** das Repo **neben** `httpdocs` klonen (nicht hinein), z. B. `<Domain-Home>/kan-artizzzt`. Dann stimmt der Standard-Ziel `../httpdocs`.
   Ist es anders, das Ziel als Argument oder per `DEPLOY_TARGET` setzen.
3. **Webhook-Aktion** nach dem Pull von `main`:
   ```bash
   cd <Domain-Home>/kan-artizzzt && git pull origin main && NODE_BIN_DIR=/opt/plesk/node/22/bin bash scripts/deploy.sh
   ```
   (Plesk-Git-Erweiterung: dasselbe unter *Zusätzliche Deploy-Aktionen*.)
4. **HTTPS:** in Plesk unter *SSL/TLS-Zertifikate* Let's Encrypt für die Subdomain aktivieren. WebXR läuft nur mit HTTPS.
5. Prüfen: `https://artizzzt.msmr.co/#s2` auf der Quest öffnen.

## Hinweise
- Der erste Lauf installiert alle Dev-Abhängigkeiten (`npm ci`, einige hundert MB, dauert ein bis zwei Minuten).
  Hat der Webhook ein kurzes Zeitlimit, die Deploy-Aktion im Hintergrund starten (`nohup … &`) und die Ausgabe in eine Logdatei leiten.
- Der Build braucht Node >= 18 (das Skript prüft das).
- Das Skript verweigert unsichere Ziele (`/`, Home, das Repo selbst oder ein Ordner, der das Repo enthält).
- CI (`ci.yml`) prüft Typecheck, Unit-Tests, Build und E2E auf GitHub, der Server testet nicht.
- Lokal: `npm run dev` (siehe `docs/SPIKES.md`).
