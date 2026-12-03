'use client';
// Reproductor compartido de la sala, al estilo de un bot de música: lo que suena es igual para todos
// (YouTube incrustado sin controles, sincronizado con el servidor, o la radio de la casa); saltar y apagar
// se decide por votación; el volumen es de cada jugador.
import { useEffect, useRef, useState } from 'react';
import { STATIONS, trackLabel, votesNeeded, type NowPlaying, type SocialView, type StationId } from '@/lib/social';
import { radio } from './radio';

// ───────── API del reproductor de YouTube (mínimo necesario) ─────────
interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  setVolume(v: number): void;
  mute(): void;
  unMute(): void;
  destroy(): void;
  getPlayerState(): number;
  getCurrentTime(): number;
  getDuration(): number;
}
interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, number | string>;
      events?: Record<string, (e: { data: number; target: YTPlayer }) => void>;
    },
  ) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytPromise: Promise<YTNamespace> | null = null;
function loadYouTube(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return (ytPromise ??= new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT!);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    document.head.appendChild(s);
  }));
}

const YT_ENDED = 0;
const YT_PLAYING = 1;
const YT_PAUSED = 2;
const YT_BUFFERING = 3;
const YT_UNSTARTED = -1;
const YT_CUED = 5;
/** Errores en los que el dueño del vídeo impide insertarlo: es del vídeo, no del navegador. */
const OWNER_BLOCKED = new Set([101, 150]);
const RESYNC_DRIFT_S = 4;

const fmt = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

// ───────── volumen local ─────────
function useLocalVolume() {
  const [volume, setVolume] = useState(0.5);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    const raw = localStorage.getItem('rd:music-vol');
    const v = Number(raw);
    if (raw !== null && Number.isFinite(v)) setVolume(Math.min(1, Math.max(0, v)));
    setMuted(localStorage.getItem('rd:music-mute') === '1');
  }, []);
  return {
    volume,
    muted,
    setVolume: (v: number) => {
      setVolume(v);
      localStorage.setItem('rd:music-vol', String(v));
    },
    toggleMute: () =>
      setMuted((m) => {
        localStorage.setItem('rd:music-mute', m ? '0' : '1');
        return !m;
      }),
  };
}

function YouTubeBox({
  track,
  clockOffset,
  volume,
  muted,
  onEnded,
  onBlocked,
}: {
  track: Extract<NowPlaying, { kind: 'yt' }>;
  clockOffset: number;
  volume: number;
  muted: boolean;
  onEnded: (key: string) => void;
  onBlocked: (key: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(false);
  const trackRef = useRef(track);
  trackRef.current = track;
  const cbs = useRef({ onEnded, onBlocked });
  cbs.current = { onEnded, onBlocked };
  const audio = useRef({ volume, muted });
  audio.current = { volume, muted };
  const loadedKey = useRef(track.key);
  const [needsTap, setNeedsTap] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [progress, setProgress] = useState({ cur: 0, dur: 0 });

  /** Segundo en el que debería ir la canción según el servidor. */
  const expected = () => Math.max(0, (Date.now() + clockOffset - trackRef.current.startedAt) / 1000);

  /**
   * Los navegadores no dejan sonar un vídeo hasta que la persona interactúa con la página.
   * Por eso el vídeo arranca siempre en silencio (eso sí está permitido) y se le da sonido
   * en cuanto la página tiene un clic o una tecla.
   */
  const applyAudio = () => {
    const p = player.current;
    if (!ready.current || !p) return;
    const activated = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
    p.setVolume(Math.round(audio.current.volume * 100));
    if (audio.current.muted || !activated) p.mute();
    else p.unMute();
    setNeedsTap(!audio.current.muted && !activated);
    const state = p.getPlayerState();
    if (state !== YT_PLAYING && state !== YT_ENDED && state !== YT_BUFFERING) p.playVideo();
  };

  // Crea el reproductor una vez.
  useEffect(() => {
    let cancelled = false;
    loadYouTube().then((YT) => {
      if (cancelled || !host.current) return;
      const div = document.createElement('div');
      host.current.appendChild(div);
      const start = expected();
      player.current = new YT.Player(div, {
        width: '100%',
        height: '100%',
        videoId: track.videoId,
        // Sin controles: la reproducción es común a la sala (nadie pausa ni adelanta por su cuenta).
        // mute: 1 garantiza que el autoplay funcione; el sonido se activa en applyAudio.
        playerVars: { autoplay: 1, mute: 1, start: start < 3 ? 0 : Math.floor(start), controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0 },
        events: {
          onReady: () => {
            ready.current = true;
            applyAudio();
          },
          onStateChange: (e) => {
            if (e.data === YT_PLAYING) setFailed(null);
            if (e.data === YT_ENDED) cbs.current.onEnded(loadedKey.current);
          },
          onError: (e) => {
            if (OWNER_BLOCKED.has(e.data)) {
              setFailed('El dueño de este vídeo no permite reproducirlo fuera de YouTube. Saltando…');
              cbs.current.onBlocked(loadedKey.current);
            } else setFailed(`No se pudo cargar el vídeo en tu navegador (error ${e.data}).`);
          },
        },
      });
    });
    // El primer clic o tecla en cualquier parte de la página activa el sonido.
    const onGesture = () => setTimeout(applyAudio, 0);
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
      player.current?.destroy();
      player.current = null;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cambio de canción.
  useEffect(() => {
    if (loadedKey.current === track.key) return;
    loadedKey.current = track.key;
    setFailed(null);
    setProgress({ cur: 0, dur: 0 });
    const start = expected();
    if (ready.current) {
      player.current?.loadVideoById({ videoId: track.videoId, startSeconds: start < 3 ? 0 : Math.floor(start) });
      applyAudio();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.key]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => applyAudio(), [volume, muted]);

  // Progreso, reanudación y resincronización: si alguien se desfasa (pausa, pestaña dormida), vuelve al punto común.
  useEffect(() => {
    const t = setInterval(() => {
      const p = player.current;
      if (!ready.current || !p) return;
      const cur = p.getCurrentTime() || 0;
      const dur = p.getDuration() || 0;
      setProgress({ cur, dur });
      const state = p.getPlayerState();
      if (state === YT_PAUSED || state === YT_UNSTARTED || state === YT_CUED) p.playVideo();
      if (state !== YT_PLAYING) return;
      const want = expected();
      if (dur && want < dur - 2 && Math.abs(cur - want) > RESYNC_DRIFT_S) p.seekTo(want, true);
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pct = progress.dur ? Math.min(100, (progress.cur / progress.dur) * 100) : 0;
  return (
    <div>
      {/* Reproductor oficial al tamaño mínimo que permite YouTube (200×200); no se puede ocultar ni separar el audio. */}
      <div className="relative mx-auto h-[200px] w-[200px] overflow-hidden rounded-lg bg-black">
        <div ref={host} className="absolute inset-0" />
        {needsTap && (
          <button
            onClick={applyAudio}
            className="absolute inset-x-2 bottom-2 animate-pop rounded-full bg-lime-500 px-3 py-1.5 text-xs font-black text-white shadow-lg hover:bg-lime-400"
          >
            🔈 Pulsa para escuchar
          </button>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[10px] tabular-nums text-white/70">
        <span>{fmt(progress.cur)}</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-lime-400 transition-[width] duration-1000 ease-linear" style={{ width: `${pct}%` }} />
        </div>
        <span>{fmt(progress.dur)}</span>
      </div>
      {failed && <p className="mt-1 text-[11px] text-red-300">{failed}</p>}
    </div>
  );
}

function RadioBox({ station, volume, muted }: { station: StationId; volume: number; muted: boolean }) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (muted) radio().stop();
    else radio().play(station);
    const t = setInterval(() => setBlocked(radio().blocked), 500);
    return () => clearInterval(t);
  }, [station, muted]);
  useEffect(() => () => radio().stop(), []);
  useEffect(() => radio().setVolume(volume), [volume]);
  const info = STATIONS[station];
  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/30 p-2">
      <div className="text-3xl">{info.icon}</div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-bold">Radio {info.name}</div>
        <div className="truncate text-[11px] text-white/70">{blocked ? 'Pulsa en cualquier sitio para oírla' : info.text}</div>
      </div>
      <div className="flex h-6 items-end gap-0.5" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`eq-bar w-1 rounded-sm bg-lime-300 ${muted || blocked ? 'opacity-30 [animation-play-state:paused]' : ''}`}
            style={{ animationDelay: `${i * 0.13}s`, animationDuration: `${0.5 + (i % 3) * 0.17}s` }}
          />
        ))}
      </div>
    </div>
  );
}

export interface MusicPanelProps {
  social: SocialView;
  /** Jugadores que votan (para mostrar cuántos votos faltan). */
  voters: number;
  me: string | null;
  clockOffset?: number;
  onCommand: (text: string) => void;
  onEnded: (key: string) => void;
  onBlocked: (key: string) => void;
}

export function MusicPanel({ social, voters, me, clockOffset = 0, onCommand, onEnded, onBlocked }: MusicPanelProps) {
  const { now, queue, skipVotes, stopVotes } = social;
  const { volume, muted, setVolume, toggleMute } = useLocalVolume();
  const [link, setLink] = useState('');
  const need = votesNeeded(voters);
  const mine = now?.by === me;
  const votedSkip = !!me && skipVotes.includes(me);
  const votedStop = !!me && stopVotes.includes(me);

  return (
    <section className="shrink-0 rounded-2xl bg-stone-900/85 p-3 text-stone-100 shadow-inner" aria-label="Música">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-wide text-amber-300">🎧 DJ Oveja</h2>
        <div className="flex items-center gap-1" title="Tu volumen (solo para ti)">
          <button className="rounded px-1 text-sm" onClick={toggleMute} aria-label={muted ? 'Activar sonido' : 'Silenciar'}>
            {muted ? '🔇' : volume < 0.35 ? '🔈' : '🔊'}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(e) => {
              setVolume(Number(e.target.value));
              if (muted) toggleMute();
            }}
            className="w-20 accent-lime-400"
            aria-label="Tu volumen (solo para ti)"
          />
        </div>
      </div>

      {now ? (
        <div className="rounded-xl bg-black/25 p-2">
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-lime-300">Sonando ahora</div>
          {now.kind === 'yt' && <YouTubeBox track={now} clockOffset={clockOffset} volume={volume} muted={muted} onEnded={onEnded} onBlocked={onBlocked} />}
          {now.kind === 'radio' && <RadioBox station={now.station} volume={volume} muted={muted} />}
          <div className="mt-1 truncate text-xs font-bold" title={trackLabel(now)}>
            {trackLabel(now)}
          </div>
          <div className="text-[10px] text-white/60">pedida por {now.byName}</div>
          <div className="mt-2 flex gap-1">
            <button
              onClick={() => onCommand('/skip')}
              disabled={votedSkip}
              className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-bold ${votedSkip ? 'bg-lime-600/60 text-white' : 'bg-white/10 hover:bg-white/20'}`}
              title={mine ? 'Es tu canción: la saltas directamente' : 'Se salta cuando vota la mayoría'}
            >
              ⏭ {mine ? 'Saltar' : votedSkip ? 'Votaste' : 'Votar saltar'} {!mine && `(${skipVotes.length}/${need})`}
            </button>
            <button
              onClick={() => onCommand('/stop')}
              disabled={votedStop}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold ${votedStop ? 'bg-red-600/60 text-white' : 'bg-white/10 hover:bg-white/20'}`}
              title="Se apaga cuando vota la mayoría"
            >
              ⏹ {stopVotes.length}/{need}
            </button>
          </div>
        </div>
      ) : (
        <p className="rounded-xl bg-black/25 p-2 text-xs text-white/70">
          No suena nada. Pega un enlace de YouTube, elige una emisora o escribe <b>/play</b> en el chat.
        </p>
      )}

      {queue.length > 0 && (
        <ol className="mt-2 space-y-0.5 text-[11px] text-white/80">
          <li className="text-[10px] font-bold uppercase tracking-wider text-white/50">En cola</li>
          {queue.slice(0, 5).map((t, i) => (
            <li key={t.key} className="truncate">
              <span className="text-white/50">{i + 1}.</span> {trackLabel(t)} <span className="text-white/50">· {t.byName}</span>
            </li>
          ))}
          {queue.length > 5 && <li className="text-white/50">…y {queue.length - 5} más</li>}
        </ol>
      )}

      <div className="mt-2 flex flex-wrap gap-1">
        {(Object.keys(STATIONS) as StationId[]).map((id) => (
          <button
            key={id}
            onClick={() => onCommand(`/radio ${id}`)}
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${now?.kind === 'radio' && now.station === id ? 'bg-lime-400 text-stone-900' : 'bg-white/10 hover:bg-white/20'}`}
            title={STATIONS[id].text}
          >
            {STATIONS[id].icon} {STATIONS[id].name}
          </button>
        ))}
      </div>
      <form
        className="mt-2 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!link.trim()) return;
          onCommand(`/play ${link.trim()}`);
          setLink('');
        }}
      >
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Pega un enlace de YouTube…"
          className="min-w-0 flex-1 rounded-lg bg-white/10 px-2 py-1 text-xs placeholder:text-white/40"
          aria-label="Enlace de YouTube"
        />
        <button className="rounded-lg bg-lime-500 px-2 text-xs font-bold text-white disabled:opacity-40" disabled={!link.trim()}>
          ➕
        </button>
      </form>
    </section>
  );
}
