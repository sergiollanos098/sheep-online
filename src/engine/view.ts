// viewFor(state, playerId): lo que un jugador puede ver. Nunca incluye manos ajenas, el mazo ni el RNG.
import { clone } from './clone';
import { flocksToWin } from './config';
import { choiceCountFor, currentPlayer, eligibleResponders } from './reducer';
import type { ActionTarget, ActionType, AttackNotice, Card, ChoiceKind, Flock, GameConfig, GameState } from './types';

export interface PlayerView {
  id: string;
  name: string;
  handCount: number;
  flocks: Flock[];
  fieldTradeUsed: boolean;
  isBot: boolean;
  isHost: boolean;
}

export interface PendingView {
  by: string;
  cards: Card[];
  actionType: ActionType | 'doubleYank';
  targets: ActionTarget;
  niceTries: Card[];
  niceTryBy: string[];
  deadline: number;
  passed: string[];
  eligible: string[];
}

export interface ChoiceView {
  kind: ChoiceKind;
  playerIds: string[];
  answered: string[];
  count: number;
  /** Cuántas cartas debo elegir yo (0 si no me toca). */
  myCount: number;
  mustAnswer: boolean;
  context: { direction?: 'left' | 'right'; requester?: string; attackId?: string };
  deadline: number;
}

export interface GameView {
  phase: GameState['phase'];
  you: string | null;
  hostId: string;
  players: PlayerView[];
  hand: Card[];
  current: number;
  currentId: string | null;
  deckCount: number;
  discard: Card[];
  field: Card[];
  pending: PendingView | null;
  choice: ChoiceView | null;
  log: string[];
  winner: string | null;
  turn: number;
  flocksToWin: number | null;
  lastAttack: AttackNotice | null;
  config: GameConfig;
}

export function viewFor(state: GameState, playerId: string | null): GameView {
  const me = playerId ? state.players.find((p) => p.id === playerId) : undefined;
  const c = state.awaitingChoice;
  const inGame = state.phase !== 'lobby';
  return {
    phase: state.phase,
    you: me?.id ?? null,
    hostId: state.hostId,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      handCount: p.hand.length,
      flocks: clone(p.flocks),
      fieldTradeUsed: p.fieldTradeUsed,
      isBot: !!p.isBot,
      isHost: p.id === state.hostId,
    })),
    hand: me ? clone(me.hand) : [],
    current: state.current,
    currentId: inGame ? currentPlayer(state).id : null,
    deckCount: state.deck.length,
    discard: clone(state.discard),
    field: clone(state.field),
    pending: state.pending
      ? {
          by: state.pending.by,
          cards: clone(state.pending.card),
          actionType: state.pending.actionType,
          targets: clone(state.pending.targets),
          niceTries: clone(state.pending.niceTries),
          niceTryBy: [...state.pending.niceTryBy],
          deadline: state.pending.deadline,
          passed: [...state.pending.passed],
          eligible: eligibleResponders(state),
        }
      : null,
    choice: c
      ? {
          kind: c.kind,
          playerIds: [...c.playerIds],
          answered: Object.keys(c.answers),
          count: c.count,
          myCount: me && c.playerIds.includes(me.id) ? choiceCountFor(state, me.id) : 0,
          mustAnswer: !!me && c.playerIds.includes(me.id) && !c.answers[me.id],
          context: { ...c.context },
          deadline: c.deadline,
        }
      : null,
    log: state.log.filter((e) => !e.only || (me && e.only.includes(me.id))).map((e) => e.text),
    winner: state.winner,
    turn: state.turn,
    flocksToWin: inGame ? flocksToWin(state.config, state.players.length) : null,
    lastAttack: state.lastAttack,
    config: state.config,
  };
}
