'use client';
// Sonidos opcionales sintetizados con WebAudio (sin archivos externos).
let ctx: AudioContext | null = null;

export function soundEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem('rd:sound') !== 'off';
}

export function setSoundEnabled(on: boolean) {
  localStorage.setItem('rd:sound', on ? 'on' : 'off');
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.08) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, ctx.currentTime + start);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + dur);
}

export function playSound(kind: 'attack' | 'turn' | 'action' | 'win') {
  if (!soundEnabled()) return;
  try {
    ctx ??= new AudioContext();
    if (kind === 'attack') {
      tone(220, 0, 0.35, 'sawtooth', 0.06);
      tone(165, 0.25, 0.5, 'sawtooth', 0.06);
    } else if (kind === 'turn') {
      tone(660, 0, 0.12);
      tone(880, 0.12, 0.18);
    } else if (kind === 'action') {
      tone(520, 0, 0.1, 'triangle');
    } else {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.15, 0.3, 'triangle'));
    }
  } catch {
    /* sin audio disponible */
  }
}
