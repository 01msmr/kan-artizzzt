import { describe, expect, it } from 'vitest';
import { CAN_CAPACITY_ML, CanState, CAPS, LOW_PRESSURE_FRACTION } from './cans';

function sprayUntilEmpty(can: CanState, trigger = 1, dt = 1 / 72, scale = 1) {
  let t = 0, flowSum = 0, ticks = 0;
  while (!can.empty && t < 5000) { const r = can.spray(trigger, dt, { consumptionScale: scale }); flowSum += r.flow; ticks++; t += dt; }
  return { seconds: t, avgFlow: flowSum / ticks };
}

describe('CanState Verbrauch', () => {
  it('Standard-Cap: volle Dose hält ca. 12 Minuten Dauersprühen', () => {
    const { seconds } = sprayUntilEmpty(new CanState('red', 'standard', CAN_CAPACITY_ML, 1));
    expect(seconds / 60).toBeGreaterThan(11.5);
    expect(seconds / 60).toBeLessThan(12.8);
  });
  it('Cap-Verbrauch: Fat leert schneller als Standard, Skinny langsamer', () => {
    const t = (id: string) => sprayUntilEmpty(new CanState('red', id, CAN_CAPACITY_ML, 1), 1, 1 / 30).seconds;
    expect(t('fat')).toBeLessThan(t('standard'));
    expect(t('skinny')).toBeGreaterThan(t('standard'));
  });
  it('runtimeSec stimmt mit der Simulation überein', () => {
    for (const c of CAPS) {
      const sim = sprayUntilEmpty(new CanState('red', c.id, CAN_CAPACITY_ML, 1), 1, 1 / 30).seconds;
      expect(Math.abs(sim - CanState.runtimeSec(c.id))).toBeLessThan(0.1);
    }
  });
  it('Verbrauch skaliert mit dem Trigger-Druck', () => {
    const a = new CanState('red'); const b = new CanState('red');
    a.spray(1, 1); b.spray(0.5, 1);
    expect(b.volumeMl).toBeGreaterThan(a.volumeMl);
    expect(CAN_CAPACITY_ML - b.volumeMl).toBeCloseTo((CAN_CAPACITY_ML - a.volumeMl) / 2);
  });
  it('Spaß-Modus halbiert den Verbrauch', () => {
    const real = sprayUntilEmpty(new CanState('red', 'standard', CAN_CAPACITY_ML, 1), 1, 1 / 30, 1).seconds;
    const fun = sprayUntilEmpty(new CanState('red', 'standard', CAN_CAPACITY_ML, 1), 1, 1 / 30, 0.5).seconds;
    expect(fun / real).toBeCloseTo(2, 1);
  });
  it('leere Dose liefert keine Farbe mehr, Volumen wird nie negativ', () => {
    const c = new CanState('red', 'fat', 0.5, 1);
    c.spray(1, 10);
    expect(c.volumeMl).toBe(0);
    expect(c.empty).toBe(true);
    const r = c.spray(1, 0.1);
    expect(r.flow).toBe(0);
    expect(r.consumedMl).toBe(0);
  });
  it('kein Verbrauch ohne Trigger', () => {
    const c = new CanState('red');
    c.spray(0, 5);
    expect(c.volumeMl).toBe(CAN_CAPACITY_ML);
  });
});

describe('CanState Druck und Schütteln', () => {
  it('Fluss fällt unter 10 % Füllstand ab und stottert', () => {
    const full = new CanState('red', 'standard', CAN_CAPACITY_ML, 1).spray(1, 0.01);
    const low = new CanState('red', 'standard', CAN_CAPACITY_ML * LOW_PRESSURE_FRACTION * 0.5, 1).spray(1, 0.01);
    expect(full.flow).toBeCloseTo(1);
    expect(full.stutter).toBe(false);
    expect(low.flow).toBeLessThan(0.7);
    expect(low.stutter).toBe(true);
  });
  it('ungeschüttelt: schwächerer Fluss und Spucken; Schütteln behebt das', () => {
    const c = new CanState('red', 'standard', CAN_CAPACITY_ML, 0);
    const before = c.spray(1, 0.01);
    expect(before.flow).toBeCloseTo(0.55);
    expect(before.stutter).toBe(true);
    for (let i = 0; i < 200; i++) c.shake(25, 1 / 72);
    expect(c.shaken).toBeGreaterThan(0.9);
    const after = c.spray(1, 0.01);
    expect(after.flow).toBeGreaterThan(0.95);
    expect(after.stutter).toBe(false);
  });
  it('sanftes Bewegen mischt nicht', () => {
    const c = new CanState('red');
    for (let i = 0; i < 200; i++) c.shake(2, 1 / 72);
    expect(c.shaken).toBe(0);
  });
  it('Durchmischung klingt langsam ab', () => {
    const c = new CanState('red', 'standard', CAN_CAPACITY_ML, 1);
    c.rest(60);
    expect(c.shaken).toBeLessThan(1);
    expect(c.shaken).toBeGreaterThan(0.8);
  });
  it('JSON-Roundtrip erhält den Zustand', () => {
    const c = new CanState('blue', 'fan', 123, 0.4);
    expect(CanState.fromJSON(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });

  it('Farbreste an der Düse wachsen mit der gesprühten Menge (ca. 8 ml deckend), frische Dose ist sauber', () => {
    const c = new CanState('red');
    expect(c.residue).toBe(0);
    c.volumeMl = 396; expect(c.residue).toBeCloseTo(0.5, 6);
    c.volumeMl = 390; expect(c.residue).toBe(1);
    c.volumeMl = 100; expect(c.residue).toBe(1);                    // bleibt bei 1
  });

  it('opened: neue Dose ist zu, wird mit JSON erhalten', () => {
    const c = new CanState('red');
    expect(c.opened).toBe(false);
    c.opened = true;
    expect(CanState.fromJSON(JSON.parse(JSON.stringify(c))).opened).toBe(true);
  });
  it('Schüttel-Qualität steigt hyperbolisch: früh viel, später wenig; ungeschüttelt spuckt stark', () => {
    const q = CanState.quality;
    expect(q(0)).toBe(0); expect(q(1)).toBeCloseTo(1);
    expect(q(0.25)).toBeGreaterThan(0.5);                       // nach einem Viertel der Zeit schon über die Hälfte
    expect(q(0.5) - q(0.25)).toBeGreaterThan(q(1) - q(0.75));   // abnehmender Gewinn je Einheit
    const c = new CanState('red', 'standard', CAN_CAPACITY_ML, 0);
    expect(c.spray(1, 0.01).sputter).toBeCloseTo(1);
    c.shaken = 0.5;
    expect(c.spray(1, 0.01).sputter).toBeLessThan(0.1);          // gut geschüttelt: kaum noch Spucken
    c.shaken = 1;
    expect(c.spray(1, 0.01).sputter).toBeCloseTo(0);
  });
});
