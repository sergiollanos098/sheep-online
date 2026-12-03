'use client';
// "Radio de la casa": música original generada en el navegador con Web Audio (sin grabaciones ni derechos de autor).
// Cada emisora define tempo, escala, progresión de acordes e instrumentos; la melodía se compone con una
// semilla por compás, así que suena variada pero se repite cada 8 compases como una canción.
import type { StationId } from '@/lib/social';

interface Station {
  bpm: number;
  root: number; // nota MIDI de la tónica
  scale: number[]; // intervalos
  progression: number[]; // grados de la escala (0 = I) por compás
  lead: OscillatorType;
  leadOctave: number;
  density: number; // probabilidad de nota de melodía por semicorchea
  kick: number[]; // pasos (0-15) con bombo
  snare: number[];
  hat: number[];
  bass: 'root' | 'eighths' | 'drone';
  pad: boolean;
  arp: boolean;
  swing: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MIXO = [0, 2, 4, 5, 7, 9, 10];

const STATIONS: Record<StationId, Station> = {
  granja: {
    bpm: 108, root: 60, scale: MAJOR, progression: [0, 4, 5, 3, 0, 3, 4, 4],
    lead: 'triangle', leadOctave: 1, density: 0.45,
    kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14],
    bass: 'root', pad: false, arp: false, swing: 0.12,
  },
  fiesta: {
    bpm: 124, root: 55, scale: MIXO, progression: [0, 6, 3, 0, 0, 6, 3, 4],
    lead: 'square', leadOctave: 1, density: 0.55,
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14],
    bass: 'eighths', pad: true, arp: false, swing: 0,
  },
  tension: {
    bpm: 84, root: 57, scale: MINOR, progression: [0, 5, 3, 4, 0, 5, 1, 4],
    lead: 'sawtooth', leadOctave: 0, density: 0.18,
    kick: [0, 3], snare: [], hat: [8],
    bass: 'drone', pad: true, arp: false, swing: 0,
  },
  nana: {
    bpm: 70, root: 65, scale: MAJOR, progression: [0, 5, 3, 4, 0, 5, 3, 4],
    lead: 'sine', leadOctave: 1, density: 0.22,
    kick: [], snare: [], hat: [],
    bass: 'root', pad: true, arp: true, swing: 0,
  },
};

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class RadioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private station: Station | null = null;
  private stationId: StationId | null = null;
  private step = 0;
  private nextTime = 0;
  private volume = 0.5;
  private noise: AudioBuffer | null = null;
  /** Nivel reciente (0-1) para el visualizador. */
  level = 0;

  private ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume * 0.35;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 0.5;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // El navegador exige un gesto del usuario para sonar: se reanuda con el primer clic o tecla.
    const resume = () => this.ctx?.state === 'suspended' && this.ctx.resume();
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
    return this.ctx;
  }

  get playing(): StationId | null {
    return this.stationId;
  }

  get blocked(): boolean {
    return !!this.ctx && this.ctx.state === 'suspended' && !!this.stationId;
  }

  play(id: StationId) {
    if (this.stationId === id) return;
    const ctx = this.ensure();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    this.station = STATIONS[id];
    this.stationId = id;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    if (!this.timer) this.timer = setInterval(() => this.schedule(), 25);
  }

  stop() {
    this.stationId = null;
    this.station = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.level = 0;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v * 0.35, this.ctx.currentTime, 0.05);
  }

  private schedule() {
    const ctx = this.ctx;
    const st = this.station;
    if (!ctx || !st) return;
    const sixteenth = 60 / st.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.12) {
      const s = this.step % 16;
      const swing = s % 2 === 1 ? st.swing * sixteenth : 0;
      this.playStep(st, this.step, this.nextTime + swing);
      this.nextTime += sixteenth;
      this.step++;
    }
    this.level *= 0.85;
  }

  private chordNotes(st: Station, bar: number): number[] {
    const deg = st.progression[bar % st.progression.length];
    return [0, 2, 4].map((k) => {
      const i = deg + k;
      return st.root + st.scale[i % 7] + 12 * Math.floor(i / 7);
    });
  }

  private playStep(st: Station, step: number, t: number) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chord = this.chordNotes(st, bar);
    const len = 60 / st.bpm / 4;

    if (st.kick.includes(s)) this.kick(t);
    if (st.snare.includes(s)) this.hit(t, 0.18, 1800, 0.12);
    if (st.hat.includes(s)) this.hit(t, 0.05, 8000, 0.04);

    // bajo
    if (st.bass === 'root' && (s === 0 || s === 8)) this.tone(midiHz(chord[0] - 24), t, len * 6, 'sine', 0.32);
    if (st.bass === 'eighths' && s % 2 === 0) this.tone(midiHz(chord[0] - (s % 4 === 0 ? 24 : 12)), t, len * 1.6, 'triangle', 0.22);
    if (st.bass === 'drone' && s === 0) this.tone(midiHz(chord[0] - 24), t, len * 16, 'sawtooth', 0.1, 400);

    // acordes de fondo
    if (st.pad && s === 0) chord.forEach((n) => this.tone(midiHz(n), t, len * 15, 'triangle', 0.05, 1500, 0.3));
    // arpegio de caja de música
    if (st.arp && s % 2 === 0) this.tone(midiHz(chord[(s / 2) % 3] + 12), t, len * 3, 'sine', 0.08);

    // melodía: semilla por compás (se repite cada 8 compases)
    const rnd = seeded((bar % 8) * 977 + s * 31 + st.bpm);
    if (rnd() < st.density * (s % 4 === 0 ? 1.6 : s % 2 === 0 ? 1 : 0.5)) {
      const pick = rnd();
      const base = pick < 0.6 ? chord[Math.floor(rnd() * 3)] : st.root + st.scale[Math.floor(rnd() * 7)];
      const note = base + 12 * st.leadOctave;
      const dur = len * (rnd() < 0.3 ? 4 : 2);
      this.tone(midiHz(note), t, dur, st.lead, st.lead === 'square' || st.lead === 'sawtooth' ? 0.06 : 0.12, st.lead === 'sawtooth' ? 1200 : 4000);
    }
  }

  private tone(freq: number, t: number, dur: number, type: OscillatorType, gain: number, cutoff = 6000, attack = 0.01) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.value = freq;
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
    this.level = Math.min(1, this.level + gain * 2);
  }

  private kick(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.3);
    this.level = 1;
  }

  private hit(t: number, dur: number, freq: number, gain: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.02);
  }
}

let engine: RadioEngine | null = null;
export function radio(): RadioEngine {
  return (engine ??= new RadioEngine());
}
