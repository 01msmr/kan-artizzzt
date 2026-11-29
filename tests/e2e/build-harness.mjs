import { build } from 'esbuild';
await build({
  entryPoints: ['tests/e2e/iwer-entry.ts'], bundle: true, format: 'iife', platform: 'browser',
  outfile: 'tests/e2e/.build/iwer-harness.js', logLevel: 'warning',
});
