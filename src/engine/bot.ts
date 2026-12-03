// Bot aleatorio con un poco de sentido común. Usa su propio generador de números (no el RNG del estado).
import { ACTION_TYPES } from './config';
import { choiceCountFor, currentPlayer, eligibleResponders, findPlayer } from './reducer';
import type { ActionTarget, ActionType, Card, GameState, Intent, Player } from './types';

export type Rand = () => number;

function pick<T>(rand: Rand, arr: T[]): T | undefined {
  return arr.length ? arr[Math.floor(rand() * arr.length)] : undefined;
}

function shuffled<T>(rand: Rand, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Objetivos posibles para una Acción (o Doble Arrastre). */
export function targetsFor(state: GameState, me: Player, type: ActionType | 'doubleYank', rand: Rand): ActionTarget[] {
  const rivals = state.players.filter((p) => p.id !== me.id);
  const out: ActionTarget[] = [];
  switch (type) {
    case 'draw2':
    case 'restock':
      out.push({ kind: 'none' });
      break;
    case 'take2': {
      const need = Math.min(state.config.take2Count, state.field.length);
      if (need > 0) out.push({ kind: 'fieldCards', cardIds: shuffled(rand, state.field.map((c) => c.id)).slice(0, need) });
      break;
    }
    case 'dig':
      for (const c of state.discard) if (c.kind !== 'attack') out.push({ kind: 'discardCard', cardId: c.id });
      break;
    case 'steal':
      for (const p of rivals) if (p.hand.length) out.push({ kind: 'player', playerId: p.id });
      break;
    case 'request':
      for (const p of rivals) {
        if (!p.hand.length) continue;
        out.push({ kind: 'request', playerId: p.id, mode: 'choose' });
        const t = pick(rand, state.config.sheepTypes)!;
        out.push({ kind: 'request', playerId: p.id, mode: 'name', named: { kind: 'sheep', subtype: t.id } });
      }
      break;
    case 'expose':
      for (const p of rivals) for (const f of p.flocks) if (!f.exposedBy) out.push({ kind: 'flock', playerId: p.id, flockType: f.type });
      break;
    case 'raid':
    case 'doubleYank':
      for (const p of rivals) {
        if (type === 'raid' && p.flocks.length <= me.flocks.length) continue;
        for (const f of p.flocks) if (!me.flocks.some((m) => m.type === f.type)) out.push({ kind: 'flock', playerId: p.id, flockType: f.type });
      }
      break;
    case 'snatch':
      for (const p of state.players)
        for (const f of p.flocks) {
          if (p.id === me.id) {
            if (f.exposedBy) out.push({ kind: 'snatch', playerId: p.id, flockType: f.type, mode: 'expose' });
          } else out.push({ kind: 'snatch', playerId: p.id, flockType: f.type, mode: 'card' });
        }
      break;
    case 'cancel':
      break;
  }
  return out;
}

/** Decide la próxima intención del bot, o null si no le toca hacer nada. */
export function botDecide(state: GameState, botId: string, rand: Rand): Intent | null {
  const me = findPlayer(state, botId);
  if (!me || state.phase === 'finished' || state.phase === 'lobby') return null;

  if (state.phase === 'response') {
    if (!eligibleResponders(state).includes(botId)) return null;
    const cancel = me.hand.find((c) => c.kind === 'action' && c.subtype === 'cancel');
    if (cancel && rand() < 0.35) return { type: 'niceTry', cardId: cancel.id };
    return { type: 'passResponse' };
  }

  if (state.phase === 'choice') {
    const c = state.awaitingChoice!;
    if (!c.playerIds.includes(botId) || c.answers[botId]) return null;
    if (c.kind === 'restock') return { type: 'answerChoice', answer: { option: rand() < 0.5 ? 'hand' : 'field' } };
    // Suelta primero lo menos útil: cartas sueltas que no forman parejas.
    const n = choiceCountFor(state, botId);
    const ids = shuffled(rand, me.hand)
      .sort((a, b) => usefulness(me, a) - usefulness(me, b))
      .slice(0, n)
      .map((x) => x.id);
    return { type: 'answerChoice', answer: { cardIds: ids } };
  }

  if (currentPlayer(state).id !== botId) return null;
  return turnIntent(state, me, rand);
}

function usefulness(me: Player, c: Card): number {
  if (c.kind === 'golden') return 5;
  if (c.kind === 'action') return 2;
  const same = me.hand.filter((x) => x.kind === 'sheep' && x.subtype === c.subtype).length;
  const has = me.flocks.some((f) => f.type === c.subtype);
  return has ? 0 : same;
}

function turnIntent(state: GameState, me: Player, rand: Rand): Intent {
  const options: Intent[] = [];

  // 1. Quitar Delatar si se puede.
  const exposed = me.flocks.find((f) => f.exposedBy);
  if (exposed && me.hand.length >= state.config.exposeRemovalCost) {
    const pay = [...me.hand].sort((a, b) => usefulness(me, a) - usefulness(me, b)).slice(0, 2);
    return { type: 'payExpose', payCardIds: [pay[0].id, pay[1].id], flockType: exposed.type };
  }

  // 2. Rebaño comodín.
  if (!me.flocks.some((f) => f.type === 'wild')) {
    const byType = new Map<string, Card>();
    for (const c of me.hand) if (c.kind === 'sheep' && !byType.has(c.subtype)) byType.set(c.subtype, c);
    if (byType.size >= state.config.wildFlockSize && rand() < 0.6)
      return { type: 'playWildFlock', cardIds: [...byType.values()].slice(0, state.config.wildFlockSize).map((c) => c.id) };
  }

  // 3. Comprar del Campo una oveja que le sirva.
  const groups = new Map<string, Card[]>();
  for (const c of me.hand) {
    const k = `${c.kind}:${c.subtype}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const wanted = state.field.find(
    (f) => f.kind === 'sheep' && !me.flocks.some((fl) => fl.type === f.subtype) && me.hand.filter((h) => h.subtype === f.subtype).length >= 1,
  );
  if (wanted) {
    for (const [k, cards] of groups) {
      if (cards.length >= 2 && k !== `sheep:${wanted.subtype}`) {
        options.push({ type: 'buy', payCardIds: [cards[0].id, cards[1].id], fieldCardId: wanted.id });
        break;
      }
    }
    if (!me.fieldTradeUsed) {
      const junk = [...me.hand].sort((a, b) => usefulness(me, a) - usefulness(me, b))[0];
      if (junk && junk.subtype !== wanted.subtype) options.push({ type: 'fieldTrade', handCardId: junk.id, fieldCardId: wanted.id });
    }
  }

  // 4. Acciones con objetivo aleatorio.
  const raids = me.hand.filter((c) => c.kind === 'action' && c.subtype === 'raid');
  if (raids.length >= 2) {
    const t = pick(rand, targetsFor(state, me, 'doubleYank', rand));
    if (t) options.push({ type: 'doubleYank', cardIds: [raids[0].id, raids[1].id], target: t });
  }
  for (const c of me.hand) {
    if (c.kind !== 'action' || !ACTION_TYPES.includes(c.subtype as ActionType) || c.subtype === 'cancel') continue;
    const t = pick(rand, targetsFor(state, me, c.subtype as ActionType, rand));
    if (t) options.push({ type: 'playAction', cardId: c.id, target: t });
  }

  if (options.length === 0 || rand() < 0.3) return { type: 'endTurn' };
  return pick(rand, options)!;
}

/** Generador simple con semilla para bots y simulaciones. */
export function makeRand(seed: number): Rand {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
