'use client';
// Reproductor compartido de la sala: vídeos de YouTube (reproductor oficial incrustado) o la radio de la casa.
// Lo que suena lo decide la sala (comandos del DJ); el volumen es de cada jugador.
import { useEffect, useRef, useState } from 'react';
import { STATIONS, trackLabel, type NowPlaying, type StationId, type Track } from '@/lib/social';
import { radio } from './radio';

// ───────── API del reproductor de YouTube (mínimo necesario) ─────────
interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  setVolume(v: number): void;
  mute(): void;
  unMute(): void;
  stopVideo(): void;
  destroy(): void;
  getPlayerState(): number;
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

// ───────── volumen local ─────────
function useLocalVolume() {
  const [volume, setVolume] = useState(0.5);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    const v = Number(localStorage.getItem('rd:music-vol'));
    if (Number.isFinite(v) && localStorage.getItem('rd:music-vol') !== null) setVolume(Math.min(1, Math.max(0, v)));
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
}: {
  track: Extract<NowPlaying, { kind: 'yt' }>;
  clockOffset: number;
  volume: number;
  muted: boolean;
  onEnded: (key: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const ready = useRef(false);
  const keyRef = useRef(track.key);
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;
  const [blocked, setBlocked] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const startAt = () => {
    const s = (Date.now() + clockOffset - track.startedAt) / 1000;
    return s < 3 ? 0 : Math.floor(s);
  };

  // Crea el reproductor una vez.
  useEffect(() => {
    let cancelled = false;
    loadYouTube().then((YT) => {
      if (cancelled || !host.current) return;
      const div = document.createElement('div');
      host.current.appendChild(div);
      player.current = new YT.Player(div, {
        width: '100%',
        height: '100%',
        videoId: track.videoId,
        playerVars: { autoplay: 1, start: startAt(), playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: (e) => {
            ready.current = true;
            e.target.setVolume(Math.round(volume * 100));
            if (muted) e.target.mute();
          },
          onStateChange: (e) => {
            if (e.data === YT_PLAYING) {
              setBlocked(false);
              setFailed(null);
            }
            if (e.data === YT_ENDED) endedRef.current(keyRef.current);
          },
          onAutoplayBlocked: () => setBlocked(true),
          // Un error es local (red, navegador, región...): se avisa solo a este jugador, sin saltar la canción a los demás.
          onError: (e) => setFailed(e.data === 101 || e.data === 150 ? 'Este vídeo no permite reproducirse fuera de YouTube.' : `No se pudo cargar el vídeo aquí (error ${e.data}).`),
        },
      });
    });
    return () => {
      cancelled = true;
      player.current?.destroy();
      player.current = null;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cambio de canción.
  useEffect(() => {
    if (keyRef.current === track.key) return;
    keyRef.current = track.key;
    setFailed(null);
    if (ready.current) player.current?.loadVideoById({ videoId: track.videoId, startSeconds: startAt() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.key]);

  useEffect(() => {
    if (!ready.current || !player.current) return;
    player.current.setVolume(Math.round(volume * 100));
    if (muted) player.current.mute();
    else player.current.unMute();
  }, [volume, muted]);

  return (
    <div className="relative">
      {/* El reproductor oficial debe verse completo (mín. 200×200). */}
      <div ref={host} className="h-[200px] w-full overflow-hidden rounded-lg bg-black" />
      {blocked && <p className="mt-1 text-[11px] text-amber-200">Tu navegador bloqueó el autoplay: pulsa ▶ en el vídeo.</p>}
      {failed && <p className="mt-1 text-[11px] text-red-300">{failed} Pulsa ⏭ para pasar a la siguiente.</p>}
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
  now: NowPlaying | null;
  queue: Track[];
  clockOffset?: number;
  onCommand: (text: string) => void;
  onEnded: (key: string) => void;
}

export function MusicPanel({ now, queue, clockOffset = 0, onCommand, onEnded }: MusicPanelProps) {
  const { volume, muted, setVolume, toggleMute } = useLocalVolume();
  const [link, setLink] = useState('');
  return (
    <section className="shrink-0 rounded-2xl bg-stone-900/80 p-3 text-stone-100 shadow-inner" aria-label="Música">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-wide text-amber-300">🎧 Música</h2>
        <div className="flex items-center gap-1">
          <button className="rounded px-1 text-sm" onClick={toggleMute} title={muted ? 'Activar sonido (solo para ti)' : 'Silenciar (solo para ti)'}>
            {muted ? '🔇' : '🔊'}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="w-20 accent-lime-400"
            aria-label="Volumen de la música (solo para ti)"
          />
        </div>
      </div>

      {now?.kind === 'yt' && <YouTubeBox track={now} clockOffset={clockOffset} volume={volume} muted={muted} onEnded={onEnded} />}
      {now?.kind === 'radio' && <RadioBox station={now.station} volume={volume} muted={muted} />}
      {now && (
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-white/80">
          <span className="truncate" title={trackLabel(now)}>
            {trackLabel(now)} · {now.byName}
          </span>
          <span className="flex shrink-0 gap-1">
            <button className="rounded bg-white/10 px-1.5 hover:bg-white/20" onClick={() => onCommand('/skip')} title="Siguiente (para todos)">
              ⏭
            </button>
            <button className="rounded bg-white/10 px-1.5 hover:bg-white/20" onClick={() => onCommand('/stop')} title="Apagar (para todos)">
              ⏹
            </button>
          </span>
        </div>
      )}
      {queue.length > 0 && <div className="mt-1 text-[11px] text-white/60">En cola: {queue.length} · siguiente: {trackLabel(queue[0])}</div>}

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
          ▶
        </button>
      </form>
    </section>
  );
}
