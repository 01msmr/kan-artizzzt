import { describe, expect, it } from 'vitest';
import { blockedAt, maskBlocks, nextStencil, STENCILS, stencilAt, stencilExtent, type StencilMask } from './stencils';

const def = (id: string) => STENCILS.find((s) => s.id === id)!;

describe('Schablonen', () => {
  it('neun Schablonen: gerade Kante, Außen- und Innenradius in drei Größen, Dreieck klein und groß', () => {
    expect(STENCILS.map((s) => s.id)).toEqual(['edge', 'outer-s', 'outer-m', 'outer-l', 'inner-s', 'inner-m', 'inner-l', 'tri-s', 'tri-l']);
    expect(STENCILS.filter((s) => s.kind === 'outer').map((s) => s.radiusM)).toEqual([0.05, 0.15, 0.32]);      // große Schablonen: 20 % kleiner als zuvor (40 cm)
    expect(STENCILS.filter((s) => s.kind === 'inner').map((s) => s.radiusM)).toEqual([0.05, 0.15, 0.32]);
  });

  it('Auswahl dreht rotierend durch alle Schablonen und „keine", vorwärts wie rückwärts', () => {
    let i = 0; const seen: (string | null)[] = [];
    for (let k = 0; k <= STENCILS.length; k++) { seen.push(stencilAt(i)?.id ?? null); i = nextStencil(i, 1); }
    expect(seen).toEqual(['edge', 'outer-s', 'outer-m', 'outer-l', 'inner-s', 'inner-m', 'inner-l', 'tri-s', 'tri-l', null]);
    expect(i).toBe(0);                                              // Kreis geschlossen
    expect(stencilAt(nextStencil(0, -1))).toBeNull();               // rückwärts von der ersten: „keine"
    expect(stencilAt(nextStencil(STENCILS.length, 1))?.id).toBe('edge');
  });

  it('gerade Kante: unterhalb der Kante blockiert, oberhalb frei, außerhalb der Länge frei', () => {
    const e = def('edge');
    expect(blockedAt(e, 0, -0.01)).toBe(true);
    expect(blockedAt(e, 0, 0.01)).toBe(false);
    expect(blockedAt(e, 0.31, -0.1)).toBe(false);                   // jenseits der 60 cm
    expect(blockedAt(e, 0, -0.3)).toBe(false);                      // jenseits der Tiefe 25 cm
  });

  it('Außenradius: Scheibe, innen blockiert, außen frei', () => {
    const o = def('outer-m');
    expect(blockedAt(o, 0, 0)).toBe(true);
    expect(blockedAt(o, 0.14, 0)).toBe(true);
    expect(blockedAt(o, 0.16, 0)).toBe(false);
  });

  it('Innenradius: Platte mit Loch, im Loch frei, in der Platte blockiert, außerhalb der Platte frei', () => {
    const i = def('inner-m');
    expect(blockedAt(i, 0, 0)).toBe(false);
    expect(blockedAt(i, 0.14, 0)).toBe(false);
    expect(blockedAt(i, 0.16, 0)).toBe(true);
    expect(blockedAt(i, 0.30, 0)).toBe(false);                      // 15 cm + 12 cm Rand = 27 cm: außerhalb
  });

  it('Ausdehnung der Platte für die Darstellung', () => {
    expect(stencilExtent(def('edge'))).toEqual({ x0: -0.3, x1: 0.3, y0: -0.25, y1: 0 });
    expect(stencilExtent(def('outer-s'))).toEqual({ x0: -0.05, x1: 0.05, y0: -0.05, y1: 0.05 });
    const p = 0.32 + 0.12;
    expect(stencilExtent(def('inner-l')).x1).toBeCloseTo(p, 9);
  });

  it('Dreieck: Loch in der Platte, Spitze oben, Schwerpunkt in der Mitte', () => {
    const t = def('tri-l');                                       // Seite 24 cm: Umkreisradius R = 13,86 cm
    expect(blockedAt(t, 0, 0)).toBe(false);                       // Mitte offen
    expect(blockedAt(t, 0, 0.13)).toBe(false);                    // nahe der Spitze noch im Loch
    expect(blockedAt(t, 0, 0.145)).toBe(true);                    // über der Spitze: Platte
    expect(blockedAt(t, 0.11, -0.06)).toBe(false);                // nahe der unteren rechten Ecke noch im Loch
    expect(blockedAt(t, 0.11, 0.05)).toBe(true);                  // rechts neben der schrägen Kante: Platte
    expect(blockedAt(t, 0, -0.08)).toBe(true);                    // unter der Grundseite (−R/2 = −6,9 cm): Platte
    expect(stencilExtent(t).x1).toBeCloseTo(0.24 / Math.sqrt(3) + 0.12, 9);
  });

  it('Maske in Canvas-Pixeln: Lage und Drehung', () => {
    const m: StencilMask = { def: def('edge'), cx: 500, cy: 500, angle: 0, zs: 3, pxPerM: 1000 };
    expect(maskBlocks(m, 500, 480)).toBe(true);                     // 2 cm unter der Kante
    expect(maskBlocks(m, 500, 520)).toBe(false);
    // um 90° gedreht: die Platte liegt links der Kante (lokales −y zeigt nach +x ... lokales unten = Canvas rechts)
    const r = { ...m, angle: Math.PI / 2 };
    expect(maskBlocks(r, 520, 500)).toBe(true);
    expect(maskBlocks(r, 480, 500)).toBe(false);
  });
});
