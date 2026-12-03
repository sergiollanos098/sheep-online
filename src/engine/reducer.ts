// Motor de reglas: applyIntent(state, playerId, intent) -> nuevo estado o error.
// Código puro y determinista: el tiempo llega como parámetro y el azar sale del RNG del estado.
import { clone } from './clone';
import { ACTION_INFO, DEFAULT_CONFIG, DOUBLE_RAID_NAME, attackConfig, cardLabel, flocksToWin, sheepName } from './config';
import { buildCards, randInt, shuffleInPlace } from './deck';
import type {
  ActionTarget,
  ActionType,
  ApplyResult,

  Card,
  ChoiceAnswer,
  Flock,
  GameConfig,
  GameState,
  Intent,
  PendingAction,
  Player,
  Task,
} from './types';

const LOG_LIMIT = 250;
const QUEUE_GUARD = 20_000;

// ───────────────────────── utilidades ─────────────────────────

function fail(error: string): ApplyResult {
  return { ok: false, error };
}

export function findPlayer(state: GameState, id: string): Player | undefined {
  return state.players.find((p) => p.id === id);
}

function mustPlayer(state: GameState, id: string): Player {
  const p = findPlayer(state, id);
  if (!p) throw new Error(`Jugador desconocido: ${id}`);
  return p;
}

function indexOf(state: GameState, id: string): number {
  return state.players.findIndex((p) => p.id === id);
}

export function currentPlayer(state: GameState): Player {
  return state.players[state.current];
}

function label(state: GameState, c: Card): string {
  return cardLabel(state.config, c.kind, c.subtype);
}

function log(state: GameState, text: string, only?: string[]) {
  state.log.push(only ? { text, only } : { text });
  if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
}

function removeFromHand(p: Player, cardId: string): Card | null {
  const i = p.hand.findIndex((c) => c.id === cardId);
  if (i < 0) return null;
  return p.hand.splice(i, 1)[0];
}

function hasDistinct(ids: string[]): boolean {
  return new Set(ids).size === ids.length;
}

function findFlock(p: Player, type: string): Flock | undefined {
  return p.flocks.find((f) => f.type === type);
}

function flockCards(f: Flock): Card[] {
  return f.exposedBy ? [...f.cards, f.exposedBy] : [...f.cards];
}

function actionName(p: PendingAction): string {
  if (p.actionType === 'doubleYank') return DOUBLE_RAID_NAME;
  return ACTION_INFO[p.actionType].name;
}

// ───────────────────────── creación y lobby ─────────────────────────

export interface NewPlayer {
  id: string;
  name: string;
  isBot?: boolean;
}

function makePlayer(np: NewPlayer): Player {
  return { id: np.id, name: np.name, hand: [], flocks: [], fieldTradeUsed: false, ...(np.isBot ? { isBot: true } : {}) };
}

export function createLobby(host: NewPlayer, config: GameConfig = DEFAULT_CONFIG): GameState {
  return {
    phase: 'lobby',
    players: [makePlayer(host)],
    hostId: host.id,
    current: 0,
    deck: [],
    discard: [],
    field: [],
    pending: null,
    awaitingChoice: null,
    queue: [],
    log: [{ text: `${host.name} creó la sala.` }],
    seed: 0,
    rng: 0,
    config: clone(config),
    winner: null,
    turn: 0,
    lastAttack: null,
    attackSeq: 0,
  };
}

export function addPlayer(state: GameState, np: NewPlayer): ApplyResult {
  if (state.phase !== 'lobby') return fail('La partida ya empezó.');
  if (state.players.length >= state.config.maxPlayers) return fail(`La sala está llena (máx. ${state.config.maxPlayers}).`);
  if (findPlayer(state, np.id)) return fail('Ese jugador ya está en la sala.');
  const name = np.name.trim().slice(0, 20);
  if (!name) return fail('Escribe un nombre.');
  const s = clone(state);
  s.players.push(makePlayer({ ...np, name }));
  log(s, `${name} se unió a la sala.`);
  return { ok: true, state: s };
}

/** Prepara la partida: reparte sin Ataques, pone el Campo, mezcla los Ataques en el mazo y elige jugador inicial. */
export function startGame(state: GameState, seed: number, now: number = Date.now()): ApplyResult {
  if (state.phase !== 'lobby') return fail('La partida ya empezó.');
  const n = state.players.length;
  if (n < state.config.minPlayers) return fail(`Hacen falta al menos ${state.config.minPlayers} jugadores.`);
  if (n > state.config.maxPlayers) return fail(`Como máximo ${state.config.maxPlayers} jugadores.`);
  const s = clone(state);
  s.seed = seed >>> 0;
  s.rng = s.seed;
  const { base, attacks } = buildCards(s.config);
  shuffleInPlace(s, base);
  for (let r = 0; r < s.config.handSize; r++) for (const p of s.players) p.hand.push(base.pop()!);
  for (let i = 0; i < s.config.fieldSize; i++) s.field.push(base.pop()!);
  s.deck = shuffleInPlace(s, [...base, ...attacks]);
  s.current = randInt(s, n);
  s.turn = 1;
  s.phase = 'turn';
  log(s, `Empieza la partida. Se necesitan ${flocksToWin(s.config, n)} rebaños para ganar.`);
  log(s, `Turno de ${currentPlayer(s).name}.`);
  settle(s);
  runQueue(s, now);
  return { ok: true, state: s };
}

// ───────────────────────── mazo, rebaños y victoria ─────────────────────────

/**
 * Saca la carta de arriba; si el mazo se acaba baraja el descarte; si ambos están vacíos devuelve null.
 * Si el descarte solo tiene depredadores no se baraja (evita un bucle infinito de Ataques y reemplazos).
 */
function drawTop(state: GameState): Card | null {
  if (state.deck.length === 0) {
    if (state.discard.every((c) => c.kind === 'attack')) return null;
    state.deck = shuffleInPlace(state, state.discard);
    state.discard = [];
    log(state, 'Se baraja el descarte como nuevo mazo.');
  }
  return state.deck.pop() ?? null;
}

/** Baja automáticamente cualquier trío de ovejas iguales (para todos los jugadores). */
function autoFlocks(state: GameState) {
  const size = state.config.flockSize;
  for (const p of state.players) {
    for (const t of state.config.sheepTypes) {
      if (findFlock(p, t.id)) continue;
      const same = p.hand.filter((c) => c.kind === 'sheep' && c.subtype === t.id);
      if (same.length < size) continue;
      const used = same.slice(0, size);
      p.hand = p.hand.filter((c) => !used.includes(c));
      p.flocks.push({ type: t.id, cards: used, wild: false, exposedBy: null });
      log(state, `${p.name} forma un rebaño de ${t.name}.`);
    }
  }
}

export function canWin(state: GameState, p: Player): boolean {
  const cfg = state.config;
  if (cfg.useGolden && p.hand.filter((c) => c.kind === 'golden').length >= cfg.goldenCount) return true;
  const need = flocksToWin(cfg, state.players.length);
  return p.flocks.length >= need && p.flocks.every((f) => !f.exposedBy);
}

/** Cartas fuera de las zonas normales (acción pendiente o tareas en cola): al terminar van al descarte. */
function flushLimbo(state: GameState) {
  if (state.pending) {
    state.discard.push(...state.pending.card, ...state.pending.niceTries);
    state.pending = null;
  }
  for (const t of state.queue) {
    if (t.t === 'attack') state.discard.push(t.card);
    if (t.t === 'toDiscard') state.discard.push(...t.cards);
  }
  state.queue = [];
  state.awaitingChoice = null;
}

function checkWin(state: GameState) {
  if (state.phase === 'finished' || state.phase === 'lobby') return;
  const n = state.players.length;
  for (let k = 0; k < n; k++) {
    const p = state.players[(state.current + k) % n];
    if (canWin(state, p)) {
      state.winner = p.id;
      state.phase = 'finished';
      flushLimbo(state);
      const golden = state.config.useGolden && p.hand.filter((c) => c.kind === 'golden').length >= state.config.goldenCount;
      log(state, golden ? `🏆 ${p.name} junta las Ovejas Doradas y gana.` : `🏆 ${p.name} gana con ${p.flocks.length} rebaños.`);
      return;
    }
  }
}

function settle(state: GameState) {
  if (state.phase === 'finished') return;
  autoFlocks(state);
  checkWin(state);
}

function updatePhase(state: GameState) {
  if (state.phase === 'finished' || state.phase === 'lobby') return;
  state.phase = state.pending ? 'response' : state.awaitingChoice ? 'choice' : 'turn';
}

// ───────────────────────── cola de tareas ─────────────────────────

function runQueue(state: GameState, now: number) {
  let guard = 0;
  while (state.phase !== 'finished' && !state.awaitingChoice && !state.pending && state.queue.length > 0) {
    if (++guard > QUEUE_GUARD) throw new Error('La cola de tareas no termina');
    const task = state.queue.shift()!;
    execTask(state, task, now);
    settle(state);
  }
  updatePhase(state);
}

function execTask(state: GameState, task: Task, now: number) {
  switch (task.t) {
    case 'draw': {
      if (task.n <= 0) return;
      const p = mustPlayer(state, task.playerId);
      const card = drawTop(state);
      if (!card) {
        log(state, `No quedan cartas: ${p.name} no roba.`);
        return;
      }
      if (card.kind === 'attack') {
        // El Ataque se resuelve ya y luego se roba la de reemplazo (el robo no cuenta).
        state.queue.unshift({ t: 'attack', card, by: p.id }, { t: 'draw', playerId: p.id, n: task.n });
        return;
      }
      p.hand.push(card);
      log(state, `${p.name} roba una carta.`);
      log(state, `Robaste: ${label(state, card)}.`, [p.id]);
      if (task.n > 1) state.queue.unshift({ t: 'draw', playerId: p.id, n: task.n - 1 });
      return;
    }
    case 'fillField': {
      while (state.field.length < state.config.fieldSize) {
        const card = drawTop(state);
        if (!card) return;
        if (card.kind === 'attack') {
          state.queue.unshift({ t: 'attack', card, by: currentPlayer(state).id }, { t: 'fillField' });
          return;
        }
        state.field.push(card);
        log(state, `Al Campo: ${label(state, card)}.`);
      }
      return;
    }
    case 'attack': {
      const atk = attackConfig(state.config, task.card.subtype);
      const by = mustPlayer(state, task.by);
      let destroyed = 0;
      for (const p of state.players) {
        const keep: Flock[] = [];
        for (const f of p.flocks) {
          if (f.exposedBy) {
            state.discard.push(...flockCards(f));
            destroyed++;
            log(state, `El ${atk.predator} devora el rebaño de ${sheepName(state.config, f.type)} de ${p.name}.`);
          } else keep.push(f);
        }
        p.flocks = keep;
      }
      state.attackSeq++;
      state.lastAttack = { seq: state.attackSeq, attackId: atk.id, by: by.id, destroyed, effectApplied: destroyed === 0 };
      log(state, `⚠️ ¡${atk.predator}! Sale un depredador (lo reveló ${by.name}).`);
      if (destroyed === 0) {
        state.queue.unshift({ t: 'attackEffect', card: task.card, by: by.id }, { t: 'toDiscard', cards: [task.card] });
      } else {
        state.queue.unshift({ t: 'toDiscard', cards: [task.card] });
      }
      return;
    }
    case 'attackEffect': {
      const atk = attackConfig(state.config, task.card.subtype);
      const holders = state.players.filter((p) => p.hand.length > 0).map((p) => p.id);
      switch (atk.effect) {
        case 'passLeft':
        case 'passRight': {
          log(state, `Sin rebaños delatados: todos pasan 1 carta a la ${atk.effect === 'passLeft' ? 'izquierda' : 'derecha'}.`);
          if (holders.length === 0) return;
          state.queue.unshift({
            t: 'choice',
            choice: {
              kind: 'attackPass',
              playerIds: holders,
              count: 1,
              context: { direction: atk.effect === 'passLeft' ? 'left' : 'right', attackId: atk.id },
            },
          });
          return;
        }
        case 'discardOne': {
          log(state, 'Sin rebaños delatados: todos descartan 1 carta.');
          if (holders.length === 0) return;
          state.queue.unshift({ t: 'choice', choice: { kind: 'attackDiscard', playerIds: holders, count: 1, context: { attackId: atk.id } } });
          return;
        }
        case 'drawOne': {
          log(state, 'Sin rebaños delatados: todos roban 1 carta.');
          const n = state.players.length;
          const start = indexOf(state, task.by);
          const draws: Task[] = [];
          for (let k = 0; k < n; k++) draws.push({ t: 'draw', playerId: state.players[(start + k) % n].id, n: 1 });
          state.queue.unshift(...draws);
          return;
        }
        case 'refreshField': {
          log(state, 'Sin rebaños delatados: se descarta y repone el Campo.');
          state.discard.push(...state.field);
          state.field = [];
          state.queue.unshift({ t: 'fillField' });
          return;
        }
        case 'mostDiscardTwo': {
          const max = Math.max(...state.players.map((p) => p.hand.length));
          if (max === 0) return;
          const most = state.players.filter((p) => p.hand.length === max);
          log(state, `Sin rebaños delatados: ${most.map((p) => p.name).join(', ')} (más cartas) descarta${most.length > 1 ? 'n' : ''} 2.`);
          state.queue.unshift({
            t: 'choice',
            choice: { kind: 'attackMostDiscard', playerIds: most.map((p) => p.id), count: 2, context: { attackId: atk.id } },
          });
          return;
        }
      }
      return;
    }
    case 'toDiscard':
      state.discard.push(...task.cards);
      return;
    case 'choice':
      state.awaitingChoice = { ...task.choice, answers: {}, deadline: now + state.config.choiceWindowMs };
      return;
    case 'endTurn': {
      const n = state.players.length;
      state.current = (state.current + 1) % n;
      for (const p of state.players) p.fieldTradeUsed = false;
      state.turn++;
      log(state, `Turno de ${currentPlayer(state).name}.`);
      return;
    }
  }
}

// ───────────────────────── validación de Acciones ─────────────────────────

/** Devuelve un mensaje de error si la Acción no se puede jugar con ese objetivo, o null si es válida. */
export function validateAction(
  state: GameState,
  me: Player,
  type: ActionType | 'doubleYank',
  target: ActionTarget | undefined,
): string | null {
  const t = target ?? { kind: 'none' };
  switch (type) {
    case 'cancel':
      return 'Esta carta solo se juega para cancelar la Acción de un rival.';
    case 'restock':
    case 'draw2':
      return null;
    case 'take2': {
      if (state.field.length === 0) return 'El Campo está vacío.';
      if (t.kind !== 'fieldCards') return 'Elige cartas del Campo.';
      const need = Math.min(state.config.take2Count, state.field.length);
      if (t.cardIds.length !== need) return `Elige ${need} carta(s) del Campo.`;
      if (!hasDistinct(t.cardIds) || !t.cardIds.every((id) => state.field.some((c) => c.id === id)))
        return 'Esas cartas no están en el Campo.';
      return null;
    }
    case 'dig': {
      if (t.kind !== 'discardCard') return 'Elige una carta del descarte.';
      const c = state.discard.find((x) => x.id === t.cardId);
      if (!c) return 'Esa carta no está en el descarte.';
      if (c.kind === 'attack') return 'No se pueden recuperar depredadores.';
      return null;
    }
    case 'steal': {
      if (t.kind !== 'player') return 'Elige un rival.';
      const p = findPlayer(state, t.playerId);
      if (!p || p.id === me.id) return 'Elige un rival.';
      if (p.hand.length === 0) return `${p.name} no tiene cartas.`;
      return null;
    }
    case 'request': {
      if (t.kind !== 'request') return 'Elige un rival y cómo pedir.';
      const p = findPlayer(state, t.playerId);
      if (!p || p.id === me.id) return 'Elige un rival.';
      if (p.hand.length === 0) return `${p.name} no tiene cartas.`;
      if (t.mode === 'name') {
        if (!t.named) return 'Nombra una carta.';
        if (t.named.kind === 'attack') return 'No se puede pedir un depredador.';
        if (t.named.kind === 'golden' && !state.config.useGolden) return 'No se juega con Ovejas Doradas.';
      }
      return null;
    }
    case 'expose': {
      if (t.kind !== 'flock') return 'Elige un rebaño rival.';
      const p = findPlayer(state, t.playerId);
      if (!p || p.id === me.id) return 'Solo puedes delatar rebaños rivales.';
      const f = findFlock(p, t.flockType);
      if (!f) return 'Ese rebaño no existe.';
      if (f.exposedBy) return 'Ese rebaño ya está delatado.';
      return null;
    }
    case 'raid':
    case 'doubleYank': {
      if (t.kind !== 'flock') return 'Elige un rebaño rival.';
      const p = findPlayer(state, t.playerId);
      if (!p || p.id === me.id) return 'Elige un rebaño rival.';
      const f = findFlock(p, t.flockType);
      if (!f) return 'Ese rebaño no existe.';
      if (type === 'raid' && p.flocks.length <= me.flocks.length)
        return `${p.name} no tiene más rebaños que tú (${p.flocks.length} vs ${me.flocks.length}).`;
      if (findFlock(me, f.type)) return 'Ya tienes un rebaño de ese tipo.';
      return null;
    }
    case 'snatch': {
      if (t.kind !== 'snatch') return 'Elige un rebaño.';
      const p = findPlayer(state, t.playerId);
      if (!p) return 'Elige un rebaño.';
      const f = findFlock(p, t.flockType);
      if (!f) return 'Ese rebaño no existe.';
      if (t.mode === 'expose' && !f.exposedBy) return 'Ese rebaño no está delatado.';
      return null;
    }
  }
}

function describeTarget(state: GameState, t: ActionTarget): string {
  switch (t.kind) {
    case 'none':
      return '';
    case 'fieldCards':
      return ` (del Campo: ${t.cardIds.map((id) => label(state, state.field.find((c) => c.id === id)!)).join(', ')})`;
    case 'discardCard':
      return ` (del descarte: ${label(state, state.discard.find((c) => c.id === t.cardId)!)})`;
    case 'player':
      return ` contra ${mustPlayer(state, t.playerId).name}`;
    case 'flock':
      return ` contra el rebaño de ${sheepName(state.config, t.flockType)} de ${mustPlayer(state, t.playerId).name}`;
    case 'snatch':
      return t.mode === 'expose'
        ? ` para quitar el Delatar del rebaño de ${sheepName(state.config, t.flockType)} de ${mustPlayer(state, t.playerId).name}`
        : ` contra el rebaño de ${sheepName(state.config, t.flockType)} de ${mustPlayer(state, t.playerId).name}`;
    case 'request':
      return t.mode === 'name' && t.named
        ? ` a ${mustPlayer(state, t.playerId).name}, pidiendo «${cardLabel(state.config, t.named.kind, t.named.subtype)}»`
        : ` a ${mustPlayer(state, t.playerId).name} (que elija qué dar)`;
  }
}

// ───────────────────────── ventana de respuesta ─────────────────────────

/** Jugadores que todavía pueden responder con una cancelación a la Acción pendiente. */
export function eligibleResponders(state: GameState): string[] {
  const p = state.pending;
  if (!p) return [];
  const last = p.niceTryBy.length ? p.niceTryBy[p.niceTryBy.length - 1] : p.by;
  return state.players
    .filter((pl) => pl.id !== last && !p.passed.includes(pl.id))
    .filter((pl) => !state.config.autoPassIfNoCancel || pl.hand.some((c) => c.kind === 'action' && c.subtype === 'cancel'))
    .map((pl) => pl.id);
}

function openResponse(state: GameState, pending: PendingAction, now: number) {
  state.pending = pending;
  pending.deadline = now + state.config.responseWindowMs;
  maybeResolvePending(state, now);
}

function maybeResolvePending(state: GameState, now: number) {
  if (!state.pending) return;
  if (eligibleResponders(state).length === 0 || now >= state.pending.deadline) resolvePending(state, now);
  else updatePhase(state);
}

function resolvePending(state: GameState, now: number) {
  const p = state.pending!;
  state.pending = null;
  state.discard.push(...p.niceTries);
  const by = mustPlayer(state, p.by);
  if (p.niceTries.length % 2 === 1) {
    state.discard.push(...p.card);
    log(state, `${actionName(p)} de ${by.name} queda cancelada.`);
  } else {
    if (p.niceTries.length > 0) log(state, `Las cancelaciones se anulan: ${actionName(p)} sigue adelante.`);
    executeAction(state, p);
  }
  settle(state);
  runQueue(state, now);
}

function executeAction(state: GameState, p: PendingAction) {
  const me = mustPlayer(state, p.by);
  const err = validateAction(state, me, p.actionType, p.targets);
  if (err) {
    state.discard.push(...p.card);
    log(state, `${actionName(p)} de ${me.name} no tiene efecto: ${err}`);
    return;
  }
  const t = p.targets;
  // Delatar se queda sobre el rebaño; el resto va al descarte.
  if (p.actionType !== 'expose') state.discard.push(...p.card);
  switch (p.actionType) {
    case 'take2': {
      if (t.kind !== 'fieldCards') return;
      for (const id of t.cardIds) {
        const i = state.field.findIndex((c) => c.id === id);
        const [c] = state.field.splice(i, 1);
        me.hand.push(c);
      }
      log(state, `${me.name} toma ${t.cardIds.length} carta(s) del Campo.`);
      state.queue.unshift({ t: 'fillField' });
      return;
    }
    case 'restock':
      state.queue.unshift({ t: 'choice', choice: { kind: 'restock', playerIds: [me.id], count: 0, context: {} } });
      return;
    case 'raid':
    case 'doubleYank': {
      if (t.kind !== 'flock') return;
      const victim = mustPlayer(state, t.playerId);
      const i = victim.flocks.findIndex((f) => f.type === t.flockType);
      const [flock] = victim.flocks.splice(i, 1);
      me.flocks.push(flock);
      log(state, `${me.name} se lleva el rebaño de ${sheepName(state.config, flock.type)} de ${victim.name}${flock.exposedBy ? ' (con su Delatar)' : ''}.`);
      return;
    }
    case 'dig': {
      if (t.kind !== 'discardCard') return;
      const i = state.discard.findIndex((c) => c.id === t.cardId);
      const [c] = state.discard.splice(i, 1);
      me.hand.push(c);
      log(state, `${me.name} recupera ${label(state, c)} del descarte.`);
      return;
    }
    case 'expose': {
      if (t.kind !== 'flock') return;
      const victim = mustPlayer(state, t.playerId);
      findFlock(victim, t.flockType)!.exposedBy = p.card[0];
      log(state, `🔦 El rebaño de ${sheepName(state.config, t.flockType)} de ${victim.name} queda delatado.`);
      return;
    }
    case 'draw2':
      state.queue.unshift({ t: 'draw', playerId: me.id, n: state.config.draw2Count });
      return;
    case 'steal': {
      if (t.kind !== 'player') return;
      const victim = mustPlayer(state, t.playerId);
      const [c] = victim.hand.splice(randInt(state, victim.hand.length), 1);
      me.hand.push(c);
      log(state, `${me.name} le birla una carta a ${victim.name}.`);
      log(state, `Te llevaste: ${label(state, c)}.`, [me.id]);
      log(state, `Te birlaron: ${label(state, c)}.`, [victim.id]);
      return;
    }
    case 'request': {
      if (t.kind !== 'request') return;
      const victim = mustPlayer(state, t.playerId);
      if (t.mode === 'name' && t.named) {
        const named = t.named;
        const i = victim.hand.findIndex((c) => c.kind === named.kind && c.subtype === named.subtype);
        const name = cardLabel(state.config, named.kind, named.subtype);
        if (i >= 0) {
          const [c] = victim.hand.splice(i, 1);
          me.hand.push(c);
          log(state, `${victim.name} tenía ${name} y se la da a ${me.name}.`);
        } else {
          log(state, `${victim.name} no tiene ${name}: la petición se pierde.`);
        }
      } else {
        state.queue.unshift({
          t: 'choice',
          choice: { kind: 'requestGive', playerIds: [victim.id], count: 1, context: { requester: me.id } },
        });
      }
      return;
    }
    case 'snatch': {
      if (t.kind !== 'snatch') return;
      const owner = mustPlayer(state, t.playerId);
      const fi = owner.flocks.findIndex((f) => f.type === t.flockType);
      const flock = owner.flocks[fi];
      if (t.mode === 'expose') {
        state.discard.push(flock.exposedBy!);
        flock.exposedBy = null;
        log(state, `${me.name} quita el Delatar del rebaño de ${sheepName(state.config, flock.type)} de ${owner.name}.`);
        return;
      }
      owner.flocks.splice(fi, 1);
      const top = flock.cards.pop()!;
      me.hand.push(top);
      owner.hand.push(...flock.cards);
      if (flock.exposedBy) state.discard.push(flock.exposedBy);
      log(
        state,
        `${me.name} arranca ${label(state, top)} del rebaño de ${sheepName(state.config, flock.type)} de ${owner.name}; el resto vuelve a su mano.`,
      );
      return;
    }
  }
}

// ───────────────────────── elecciones ─────────────────────────

export function choiceCountFor(state: GameState, playerId: string): number {
  const c = state.awaitingChoice;
  if (!c) return 0;
  const p = mustPlayer(state, playerId);
  return Math.min(c.count, p.hand.length);
}

function validateAnswer(state: GameState, playerId: string, answer: ChoiceAnswer): string | null {
  const c = state.awaitingChoice!;
  if (c.kind === 'restock') {
    if (answer.option !== 'hand' && answer.option !== 'field') return 'Elige renovar tu mano o el Campo.';
    return null;
  }
  const p = mustPlayer(state, playerId);
  const need = choiceCountFor(state, playerId);
  const ids = answer.cardIds ?? [];
  if (ids.length !== need) return `Elige ${need} carta(s).`;
  if (!hasDistinct(ids) || !ids.every((id) => p.hand.some((x) => x.id === id))) return 'Esas cartas no están en tu mano.';
  return null;
}

/** Respuesta aleatoria válida (para bots y para elecciones que vencen). */
export function randomAnswer(state: GameState, playerId: string): ChoiceAnswer {
  const c = state.awaitingChoice!;
  if (c.kind === 'restock') return { option: randInt(state, 2) === 0 ? 'hand' : 'field' };
  const p = mustPlayer(state, playerId);
  const pool = p.hand.map((x) => x.id);
  shuffleInPlace(state, pool);
  return { cardIds: pool.slice(0, choiceCountFor(state, playerId)) };
}

function applyChoice(state: GameState, now: number) {
  const c = state.awaitingChoice!;
  state.awaitingChoice = null;
  const n = state.players.length;
  switch (c.kind) {
    case 'requestGive': {
      const giver = mustPlayer(state, c.playerIds[0]);
      const req = mustPlayer(state, c.context.requester!);
      const id = c.answers[giver.id].cardIds![0];
      const card = removeFromHand(giver, id)!;
      req.hand.push(card);
      log(state, `${giver.name} le da una carta a ${req.name}.`);
      log(state, `Recibiste: ${label(state, card)}.`, [req.id]);
      break;
    }
    case 'restock': {
      const p = mustPlayer(state, c.playerIds[0]);
      if (c.answers[p.id].option === 'hand') {
        state.discard.push(...p.hand);
        p.hand = [];
        log(state, `${p.name} descarta su mano, roba ${state.config.restockDraw} y termina su turno.`);
        state.queue.unshift({ t: 'draw', playerId: p.id, n: state.config.restockDraw }, { t: 'endTurn' });
      } else {
        state.discard.push(...state.field);
        state.field = [];
        log(state, `${p.name} renueva el Campo.`);
        state.queue.unshift({ t: 'fillField' });
      }
      break;
    }
    case 'attackPass': {
      const moves: { from: Player; to: Player; card: Card }[] = [];
      for (const id of c.playerIds) {
        const from = mustPlayer(state, id);
        const cardId = c.answers[id].cardIds?.[0];
        if (!cardId) continue;
        const card = removeFromHand(from, cardId)!;
        const i = indexOf(state, id);
        const to = state.players[c.context.direction === 'left' ? (i + 1) % n : (i - 1 + n) % n];
        moves.push({ from, to, card });
      }
      for (const m of moves) {
        m.to.hand.push(m.card);
        log(state, `Pasaste ${label(state, m.card)} a ${m.to.name}.`, [m.from.id]);
        log(state, `${m.from.name} te pasó ${label(state, m.card)}.`, [m.to.id]);
      }
      log(state, 'Se pasan las cartas.');
      break;
    }
    case 'attackDiscard':
    case 'attackMostDiscard': {
      for (const id of c.playerIds) {
        const p = mustPlayer(state, id);
        const cards = (c.answers[id].cardIds ?? []).map((cid) => removeFromHand(p, cid)!);
        state.discard.push(...cards);
        if (cards.length) log(state, `${p.name} descarta ${cards.map((x) => label(state, x)).join(', ')}.`);
      }
      break;
    }
  }
  settle(state);
  runQueue(state, now);
}

// ───────────────────────── tiempo ─────────────────────────

/** Resuelve de forma perezosa las ventanas vencidas. Muta el estado; devuelve true si cambió algo. */
export function tickInPlace(state: GameState, now: number): boolean {
  let changed = false;
  for (let guard = 0; guard < 100; guard++) {
    if (state.phase === 'response' && state.pending && now >= state.pending.deadline) {
      resolvePending(state, now);
      changed = true;
      continue;
    }
    if (state.phase === 'choice' && state.awaitingChoice && now >= state.awaitingChoice.deadline) {
      const c = state.awaitingChoice;
      for (const id of c.playerIds) {
        if (!c.answers[id]) {
          c.answers[id] = randomAnswer(state, id);
          log(state, `${mustPlayer(state, id).name} tardó demasiado: se elige al azar.`);
        }
      }
      applyChoice(state, now);
      changed = true;
      continue;
    }
    break;
  }
  return changed;
}

/** Versión inmutable de tickInPlace. */
export function tick(state: GameState, now: number = Date.now()): { state: GameState; changed: boolean } {
  const s = clone(state);
  const changed = tickInPlace(s, now);
  return changed ? { state: s, changed } : { state, changed };
}

// ───────────────────────── intenciones ─────────────────────────

export function applyIntent(state: GameState, playerId: string, intent: Intent, now: number = Date.now()): ApplyResult {
  if (state.phase === 'lobby') return fail('La partida no ha empezado.');
  if (state.phase === 'finished') return fail('La partida ya terminó.');
  if (!findPlayer(state, playerId)) return fail('No estás en esta partida.');
  const s = clone(state);
  const error = applyIntentInPlace(s, playerId, intent, now);
  return error ? fail(error) : { ok: true, state: s };
}

/**
 * Igual que applyIntent pero modifica el estado recibido (sin copiarlo) y devuelve el error o null.
 * Toda validación ocurre antes de modificar nada, salvo el tick de ventanas vencidas, que es un cambio legítimo.
 */
export function applyIntentInPlace(s: GameState, playerId: string, intent: Intent, now: number = Date.now()): string | null {
  if (s.phase === 'lobby') return 'La partida no ha empezado.';
  const me = findPlayer(s, playerId);
  if (!me) return 'No estás en esta partida.';
  tickInPlace(s, now);
  if (s.phase === 'finished') return 'La partida ya terminó.';
  return dispatch(s, me, intent, now);
}

function requireOwnTurn(s: GameState, me: Player): string | null {
  if (s.phase === 'response') return 'Espera a que se resuelva la Acción en curso.';
  if (s.phase === 'choice') return 'Hay una elección pendiente.';
  if (s.phase !== 'turn') return 'Ahora no se puede.';
  if (currentPlayer(s).id !== me.id) return 'No es tu turno.';
  return null;
}

function dispatch(s: GameState, me: Player, intent: Intent, now: number): string | null {
  switch (intent.type) {
    case 'passResponse': {
      if (s.phase !== 'response' || !s.pending) return 'No hay ninguna Acción a la que responder.';
      if (!eligibleResponders(s).includes(me.id)) return 'No te toca responder.';
      s.pending.passed.push(me.id);
      maybeResolvePending(s, now);
      return null;
    }
    case 'niceTry': {
      if (s.phase !== 'response' || !s.pending) return 'No hay ninguna Acción que cancelar.';
      if (!eligibleResponders(s).includes(me.id)) return 'No puedes cancelar ahora.';
      const card = me.hand.find((c) => c.id === intent.cardId);
      if (!card || card.kind !== 'action' || card.subtype !== 'cancel') return 'Necesitas una carta de cancelación.';
      removeFromHand(me, card.id);
      s.pending.niceTries.push(card);
      s.pending.niceTryBy.push(me.id);
      s.pending.passed = [];
      s.pending.deadline = now + s.config.responseWindowMs;
      log(s, `✋ ${me.name} responde con ${ACTION_INFO.cancel.name}.`);
      maybeResolvePending(s, now);
      return null;
    }
    case 'answerChoice': {
      const c = s.awaitingChoice;
      if (s.phase !== 'choice' || !c) return 'No hay ninguna elección pendiente.';
      if (!c.playerIds.includes(me.id)) return 'Esta elección no es tuya.';
      if (c.answers[me.id]) return 'Ya respondiste.';
      const err = validateAnswer(s, me.id, intent.answer);
      if (err) return err;
      c.answers[me.id] = intent.answer;
      if (c.playerIds.every((id) => c.answers[id])) applyChoice(s, now);
      return null;
    }
    default:
      break;
  }

  const turnErr = requireOwnTurn(s, me);
  if (turnErr) return turnErr;

  switch (intent.type) {
    case 'endTurn': {
      log(s, `${me.name} termina su turno.`);
      s.queue.push({ t: 'draw', playerId: me.id, n: 1 }, { t: 'endTurn' });
      runQueue(s, now);
      return null;
    }
    case 'fieldTrade': {
      if (me.fieldTradeUsed) return 'Ya intercambiaste con el Campo este turno.';
      const fi = s.field.findIndex((c) => c.id === intent.fieldCardId);
      if (fi < 0) return 'Esa carta no está en el Campo.';
      const hc = removeFromHand(me, intent.handCardId);
      if (!hc) return 'Esa carta no está en tu mano.';
      const fc = s.field[fi];
      s.field[fi] = hc;
      me.hand.push(fc);
      me.fieldTradeUsed = true;
      log(s, `${me.name} cambia ${label(s, hc)} por ${label(s, fc)} del Campo.`);
      settle(s);
      updatePhase(s);
      return null;
    }
    case 'buy': {
      const [a, b] = intent.payCardIds;
      if (!a || !b || a === b) return `Paga con ${s.config.buyCost} cartas iguales.`;
      const ca = me.hand.find((c) => c.id === a);
      const cb = me.hand.find((c) => c.id === b);
      if (!ca || !cb) return 'Esas cartas no están en tu mano.';
      if (ca.kind !== cb.kind || ca.subtype !== cb.subtype) return 'Las dos cartas del pago deben ser iguales.';
      const fi = s.field.findIndex((c) => c.id === intent.fieldCardId);
      if (fi < 0) return 'Esa carta no está en el Campo.';
      removeFromHand(me, a);
      removeFromHand(me, b);
      s.discard.push(ca, cb);
      const [fc] = s.field.splice(fi, 1);
      me.hand.push(fc);
      log(s, `${me.name} paga 2× ${label(s, ca)} y compra ${label(s, fc)} del Campo.`);
      s.queue.unshift({ t: 'fillField' });
      settle(s);
      runQueue(s, now);
      return null;
    }
    case 'payExpose': {
      const f = findFlock(me, intent.flockType);
      if (!f || !f.exposedBy) return 'Ese rebaño no está delatado.';
      const [a, b] = intent.payCardIds;
      if (!a || !b || a === b) return `Paga con ${s.config.exposeRemovalCost} cartas.`;
      if (!me.hand.some((c) => c.id === a) || !me.hand.some((c) => c.id === b)) return 'Esas cartas no están en tu mano.';
      s.discard.push(removeFromHand(me, a)!, removeFromHand(me, b)!, f.exposedBy);
      f.exposedBy = null;
      log(s, `${me.name} paga 2 cartas y quita el Delatar de su rebaño de ${sheepName(s.config, f.type)}.`);
      settle(s);
      updatePhase(s);
      return null;
    }
    case 'playWildFlock': {
      const size = s.config.wildFlockSize;
      if (findFlock(me, 'wild')) return 'Ya tienes un rebaño comodín.';
      if (intent.cardIds.length !== size || !hasDistinct(intent.cardIds)) return `Elige ${size} ovejas de tipos distintos.`;
      const cards = intent.cardIds.map((id) => me.hand.find((c) => c.id === id));
      if (cards.some((c) => !c)) return 'Esas cartas no están en tu mano.';
      if (cards.some((c) => c!.kind !== 'sheep')) return 'Solo valen ovejas normales.';
      if (new Set(cards.map((c) => c!.subtype)).size !== size) return `Las ${size} ovejas deben ser de tipos distintos.`;
      for (const id of intent.cardIds) removeFromHand(me, id);
      me.flocks.push({ type: 'wild', cards: cards as Card[], wild: true, exposedBy: null });
      log(s, `${me.name} baja un rebaño comodín.`);
      settle(s);
      updatePhase(s);
      return null;
    }
    case 'playAction': {
      const card = me.hand.find((c) => c.id === intent.cardId);
      if (!card) return 'Esa carta no está en tu mano.';
      if (card.kind !== 'action') return 'Esa carta no es una Acción.';
      const type = card.subtype as ActionType;
      const err = validateAction(s, me, type, intent.target);
      if (err) return err;
      removeFromHand(me, card.id);
      const target = intent.target ?? { kind: 'none' };
      log(s, `${me.name} juega ${ACTION_INFO[type].icon} ${ACTION_INFO[type].name}${describeTarget(s, target)}.`);
      openResponse(s, { by: me.id, card: [card], actionType: type, targets: target, niceTries: [], niceTryBy: [], deadline: 0, passed: [] }, now);
      return null;
    }
    case 'doubleYank': {
      const [a, b] = intent.cardIds;
      if (!a || !b || a === b) return 'Elige dos cartas de Arrastre.';
      const ca = me.hand.find((c) => c.id === a);
      const cb = me.hand.find((c) => c.id === b);
      if (!ca || !cb || ca.subtype !== 'raid' || cb.subtype !== 'raid' || ca.kind !== 'action' || cb.kind !== 'action')
        return 'Necesitas dos cartas de Arrastre.';
      const err = validateAction(s, me, 'doubleYank', intent.target);
      if (err) return err;
      removeFromHand(me, a);
      removeFromHand(me, b);
      log(s, `${me.name} juega 🪝🪝 ${DOUBLE_RAID_NAME}${describeTarget(s, intent.target)}.`);
      openResponse(
        s,
        { by: me.id, card: [ca, cb], actionType: 'doubleYank', targets: intent.target, niceTries: [], niceTryBy: [], deadline: 0, passed: [] },
        now,
      );
      return null;
    }
  }
  return 'Intención desconocida.';
}
