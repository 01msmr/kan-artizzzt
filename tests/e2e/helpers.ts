import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import path from 'node:path';

export const HARNESS = path.resolve('tests/e2e/.build/iwer-harness.js');

export interface Env { browser: Browser; server: ViteDevServer; url: string; }

export async function startEnv(): Promise<Env> {
  const server = await createServer({ configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
  await server.listen();
  const addr = server.httpServer!.address() as { port: number };
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  return { browser, server, url: `http://127.0.0.1:${addr.port}` };
}

export async function stopEnv(env: Env): Promise<void> {
  await env.browser.close();
  await env.server.close();
}

export interface Opened { page: Page; errors: string[]; }

/** Öffnet einen Spike mit simulierter Quest 3 und startet die AR-Session. */
export async function openSpike(env: Env, spike: string, opts: { environment?: string; mode?: 'AR' | 'VR' } = {}): Promise<Opened> {
  const mode = opts.mode ?? 'AR';
  const page = await env.browser.newPage({ viewport: { width: 900, height: 600 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !/GPU stall|ReadPixels/.test(t)) errors.push('console.error: ' + t.slice(0, 300));
  });
  await page.addInitScript({ path: HARNESS });
  await page.goto(`${env.url}/#${spike}`);
  await page.waitForFunction(() => !!(window as any).__kan, null, { timeout: 30000 });
  if (opts.environment) {
    await page.evaluate((id) => (window as any).__iwer.device.sem.loadDefaultEnvironment(id), opts.environment);
  }
  await page.waitForFunction((m) => {
    const b = [...document.querySelectorAll('#btns button')].find((x) => x.textContent?.includes(m)) as HTMLButtonElement | undefined;
    return !!b && !b.disabled;
  }, mode, { timeout: 30000 });
  await page.click(`#btns button:has-text("${mode}")`);
  await page.waitForFunction(() => !!(window as any).__kan.app.session, null, { timeout: 30000 });
  // VR ohne erkannte Wand: sofort der virtuelle Raum (auf dem Gerät wartet der Spike einige Sekunden auf die Raumerkennung)
  await page.evaluate(() => { const s = (window as any).__kan.spike; if (s && 'noWallTimeoutS' in s) s.noWallTimeoutS = 0; });
  // Tests zielen mit der Controller-Position: die Düse sitzt dort (Offset 0). Der echte Versatz (Trigger-Position) wird eigens getestet.
  await page.evaluate(() => { const s = (window as any).__kan.spike; if (s && s.canNozzleOffset) s.canNozzleOffset = [0, 0, 0]; if (s && 'canPressTiltDeg' in s) s.canPressTiltDeg = 90; });
  return { page, errors };
}

/** Wartet auf N XR-Frames. */
export const frames = (page: Page, n: number) =>
  page.evaluate((count) => new Promise<void>((res) => {
    const s = (window as any).__kan.app.session as XRSession;
    let i = 0;
    const f = () => { if (++i >= count) res(); else s.requestAnimationFrame(f); };
    s.requestAnimationFrame(f);
  }), n);

export const logText = (page: Page) => page.evaluate(() => document.getElementById('hudlog')?.textContent ?? '');

/** Setzt einen Controller (Position + Blick auf ein Ziel). */
export function aimController(page: Page, hand: 'left' | 'right', from: [number, number, number], to: [number, number, number]) {
  return page.evaluate(([h, a, b]) => {
    const c = (window as any).__iwer.device.controllers[h as string];
    const f = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...f); const d = f.map((x) => x / l);
    // Quaternion, die (0,0,-1) auf d dreht
    const v = [0, 0, -1];
    const dot = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
    let q: number[];
    if (dot < -0.9999) q = [0, 1, 0, 0];
    else {
      const cx = [v[1] * d[2] - v[2] * d[1], v[2] * d[0] - v[0] * d[2], v[0] * d[1] - v[1] * d[0]];
      const w = 1 + dot; const n = Math.hypot(cx[0], cx[1], cx[2], w);
      q = [cx[0] / n, cx[1] / n, cx[2] / n, w / n];
    }
    c.position.set(a[0], a[1], a[2]);
    c.quaternion.set(q[0], q[1], q[2], q[3]);
  }, [hand, from, to] as const);
}

export const trigger = (page: Page, hand: 'left' | 'right', v: number) =>
  page.evaluate(([h, val]) => (window as any).__iwer.device.controllers[h as string].updateButtonValue('trigger', val), [hand, v] as const);

/** Öffnet einen Spike im Desktop-Modus (ohne XR-Emulation), z. B. für Pixeltests des Painters. */
export async function openDesktop(env: Env, spike: string): Promise<Opened> {
  const page = await env.browser.newPage({ viewport: { width: 900, height: 600 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !/GPU stall|ReadPixels/.test(t)) errors.push('console.error: ' + t.slice(0, 300));
  });
  await page.goto(`${env.url}/#${spike}`);
  await page.waitForFunction(() => !!(window as any).__kan, null, { timeout: 30000 });
  return { page, errors };
}

export const squeeze = (page: Page, hand: 'left' | 'right', v: number) =>
  page.evaluate(([h, val]) => (window as any).__iwer.device.controllers[h as string].updateButtonValue('squeeze', val), [hand, v] as const);
