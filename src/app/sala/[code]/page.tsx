'use client';
// Sala online: unirse, lobby (código para compartir, empezar) y la mesa de juego.
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Intent } from '@/engine/types';
import { Btn } from '@/components/Modal';
import { SidePanel, type SocialProps } from '@/components/SidePanel';
import { Table } from '@/components/Table';
import { ApiError, api, forgetSeat, loadSeat, saveName, saveSeat, savedName, type Seat } from '@/lib/client';
import { useRoom } from '@/lib/useRoom';

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? '').toUpperCase();
  const router = useRouter();
  const [seat, setSeat] = useState<Seat | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSeat(loadSeat(code));
    setReady(true);
  }, [code]);

  if (!ready) return <Center>Cargando…</Center>;
  if (!seat) return <JoinForm code={code} onSeat={setSeat} />;
  return (
    <Room
      seat={seat}
      onLostSeat={() => {
        forgetSeat(code);
        setSeat(null);
      }}
      onExit={() => router.push('/')}
    />
  );
}

function Center({ children, side }: { children: React.ReactNode; side?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4 lg:flex-row lg:items-stretch lg:py-10">
      <div className="w-full max-w-md self-center rounded-3xl bg-amber-50 p-6 text-center shadow-2xl">{children}</div>
      {side && <div className="flex w-full max-w-md flex-col lg:max-h-[80vh] lg:w-[320px]">{side}</div>}
    </main>
  );
}

function JoinForm({ code, onSeat }: { code: string; onSeat: (s: Seat) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(savedName()), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      saveName(name.trim());
      const seat = await api.join(code, name.trim());
      saveSeat(seat);
      onSeat(seat);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Center>
      <h1 className="text-2xl font-black">Unirse a la sala</h1>
      <p className="mb-4 font-mono text-3xl tracking-[0.3em]">{code}</p>
      <form onSubmit={submit} className="space-y-3">
        <input
          className="w-full rounded-xl border border-stone-300 px-3 py-2"
          value={name}
          maxLength={20}
          onChange={(e) => setName(e.target.value)}
          placeholder="Tu nombre"
          aria-label="Tu nombre"
        />
        <Btn type="submit" className="w-full py-2" disabled={busy || !name.trim()}>
          Entrar
        </Btn>
      </form>
      {error && <p className="mt-3 rounded-lg bg-red-100 px-3 py-2 text-sm text-red-800">{error}</p>}
      <Link href="/" className="mt-4 inline-block text-sm underline">
        ← Inicio
      </Link>
    </Center>
  );
}

function Room({ seat, onLostSeat, onExit }: { seat: Seat; onLostSeat: () => void; onExit: () => void }) {
  const { data, error, clockOffset, refresh, accept, mode } = useRoom(seat);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (error && (error.status === 401 || error.status === 404) && !data) onLostSeat();
  }, [error, data, onLostSeat]);

  const onIntent = useCallback(
    async (intent: Intent) => {
      try {
        accept(await api.intent(seat, data?.version ?? 0, intent));
        return null;
      } catch (e) {
        refresh();
        return (e as ApiError).message;
      }
    },
    [seat, data?.version, accept, refresh],
  );

  const socialProps = useMemo<SocialProps | undefined>(
    () =>
      data?.social && {
        social: data.social,
        me: seat.playerId,
        clockOffset,
        onChat: async (text: string) => {
          try {
            accept(await api.chat(seat, text));
            return null;
          } catch (e) {
            return (e as ApiError).message;
          }
        },
        onTrackEnded: (key: string, pos?: { index: number; last?: boolean }) => {
          api.trackEnded(seat, key, pos).then(accept, () => refresh());
        },
        onTrackBlocked: (key: string, index?: number) => {
          api.trackBlocked(seat, key, index).then(accept, () => refresh());
        },
        onListInfo: (key: string, count: number) => {
          api.listInfo(seat, key, count).then(accept, () => refresh());
        },
        voters: data.view.players.length,
      },
    [data?.social, data?.view.players.length, seat, clockOffset, accept, refresh],
  );

  if (!data) return <Center>{error ? error.message : 'Conectando con la sala…'}</Center>;
  const v = data.view;

  if (v.phase === 'lobby') {
    const isHost = v.hostId === v.you;
    const link = typeof window !== 'undefined' ? `${window.location.origin}/sala/${data.code}` : '';
    return (
      <Center side={<SidePanel log={v.log} socialProps={socialProps} />}>
        <h1 className="text-2xl font-black">Sala</h1>
        <p className="font-mono text-5xl font-black tracking-[0.3em]">{data.code}</p>
        <p className="mb-2 text-sm text-stone-600">Comparte este código (o el enlace) con tus amigos.</p>
        <Btn
          variant="secondary"
          onClick={() => {
            navigator.clipboard?.writeText(link);
            setCopied(true);
          }}
        >
          {copied ? '¡Enlace copiado!' : '📋 Copiar enlace'}
        </Btn>
        <ul className="my-4 space-y-1 text-left">
          {v.players.map((p) => (
            <li key={p.id} className="rounded-lg bg-white px-3 py-2 shadow-sm">
              🐑 {p.name} {p.isHost && '👑'} {p.id === v.you && <span className="text-xs text-stone-500">(tú)</span>}
            </li>
          ))}
        </ul>
        <p className="mb-3 text-xs text-stone-500">
          {v.players.length}/{v.config.maxPlayers} jugadores · mínimo {v.config.minPlayers}
        </p>
        {isHost ? (
          <Btn
            className="w-full py-2"
            disabled={starting || v.players.length < v.config.minPlayers}
            onClick={async () => {
              setStarting(true);
              setStartError(null);
              try {
                accept(await api.start(seat));
              } catch (e) {
                setStartError((e as Error).message);
              }
              setStarting(false);
            }}
          >
            Empezar partida
          </Btn>
        ) : (
          <p className="text-sm font-bold">Esperando a que el anfitrión empiece…</p>
        )}
        {startError && <p className="mt-2 text-sm text-red-700">{startError}</p>}
        <Link href="/" className="mt-4 inline-block text-sm underline">
          ← Inicio
        </Link>
      </Center>
    );
  }

  return (
    <Table
      view={v}
      onIntent={onIntent}
      clockOffset={clockOffset}
      onDeadline={refresh}
      onExit={onExit}
      social={socialProps}
      topBar={
        <span className="rounded-full bg-black/30 px-2 py-1 font-mono text-xs" title={mode === 'realtime' ? 'Tiempo real conectado' : 'Consultando al servidor'}>
          Sala {data.code} {mode === 'realtime' ? '🟢' : '🟡'}
        </span>
      }
    />
  );
}
