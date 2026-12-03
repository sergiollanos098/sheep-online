// Creación y barajado del mazo con un RNG con semilla (determinista y puro).
import { ACTION_TYPES } from './config';
import type { Card, GameConfig, GameState } from './types';

/** Un paso de mulberry32: devuelve [valor en [0,1), nuevo estado]. */
export function rngNext(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, next];
}

/** Entero aleatorio en [0, n) usando y avanzando el RNG del estado. */
export function randInt(state: GameState, n: number): number {
  const [v, next] = rngNext(state.rng);
  state.rng = next;
  return Math.floor(v * n);
}

/** Baraja en el sitio (Fisher-Yates) usando el RNG del estado. */
export function shuffleInPlace<T>(state: GameState, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(state, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Todas las cartas del juego, separadas en mazo base y Ataques. */
export function buildCards(config: GameConfig): { base: Card[]; attacks: Card[] } {
  const base: Card[] = [];
  for (const s of config.sheepTypes) {
    for (let i = 1; i <= config.sheepCopies; i++) base.push({ id: `s-${s.id}-${i}`, kind: 'sheep', subtype: s.id });
  }
  for (const a of ACTION_TYPES) {
    const copies = config.actions[a] ?? 0;
    for (let i = 1; i <= copies; i++) base.push({ id: `a-${a}-${i}`, kind: 'action', subtype: a });
  }
  if (config.useGolden) {
    for (let i = 1; i <= config.goldenCount; i++) base.push({ id: `g-${i}`, kind: 'golden', subtype: 'golden' });
  }
  const attacks: Card[] = config.attacks.map((a) => ({ id: `x-${a.id}`, kind: 'attack', subtype: a.id }));
  return { base, attacks };
}

export function totalCardCount(config: GameConfig): number {
  const { base, attacks } = buildCards(config);
  return base.length + attacks.length;
}
