import { execFileSync } from 'node:child_process';

export default function setup() {
  execFileSync('node', ['tests/e2e/build-harness.mjs'], { stdio: 'inherit' });
}
