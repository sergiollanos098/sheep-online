// Depredadores (Ataques): uno por efecto secundario, más la destrucción de rebaños delatados.
import { describe, expect, it } from 'vitest';
import { P, act, atk, bad, blank, flock, ok, sheep } from './helpers';

/** p0 termina el turno con el depredador arriba del mazo y `next` debajo (reemplazo). */
function endTurnWith(attackId: string, setup: (s: ReturnType<typeof blank>) => void) {
  const s = blank();
  s.deck = [sheep('pirate'), sheep('vampire'), sheep('robot'), sheep('astro'), atk(attackId)];
  setup(s);
  return ok(s, 'p0', { type: 'endTurn' });
}

describe('Depredador con rebaños delatados', () => {
  it('todos los rebaños delatados van al descarte con su Delatar y no se aplica el efecto', () => {
    const r = endTurnWith('wolf', (s) => {
      P(s, 0).hand = [sheep('dino')];
      P(s, 1).flocks = [flock('dino', true), flock('ninja')];
      P(s, 2).flocks = [flock('chef', true)];
    });
    expect(P(r, 1).flocks.map((f) => f.type)).toEqual(['ninja']);
    expect(P(r, 2).flocks).toHaveLength(0);
    expect(r.discard).toHaveLength(3 + 1 + 3 + 1 + 1); // 2 rebaños + 2 Delatar + depredador
    expect(r.lastAttack).toMatchObject({ attackId: 'wolf', destroyed: 2, effectApplied: false });
    // sin efecto: no hay elección de pase y p0 roba el reemplazo, luego pasa el turno
    expect(r.phase).toBe('turn');
    expect(P(r, 0).hand.map((c) => c.subtype)).toEqual(['dino', 'astro']);
    expect(r.current).toBe(1);
  });

  it('no se puede guardar en la mano ni quedarse en el Campo', () => {
    const r = endTurnWith('wolf', (s) => {
      P(s, 1).flocks = [flock('dino', true)];
    });
    for (const p of r.players) expect(p.hand.some((c) => c.kind === 'attack')).toBe(false);
    expect(r.field.some((c) => c.kind === 'attack')).toBe(false);
  });
});

describe('Efectos secundarios (sin rebaños delatados)', () => {
  it('Lobo: todos pasan 1 carta a la izquierda (al siguiente jugador)', () => {
    const [a, b, c] = [sheep('dino'), sheep('ninja'), sheep('chef')];
    let r = endTurnWith('wolf', (s) => {
      P(s, 0).hand = [a];
      P(s, 1).hand = [b];
      P(s, 2).hand = [c];
    });
    expect(r.phase).toBe('choice');
    expect(r.awaitingChoice).toMatchObject({ kind: 'attackPass', context: { direction: 'left' } });
    r = ok(r, 'p0', { type: 'answerChoice', answer: { cardIds: [a.id] } });
    r = ok(r, 'p1', { type: 'answerChoice', answer: { cardIds: [b.id] } });
    r = ok(r, 'p2', { type: 'answerChoice', answer: { cardIds: [c.id] } });
    expect(P(r, 1).hand.map((x) => x.id)).toEqual([a.id]);
    expect(P(r, 2).hand.map((x) => x.id)).toEqual([b.id]);
    expect(P(r, 0).hand.map((x) => x.id)).toContain(c.id); // más el reemplazo
    expect(r.current).toBe(1);
  });

  it('Zorro: todos pasan 1 carta a la derecha (al jugador anterior)', () => {
    const [a, b, c] = [sheep('dino'), sheep('ninja'), sheep('chef')];
    let r = endTurnWith('fox', (s) => {
      P(s, 0).hand = [a];
      P(s, 1).hand = [b];
      P(s, 2).hand = [c];
    });
    for (const [i, card] of [a, b, c].entries()) r = ok(r, `p${i}`, { type: 'answerChoice', answer: { cardIds: [card.id] } });
    expect(P(r, 2).hand.map((x) => x.id)).toEqual([a.id]);
    expect(P(r, 0).hand.map((x) => x.id)).toContain(b.id);
    expect(P(r, 1).hand.map((x) => x.id)).toEqual([c.id]);
  });

  it('Águila: todos descartan 1 carta a elección', () => {
    const [a, b] = [sheep('dino'), sheep('ninja')];
    let r = endTurnWith('eagle', (s) => {
      P(s, 0).hand = [a, act('dig')];
      P(s, 1).hand = [b];
    });
    expect(r.awaitingChoice!.playerIds).toEqual(['p0', 'p1']); // p2 no tiene cartas
    r = ok(r, 'p0', { type: 'answerChoice', answer: { cardIds: [a.id] } });
    r = ok(r, 'p1', { type: 'answerChoice', answer: { cardIds: [b.id] } });
    expect(r.discard.map((c) => c.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(P(r, 1).hand).toHaveLength(0);
  });

  it('Oso: todos roban 1 carta', () => {
    const r = endTurnWith('bear', () => {});
    expect(r.players.map((p) => p.hand.length)).toEqual([2, 1, 1]); // p0 además roba el reemplazo
  });

  it('Puma: se descarta y repone el Campo', () => {
    const old = [sheep('dino'), sheep('ninja'), sheep('chef')];
    const r = endTurnWith('puma', (s) => {
      s.field = [...old];
      s.deck.unshift(sheep('dad'), sheep('dad'));
    });
    expect(r.field.map((c) => c.id)).not.toEqual(old.map((c) => c.id));
    expect(r.field).toHaveLength(3);
    expect(r.discard.map((c) => c.id)).toEqual(expect.arrayContaining(old.map((c) => c.id)));
  });

  it('Coyote: quien tenga más cartas descarta 2 (los empatados también)', () => {
    const big0 = [sheep('dino'), sheep('ninja'), sheep('chef')];
    const big1 = [act('dig'), act('steal'), act('take2')];
    let r = endTurnWith('coyote', (s) => {
      P(s, 0).hand = [...big0];
      P(s, 1).hand = [...big1];
      P(s, 2).hand = [sheep('robot')];
    });
    expect(r.awaitingChoice).toMatchObject({ kind: 'attackMostDiscard', playerIds: ['p0', 'p1'], count: 2 });
    expect(bad(r, 'p0', { type: 'answerChoice', answer: { cardIds: [big0[0].id] } })).toMatch(/Elige 2/);
    r = ok(r, 'p0', { type: 'answerChoice', answer: { cardIds: [big0[0].id, big0[1].id] } });
    r = ok(r, 'p1', { type: 'answerChoice', answer: { cardIds: [big1[0].id, big1[1].id] } });
    expect(P(r, 1).hand).toHaveLength(1);
    expect(P(r, 2).hand).toHaveLength(1);
  });
});

describe('Robo de reemplazo y Campo', () => {
  it('quien lo robó roba una carta de reemplazo también en el robo de fin de turno', () => {
    const r = endTurnWith('bear', (s) => {
      P(s, 1).flocks = [flock('dino', true)];
    });
    expect(P(r, 0).hand).toHaveLength(1);
    expect(r.current).toBe(1);
  });

  it('si un depredador sale al reponer el Campo, se resuelve y se repone ese hueco', () => {
    const s = blank();
    const [a, b] = [sheep('dino'), sheep('dino')];
    P(s, 0).hand = [a, b];
    P(s, 2).flocks = [flock('chef', true)];
    s.field = [sheep('ninja'), sheep('robot'), sheep('astro')];
    s.deck = [sheep('pirate'), atk('wolf')];
    const r = ok(s, 'p0', { type: 'buy', payCardIds: [a.id, b.id], fieldCardId: s.field[0].id });
    expect(r.field.map((c) => c.subtype)).toEqual(['robot', 'astro', 'pirate']);
    expect(P(r, 2).flocks).toHaveLength(0);
  });

  it('las elecciones vencidas se resuelven al azar en la siguiente petición', async () => {
    const { tick } = await import('../reducer');
    const r = endTurnWith('eagle', (s) => {
      P(s, 1).hand = [sheep('dino')];
    });
    expect(r.phase).toBe('choice');
    const later = tick(r, r.awaitingChoice!.deadline + 1);
    expect(later.changed).toBe(true);
    expect(later.state.phase).toBe('turn');
    expect(P(later.state, 1).hand).toHaveLength(0);
  });
});
