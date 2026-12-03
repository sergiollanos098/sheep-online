// Configuración del juego. Todo número del mazo se lee de aquí (y de deck.config.json),
// nunca de constantes sueltas en la lógica.
import { clone } from './clone';
import raw from './deck.config.json';
import type { ActionType, AttackConfig, CardKind, GameConfig } from './types';

const { $comment: _comment, ...data } = raw as typeof raw & { $comment?: string };

export const DEFAULT_CONFIG: GameConfig = data as unknown as GameConfig;

export const ACTION_TYPES: ActionType[] = [
  'cancel',
  'expose',
  'steal',
  'draw2',
  'take2',
  'request',
  'dig',
  'raid',
  'snatch',
  'restock',
];

/** Nombres y textos propios de cada Acción (no son los del juego original). */
export const ACTION_INFO: Record<ActionType, { name: string; icon: string; text: string }> = {
  cancel: { name: '¡Ni hablar!', icon: '✋', text: 'Cancela una Acción rival. Se puede responder con otra.' },
  expose: { name: 'Delatar', icon: '🔦', text: 'Ponla sobre un rebaño rival: queda a merced del próximo depredador.' },
  steal: { name: 'Birlar', icon: '🫳', text: 'Toma 1 carta al azar de la mano de un rival.' },
  draw2: { name: 'Roba 2', icon: '🃏', text: 'Roba 2 cartas del mazo sin terminar tu turno.' },
  take2: { name: 'Cosecha', icon: '🧺', text: 'Toma 2 cartas del Campo a tu mano.' },
  request: { name: 'Pásamela', icon: '🎁', text: 'Pide una carta concreta a un rival, o deja que él elija cuál darte.' },
  dig: { name: 'Escarbar', icon: '⛏️', text: 'Recupera 1 carta del descarte (no depredadores).' },
  raid: { name: 'Arrastre', icon: '🪝', text: 'Llévate un rebaño de un rival con más rebaños que tú. Dos juntas: de cualquiera.' },
  snatch: { name: 'Tirón', icon: '🧲', text: 'Arranca la carta de arriba de un rebaño, o quita un Delatar.' },
  restock: { name: 'Renovar', icon: '🔄', text: 'Cambia toda tu mano (y termina tu turno) o renueva el Campo.' },
};

export const ATTACK_EFFECT_TEXT: Record<AttackConfig['effect'], string> = {
  passLeft: 'Todos pasan 1 carta a la izquierda.',
  passRight: 'Todos pasan 1 carta a la derecha.',
  discardOne: 'Todos descartan 1 carta a elección.',
  drawOne: 'Todos roban 1 carta.',
  refreshField: 'Se descarta y repone el Campo.',
  mostDiscardTwo: 'Quien tenga más cartas en mano descarta 2.',
};

export const ATTACK_ICON: Record<string, string> = {
  wolf: '🐺',
  fox: '🦊',
  eagle: '🦅',
  bear: '🐻',
  puma: '🐆',
  coyote: '🐕',
};

export const DOUBLE_RAID_NAME = 'Doble Arrastre';
export const GOLDEN_NAME = 'Oveja Dorada';
export const WILD_FLOCK_NAME = 'Rebaño comodín';

export function flocksToWin(config: GameConfig, playerCount: number): number {
  const v = config.flocksToWin[String(playerCount)];
  if (v === undefined) throw new Error(`Sin dato de rebaños para ganar con ${playerCount} jugadores`);
  return v;
}

export function sheepName(config: GameConfig, type: string): string {
  if (type === 'wild') return WILD_FLOCK_NAME;
  return config.sheepTypes.find((s) => s.id === type)?.name ?? type;
}

export function attackConfig(config: GameConfig, id: string): AttackConfig {
  const a = config.attacks.find((x) => x.id === id);
  if (!a) throw new Error(`Depredador desconocido: ${id}`);
  return a;
}

/** Nombre legible de una carta (por tipo y subtipo). */
export function cardLabel(config: GameConfig, kind: CardKind, subtype: string): string {
  switch (kind) {
    case 'sheep':
      return sheepName(config, subtype);
    case 'action':
      return ACTION_INFO[subtype as ActionType]?.name ?? subtype;
    case 'attack':
      return `¡${attackConfig(config, subtype).predator}!`;
    case 'golden':
      return GOLDEN_NAME;
  }
}

/** Crea una configuración a partir de la por defecto con cambios puntuales. */
export function makeConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  return { ...clone(DEFAULT_CONFIG), ...overrides };
}
