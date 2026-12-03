import { describe, expect, it } from 'vitest';
import { viewFor } from '@/engine/view';
import { P, act, blank, flock, sheep } from '@/engine/__tests__/helpers';
import { dropIntent, parseDrop, dropKey } from '../dnd';

function setup() {
  const s = blank(3);
  const trade = sheep('dino');
  const pairA = sheep('ninja');
  const pairB = sheep('ninja');
  const steal = act('steal');
  const expose = act('expose');
  const raid1 = act('raid');
  const raid2 = act('raid');
  const draw = act('draw2');
  const cancel = act('cancel');
  P(s, 0).hand = [trade, pairA, pairB, steal, expose, raid1, raid2, draw, cancel];
  P(s, 1).hand = [sheep('chef')];
  P(s, 1).flocks = [flock('robot'), flock('astro', true)];
  s.field = [sheep('pirate'), sheep('vampire'), sheep('dad')];
  return { s, trade, pairA, pairB, steal, expose, raid1, raid2, draw, cancel };
}

describe('Arrastrar y soltar', () => {
  it('parseDrop y dropKey son inversos', () => {
    for (const k of ['field|x1', 'player|p1', 'flock|p1|dino', 'pending', 'play']) expect(dropKey(parseDrop(k)!)).toBe(k);
    expect(parseDrop('basura')).toBeNull();
  });

  it('carta de la mano sobre el Campo = intercambio', () => {
    const { s, trade } = setup();
    const r = dropIntent(viewFor(s, 'p0'), trade, [], { kind: 'field', cardId: s.field[1].id });
    expect(r).toMatchObject({ ok: true, intent: { type: 'fieldTrade', handCardId: trade.id, fieldCardId: s.field[1].id } });
  });

  it('con 2 iguales seleccionadas = compra, aunque ya se usara el intercambio', () => {
    const { s, pairA, pairB } = setup();
    P(s, 0).fieldTradeUsed = true;
    const v = viewFor(s, 'p0');
    expect(dropIntent(v, pairA, [pairA, pairB], { kind: 'field', cardId: s.field[0].id })).toMatchObject({
      ok: true,
      intent: { type: 'buy', payCardIds: [pairA.id, pairB.id] },
    });
    expect(dropIntent(v, pairA, [], { kind: 'field', cardId: s.field[0].id })).toMatchObject({ ok: false, reason: expect.stringMatching(/Ya intercambiaste/) });
  });

  it('Birlar sobre un rival juega directamente', () => {
    const { s, steal } = setup();
    expect(dropIntent(viewFor(s, 'p0'), steal, [], { kind: 'player', playerId: 'p1' })).toMatchObject({
      ok: true,
      intent: { type: 'playAction', cardId: steal.id, target: { kind: 'player', playerId: 'p1' } },
    });
    expect(dropIntent(viewFor(s, 'p0'), steal, [], { kind: 'player', playerId: 'p2' })).toMatchObject({ ok: false });
  });

  it('Delatar sobre un rebaño rival; no sobre uno ya delatado', () => {
    const { s, expose } = setup();
    const v = viewFor(s, 'p0');
    expect(dropIntent(v, expose, [], { kind: 'flock', playerId: 'p1', flockType: 'robot' })).toMatchObject({ ok: true, intent: { type: 'playAction' } });
    expect(dropIntent(v, expose, [], { kind: 'flock', playerId: 'p1', flockType: 'astro' })).toMatchObject({ ok: false, reason: expect.stringMatching(/ya está delatado/) });
    // sobre el jugador: solo hay un rebaño válido, así que va directo a él
    expect(dropIntent(v, expose, [], { kind: 'player', playerId: 'p1' })).toMatchObject({
      ok: true,
      intent: { target: { kind: 'flock', flockType: 'robot' } },
    });
  });

  it('dos Arrastres seleccionados = Doble Arrastre al soltar sobre un rebaño', () => {
    const { s, raid1, raid2 } = setup();
    P(s, 0).flocks = [flock('chef'), flock('dino'), flock('pirate')];
    const v = viewFor(s, 'p0');
    expect(dropIntent(v, raid1, [], { kind: 'flock', playerId: 'p1', flockType: 'robot' })).toMatchObject({ ok: false });
    expect(dropIntent(v, raid1, [raid1, raid2], { kind: 'flock', playerId: 'p1', flockType: 'robot' })).toMatchObject({
      ok: true,
      intent: { type: 'doubleYank' },
    });
  });

  it('Roba 2 en el centro de la mesa se juega; las ovejas fuera del Campo no', () => {
    const { s, draw, trade } = setup();
    const v = viewFor(s, 'p0');
    expect(dropIntent(v, draw, [], { kind: 'play' })).toMatchObject({ ok: true, intent: { type: 'playAction', cardId: draw.id } });
    expect(dropIntent(v, trade, [], { kind: 'player', playerId: 'p1' })).toMatchObject({ ok: false });
  });

  it('fuera de tu turno no se puede; en la ventana de respuesta, la cancelación sobre la Acción sí', () => {
    const { s, steal, cancel } = setup();
    s.current = 1;
    expect(dropIntent(viewFor(s, 'p0'), steal, [], { kind: 'player', playerId: 'p1' })).toMatchObject({ ok: false, reason: 'No es tu turno.' });
    s.phase = 'response';
    s.pending = { by: 'p1', card: [act('steal')], actionType: 'steal', targets: { kind: 'player', playerId: 'p0' }, niceTries: [], niceTryBy: [], deadline: Date.now() + 9e5, passed: [] };
    expect(dropIntent(viewFor(s, 'p0'), cancel, [], { kind: 'pending' })).toMatchObject({ ok: true, intent: { type: 'niceTry', cardId: cancel.id } });
  });
});
