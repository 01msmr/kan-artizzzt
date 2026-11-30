import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { aimController, frames, startEnv, stopEnv } from './helpers';
import { ctl, setup } from './shelfHelpers';

let env: Env0;
type Env0 = Awaited<ReturnType<typeof startEnv>>;
beforeAll(async () => { env = await startEnv(); });
afterAll(async () => { await stopEnv(env); });

const sp = <T>(page: Page, expr: string) => page.evaluate(`(() => { const s = window.__kan.spike; return ${expr}; })()`) as Promise<T>;
const at = async (page: Page, hand: 'left' | 'right', target: [number, number, number]) => { await aimController(page, hand, [hand === 'left' ? -0.3 : 0.3, 1.4, 0], target); await frames(page, 3); };
const squeeze = async (page: Page, hand: 'left' | 'right', v: number) => { await ctl(page, hand, 'updateButtonValue', 'squeeze', v); await frames(page, 3); };
// Poster 1,0 × 0,8 m, Mitte (0, 1,4, −4,5): Ecken oben links (−0,5; 1,8), unten rechts (0,5; 1,0)

describe('Ecken: jede Hand, aber nur eine gleichzeitig', () => {
  it('unbemalt: auch die linke Hand zieht die Größe; die andere Hand wird währenddessen ignoriert', async () => {
    const { page, errors } = await setup(env, 'm4');
    await frames(page, 3);
    const w0 = await sp<number>(page, 's.poster.rect.width');
    await at(page, 'left', [0.5, 1.0, -4.5]);                       // linke Hand zielt auf die Ecke unten rechts
    await squeeze(page, 'left', 1);
    expect(await sp<string>(page, 's.drag ? s.drag.side : "none"')).toBe('left');
    // die rechte Hand greift gleichzeitig eine andere Ecke: wird ignoriert
    await at(page, 'right', [-0.5, 1.8, -4.5]);
    await squeeze(page, 'right', 1);
    expect(await sp<string>(page, 's.drag ? s.drag.side : "none"')).toBe('left');
    await squeeze(page, 'right', 0);
    await at(page, 'left', [0.9, 0.8, -4.5]); await frames(page, 2);   // Ecke ziehen
    await squeeze(page, 'left', 0);
    expect(await sp<boolean>(page, '!s.drag')).toBe(true);
    expect(Math.abs((await sp<number>(page, 's.poster.rect.width')) - w0)).toBeGreaterThan(0.1);   // Größe hat sich geändert
    expect(await sp<boolean>(page, '!s.torn')).toBe(true);           // unbemalt: nicht abgezogen
    expect(errors).toEqual([]);
  });

  it('bemalt: Ecke zieht ab (jede Hand, nur eine), Grip auf der Mitte des Papiers tut nichts', async () => {
    const { page } = await setup(env, 'm4');
    await frames(page, 3);
    await page.evaluate(() => (window as any).__kan.spike.poster.lock());
    // Mitte: nichts
    await aimController(page, 'right', [0.0, 1.4, -4.45], [0, 1.4, -5]); await frames(page, 3);
    await squeeze(page, 'right', 1);
    expect(await sp<boolean>(page, '!s.torn')).toBe(true);
    await squeeze(page, 'right', 0);
    // linke Hand an der Ecke oben links: zieht ab
    await aimController(page, 'left', [-0.5, 1.8, -4.45], [-0.5, 1.8, -5]); await frames(page, 3);
    await squeeze(page, 'left', 1);
    expect(await sp<string>(page, 's.torn ? s.torn.side : "none"')).toBe('left');
    // die rechte Hand an einer anderen Ecke: ignoriert (nur eine Hand gleichzeitig)
    await aimController(page, 'right', [0.5, 1.0, -4.45], [0.5, 1.0, -5]); await frames(page, 3);
    await squeeze(page, 'right', 1);
    expect(await sp<string>(page, 's.torn ? s.torn.side : "none"')).toBe('left');
    await squeeze(page, 'right', 0);
    await squeeze(page, 'left', 0);                                   // loslassen in der Luft: zurück an die Wand
    expect(await sp<boolean>(page, '!s.torn && !!s.poster')).toBe(true);
  });
});
