import { makeConfig } from '../config';
import { applyIntent, createLobby } from '../reducer';
import type { Card, Flock, GameConfig, GameState, Intent } from '../types';

let counter = 0;
const uid = (p: string) => `${p}-t${++counter}`;

export const sheep = (type: string): Card => ({ id: uid(`s-${type}`), kind: 'sheep', subtype: type });
export const act = (type: string): Card => ({ id: uid(`a-${type}`), kind: 'action', subtype: type });
export const atk = (id: string): Card => ({ id: uid(`x-${id}`), kind: 'attack', subtype: id });
export const golden = (): Card => ({ id: uid('g'), kind: 'golden', subtype: 'golden' });
export const flock = (type: string, exposed = false): Flock => ({
  type,
  cards: [sheep(type), sheep(type), sheep(type)],
  wild: false,
  exposedBy: exposed ? act('expose') : null,
});

export const NOW = 1_000_000;

/** Partida en curso con manos, mazo, descarte y Campo vacíos; jugadores p0..pN-1, turno de p0. */
export function blank(n = 3, cfg: Partial<GameConfig> = {}): GameState {
  const s = createLobby({ id: 'p0', name: 'Ana' }, makeConfig(cfg));
  const names = ['Ana', 'Beto', 'Caro', 'Dani', 'Eva', 'Fede'];
  for (let i = 1; i < n; i++) s.players.push({ id: `p${i}`, name: names[i], hand: [], flocks: [], fieldTradeUsed: false });
  s.phase = 'turn';
  s.turn = 1;
  s.seed = 42;
  s.rng = 42;
  s.log = [];
  return s;
}

export const P = (s: GameState, i: number) => s.players[i];

/** Aplica una intención y falla la prueba si da error. */
export function ok(s: GameState, playerId: string, intent: Intent, now = NOW): GameState {
  const r = applyIntent(s, playerId, intent, now);
  if (!r.ok) throw new Error(`Se esperaba éxito: ${r.error}`);
  return r.state;
}

/** Aplica una intención y devuelve el mensaje de error (falla si tuvo éxito). */
export function bad(s: GameState, playerId: string, intent: Intent, now = NOW): string {
  const r = applyIntent(s, playerId, intent, now);
  if (r.ok) throw new Error('Se esperaba un error');
  return r.error;
}

/** Todos los rivales pasan hasta que la Acción se resuelve. */
export function allPass(s: GameState, now = NOW): GameState {
  let st = s;
  for (let guard = 0; st.phase === 'response' && guard < 20; guard++) {
    const p = st.pending!;
    const last = p.niceTryBy.length ? p.niceTryBy[p.niceTryBy.length - 1] : p.by;
    const next = st.players.find((pl) => pl.id !== last && !p.passed.includes(pl.id))!;
    st = ok(st, next.id, { type: 'passResponse' }, now);
  }
  return st;
}

/** Juega una Acción y deja que todos pasen. */
export function play(s: GameState, playerId: string, intent: Intent, now = NOW): GameState {
  return allPass(ok(s, playerId, intent, now), now);
}

/** Cuenta todas las cartas en cualquier zona (para comprobar que no se crean ni se pierden). */
export function countCards(s: GameState): number {
  let n = s.deck.length + s.discard.length + s.field.length;
  for (const p of s.players) {
    n += p.hand.length;
    for (const f of p.flocks) n += f.cards.length + (f.exposedBy ? 1 : 0);
  }
  if (s.pending) n += s.pending.card.length + s.pending.niceTries.length;
  for (const t of s.queue) {
    if (t.t === 'attack') n += 1;
    if (t.t === 'toDiscard') n += t.cards.length;
  }
  return n;
}

export function allCardIds(s: GameState): string[] {
  const ids = [...s.deck, ...s.discard, ...s.field].map((c) => c.id);
  for (const p of s.players) {
    ids.push(...p.hand.map((c) => c.id));
    for (const f of p.flocks) ids.push(...f.cards.map((c) => c.id), ...(f.exposedBy ? [f.exposedBy.id] : []));
  }
  return ids;
}
