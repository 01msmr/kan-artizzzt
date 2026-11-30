import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { execSync } from 'node:child_process';

/** Letzter gemergter PR: in der CI aus LAST_PR (GitHub-API, siehe deploy.yml), lokal aus dem letzten Merge-Commit. */
function lastPr(): string {
  if (process.env.LAST_PR) return process.env.LAST_PR.trim();
  try {
    const m = execSync('git log -1 --merges --format=%B', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').filter(Boolean);
    const n = /#(\d+)/.exec(m[0] ?? '')?.[1];
    return n ? `#${n} ${m[1] ?? ''}`.trim() : '';
  } catch { return ''; }
}

// WebXR braucht einen Secure Context. Optionen für die Quest:
//  a) `adb reverse tcp:5173 tcp:5173` und http://localhost:5173 im Quest Browser (kein Zertifikat nötig)
//  b) https://<LAN-IP>:5173 (self-signed, Warnung im Browser bestätigen)
export default defineConfig({
  base: './',
  plugins: [basicSsl()],
  server: { port: 5173, host: true },
  build: { target: 'es2022' },
  define: { __LAST_PR__: JSON.stringify(lastPr()), __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
});
