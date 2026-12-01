import type { Vec3 } from '../core/vec';

/**
 * Ton, komplett synthetisiert (keine Audiodateien) über Web Audio. Die Klangerzeugung arbeitet auf einer beliebigen `BaseAudioContext`,
 * kann also mit einem `OfflineAudioContext` gerendert und gemessen werden (Pegel, Spektrum, Zeitverlauf). `WebAudioSfx` spielt räumlich
 * (HRTF) an der Position der Quelle. Die Spikes sprechen nur die Schnittstelle `Sfx` an und melden Ereignisse.
 */
export type OneShot = 'pin' | 'slap' | 'reject' | 'chime' | 'tick' | 'capClick' | 'grab' | 'shelfReturn' | 'bin' | 'thud' | 'crumple';

export interface OneShotOpts { delay?: number; gain?: number; rate?: number }

/** Dauerhaftes Zischen einer Hand. `null` schaltet es ab. */
export interface SprayVoice {
  /** Lautstärke 0..1 (Trigger-Druck × Fluss). */
  level: number;
  freq: number; q: number; gain: number;
  /** 0..1: Spucken (ungeschüttelt, wenig Druck): Pegel springt zufällig. */
  sputter: number;
  /** Leere Dose: nur Treibgas, leiser und luftiger. */
  air: boolean;
  pos?: Vec3;
}

/** Rasseln der Kugel in der Dose beim Schütteln. */
export interface RattleVoice { intensity: number; fill: number; pos?: Vec3 }

export interface Sfx {
  once(name: OneShot, pos?: Vec3, opts?: OneShotOpts): void;
  spray(key: string, v: SprayVoice | null): void;
  rattle(key: string, v: RattleVoice | null): void;
  /** Kopfpose (matrixWorld, spaltenweise) für die räumliche Wiedergabe. */
  setListener(m: ArrayLike<number>): void;
  /** Einmal pro Frame (Rasseln, Modulation). */
  update(dt: number): void;
  /** Nach einer Nutzergeste aufrufen (Browser starten Ton erst dann). */
  resume(): void;
  volume: number;
  muted: boolean;
}

// ---------------------------------------------------------------- Bausteine

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const stepCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** 2 s weißes Rauschen, deterministisch. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0), r = lcg(7);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

/** Zufällige 0/1-Stufen im Abstand von 40 ms (für das Spucken), deterministisch. */
function stepBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = stepCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0), r = lcg(11), hold = Math.round(ctx.sampleRate * 0.04);
    for (let i = 0; i < d.length; i += hold) { const v = r() < 0.55 ? 1 : 0; for (let j = 0; j < hold && i + j < d.length; j++) d[i + j] = v; }
    stepCache.set(ctx, b);
  }
  return b;
}

function envelope(ctx: BaseAudioContext, dest: AudioNode, t0: number, attack: number, peak: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  g.connect(dest);
  return g;
}

function tone(ctx: BaseAudioContext, dest: AudioNode, t0: number, type: OscillatorType, f0: number, f1: number, attack: number, peak: number, decay: number): void {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
  o.connect(envelope(ctx, dest, t0, attack, peak, decay));
  o.start(t0); o.stop(t0 + attack + decay + 0.02);
}

function burst(ctx: BaseAudioContext, dest: AudioNode, t0: number, type: BiquadFilterType, freq: number, q: number, attack: number, peak: number, decay: number, offset = 0): void {
  const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  s.connect(f); f.connect(envelope(ctx, dest, t0, attack, peak, decay));
  s.start(t0, offset % 1.5); s.stop(t0 + attack + decay + 0.02);
}

/** Einzelne Klänge. `rate` verschiebt die Tonhöhe (Variation), `gain` die Lautstärke. */
export function scheduleOneShot(ctx: BaseAudioContext, dest: AudioNode, name: OneShot, t0: number, o: OneShotOpts = {}): void {
  const r = o.rate ?? 1, g = o.gain ?? 1;
  switch (name) {
    case 'pin':   // kleines Tock
      tone(ctx, dest, t0, 'sine', 900 * r, 600 * r, 0.001, 0.35 * g, 0.03);
      break;
    case 'slap':  // Klebestreifen: Klatschen (Rauschen) + dumpfer Schlag
      burst(ctx, dest, t0, 'lowpass', 1400 * r, 0.8, 0.001, 0.6 * g, 0.07);
      tone(ctx, dest, t0, 'sine', 160 * r, 70 * r, 0.001, 0.7 * g, 0.09);
      break;
    case 'reject': // zwei tiefe Brummer
      tone(ctx, dest, t0, 'square', 110 * r, 105 * r, 0.004, 0.18 * g, 0.09);
      tone(ctx, dest, t0 + 0.13, 'square', 100 * r, 95 * r, 0.004, 0.18 * g, 0.1);
      break;
    case 'chime': // gespeichert: zwei Töne aufwärts
      tone(ctx, dest, t0, 'sine', 880 * r, 880 * r, 0.004, 0.3 * g, 0.28);
      tone(ctx, dest, t0 + 0.09, 'sine', 1318 * r, 1318 * r, 0.004, 0.3 * g, 0.4);
      break;
    case 'tick':  // Schnellwechsel
      tone(ctx, dest, t0, 'triangle', 1600 * r, 1500 * r, 0.001, 0.3 * g, 0.018);
      break;
    case 'capClick': // Kopf rastet auf: zwei kurze Klicks + Knacken
      tone(ctx, dest, t0, 'triangle', 2300 * r, 2000 * r, 0.0008, 0.5 * g, 0.012);
      tone(ctx, dest, t0 + 0.018, 'triangle', 1150 * r, 1000 * r, 0.0008, 0.45 * g, 0.02);
      burst(ctx, dest, t0, 'highpass', 3500, 0.7, 0.0005, 0.25 * g, 0.01);
      break;
    case 'grab':  // Dose aus dem Regal: dumpfes Klonk
      tone(ctx, dest, t0, 'sine', 200 * r, 120 * r, 0.002, 0.5 * g, 0.07);
      burst(ctx, dest, t0, 'lowpass', 900, 0.7, 0.001, 0.25 * g, 0.04);
      break;
    case 'shelfReturn': // Dose aufs Brett: Holz + Blech
      tone(ctx, dest, t0, 'sine', 260 * r, 160 * r, 0.001, 0.5 * g, 0.06);
      burst(ctx, dest, t0, 'bandpass', 2200, 1.5, 0.0008, 0.3 * g, 0.03);
      break;
    case 'bin':   // Blecheimer: klirrende Teiltöne
      for (const [f, a, d] of [[640, 0.35, 0.22], [1480, 0.25, 0.18], [2210, 0.18, 0.12]] as [number, number, number][]) tone(ctx, dest, t0, 'sine', f * r, f * r * 0.99, 0.001, a * g, d);
      burst(ctx, dest, t0, 'highpass', 2500, 0.7, 0.0005, 0.25 * g, 0.05);
      break;
    case 'crumple': // Papier zerknüllen: dichte, knisternde Rauschimpulse mit abfallender Dichte
      for (let i = 0; i < 14; i++) burst(ctx, dest, t0 + i * 0.03 + (i % 3) * 0.008, 'highpass', 2200 + (i * 613) % 2600, 0.8, 0.0006, (0.4 - i * 0.02) * g, 0.012 + (i % 4) * 0.004);
      break;
    case 'thud':  // Aufprall am Boden
      tone(ctx, dest, t0, 'sine', 100 * r, 55 * r, 0.001, 0.8 * g, 0.14);
      burst(ctx, dest, t0, 'lowpass', 600, 0.7, 0.001, 0.35 * g, 0.06);
      break;
  }
}

/** Dauerhaftes Zischen: Rauschen durch Bandpass, Pegel und Tonhöhe folgen den Parametern. */
export function createSprayVoice(ctx: BaseAudioContext, dest: AudioNode) {
  const noise = ctx.createBufferSource(); noise.buffer = noiseBuffer(ctx); noise.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3600; bp.Q.value = 0.9;
  const mod = ctx.createGain(); mod.gain.value = 1;                       // Spucken: Grundwert + Stufenrauschen
  const steps = ctx.createBufferSource(); steps.buffer = stepBuffer(ctx); steps.loop = true;
  const depth = ctx.createGain(); depth.gain.value = 0;
  steps.connect(depth); depth.connect(mod.gain);
  const amp = ctx.createGain(); amp.gain.value = 0;
  noise.connect(bp); bp.connect(mod); mod.connect(amp); amp.connect(dest);
  noise.start(); steps.start();
  return {
    /** Parameter ab Zeit `t` übernehmen (weich), `null` = ausblenden. */
    set(v: SprayVoice | null, t: number): void {
      if (!v || v.level <= 0) { amp.gain.setTargetAtTime(0, t, 0.02); return; }
      const air = v.air;
      amp.gain.setTargetAtTime(Math.min(1, v.level) * v.gain * (air ? 0.35 : 1) * 1.35, t, 0.02);   // Level 1 ≈ RMS 0,25: der Master-Kompressor bleibt Sicherheitsnetz
      bp.frequency.setTargetAtTime(air ? v.freq * 1.3 : v.freq, t, 0.03);
      bp.Q.setTargetAtTime(air ? 0.5 : v.q, t, 0.03);
      const s = Math.min(1, Math.max(0, v.sputter)) * 0.9;
      depth.gain.setTargetAtTime(s, t, 0.02);
      mod.gain.setTargetAtTime(1 - s, t, 0.02);
    },
    stop(): void { try { noise.stop(); steps.stop(); } catch { /* schon gestoppt */ } },
  };
}

/** Einzelner Rassel-Impuls (Kugel schlägt an die Wand). Leere Dose: heller und klingender, volle: gedämpft. */
export function scheduleRattleBurst(ctx: BaseAudioContext, dest: AudioNode, t0: number, fill: number, amp: number, offset: number): void {
  const empty = 1 - Math.min(1, Math.max(0, fill));
  burst(ctx, dest, t0, 'bandpass', 1500 + empty * 2800, 1.2 + empty * 7, 0.001, amp, 0.012 + empty * 0.02, offset);
}

/** Zeitpunkte der Rassel-Impulse in `dur` Sekunden: ca. 40 pro Sekunde bei voller Intensität. */
export function rattleTimes(intensity: number, dur: number, rng: () => number): number[] {
  const out: number[] = [];
  const rate = Math.max(0, Math.min(1, intensity)) * 40;
  let t = 0;
  while (rate > 0) {
    t += (0.5 + rng()) / rate;
    if (t >= dur) break;
    out.push(t);
  }
  return out;
}

export function createMaster(ctx: BaseAudioContext, volume: number, muted: boolean): { input: GainNode } {
  const gain = ctx.createGain(); gain.gain.value = muted ? 0 : volume;
  // Reiner Begrenzer für Spitzen, falls viele Quellen zusammenkommen. Mit den Standardwerten (Schwelle −24 dB, weiches Knie) würde der
  // Kompressor schon normale Pegel zusammendrücken und Lautstärkeunterschiede (Trigger-Druck, Dosenfüllung) verschwinden lassen.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -2; comp.knee.value = 0; comp.ratio.value = 20; comp.attack.value = 0.002; comp.release.value = 0.1;
  gain.connect(comp); comp.connect(ctx.destination);
  return { input: gain };
}

// ---------------------------------------------------------------- Offline-Rendern (für Tests und Vorschau)

async function offline(seconds: number, build: (ctx: OfflineAudioContext, dest: AudioNode) => void, volume = 1, muted = false, sr = 44100): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * sr), sr);
  const master = createMaster(ctx, volume, muted);
  build(ctx, master.input);
  const buf = await ctx.startRendering();
  return buf.getChannelData(0).slice();
}

export const renderOneShot = (name: OneShot, o: OneShotOpts & { volume?: number; muted?: boolean } = {}, seconds = 1) =>
  offline(seconds, (ctx, dest) => scheduleOneShot(ctx, dest, name, 0.02, o), o.volume ?? 1, o.muted ?? false);

export const renderSpray = (v: SprayVoice, seconds = 1) =>
  offline(seconds, (ctx, dest) => { const voice = createSprayVoice(ctx, dest); voice.set(v, 0); });

export const renderRattle = (v: RattleVoice, seconds = 1, seed = 5) =>
  offline(seconds, (ctx, dest) => {
    const r = lcg(seed);
    for (const t of rattleTimes(v.intensity, seconds - 0.05, r)) scheduleRattleBurst(ctx, dest, t, v.fill, 0.9 * (0.5 + 0.5 * r()) , r() * 1.5);
  });

// ---------------------------------------------------------------- Wiedergabe

const VOL_KEY = 'kan.sfx.volume';
const MUTE_KEY = 'kan.sfx.muted';
const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* ignorieren */ } },
};

export class WebAudioSfx implements Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private _volume = Math.min(1, Math.max(0, parseFloat(store.get(VOL_KEY) ?? '0.7') || 0.7));
  private _muted = store.get(MUTE_KEY) === '1';
  private sprays = new Map<string, { voice: ReturnType<typeof createSprayVoice>; panner: PannerNode }>();
  private rattles = new Map<string, RattleVoice>();
  private debt = new Map<string, number>();
  private rng = Math.random;

  get volume(): number { return this._volume; }
  set volume(v: number) { this._volume = Math.min(1, Math.max(0, v)); store.set(VOL_KEY, String(this._volume)); this.applyMaster(); }
  get muted(): boolean { return this._muted; }
  set muted(m: boolean) { this._muted = m; store.set(MUTE_KEY, m ? '1' : '0'); this.applyMaster(); }

  private applyMaster(): void { if (this.master && this.ctx) this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, this.ctx.currentTime, 0.02); }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = createMaster(this.ctx, this._muted ? 0 : this._volume, this._muted).input;
    return this.ctx;
  }

  resume(): void { const c = this.ensure(); if (c && c.state === 'suspended') void c.resume(); }

  private panner(pos: Vec3): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 0.3; p.rolloffFactor = 1.2;
    this.place(p, pos);
    return p;
  }
  private place(p: PannerNode, pos: Vec3): void {
    if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; } else p.setPosition(pos[0], pos[1], pos[2]);
  }

  once(name: OneShot, pos?: Vec3, o: OneShotOpts = {}): void {
    const ctx = this.ensure(); if (!ctx || !this.master) return;
    let dest: AudioNode = this.master;
    if (pos) { const p = this.panner(pos); p.connect(this.master); dest = p; }
    scheduleOneShot(ctx, dest, name, ctx.currentTime + (o.delay ?? 0), o);
  }

  spray(key: string, v: SprayVoice | null): void {
    if (!v && !this.sprays.has(key)) return;          // nichts zu beenden, keine Stimme anlegen
    const ctx = this.ensure(); if (!ctx || !this.master) return;
    let s = this.sprays.get(key);
    if (!s) {
      const p = this.panner([0, 1.4, 0]); p.connect(this.master);
      s = { voice: createSprayVoice(ctx, p), panner: p };
      this.sprays.set(key, s);
    }
    if (v?.pos) this.place(s.panner, v.pos);
    s.voice.set(v, ctx.currentTime);
  }

  rattle(key: string, v: RattleVoice | null): void {
    if (!v || v.intensity <= 0) { this.rattles.delete(key); return; }
    this.rattles.set(key, v);
  }

  update(dt: number): void {
    const ctx = this.ctx; if (!ctx || !this.master || this.rattles.size === 0) return;
    for (const [key, v] of this.rattles) {
      let d = (this.debt.get(key) ?? 0) + Math.min(1, v.intensity) * 40 * dt;
      while (d >= 1) {
        d -= 1;
        let dest: AudioNode = this.master;
        if (v.pos) { const p = this.panner(v.pos); p.connect(this.master); dest = p; }
        scheduleRattleBurst(ctx, dest, ctx.currentTime + this.rng() * 0.02, v.fill, 0.9 * (0.5 + 0.5 * this.rng()), this.rng() * 1.5);
      }
      this.debt.set(key, d);
    }
  }

  setListener(m: ArrayLike<number>): void {
    const ctx = this.ctx; if (!ctx) return;
    const l = ctx.listener;
    const fx = -m[8], fy = -m[9], fz = -m[10], ux = m[4], uy = m[5], uz = m[6];
    if (l.positionX) {
      l.positionX.value = m[12]; l.positionY.value = m[13]; l.positionZ.value = m[14];
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz; l.upX.value = ux; l.upY.value = uy; l.upZ.value = uz;
    } else { l.setPosition(m[12], m[13], m[14]); l.setOrientation(fx, fy, fz, ux, uy, uz); }
  }
}

/** Zeichnet alle Aufrufe auf, spielt nichts. Für Tests der Spike-Logik und für Umgebungen ohne Ton. */
export class RecordingSfx implements Sfx {
  calls: ({ type: 'once'; name: OneShot; pos?: Vec3; opts?: OneShotOpts } | { type: 'spray'; key: string; v: SprayVoice | null } | { type: 'rattle'; key: string; v: RattleVoice | null } | { type: 'listener' })[] = [];
  volume = 1;
  muted = false;
  once(name: OneShot, pos?: Vec3, opts?: OneShotOpts): void { this.calls.push({ type: 'once', name, pos, opts }); }
  spray(key: string, v: SprayVoice | null): void { this.calls.push({ type: 'spray', key, v }); }
  rattle(key: string, v: RattleVoice | null): void { this.calls.push({ type: 'rattle', key, v }); }
  setListener(): void { this.calls.push({ type: 'listener' }); }
  update(): void { /* nichts */ }
  resume(): void { /* nichts */ }
  onces(name?: OneShot) { return this.calls.filter((c) => c.type === 'once' && (!name || c.name === name)) as { type: 'once'; name: OneShot; pos?: Vec3; opts?: OneShotOpts }[]; }
  sprayCalls(key?: string) { return this.calls.filter((c) => c.type === 'spray' && (!key || c.key === key)) as { type: 'spray'; key: string; v: SprayVoice | null }[]; }
  rattleCalls(key?: string) { return this.calls.filter((c) => c.type === 'rattle' && (!key || c.key === key)) as { type: 'rattle'; key: string; v: RattleVoice | null }[]; }
  clear(): void { this.calls = []; }
}
