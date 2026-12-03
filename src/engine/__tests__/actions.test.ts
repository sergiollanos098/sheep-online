// Una prueba (o grupo) por cada carta de Acción y por las acciones de turno.
import { describe, expect, it } from 'vitest';
import { P, act, allPass, atk, bad, blank, flock, ok, play, sheep } from './helpers';

describe('Cosecha (Take 2)', () => {
  it('toma 2 cartas del Campo y lo repone desde el mazo', () => {
    const s = blank();
    const card = act('take2');
    P(s, 0).hand = [card];
    s.field = [sheep('dino'), sheep('ninja'), sheep('chef')];
    s.deck = [sheep('robot'), sheep('astro')];
    const [a, b] = s.field;
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'fieldCards', cardIds: [a.id, b.id] } });
    expect(P(r, 0).hand.map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
    expect(r.field).toHaveLength(3);
    expect(r.deck).toHaveLength(0);
    expect(r.discard.map((c) => c.id)).toContain(card.id);
  });

  it('no consume el intercambio del turno', () => {
    const s = blank();
    const card = act('take2');
    const extra = sheep('vampire');
    P(s, 0).hand = [card, extra];
    s.field = [sheep('dino'), sheep('ninja'), sheep('chef')];
    s.deck = [sheep('robot'), sheep('astro')];
    let r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'fieldCards', cardIds: [s.field[0].id, s.field[1].id] } });
    expect(P(r, 0).fieldTradeUsed).toBe(false);
    r = ok(r, 'p0', { type: 'fieldTrade', handCardId: extra.id, fieldCardId: r.field[0].id });
    expect(P(r, 0).fieldTradeUsed).toBe(true);
  });

  it('exige elegir el número correcto de cartas', () => {
    const s = blank();
    const card = act('take2');
    P(s, 0).hand = [card];
    s.field = [sheep('dino'), sheep('ninja'), sheep('chef')];
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'fieldCards', cardIds: [s.field[0].id] } })).toMatch(/Elige 2/);
  });
});

describe('Renovar (Restock)', () => {
  it('opción mano: descarta la mano, roba 5 y termina el turno sin robo extra', () => {
    const s = blank();
    const card = act('restock');
    P(s, 0).hand = [card, sheep('dino'), act('steal')];
    s.deck = Array.from({ length: 8 }, () => sheep('chef'));
    s.deck = [sheep('ninja'), sheep('ninja'), sheep('ninja'), ...s.deck.slice(3)];
    let r = play(s, 'p0', { type: 'playAction', cardId: card.id });
    expect(r.phase).toBe('choice');
    expect(r.awaitingChoice!.kind).toBe('restock');
    r = ok(r, 'p0', { type: 'answerChoice', answer: { option: 'hand' } });
    // 5 robadas: 3 chef forman rebaño y quedan 2 en mano
    const p0 = P(r, 0);
    expect(p0.hand.length + p0.flocks.reduce((n, f) => n + f.cards.length, 0)).toBe(5);
    expect(r.current).toBe(1);
    expect(r.deck).toHaveLength(3);
    expect(r.discard).toHaveLength(3); // dino, steal, restock
  });

  it('opción Campo: descarta y repone el Campo sin terminar el turno', () => {
    const s = blank();
    const card = act('restock');
    P(s, 0).hand = [card];
    const old = [sheep('dino'), sheep('ninja'), sheep('chef')];
    s.field = [...old];
    s.deck = [sheep('robot'), sheep('robot'), sheep('astro')];
    let r = play(s, 'p0', { type: 'playAction', cardId: card.id });
    r = ok(r, 'p0', { type: 'answerChoice', answer: { option: 'field' } });
    expect(r.current).toBe(0);
    expect(r.phase).toBe('turn');
    expect(r.field.map((c) => c.subtype).sort()).toEqual(['astro', 'robot', 'robot']);
    expect(r.discard.map((c) => c.id)).toEqual(expect.arrayContaining(old.map((c) => c.id)));
  });

  it('repone de una en una: si sale un depredador se resuelve y se rellena el hueco', () => {
    const s = blank();
    const card = act('restock');
    P(s, 0).hand = [card];
    P(s, 1).flocks = [flock('dino', true)];
    s.field = [sheep('dino'), sheep('ninja'), sheep('chef')];
    // arriba del mazo (final del array): robot, depredador, astro, vampire
    s.deck = [sheep('vampire'), sheep('astro'), atk('bear'), sheep('robot')];
    let r = play(s, 'p0', { type: 'playAction', cardId: card.id });
    r = ok(r, 'p0', { type: 'answerChoice', answer: { option: 'field' } });
    expect(r.field.map((c) => c.subtype)).toEqual(['robot', 'astro', 'vampire']);
    expect(P(r, 1).flocks).toHaveLength(0); // el rebaño delatado cayó
    expect(r.lastAttack?.attackId).toBe('bear');
  });
});

describe('Arrastre (Yank)', () => {
  it('se lleva un rebaño de un rival con más rebaños', () => {
    const s = blank();
    const card = act('raid');
    P(s, 0).hand = [card];
    P(s, 1).flocks = [flock('dino'), flock('ninja')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'ninja' } });
    expect(P(r, 0).flocks.map((f) => f.type)).toEqual(['ninja']);
    expect(P(r, 1).flocks.map((f) => f.type)).toEqual(['dino']);
  });

  it('no puede tomar a quien no tiene más rebaños', () => {
    const s = blank();
    const card = act('raid');
    P(s, 0).hand = [card];
    P(s, 0).flocks = [flock('chef')];
    P(s, 1).flocks = [flock('dino')];
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } })).toMatch(
      /no tiene más rebaños/,
    );
  });

  it('no puede tomar un tipo que ya tiene', () => {
    const s = blank();
    const card = act('raid');
    P(s, 0).hand = [card];
    P(s, 0).flocks = [flock('dino')];
    P(s, 1).flocks = [flock('dino'), flock('ninja')];
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } })).toMatch(
      /Ya tienes/,
    );
  });

  it('el Delatar viaja con el rebaño', () => {
    const s = blank();
    const card = act('raid');
    P(s, 0).hand = [card];
    P(s, 1).flocks = [flock('dino', true)];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } });
    expect(P(r, 0).flocks[0].exposedBy).not.toBeNull();
  });
});

describe('Doble Arrastre', () => {
  it('toma un rebaño de cualquiera sin importar el conteo', () => {
    const s = blank();
    const [a, b] = [act('raid'), act('raid')];
    P(s, 0).hand = [a, b];
    P(s, 0).flocks = [flock('chef'), flock('robot')];
    P(s, 1).flocks = [flock('dino')];
    const r = play(s, 'p0', { type: 'doubleYank', cardIds: [a.id, b.id], target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } });
    expect(P(r, 0).flocks).toHaveLength(3);
    expect(P(r, 1).flocks).toHaveLength(0);
    expect(r.discard.map((c) => c.id)).toEqual(expect.arrayContaining([a.id, b.id]));
  });

  it('si lo cancelan, ambas cartas van al descarte', () => {
    const s = blank();
    const [a, b] = [act('raid'), act('raid')];
    const no = act('cancel');
    P(s, 0).hand = [a, b];
    P(s, 1).hand = [no];
    P(s, 1).flocks = [flock('dino')];
    let r = ok(s, 'p0', { type: 'doubleYank', cardIds: [a.id, b.id], target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } });
    r = ok(r, 'p1', { type: 'niceTry', cardId: no.id });
    r = allPass(r);
    expect(P(r, 1).flocks).toHaveLength(1);
    expect(r.discard.map((c) => c.id).sort()).toEqual([a.id, b.id, no.id].sort());
  });
});

describe('Escarbar (Dig)', () => {
  it('recupera una carta del descarte', () => {
    const s = blank();
    const card = act('dig');
    const target = sheep('pirate');
    P(s, 0).hand = [card];
    s.discard = [target, act('steal')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'discardCard', cardId: target.id } });
    expect(P(r, 0).hand.map((c) => c.id)).toEqual([target.id]);
  });

  it('no puede recuperar depredadores', () => {
    const s = blank();
    const card = act('dig');
    const w = atk('wolf');
    P(s, 0).hand = [card];
    s.discard = [w];
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'discardCard', cardId: w.id } })).toMatch(/depredadores/);
  });
});

describe('Delatar (Expose)', () => {
  it('se coloca sobre un rebaño rival', () => {
    const s = blank();
    const card = act('expose');
    P(s, 0).hand = [card];
    P(s, 1).flocks = [flock('dino')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } });
    expect(P(r, 1).flocks[0].exposedBy?.id).toBe(card.id);
    expect(r.discard).toHaveLength(0);
  });

  it('no se puede delatar uno ya delatado ni uno propio', () => {
    const s = blank();
    const card = act('expose');
    P(s, 0).hand = [card];
    P(s, 0).flocks = [flock('chef')];
    P(s, 1).flocks = [flock('dino', true)];
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } })).toMatch(
      /ya está delatado/,
    );
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p0', flockType: 'chef' } })).toMatch(
      /rivales/,
    );
  });

  it('el afectado paga 2 cartas cualesquiera en su turno para quitarlo, sin ventana de respuesta', () => {
    const s = blank();
    const [x, y] = [sheep('dino'), act('dig')];
    P(s, 0).hand = [x, y];
    P(s, 0).flocks = [flock('chef', true)];
    const r = ok(s, 'p0', { type: 'payExpose', payCardIds: [x.id, y.id], flockType: 'chef' });
    expect(r.phase).toBe('turn');
    expect(P(r, 0).flocks[0].exposedBy).toBeNull();
    expect(r.discard).toHaveLength(3);
  });

  it('no se puede pagar fuera del propio turno', () => {
    const s = blank();
    const [x, y] = [sheep('dino'), act('dig')];
    P(s, 1).hand = [x, y];
    P(s, 1).flocks = [flock('chef', true)];
    expect(bad(s, 'p1', { type: 'payExpose', payCardIds: [x.id, y.id], flockType: 'chef' })).toMatch(/No es tu turno/);
  });
});

describe('¡Ni hablar! (Nice Try)', () => {
  it('cancela una Acción rival; ambas cartas van al descarte', () => {
    const s = blank();
    const card = act('steal');
    const no = act('cancel');
    P(s, 0).hand = [card];
    P(s, 1).hand = [no, sheep('dino')];
    let r = ok(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
    expect(r.phase).toBe('response');
    r = ok(r, 'p1', { type: 'niceTry', cardId: no.id });
    r = allPass(r);
    expect(P(r, 1).hand).toHaveLength(1);
    expect(P(r, 0).hand).toHaveLength(0);
    expect(r.discard.map((c) => c.id).sort()).toEqual([card.id, no.id].sort());
  });

  it('no se puede jugar como Acción en tu turno', () => {
    const s = blank();
    const no = act('cancel');
    P(s, 0).hand = [no];
    expect(bad(s, 'p0', { type: 'playAction', cardId: no.id })).toMatch(/cancelar/);
  });

  it('no cancela compras, intercambios ni pagos de Delatar (no abren ventana)', () => {
    const s = blank();
    const [a, b, c] = [sheep('dino'), sheep('dino'), sheep('ninja')];
    P(s, 0).hand = [a, b, c];
    P(s, 1).hand = [act('cancel')];
    s.field = [sheep('chef'), sheep('robot'), sheep('astro')];
    s.deck = [sheep('pirate'), sheep('pirate')];
    let r = ok(s, 'p0', { type: 'buy', payCardIds: [a.id, b.id], fieldCardId: s.field[0].id });
    expect(r.phase).toBe('turn');
    r = ok(r, 'p0', { type: 'fieldTrade', handCardId: c.id, fieldCardId: r.field[0].id });
    expect(r.phase).toBe('turn');
    expect(bad(r, 'p1', { type: 'niceTry', cardId: P(r, 1).hand[0].id })).toMatch(/No hay ninguna Acción/);
  });
});

describe('Roba 2 (Draw 2)', () => {
  it('roba 2 sin terminar el turno', () => {
    const s = blank();
    const card = act('draw2');
    P(s, 0).hand = [card];
    s.deck = [sheep('dino'), sheep('ninja'), sheep('chef')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id });
    expect(P(r, 0).hand.map((c) => c.subtype).sort()).toEqual(['chef', 'ninja']);
    expect(r.current).toBe(0);
  });

  it('si sale un depredador se resuelve y se roba reemplazo', () => {
    const s = blank();
    const card = act('draw2');
    P(s, 0).hand = [card];
    s.deck = ['robot', 'astro', 'pirate', 'vampire', 'ninja'].map(sheep);
    s.deck.push(atk('bear'), sheep('chef'));
    // chef; luego el Oso: todos roban 1 (p0 ninja, p1 vampire, p2 pirate) y p0 roba el reemplazo (astro)
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id });
    expect(P(r, 0).hand.map((c) => c.subtype)).toEqual(['chef', 'ninja', 'astro']);
    expect(P(r, 1).hand.map((c) => c.subtype)).toEqual(['vampire']);
    expect(r.discard.some((c) => c.kind === 'attack')).toBe(true);
  });
});

describe('Birlar (Steal)', () => {
  it('toma una carta al azar de un rival', () => {
    const s = blank();
    const card = act('steal');
    P(s, 0).hand = [card];
    P(s, 1).hand = [sheep('dino'), sheep('ninja'), sheep('chef')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
    expect(P(r, 0).hand).toHaveLength(1);
    expect(P(r, 1).hand).toHaveLength(2);
    // el resto de jugadores no ve qué carta fue
    const p2log = r.log.filter((e) => !e.only || e.only.includes('p2')).map((e) => e.text).join('\n');
    expect(p2log).not.toMatch(/Te llevaste/);
  });

  it('es determinista con la misma semilla', () => {
    const make = () => {
      const s = blank();
      s.players[0].hand = [{ id: 'st', kind: 'action', subtype: 'steal' }];
      s.players[1].hand = ['a', 'b', 'c', 'd'].map((id) => ({ id, kind: 'sheep' as const, subtype: 'dino' }));
      return play(s, 'p0', { type: 'playAction', cardId: 'st', target: { kind: 'player', playerId: 'p1' } });
    };
    expect(make().players[0].hand[0].id).toBe(make().players[0].hand[0].id);
  });

  it('no se puede contra un rival sin cartas', () => {
    const s = blank();
    const card = act('steal');
    P(s, 0).hand = [card];
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } })).toMatch(/no tiene cartas/);
  });
});

describe('Pásamela (Gimme)', () => {
  it('nombrando una carta que el rival tiene: se la da', () => {
    const s = blank();
    const card = act('request');
    P(s, 0).hand = [card];
    P(s, 1).hand = [sheep('dino'), sheep('ninja')];
    const r = play(s, 'p0', {
      type: 'playAction',
      cardId: card.id,
      target: { kind: 'request', playerId: 'p1', mode: 'name', named: { kind: 'sheep', subtype: 'ninja' } },
    });
    expect(P(r, 0).hand.map((c) => c.subtype)).toEqual(['ninja']);
  });

  it('nombrando una carta que el rival no tiene: se pierde', () => {
    const s = blank();
    const card = act('request');
    P(s, 0).hand = [card];
    P(s, 1).hand = [sheep('dino')];
    const r = play(s, 'p0', {
      type: 'playAction',
      cardId: card.id,
      target: { kind: 'request', playerId: 'p1', mode: 'name', named: { kind: 'sheep', subtype: 'chef' } },
    });
    expect(P(r, 0).hand).toHaveLength(0);
    expect(P(r, 1).hand).toHaveLength(1);
    expect(r.discard.map((c) => c.id)).toContain(card.id);
  });

  it('dejando elegir al rival: el rival elige qué dar', () => {
    const s = blank();
    const card = act('request');
    const [d, n] = [sheep('dino'), sheep('ninja')];
    P(s, 0).hand = [card];
    P(s, 1).hand = [d, n];
    let r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'request', playerId: 'p1', mode: 'choose' } });
    expect(r.phase).toBe('choice');
    expect(bad(r, 'p0', { type: 'answerChoice', answer: { cardIds: [d.id] } })).toMatch(/no es tuya/);
    r = ok(r, 'p1', { type: 'answerChoice', answer: { cardIds: [d.id] } });
    expect(P(r, 0).hand.map((c) => c.id)).toEqual([d.id]);
    expect(r.phase).toBe('turn');
  });
});

describe('Tirón (Yoink)', () => {
  it('arranca la carta de arriba; el resto vuelve a la mano del dueño', () => {
    const s = blank();
    const card = act('snatch');
    P(s, 0).hand = [card];
    const f = flock('dino', true);
    const top = f.cards[2];
    P(s, 1).flocks = [f];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'snatch', playerId: 'p1', flockType: 'dino', mode: 'card' } });
    expect(P(r, 0).hand.map((c) => c.id)).toEqual([top.id]);
    expect(P(r, 1).hand).toHaveLength(2);
    expect(P(r, 1).flocks).toHaveLength(0);
    expect(r.discard.some((c) => c.subtype === 'expose')).toBe(true);
  });

  it('quita un Delatar, incluso de un rebaño propio', () => {
    const s = blank();
    const card = act('snatch');
    P(s, 0).hand = [card];
    P(s, 0).flocks = [flock('chef', true)];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'snatch', playerId: 'p0', flockType: 'chef', mode: 'expose' } });
    expect(P(r, 0).flocks[0].exposedBy).toBeNull();
  });

  it('tras el Tirón se revisa si alguien forma rebaño', () => {
    const s = blank();
    const card = act('snatch');
    P(s, 0).hand = [card, sheep('dino'), sheep('dino')];
    P(s, 1).flocks = [flock('dino')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'snatch', playerId: 'p1', flockType: 'dino', mode: 'card' } });
    expect(P(r, 0).flocks.map((f) => f.type)).toEqual(['dino']);
  });
});

describe('Acciones de turno', () => {
  it('comprar: 2 cartas iguales por 1 del Campo, ilimitado, y se repone', () => {
    const s = blank();
    const hand = [sheep('dino'), sheep('dino'), act('dig'), act('dig')];
    P(s, 0).hand = [...hand];
    s.field = [sheep('chef'), sheep('robot'), sheep('astro')];
    s.deck = [sheep('pirate'), sheep('vampire')];
    let r = ok(s, 'p0', { type: 'buy', payCardIds: [hand[0].id, hand[1].id], fieldCardId: s.field[0].id });
    r = ok(r, 'p0', { type: 'buy', payCardIds: [hand[2].id, hand[3].id], fieldCardId: r.field[0].id });
    expect(P(r, 0).hand.map((c) => c.subtype).sort()).toEqual(['chef', 'robot']);
    expect(r.field).toHaveLength(3);
  });

  it('comprar exige 2 cartas iguales', () => {
    const s = blank();
    const hand = [sheep('dino'), sheep('ninja')];
    P(s, 0).hand = hand;
    s.field = [sheep('chef')];
    expect(bad(s, 'p0', { type: 'buy', payCardIds: [hand[0].id, hand[1].id], fieldCardId: s.field[0].id })).toMatch(/iguales/);
  });

  it('intercambio con el Campo: máximo una vez por turno', () => {
    const s = blank();
    const [a, b] = [sheep('dino'), sheep('ninja')];
    P(s, 0).hand = [a, b];
    s.field = [sheep('chef'), sheep('robot')];
    const r = ok(s, 'p0', { type: 'fieldTrade', handCardId: a.id, fieldCardId: s.field[0].id });
    expect(r.field[0].id).toBe(a.id);
    expect(bad(r, 'p0', { type: 'fieldTrade', handCardId: b.id, fieldCardId: r.field[1].id })).toMatch(/Ya intercambiaste/);
  });

  it('rebaño comodín: 5 ovejas distintas, solo una por jugador', () => {
    const s = blank();
    const five = ['dino', 'ninja', 'chef', 'robot', 'astro'].map(sheep);
    const five2 = ['dino', 'ninja', 'chef', 'robot', 'pirate'].map(sheep);
    P(s, 0).hand = [...five, ...five2];
    const r = ok(s, 'p0', { type: 'playWildFlock', cardIds: five.map((c) => c.id) });
    expect(P(r, 0).flocks[0]).toMatchObject({ type: 'wild', wild: true });
    expect(bad(r, 'p0', { type: 'playWildFlock', cardIds: five2.map((c) => c.id) })).toMatch(/Ya tienes/);
  });

  it('rebaño comodín: exige tipos distintos y solo en tu turno', () => {
    const s = blank();
    const bad5 = ['dino', 'dino', 'chef', 'robot', 'astro'].map(sheep);
    P(s, 0).hand = bad5;
    expect(bad(s, 'p0', { type: 'playWildFlock', cardIds: bad5.map((c) => c.id) })).toMatch(/distintos/);
    const good = ['dino', 'ninja', 'chef', 'robot', 'astro'].map(sheep);
    P(s, 1).hand = good;
    expect(bad(s, 'p1', { type: 'playWildFlock', cardIds: good.map((c) => c.id) })).toMatch(/No es tu turno/);
  });

  it('el rebaño comodín se puede robar y delatar', () => {
    const s = blank();
    const [e, r1] = [act('expose'), act('raid')];
    P(s, 0).hand = [e];
    P(s, 2).hand = [r1];
    P(s, 1).flocks = [
      { type: 'wild', wild: true, exposedBy: null, cards: ['dino', 'ninja', 'chef', 'robot', 'astro'].map(sheep) },
    ];
    let r = play(s, 'p0', { type: 'playAction', cardId: e.id, target: { kind: 'flock', playerId: 'p1', flockType: 'wild' } });
    expect(P(r, 1).flocks[0].exposedBy).not.toBeNull();
    r = ok(r, 'p0', { type: 'endTurn' });
    r = play(r, 'p1', { type: 'endTurn' });
    r = play(r, 'p2', { type: 'playAction', cardId: r1.id, target: { kind: 'flock', playerId: 'p1', flockType: 'wild' } });
    expect(P(r, 2).flocks[0].type).toBe('wild');
  });

  it('fin del turno: roba 1, sin límite de mano, y pasa el turno', () => {
    const s = blank();
    P(s, 0).hand = Array.from({ length: 12 }, (_, i) => (i % 2 ? act('dig') : act('steal')));
    s.deck = [sheep('chef')];
    const r = ok(s, 'p0', { type: 'endTurn' });
    expect(P(r, 0).hand).toHaveLength(13);
    expect(r.current).toBe(1);
  });
});
