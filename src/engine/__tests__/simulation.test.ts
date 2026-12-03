// Partidas simuladas de 4 bots aleatorios: deben terminar sin errores en 1.000 semillas.
import { describe, expect, it } from 'vitest';
import { makeRand, botDecide } from '../bot';
import { DEFAULT_CONFIG } from '../config';
import { totalCardCount } from '../deck';
import { addPlayer, applyIntentInPlace, createLobby, startGame, tickInPlace } from '../reducer';
import type { GameState } from '../types';
import { viewFor } from '../view';
import { countCards } from './helpers';

const MAX_STEPS = 20_000;

export function simulate(seed: number, players = 4): { state: GameState; steps: number } {
  let s = createLobby({ id: 'b0', name: 'Bot 0', isBot: true });
  for (let i = 1; i < players; i++) {
    const r = addPlayer(s, { id: `b${i}`, name: `Bot ${i}`, isBot: true });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  let now = 1_000;
  const started = startGame(s, seed, now);
  if (!started.ok) throw new Error(started.error);
  s = started.state;
  const rand = makeRand(seed * 7919 + 1);
  const total = totalCardCount(DEFAULT_CONFIG);
  let steps = 0;
  while (s.phase !== 'finished' && steps < MAX_STEPS) {
    steps++;
    now += 50;
    let acted = false;
    for (const p of s.players) {
      const intent = botDecide(s, p.id, rand);
      if (!intent) continue;
      // Variante sin copia (misma lógica que applyIntent) para que 1.000 partidas tarden segundos.
      const error = applyIntentInPlace(s, p.id, intent, now);
      if (error && (intent.type === 'endTurn' || intent.type === 'passResponse' || intent.type === 'answerChoice'))
        throw new Error(`Semilla ${seed}: intención obligatoria rechazada (${intent.type}): ${error}`);
      if (error) {
        const fallback = applyIntentInPlace(s, p.id, { type: 'endTurn' }, now);
        if (fallback) throw new Error(`Semilla ${seed}: ${fallback}`);
      }
      acted = true;
      break;
    }
    if (!acted) {
      // nadie puede actuar: solo puede ser una ventana que vence
      now += 60_000;
      if (!tickInPlace(s, now)) throw new Error(`Semilla ${seed}: partida bloqueada en fase ${s.phase}`);
    }
    if (countCards(s) !== total) throw new Error(`Semilla ${seed}: hay ${countCards(s)} cartas en vez de ${total} (paso ${steps})`);
    // la vista nunca debe romperse
    if (steps % 10 === 0) viewFor(s, s.players[0].id);
  }
  return { state: s, steps };
}

describe('Simulación con bots aleatorios', () => {
  it('1.000 partidas de 4 jugadores terminan sin errores', () => {
    let finished = 0;
    let totalSteps = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const { state, steps } = simulate(seed);
      totalSteps += steps;
      if (state.phase === 'finished') {
        finished++;
        expect(state.winner).not.toBeNull();
      }
    }
    console.log(`Terminadas con ganador: ${finished}/1000 · pasos medios: ${Math.round(totalSteps / 1000)}`);
    expect(finished).toBe(1000);
  });

  it('también funciona con 2, 3, 5 y 6 jugadores', () => {
    for (const n of [2, 3, 5, 6]) {
      for (let seed = 1; seed <= 50; seed++) expect(simulate(seed, n).state.phase).toBe('finished');
    }
  });
});
