import { describe, expect, it } from 'vitest';
import { PosterPlacementTool } from './placement';
import type { WallHit } from './posterMath';

const hit = (x: number, y: number, z = -2, wallId = 'w1', normal: [number, number, number] = [0, 0, 1]): WallHit => ({ point: [x, y, z], normal, wallId });

describe('PosterPlacementTool: nicht platzierbare Flächen', () => {
  it('lehnt Fenster/Bilder als Startpunkt ab', () => {
    const t = new PosterPlacementTool();
    t.hover({ point: [0, 1, -2], normal: [0, 0, 1], wallId: 'win', label: 'window', placeable: false });
    expect(t.trigger()).toBe('rejected');
    expect(t.state).toBe('idle');
  });
  it('Punkt B auf einem Fenster: Vorschau ungültig (notPlaceable)', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(0, 1)); t.trigger();
    const p = t.hover({ point: [1, 0.2, -2], normal: [0, 0, 1], wallId: 'w1', label: 'window', placeable: false });
    expect(p.valid).toBe(false);
    expect(p.reason).toBe('notPlaceable');
  });
});

describe('PosterPlacementTool', () => {
  it('Ablauf: hover → Trigger (A) → hover → Trigger (B) → fertig', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(-0.5, 1.8));
    expect(t.trigger()).toBe('pinA');
    expect(t.state).toBe('placingB');
    const p = t.hover(hit(0.5, 1.0));
    expect(p.valid).toBe(true);
    expect(t.trigger()).toBe('confirmed');
    expect(t.state).toBe('done');
    expect(t.result!.width).toBeCloseTo(1.0);
    expect(t.result!.height).toBeCloseTo(0.8);
  });
  it('lehnt Trigger ohne Wandtreffer ab', () => {
    const t = new PosterPlacementTool();
    t.hover(null);
    expect(t.trigger()).toBe('rejected');
    expect(t.state).toBe('idle');
  });
  it('lehnt Boden/Decke als Startpunkt ab', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(0, 0, -1, 'floor', [0, 1, 0]));
    expect(t.trigger()).toBe('rejected');
  });
  it('lehnt zu kleine Rechtecke beim Bestätigen ab, Zustand bleibt placingB', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(0, 1)); t.trigger();
    t.hover(hit(0.05, 0.95));
    expect(t.preview.reason).toBe('tooSmall');
    expect(t.trigger()).toBe('rejected');
    expect(t.state).toBe('placingB');
  });
  it('Punkt B auf anderer Wand ist ungültig', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(0, 1)); t.trigger();
    const p = t.hover(hit(2, 1, 0, 'w2', [-1, 0, 0]));
    expect(p.valid).toBe(false);
    expect(p.reason).toBe('otherWall');
  });
  it('Punkt B deutlich vor der Wandebene (> 3 cm) ist ungültig', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(0, 1)); t.trigger();
    expect(t.hover(hit(1, 0.2, -1.9)).reason).toBe('otherWall');
  });
  it('Cancel: erst Punkt A zurücknehmen, dann ganz abbrechen', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(0, 1)); t.trigger();
    t.cancel();
    expect(t.state).toBe('idle');
    expect(t.a).toBeNull();
    t.cancel();
    expect(t.state).toBe('cancelled');
  });
  it('Seitenverhältnis-Preset wirkt sofort auf die Vorschau', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(0, 2)); t.trigger();
    t.hover(hit(1.6, 1.2));
    t.setAspect(1);
    expect(t.preview.rect!.width).toBeCloseTo(t.preview.rect!.height);
    t.setAspect(null);
    expect(t.preview.rect!.width).toBeCloseTo(1.6);
  });
  it('nach "done" ignoriert der Tool weitere Trigger', () => {
    const t = new PosterPlacementTool();
    t.hover(hit(-0.5, 1.8)); t.trigger(); t.hover(hit(0.5, 1.0)); t.trigger();
    expect(t.trigger()).toBe('none');
  });
});
