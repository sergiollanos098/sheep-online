// Lógica pura de arrastrar y soltar: qué pasa al soltar una carta de la mano sobre un objetivo.
// No toca el DOM ni React, para poder probarla. El servidor sigue siendo quien valida de verdad.
import { noTargetReason } from '@/engine/hints';
import type { ActionTarget, ActionType, Card, Intent } from '@/engine/types';
import type { GameView } from '@/engine/view';

export type DropTarget =
  | { kind: 'field'; cardId: string }
  | { kind: 'player'; playerId: string }
  | { kind: 'flock'; playerId: string; flockType: string }
  | { kind: 'pending' }
  | { kind: 'play' };

export type DropResult =
  | { ok: true; intent: Intent; label: string }
  | { ok: true; dialog: { type: ActionType | 'doubleYank'; cardIds: string[]; presetPlayer?: string }; label: string }
  | { ok: false; reason: string };

/** Convierte el atributo data-drop del DOM en un objetivo. */
export function parseDrop(attr: string | null | undefined): DropTarget | null {
  if (!attr) return null;
  const [kind, a, b] = attr.split('|');
  if (kind === 'field' && a) return { kind, cardId: a };
  if (kind === 'player' && a) return { kind, playerId: a };
  if (kind === 'flock' && a && b) return { kind, playerId: a, flockType: b };
  if (kind === 'pending' || kind === 'play') return { kind };
  return null;
}

export function dropKey(t: DropTarget): string {
  switch (t.kind) {
    case 'field':
      return `field|${t.cardId}`;
    case 'player':
      return `player|${t.playerId}`;
    case 'flock':
      return `flock|${t.playerId}|${t.flockType}`;
    default:
      return t.kind;
  }
}

const no = (reason: string): DropResult => ({ ok: false, reason });

/** ¿Es la carta una de dos cartas iguales seleccionadas (para comprar)? */
function buyPair(card: Card, selected: Card[]): [string, string] | null {
  if (selected.length !== 2 || !selected.some((c) => c.id === card.id)) return null;
  const [a, b] = selected;
  return a.kind === b.kind && a.subtype === b.subtype ? [a.id, b.id] : null;
}

export function dropIntent(view: GameView, card: Card, selected: Card[], target: DropTarget): DropResult {
  const me = view.players.find((p) => p.id === view.you);
  if (!me) return no('No estás en la partida.');
  if (view.phase === 'finished') return no('La partida terminó.');
  const isCancel = card.kind === 'action' && card.subtype === 'cancel';

  // Fuera de tu turno solo vale lanzar una cancelación sobre la Acción en curso.
  if (view.phase === 'response') {
    if (!isCancel) return no('Hay una Acción esperando respuestas.');
    if (target.kind !== 'pending' && target.kind !== 'play') return no('Suéltala sobre la Acción que quieres cancelar.');
    if (!view.pending?.eligible.includes(me.id)) return no('No puedes responder ahora.');
    return { ok: true, intent: { type: 'niceTry', cardId: card.id }, label: '¡Ni hablar!' };
  }
  if (view.phase === 'choice') return no('Hay una elección pendiente.');
  if (view.currentId !== me.id) return no('No es tu turno.');

  if (target.kind === 'field') {
    if (!view.field.some((c) => c.id === target.cardId)) return no('Esa carta ya no está en el Campo.');
    const pair = buyPair(card, selected);
    if (pair) return { ok: true, intent: { type: 'buy', payCardIds: pair, fieldCardId: target.cardId }, label: 'Comprar' };
    if (me.fieldTradeUsed) return no('Ya intercambiaste este turno. (Con 2 cartas iguales seleccionadas puedes comprar.)');
    return { ok: true, intent: { type: 'fieldTrade', handCardId: card.id, fieldCardId: target.cardId }, label: 'Intercambiar' };
  }

  if (card.kind !== 'action') return no('Las ovejas se cambian o se compran soltándolas sobre el Campo.');
  if (isCancel) return no('Solo sirve para cancelar Acciones rivales.');
  const type = card.subtype as ActionType;

  // Doble Arrastre: arrastrando una de dos cartas de Arrastre seleccionadas.
  const raids = selected.filter((c) => c.kind === 'action' && c.subtype === 'raid');
  const double = type === 'raid' && raids.length === 2 && raids.some((c) => c.id === card.id);

  if (target.kind === 'play' || target.kind === 'pending') {
    if (double) return { ok: true, dialog: { type: 'doubleYank', cardIds: raids.map((c) => c.id) }, label: 'Doble Arrastre' };
    const r = noTargetReason(view, type);
    if (r) return no(r);
    if (type === 'draw2' || type === 'restock') return { ok: true, intent: { type: 'playAction', cardId: card.id, target: { kind: 'none' } }, label: 'Jugar' };
    return { ok: true, dialog: { type, cardIds: [card.id] }, label: 'Elegir objetivo' };
  }

  const owner = view.players.find((p) => p.id === target.playerId);
  if (!owner) return no('Ese jugador no existe.');
  const isMine = owner.id === me.id;
  const play = (t: ActionTarget, label: string): DropResult =>
    double
      ? { ok: true, intent: { type: 'doubleYank', cardIds: [raids[0].id, raids[1].id], target: t }, label }
      : { ok: true, intent: { type: 'playAction', cardId: card.id, target: t }, label };

  if (target.kind === 'player') {
    if (isMine) return no('Suéltala sobre un rival.');
    switch (type) {
      case 'steal':
        return owner.handCount ? play({ kind: 'player', playerId: owner.id }, `Birlar a ${owner.name}`) : no(`${owner.name} no tiene cartas.`);
      case 'request':
        return owner.handCount
          ? { ok: true, dialog: { type, cardIds: [card.id], presetPlayer: owner.id }, label: `Pedir a ${owner.name}` }
          : no(`${owner.name} no tiene cartas.`);
      case 'expose':
      case 'raid':
      case 'snatch': {
        const valid = owner.flocks.filter((f) => flockCheck(view, card, type, double, owner.id, f.type) === null);
        if (valid.length === 1) return dropIntent(view, card, selected, { kind: 'flock', playerId: owner.id, flockType: valid[0].type });
        if (valid.length === 0) return no(owner.flocks.length ? flockCheck(view, card, type, double, owner.id, owner.flocks[0].type)! : `${owner.name} no tiene rebaños.`);
        return { ok: true, dialog: { type: double ? 'doubleYank' : type, cardIds: double ? raids.map((c) => c.id) : [card.id] }, label: 'Elegir rebaño' };
      }
      default:
        return no('Esta carta no va sobre un jugador: suéltala en el centro de la mesa.');
    }
  }

  // target.kind === 'flock'
  const err = flockCheck(view, card, type, double, owner.id, target.flockType);
  if (err) return no(err);
  const flock = owner.flocks.find((f) => f.type === target.flockType)!;
  switch (type) {
    case 'expose':
      return play({ kind: 'flock', playerId: owner.id, flockType: flock.type }, 'Delatar');
    case 'raid':
      return play({ kind: 'flock', playerId: owner.id, flockType: flock.type }, double ? 'Doble Arrastre' : 'Arrastrar');
    case 'snatch':
      return play(
        { kind: 'snatch', playerId: owner.id, flockType: flock.type, mode: isMine && flock.exposedBy ? 'expose' : 'card' },
        isMine ? 'Quitar Delatar' : 'Tirón',
      );
    default:
      return no('Esta carta no va sobre un rebaño.');
  }
}

/** Motivo por el que la carta no puede ir sobre ese rebaño, o null si puede. */
function flockCheck(view: GameView, card: Card, type: ActionType, double: boolean, ownerId: string, flockType: string): string | null {
  const me = view.players.find((p) => p.id === view.you)!;
  const owner = view.players.find((p) => p.id === ownerId)!;
  const flock = owner.flocks.find((f) => f.type === flockType);
  if (!flock) return 'Ese rebaño ya no está.';
  const isMine = owner.id === me.id;
  switch (type) {
    case 'expose':
      if (isMine) return 'No delates tus propios rebaños.';
      return flock.exposedBy ? 'Ese rebaño ya está delatado.' : null;
    case 'raid':
      if (isMine) return 'Suéltala sobre un rebaño rival.';
      if (!double && owner.flocks.length <= me.flocks.length) return `${owner.name} no tiene más rebaños que tú (${owner.flocks.length} vs ${me.flocks.length}).`;
      if (me.flocks.some((f) => f.type === flock.type)) return 'Ya tienes un rebaño de ese tipo.';
      return null;
    case 'snatch':
      if (isMine && !flock.exposedBy) return 'Tu rebaño no está delatado: no hace falta quitar nada.';
      return null;
    default:
      return 'Esta carta no va sobre un rebaño: suéltala en el centro de la mesa.';
  }
}
