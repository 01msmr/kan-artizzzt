import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// WebXR braucht einen Secure Context. Optionen für die Quest:
//  a) `adb reverse tcp:5173 tcp:5173` und http://localhost:5173 im Quest Browser (kein Zertifikat nötig)
//  b) https://<LAN-IP>:5173 (self-signed, Warnung im Browser bestätigen)
export default defineConfig({
  base: './',
  plugins: [basicSsl()],
  server: { port: 5173, host: true },
  build: { target: 'es2022' },
});
