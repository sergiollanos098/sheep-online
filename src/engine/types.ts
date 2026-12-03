// Tipos del motor de reglas. Código puro: sin React ni red.

export type CardKind = 'sheep' | 'action' | 'attack' | 'golden';

/** Subtipos de Acción (identificadores internos propios). Ver docs/DECISIONS.md para la equivalencia con la spec. */
export type ActionType =
  | 'cancel' // cancela una Acción rival (única jugable fuera de tu turno)
  | 'expose' // delata un rebaño rival
  | 'steal' // roba 1 carta al azar de una mano rival
  | 'draw2' // roba 2 del mazo
  | 'take2' // toma 2 del Campo
  | 'request' // pide una carta a un rival
  | 'dig' // recupera 1 carta del descarte
  | 'raid' // se lleva un rebaño rival
  | 'snatch' // arranca la carta de arriba de un rebaño o quita un Delatar
  | 'restock'; // renueva mano o Campo

export type AttackEffect =
  | 'passLeft'
  | 'passRight'
  | 'discardOne'
  | 'drawOne'
  | 'refreshField'
  | 'mostDiscardTwo';

export interface Card {
  id: string;
  kind: CardKind;
  subtype: string;
}

export interface Flock {
  /** Tipo de oveja, o 'wild' para el rebaño comodín. */
  type: string;
  cards: Card[];
  wild: boolean;
  exposedBy: Card | null;
}

export interface Player {
  id: string;
  name: string;
  hand: Card[];
  flocks: Flock[];
  fieldTradeUsed: boolean;
  isBot?: boolean;
}

export interface SheepTypeConfig {
  id: string;
  name: string;
  color: string;
}

export interface AttackConfig {
  id: string;
  predator: string;
  effect: AttackEffect;
}

export interface GameConfig {
  handSize: number;
  fieldSize: number;
  flockSize: number;
  wildFlockSize: number;
  buyCost: number;
  exposeRemovalCost: number;
  restockDraw: number;
  draw2Count: number;
  take2Count: number;
  minPlayers: number;
  maxPlayers: number;
  responseWindowMs: number;
  choiceWindowMs: number;
  autoPassIfNoCancel: boolean;
  useGolden: boolean;
  goldenCount: number;
  sheepCopies: number;
  flocksToWin: Record<string, number>;
  sheepTypes: SheepTypeConfig[];
  actions: Record<ActionType, number>;
  attacks: AttackConfig[];
}

/** Objetivo de una carta de Acción, elegido al jugarla. */
export type ActionTarget =
  | { kind: 'none' }
  | { kind: 'fieldCards'; cardIds: string[] } // take2
  | { kind: 'discardCard'; cardId: string } // dig
  | { kind: 'player'; playerId: string } // steal
  | { kind: 'flock'; playerId: string; flockType: string } // expose, raid, doubleYank
  | { kind: 'snatch'; playerId: string; flockType: string; mode: 'card' | 'expose' }
  | { kind: 'request'; playerId: string; mode: 'name' | 'choose'; named?: { kind: CardKind; subtype: string } };

export interface PendingAction {
  by: string;
  /** Cartas de Acción jugadas (2 para Doble Arrastre). */
  card: Card[];
  /** 'doubleYank' cuando son dos cartas de Arrastre juntas. */
  actionType: ActionType | 'doubleYank';
  targets: ActionTarget;
  /** Pila de cartas de cancelación jugadas en respuesta. */
  niceTries: Card[];
  /** Quién jugó cada cancelación (mismo orden que niceTries). */
  niceTryBy: string[];
  deadline: number;
  /** Jugadores que pasaron en la ventana actual. */
  passed: string[];
}

export type ChoiceKind = 'requestGive' | 'restock' | 'attackPass' | 'attackDiscard' | 'attackMostDiscard';

export interface AwaitingChoice {
  kind: ChoiceKind;
  /** Jugadores que deben responder. */
  playerIds: string[];
  /** Respuestas ya recibidas (ocultas en las vistas). */
  answers: Record<string, ChoiceAnswer>;
  /** Cuántas cartas debe elegir cada jugador (0 para restock). */
  count: number;
  /** Datos públicos de contexto: dirección del pase, quién pide, etc. */
  context: { direction?: 'left' | 'right'; requester?: string; attackId?: string };
  deadline: number;
}

export interface ChoiceAnswer {
  cardIds?: string[];
  option?: 'hand' | 'field';
}

export interface LogEntry {
  text: string;
  /** Si existe, solo estos jugadores ven la entrada. */
  only?: string[];
}

/** Tareas internas que el motor procesa en orden (robos, Ataques, fin de turno...). */
export type Task =
  | { t: 'draw'; playerId: string; n: number }
  | { t: 'fillField' }
  | { t: 'attack'; card: Card; by: string }
  | { t: 'attackEffect'; card: Card; by: string }
  | { t: 'toDiscard'; cards: Card[] }
  | { t: 'choice'; choice: Omit<AwaitingChoice, 'answers' | 'deadline'> }
  | { t: 'endTurn' };

export interface AttackNotice {
  seq: number;
  attackId: string;
  by: string;
  destroyed: number;
  effectApplied: boolean;
}

export interface GameState {
  phase: 'lobby' | 'turn' | 'response' | 'choice' | 'finished';
  players: Player[];
  hostId: string;
  current: number;
  deck: Card[];
  discard: Card[];
  field: Card[];
  pending: PendingAction | null;
  awaitingChoice: AwaitingChoice | null;
  queue: Task[];
  log: LogEntry[];
  seed: number;
  /** Estado interno del RNG (nunca se envía a los clientes). */
  rng: number;
  config: GameConfig;
  winner: string | null;
  turn: number;
  lastAttack: AttackNotice | null;
  attackSeq: number;
}

export type Intent =
  | { type: 'playAction'; cardId: string; target?: ActionTarget }
  | { type: 'doubleYank'; cardIds: [string, string]; target: ActionTarget }
  | { type: 'fieldTrade'; handCardId: string; fieldCardId: string }
  | { type: 'buy'; payCardIds: [string, string]; fieldCardId: string }
  | { type: 'payExpose'; payCardIds: [string, string]; flockType: string }
  | { type: 'playWildFlock'; cardIds: string[] }
  | { type: 'niceTry'; cardId: string }
  | { type: 'passResponse' }
  | { type: 'answerChoice'; answer: ChoiceAnswer }
  | { type: 'endTurn' };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };
