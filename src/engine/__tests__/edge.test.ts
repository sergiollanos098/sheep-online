// Casos borde listados en la spec, preparación, victoria e información oculta.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, makeConfig } from '../config';
import { totalCardCount } from '../deck';
import { addPlayer, applyIntent, createLobby, startGame, tick } from '../reducer';
import { viewFor } from '../view';
import { NOW, P, act, allCardIds, allPass, atk, bad, blank, countCards, flock, golden, ok, play, sheep } from './helpers';

describe('Preparación', () => {
  function started(n: number, cfg = DEFAULT_CONFIG, seed = 7) {
    let s = createLobby({ id: 'p0', name: 'Ana' }, cfg);
    for (let i = 1; i < n; i++) {
      const r = addPlayer(s, { id: `p${i}`, name: `J${i}` });
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    const r = startGame(s, seed, NOW);
    if (!r.ok) throw new Error(r.error);
    return r.state;
  }

  it('142 cartas: 72 ovejas, 64 Acciones y 6 depredadores', () => {
    expect(totalCardCount(DEFAULT_CONFIG)).toBe(142);
    const s = started(4);
    const ids = allCardIds(s);
    expect(ids).toHaveLength(142);
    expect(new Set(ids).size).toBe(142);
  });

  it('reparte 5 por jugador, 3 al Campo, y ningún depredador en manos ni Campo', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = started(4, DEFAULT_CONFIG, seed);
      for (const p of s.players) {
        expect(p.hand.length + p.flocks.reduce((n, f) => n + f.cards.length, 0)).toBe(5);
        expect(p.hand.some((c) => c.kind === 'attack')).toBe(false);
      }
      expect(s.field).toHaveLength(3);
      expect(s.field.some((c) => c.kind === 'attack')).toBe(false);
      expect(s.deck.filter((c) => c.kind === 'attack')).toHaveLength(6);
    }
  });

  it('Ovejas Doradas: se quitan si no se usa la regla y se añaden si se usa', () => {
    expect(allCardIds(started(3)).some((id) => id.startsWith('g-'))).toBe(false);
    const s = started(3, makeConfig({ useGolden: true }));
    expect(allCardIds(s)).toHaveLength(145);
  });

  it('exige entre 2 y 6 jugadores', () => {
    const s = createLobby({ id: 'p0', name: 'Ana' });
    const r = startGame(s, 1);
    expect(r.ok).toBe(false);
    let full = s;
    for (let i = 1; i < 6; i++) full = (addPlayer(full, { id: `p${i}`, name: `J${i}` }) as { ok: true; state: typeof s }).state;
    expect(addPlayer(full, { id: 'p6', name: 'Sobra' }).ok).toBe(false);
  });

  it('es determinista con la misma semilla', () => {
    expect(started(4, DEFAULT_CONFIG, 99)).toEqual(started(4, DEFAULT_CONFIG, 99));
  });
});

describe('Rebaños automáticos', () => {
  it('3 iguales se bajan solas tras Birlar', () => {
    const s = blank();
    const card = act('steal');
    P(s, 1).hand = [card, sheep('dino'), sheep('dino')];
    P(s, 2).hand = [sheep('dino')];
    s.current = 1;
    const r = play(s, 'p1', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p2' } });
    expect(P(r, 1).flocks.map((f) => f.type)).toEqual(['dino']);
    expect(P(r, 1).hand).toHaveLength(0);
  });

  it('forma rebaño en turno ajeno tras recibir un pase de depredador', () => {
    const s = blank();
    const a = sheep('ninja');
    P(s, 0).hand = [a];
    P(s, 2).hand = [sheep('ninja'), sheep('ninja'), sheep('chef')];
    s.deck = [sheep('robot'), atk('fox')]; // derecha: p0 pasa a p2, p2 pasa a p1
    let r = ok(s, 'p0', { type: 'endTurn' });
    r = ok(r, 'p0', { type: 'answerChoice', answer: { cardIds: [a.id] } });
    r = ok(r, 'p2', { type: 'answerChoice', answer: { cardIds: [P(r, 2).hand.find((x) => x.subtype === 'chef')!.id] } });
    expect(P(r, 2).flocks.map((f) => f.type)).toEqual(['ninja']);
    expect(P(r, 1).hand.map((x) => x.subtype)).toEqual(['chef']);
  });

  it('forma rebaño en turno ajeno al recibir con Pásamela', () => {
    const s = blank();
    const card = act('request');
    P(s, 0).hand = [card, sheep('chef'), sheep('chef')];
    P(s, 1).hand = [sheep('chef')];
    const r = play(s, 'p0', {
      type: 'playAction',
      cardId: card.id,
      target: { kind: 'request', playerId: 'p1', mode: 'name', named: { kind: 'sheep', subtype: 'chef' } },
    });
    expect(P(r, 0).flocks.map((f) => f.type)).toEqual(['chef']);
  });

  it('solo un rebaño por tipo: las copias extra se quedan en la mano', () => {
    const s = blank();
    P(s, 0).flocks = [flock('dino')];
    P(s, 0).hand = [sheep('dino'), sheep('dino')];
    s.deck = [sheep('dino')];
    const r = ok(s, 'p0', { type: 'endTurn' });
    expect(P(r, 0).flocks).toHaveLength(1);
    expect(P(r, 0).hand).toHaveLength(3);
  });

  it('si te quitan el rebaño y tienes 3 iguales en mano, se forma otro', () => {
    const s = blank();
    const card = act('raid');
    P(s, 0).hand = [card];
    P(s, 1).flocks = [flock('dino'), flock('ninja')];
    P(s, 1).hand = [sheep('dino'), sheep('dino'), sheep('dino')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'dino' } });
    expect(P(r, 1).flocks.map((f) => f.type).sort()).toEqual(['dino', 'ninja']);
  });
});

describe('Conteo para Arrastre', () => {
  it('un rebaño delatado cuenta al comparar: 3 (uno delatado) vs 3 no permite Arrastre', () => {
    const s = blank();
    const card = act('raid');
    P(s, 0).hand = [card];
    P(s, 0).flocks = [flock('dino', true), flock('ninja'), flock('chef')];
    P(s, 1).flocks = [flock('robot'), flock('astro'), flock('pirate')];
    expect(bad(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'flock', playerId: 'p1', flockType: 'robot' } })).toMatch(
      /no tiene más rebaños/,
    );
  });
});

describe('Cadenas de cancelación', () => {
  it('se resuelven en pila: 1 cancela, 2 restauran, 3 cancelan', () => {
    const run = (n: number) => {
      const s = blank();
      const card = act('steal');
      P(s, 0).hand = [card, act('cancel'), act('cancel')];
      P(s, 1).hand = [act('cancel'), act('cancel'), sheep('dino')];
      let r = ok(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
      for (let i = 0; i < n; i++) {
        const who = i % 2 === 0 ? 'p1' : 'p0';
        const c = P(r, i % 2 === 0 ? 1 : 0).hand.find((x) => x.subtype === 'cancel')!;
        r = ok(r, who, { type: 'niceTry', cardId: c.id });
      }
      r = allPass(r);
      return r;
    };
    const one = run(1);
    expect(P(one, 0).hand.filter((c) => c.subtype !== 'cancel')).toHaveLength(0);
    const two = run(2);
    expect(P(two, 1).hand).toHaveLength(1); // le birlaron una carta
    const three = run(3);
    expect(P(three, 1).hand).toHaveLength(1); // le quedan dino... y no le birlaron
    expect(P(three, 1).hand[0].subtype).toBe('dino');
    // todas las cartas jugadas terminan en el descarte
    expect(three.discard).toHaveLength(4);
  });

  it('quien jugó la última cancelación no puede responderse a sí mismo', () => {
    const s = blank();
    const card = act('steal');
    P(s, 0).hand = [card];
    P(s, 1).hand = [act('cancel'), act('cancel')];
    let r = ok(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
    expect(bad(r, 'p0', { type: 'passResponse' })).toMatch(/No te toca/);
    r = ok(r, 'p1', { type: 'niceTry', cardId: P(r, 1).hand[0].id });
    expect(bad(r, 'p1', { type: 'niceTry', cardId: P(r, 1).hand[0].id })).toMatch(/No puedes/);
  });

  it('la ventana se resuelve sola al vencer el plazo (perezosamente)', () => {
    const s = blank();
    const card = act('steal');
    P(s, 0).hand = [card];
    P(s, 1).hand = [sheep('dino')];
    const r = ok(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
    expect(tick(r, NOW + 1000).changed).toBe(false);
    const later = tick(r, NOW + r.config.responseWindowMs);
    expect(later.state.phase).toBe('turn');
    expect(P(later.state, 0).hand).toHaveLength(1);
  });

  it('una cancelación reinicia el plazo', () => {
    const s = blank();
    const card = act('steal');
    P(s, 0).hand = [card];
    P(s, 1).hand = [act('cancel'), sheep('dino')];
    let r = ok(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
    r = ok(r, 'p1', { type: 'niceTry', cardId: P(r, 1).hand[0].id }, NOW + 5000);
    expect(r.pending!.deadline).toBe(NOW + 5000 + r.config.responseWindowMs);
  });

  it('autoPassIfNoCancel: quien no tiene cancelación no frena la partida', () => {
    const s = blank(3, { autoPassIfNoCancel: true });
    const card = act('steal');
    P(s, 0).hand = [card];
    P(s, 1).hand = [sheep('dino')];
    const r = ok(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
    expect(r.phase).toBe('turn');
  });
});

describe('Efecto secundario sin cartas', () => {
  it('quien no tiene cartas no pasa nada, pero sí recibe', () => {
    const s = blank();
    const a = sheep('dino');
    P(s, 2).hand = [a]; // p2 pasa a la izquierda: p0
    s.deck = [sheep('robot'), atk('wolf')];
    let r = ok(s, 'p0', { type: 'endTurn' });
    expect(r.awaitingChoice!.playerIds).toEqual(['p2']);
    r = ok(r, 'p2', { type: 'answerChoice', answer: { cardIds: [a.id] } });
    expect(P(r, 0).hand.map((c) => c.id)).toContain(a.id);
    expect(P(r, 2).hand).toHaveLength(0);
  });
});

describe('Victoria', () => {
  it('gana con los rebaños requeridos (5 con 3 jugadores)', () => {
    const s = blank();
    P(s, 0).flocks = ['dino', 'ninja', 'chef', 'robot'].map((t) => flock(t));
    P(s, 0).hand = [sheep('astro'), sheep('astro')];
    s.deck = [sheep('astro')];
    const r = ok(s, 'p0', { type: 'endTurn' });
    expect(r.phase).toBe('finished');
    expect(r.winner).toBe('p0');
  });

  it('con 4 jugadores bastan 4 rebaños; con 6, 3', () => {
    const s4 = blank(4);
    P(s4, 0).flocks = ['dino', 'ninja', 'chef'].map((t) => flock(t));
    P(s4, 0).hand = [sheep('astro'), sheep('astro')];
    s4.deck = [sheep('astro')];
    expect(ok(s4, 'p0', { type: 'endTurn' }).winner).toBe('p0');
    const s6 = blank(6);
    P(s6, 0).flocks = ['dino', 'ninja'].map((t) => flock(t));
    P(s6, 0).hand = [sheep('astro'), sheep('astro')];
    s6.deck = [sheep('astro')];
    expect(ok(s6, 'p0', { type: 'endTurn' }).winner).toBe('p0');
  });

  it('un rebaño delatado impide ganar hasta pagar el Delatar', () => {
    const s = blank();
    P(s, 0).flocks = [flock('dino', true), ...['ninja', 'chef', 'robot', 'astro'].map((t) => flock(t))];
    const pay = [act('dig'), act('dig')];
    P(s, 0).hand = [...pay];
    s.deck = [sheep('pirate'), sheep('pirate')];
    let r = ok(s, 'p0', { type: 'endTurn' });
    expect(r.winner).toBeNull();
    r = ok(r, 'p1', { type: 'endTurn' });
    r = ok(r, 'p2', { type: 'endTurn' });
    r = ok(r, 'p0', { type: 'payExpose', payCardIds: [pay[0].id, pay[1].id], flockType: 'dino' });
    expect(r.winner).toBe('p0');
    expect(applyIntent(r, 'p1', { type: 'endTurn' }).ok).toBe(false);
  });

  it('Ovejas Doradas: juntar las 3 da la victoria inmediata', () => {
    const s = blank(3, { useGolden: true });
    P(s, 0).hand = [golden(), golden()];
    s.deck = [golden()];
    const r = ok(s, 'p0', { type: 'endTurn' });
    expect(r.winner).toBe('p0');
  });
});

describe('Mazo vacío', () => {
  it('baraja el descarte como nuevo mazo', () => {
    const s = blank();
    s.discard = [sheep('dino'), sheep('ninja')];
    const r = ok(s, 'p0', { type: 'endTurn' });
    expect(P(r, 0).hand).toHaveLength(1);
    expect(r.discard).toHaveLength(0);
    expect(r.deck).toHaveLength(1);
  });

  it('si el descarte también está vacío, el robo no ocurre', () => {
    const s = blank();
    const r = ok(s, 'p0', { type: 'endTurn' });
    expect(P(r, 0).hand).toHaveLength(0);
    expect(r.current).toBe(1);
  });

  it('un descarte con solo depredadores no se baraja (no hay bucle infinito)', () => {
    const s = blank();
    s.deck = [atk('bear')];
    const r = ok(s, 'p0', { type: 'endTurn' });
    expect(r.discard.map((c) => c.subtype)).toEqual(['bear']);
    expect(r.current).toBe(1);
  });
});

describe('Información oculta (viewFor)', () => {
  it('no incluye manos ajenas, el mazo ni el RNG', () => {
    const s = blank();
    P(s, 0).hand = [sheep('dino')];
    P(s, 1).hand = [sheep('ninja'), act('steal')];
    s.deck = [sheep('chef'), sheep('robot')];
    const v = viewFor(s, 'p0');
    const json = JSON.stringify(v);
    for (const c of [...P(s, 1).hand, ...s.deck]) expect(json).not.toContain(c.id);
    expect(json).not.toContain('"rng"');
    expect(json).not.toContain('"seed"');
    expect(v.hand.map((c) => c.subtype)).toEqual(['dino']);
    expect(v.players[1].handCount).toBe(2);
    expect(v.deckCount).toBe(2);
  });

  it('oculta las respuestas ajenas a una elección y los avisos privados', () => {
    const s = blank();
    const card = act('steal');
    P(s, 0).hand = [card];
    P(s, 1).hand = [sheep('ninja')];
    const r = play(s, 'p0', { type: 'playAction', cardId: card.id, target: { kind: 'player', playerId: 'p1' } });
    const v2 = viewFor(r, 'p2');
    expect(v2.log.join('\n')).not.toMatch(/Oveja Ninja/);
    expect(viewFor(r, 'p0').log.join('\n')).toMatch(/Te llevaste: Oveja Ninja/);
  });
});

describe('Conservación de cartas', () => {
  it('ninguna intención crea ni destruye cartas', () => {
    const s = blank();
    P(s, 0).hand = [act('take2'), act('draw2'), sheep('dino'), sheep('dino')];
    P(s, 1).hand = [act('cancel')];
    s.field = [sheep('chef'), sheep('robot'), sheep('astro')];
    s.deck = [sheep('pirate'), sheep('vampire'), sheep('ninja'), atk('wolf'), sheep('robot')];
    const before = countCards(s);
    // Roba 2: robot, luego el Lobo (pase a la izquierda) y el reemplazo
    let r = play(s, 'p0', { type: 'playAction', cardId: P(s, 0).hand[1].id });
    expect(r.phase).toBe('choice');
    expect(countCards(r)).toBe(before);
    r = ok(r, 'p0', { type: 'answerChoice', answer: { cardIds: [P(r, 0).hand.find((c) => c.subtype === 'take2')!.id] } });
    r = ok(r, 'p1', { type: 'answerChoice', answer: { cardIds: [P(r, 1).hand[0].id] } });
    expect(countCards(r)).toBe(before);
    r = ok(r, 'p0', { type: 'buy', payCardIds: [P(s, 0).hand[2].id, P(s, 0).hand[3].id], fieldCardId: r.field[0].id });
    expect(countCards(r)).toBe(before);
  });
});
