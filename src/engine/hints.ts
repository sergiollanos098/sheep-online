// Pistas para la interfaz: qué cartas se pueden usar ahora y, si no, por qué. Trabaja sobre la vista filtrada.
import type { ActionType, Card } from './types';
import type { GameView } from './view';

export interface CardHint {
  usable: boolean;
  /** true si es una Acción que se puede jugar ahora (para resaltarla). */
  playable: boolean;
  reason: string;
}

function rivals(v: GameView) {
  return v.players.filter((p) => p.id !== v.you);
}

function mine(v: GameView) {
  return v.players.find((p) => p.id === v.you);
}

/** Motivo por el que no hay objetivos para la Acción, o null si hay alguno. */
export function noTargetReason(v: GameView, type: ActionType | 'doubleYank'): string | null {
  const me = mine(v);
  if (!me) return 'No estás en la partida.';
  switch (type) {
    case 'cancel':
      return 'Solo se juega para cancelar una Acción rival.';
    case 'draw2':
    case 'restock':
      return null;
    case 'take2':
      return v.field.length ? null : 'El Campo está vacío.';
    case 'dig':
      return v.discard.some((c) => c.kind !== 'attack') ? null : 'No hay nada útil en el descarte.';
    case 'steal':
    case 'request':
      return rivals(v).some((p) => p.handCount > 0) ? null : 'Ningún rival tiene cartas.';
    case 'expose':
      return rivals(v).some((p) => p.flocks.some((f) => !f.exposedBy)) ? null : 'No hay rebaños rivales sin delatar.';
    case 'raid':
      return rivals(v).some((p) => p.flocks.length > me.flocks.length && p.flocks.some((f) => !me.flocks.some((m) => m.type === f.type)))
        ? null
        : 'Ningún rival con más rebaños que tú tiene uno que puedas tomar.';
    case 'doubleYank':
      return rivals(v).some((p) => p.flocks.some((f) => !me.flocks.some((m) => m.type === f.type)))
        ? null
        : 'No hay rebaños rivales que puedas tomar.';
    case 'snatch':
      return v.players.some((p) => p.flocks.length > 0) ? null : 'No hay rebaños en la mesa.';
  }
}

export function cardHint(v: GameView, card: Card): CardHint {
  const no = (reason: string): CardHint => ({ usable: false, playable: false, reason });
  if (v.phase === 'finished') return no('La partida terminó.');
  if (v.phase === 'lobby') return no('La partida no ha empezado.');
  const isCancel = card.kind === 'action' && card.subtype === 'cancel';

  if (v.phase === 'response') {
    if (isCancel && v.pending?.eligible.includes(v.you ?? '')) return { usable: true, playable: true, reason: 'Cancela la Acción en curso.' };
    return no(isCancel ? 'No puedes responder ahora.' : 'Hay una Acción esperando respuestas.');
  }
  if (v.phase === 'choice') {
    if (v.choice?.mustAnswer && v.choice.myCount > 0) return { usable: true, playable: false, reason: 'Elígela para responder.' };
    return no('Esperando a que alguien elija.');
  }
  if (v.currentId !== v.you) return no(isCancel ? 'Solo para cancelar Acciones rivales.' : 'No es tu turno.');
  if (card.kind !== 'action') return { usable: true, playable: false, reason: 'Úsala para intercambiar, comprar o pagar.' };
  const r = noTargetReason(v, card.subtype as ActionType);
  if (r) {
    // Arrastre puede ir en pareja aunque no haya objetivo individual.
    if (card.subtype === 'raid' && v.hand.filter((c) => c.subtype === 'raid').length >= 2 && !noTargetReason(v, 'doubleYank'))
      return { usable: true, playable: true, reason: 'Juega dos juntas como Doble Arrastre.' };
    return { usable: true, playable: false, reason: r };
  }
  return { usable: true, playable: true, reason: 'Se puede jugar.' };
}
