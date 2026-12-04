'use client';
// Modo local (hot seat): una partida en una sola PC, sin red. Opcionalmente con bots.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeConfig } from '@/engine/config';
import { botDecide, makeRand } from '@/engine/bot';
import { applyChat, emptySocial, listInfo, playCommandTarget, socialView, trackEnded, trackUnplayable, type PlayMeta, type Social } from '@/lib/social';
import type { SocialProps } from '@/components/SidePanel';
import { addPlayer, applyIntent, createLobby, eligibleResponders, startGame } from '@/engine/reducer';
import type { GameState, Intent } from '@/engine/types';
import { viewFor } from '@/engine/view';
import { Btn } from '@/components/Modal';
import { Table } from '@/components/Table';

interface Seat {
  name: string;
  bot: boolean;
}

const HOUR = 3_600_000;

/** Quién (humano) tiene que actuar ahora, o null si le toca a un bot o a nadie. */
function humanToAct(s: GameState): string | null {
  const isHuman = (id: string) => !s.players.find((p) => p.id === id)?.isBot;
  if (s.phase === 'choice' && s.awaitingChoice) {
    const c = s.awaitingChoice;
    return c.playerIds.find((id) => !c.answers[id] && isHuman(id)) ?? null;
  }
  if (s.phase === 'response') return eligibleResponders(s).find(isHuman) ?? null;
  if (s.phase === 'turn') {
    const cur = s.players[s.current];
    return cur.isBot ? null : cur.id;
  }
  return null;
}

export default function LocalPage() {
  const [seats, setSeats] = useState<Seat[]>([
    { name: 'Jugador 1', bot: false },
    { name: 'Bot Lana', bot: true },
    { name: 'Bot Copo', bot: true },
  ]);
  const [golden, setGolden] = useState(false);
  const [state, setState] = useState<GameState | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(true);
  const [social, setSocial] = useState<Social>(emptySocial);
  // La búsqueda de /play es asíncrona: al volver se aplica sobre el estado más reciente, no el de antes.
  const socialRef = useRef(social);
  socialRef.current = social;
  const rand = useMemo(() => makeRand(Date.now()), []);
  const stateRef = useRef(state);
  stateRef.current = state;

  function start() {
    const cfg = makeConfig({ useGolden: golden, autoPassIfNoCancel: true, responseWindowMs: HOUR, choiceWindowMs: HOUR });
    let s = createLobby({ id: 'p0', name: seats[0].name.trim() || 'Jugador 1', isBot: seats[0].bot }, cfg);
    seats.slice(1).forEach((seat, i) => {
      const r = addPlayer(s, { id: `p${i + 1}`, name: seat.name.trim() || `Jugador ${i + 2}`, isBot: seat.bot });
      if (r.ok) s = r.state;
    });
    const r = startGame(s, Math.floor(Math.random() * 2 ** 31));
    if (!r.ok) return alert(r.error);
    setState(r.state);
    setViewer(null);
  }

  const humans = state?.players.filter((p) => !p.isBot) ?? [];
  const actor = state ? humanToAct(state) : null;

  // Cambio de perspectiva: si actúa otro humano, se muestra la pantalla de "pasa el dispositivo".
  useEffect(() => {
    if (!state) return;
    if (actor && actor !== viewer) {
      setViewer(actor);
      setRevealed(humans.length <= 1 || viewer === null);
    } else if (!viewer) {
      setViewer(humans[0]?.id ?? state.players[0].id);
    }
  }, [actor, viewer, state, humans]);

  // Bots: actúan solos con una pequeña pausa.
  useEffect(() => {
    if (!state || state.phase === 'finished') return;
    const bot = state.players.find((p) => p.isBot && botDecide(state, p.id, () => 0.5) !== null);
    if (!bot) return;
    const t = setTimeout(() => {
      const s = stateRef.current;
      if (!s) return;
      const intent = botDecide(s, bot.id, rand);
      if (!intent) return;
      let r = applyIntent(s, bot.id, intent);
      if (!r.ok) r = applyIntent(s, bot.id, s.phase === 'response' ? { type: 'passResponse' } : { type: 'endTurn' });
      if (r.ok) setState(r.state);
    }, 700);
    return () => clearTimeout(t);
  }, [state, rand]);

  const onIntent = useCallback(
    async (intent: Intent) => {
      const s = stateRef.current;
      if (!s || !viewer) return 'Sin partida';
      const r = applyIntent(s, viewer, intent);
      if (!r.ok) return r.error;
      setState(r.state);
      return null;
    },
    [viewer],
  );

  // Chat y DJ en local: misma lógica que en la sala online, sin servidor.
  const socialProps = useMemo<SocialProps | undefined>(() => {
    if (!state || !viewer) return undefined;
    const me = state.players.find((p) => p.id === viewer);
    // En local votan las personas (los bots no).
    const voters = state.players.filter((p) => !p.isBot).length;
    return {
      voters,
      social: socialView(social, viewer),
      me: viewer,
      onChat: async (text: string) => {
        // /play necesita al servidor (títulos, búsqueda por nombre, Spotify); el resto se aplica aquí mismo.
        const meta = playCommandTarget(text)
          ? ((await fetch('/api/music/lookup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
              .then((r) => r.json())
              .catch(() => ({}))) as PlayMeta)
          : {};
        const r = applyChat(socialRef.current, { id: viewer, name: me?.name ?? '?' }, text, Date.now(), { ...meta, voters });
        if (!r.ok) return r.error;
        setSocial(r.social);
        return null;
      },
      onTrackEnded: (key: string, pos?: { index: number; last?: boolean }) => {
        setSocial((s) => trackEnded(s, key, Date.now(), pos) ?? s);
      },
      onTrackBlocked: (key: string, index?: number) => {
        setSocial((s) => trackUnplayable(s, key, Date.now(), index) ?? s);
      },
      onListInfo: (key: string, count: number) => {
        setSocial((s) => listInfo(s, key, count, Date.now()) ?? s);
      },
    };
  }, [state, viewer, social]);

  if (!state) {
    return (
      <main className="mx-auto max-w-xl p-4">
        <div className="rounded-3xl bg-amber-50 p-6 shadow-2xl">
          <h1 className="text-2xl font-black">🐑 Partida local</h1>
          <p className="mb-4 text-sm text-stone-600">Todos en la misma PC. Cuando le toque a otra persona, aparecerá una pantalla para pasarle el dispositivo.</p>
          <div className="space-y-2">
            {seats.map((seat, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  className="flex-1 rounded-lg border border-stone-300 px-2 py-1"
                  value={seat.name}
                  maxLength={20}
                  aria-label={`Nombre del jugador ${i + 1}`}
                  onChange={(e) => setSeats((s) => s.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                />
                <label className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={seat.bot} onChange={(e) => setSeats((s) => s.map((x, j) => (j === i ? { ...x, bot: e.target.checked } : x)))} />
                  Bot
                </label>
                {seats.length > 2 && (
                  <button className="px-2 text-stone-500" aria-label="Quitar" onClick={() => setSeats((s) => s.filter((_, j) => j !== i))}>
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Btn variant="secondary" disabled={seats.length >= 6} onClick={() => setSeats((s) => [...s, { name: `Jugador ${s.length + 1}`, bot: false }])}>
              + Añadir jugador
            </Btn>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={golden} onChange={(e) => setGolden(e.target.checked)} />
              Regla opcional: Ovejas Doradas
            </label>
          </div>
          <div className="mt-5 flex items-center justify-between">
            <Link href="/" className="text-sm underline">
              ← Inicio
            </Link>
            <Btn disabled={seats.every((s) => s.bot)} onClick={start} title={seats.every((s) => s.bot) ? 'Hace falta al menos un humano' : ''}>
              Empezar partida
            </Btn>
          </div>
        </div>
      </main>
    );
  }

  const viewerName = state.players.find((p) => p.id === viewer)?.name;
  if (!revealed && state.phase !== 'finished') {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <div className="rounded-3xl bg-amber-50 p-8 text-center shadow-2xl">
          <div className="text-5xl">🙈</div>
          <h2 className="mt-2 text-2xl font-black">Pásale el dispositivo a {viewerName}</h2>
          <p className="mb-4 text-sm text-stone-600">Los demás, no miréis su mano.</p>
          <Btn onClick={() => setRevealed(true)}>Soy {viewerName}: mostrar</Btn>
        </div>
      </main>
    );
  }

  return (
    <Table
      view={viewFor(state, viewer)}
      onIntent={onIntent}
      social={socialProps}
      onExit={() => setState(null)}
      topBar={<span className="rounded-full bg-black/30 px-2 py-1 text-xs">Modo local · viendo como {viewerName}</span>}
    />
  );
}
