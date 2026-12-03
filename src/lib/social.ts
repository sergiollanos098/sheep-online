// Chat de la sala y "DJ Oveja": lógica pura (sin red ni DOM), compartida por el servidor y la partida local.
// El estado social viaja junto al estado del juego, pero el motor no lo usa ni lo modifica.

export const STATIONS = {
  granja: { name: 'Granja', icon: '🌾', text: 'Folk alegre de pradera' },
  fiesta: { name: 'Fiesta', icon: '🎉', text: 'Ritmo bailable' },
  tension: { name: 'Tensión', icon: '🐺', text: 'Algo acecha en el bosque' },
  nana: { name: 'Nana', icon: '🌙', text: 'Tranquila, para contar ovejas' },
} as const;
export type StationId = keyof typeof STATIONS;

export type Track =
  | { kind: 'yt'; key: string; videoId: string; title?: string; by: string; byName: string }
  | { kind: 'radio'; key: string; station: StationId; by: string; byName: string };

export type NowPlaying = Track & { startedAt: number };

export interface ChatMsg {
  id: number;
  at: number;
  /** id del jugador, o 'dj' para el bot. */
  by: string;
  name: string;
  text: string;
  /** Si está, solo lo ve ese jugador (respuestas privadas del DJ). */
  only?: string;
}

export interface Social {
  seq: number;
  chat: ChatMsg[];
  now: NowPlaying | null;
  queue: Track[];
}

export interface SocialView {
  chat: ChatMsg[];
  now: NowPlaying | null;
  queue: Track[];
}

export const DJ_ID = 'dj';
export const DJ_NAME = 'DJ Oveja 🎧';
export const CHAT_MAX_LEN = 200;
export const CHAT_KEEP = 60;
export const QUEUE_MAX = 20;
const RATE_WINDOW_MS = 5000;
const RATE_MAX = 5;

export function emptySocial(): Social {
  return { seq: 0, chat: [], now: null, queue: [] };
}

/** Extrae el id de un vídeo de YouTube de un enlace (watch, youtu.be, shorts, embed, music) o de un id suelto. */
export function parseYouTubeId(input: string): string | null {
  const s = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      id = m ? m[1] : null;
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export interface Who {
  id: string;
  name: string;
}

/** Datos externos opcionales que el servidor puede aportar (título del vídeo, o que no existe). */
export interface PlayMeta {
  title?: string;
  /** Motivo por el que el vídeo no se puede poner (no existe, no permite insertarse...). */
  rejected?: string;
}

export type ChatResult = { ok: true; social: Social } | { ok: false; error: string };

const HELP = [
  'Comandos del DJ:',
  '• /play <enlace de YouTube> — pone una canción (o la añade a la cola)',
  `• /radio ${Object.keys(STATIONS).join(' | ')} — música original de la casa`,
  '• /skip — siguiente canción · /stop — apagar la música',
  '• /cola — ver qué viene después',
  'El volumen es solo tuyo: usa la barra del reproductor.',
].join('\n');

function push(s: Social, msg: Omit<ChatMsg, 'id'>) {
  s.seq += 1;
  s.chat.push({ ...msg, id: s.seq });
  if (s.chat.length > CHAT_KEEP) s.chat.splice(0, s.chat.length - CHAT_KEEP);
}

function dj(s: Social, now: number, text: string, only?: string) {
  push(s, { at: now, by: DJ_ID, name: DJ_NAME, text, ...(only ? { only } : {}) });
}

export function trackLabel(t: Track): string {
  if (t.kind === 'radio') return `${STATIONS[t.station].icon} Radio ${STATIONS[t.station].name}`;
  return `▶️ ${t.title ?? 'vídeo de YouTube'}`;
}

function startNext(s: Social, now: number): void {
  const next = s.queue.shift() ?? null;
  s.now = next ? { ...next, startedAt: now } : null;
  if (s.now) dj(s, now, `🎶 Ahora suena: ${trackLabel(s.now)} (pedida por ${s.now.byName})`);
  else dj(s, now, '🔇 Se acabó la cola. Pide otra con /play o /radio.');
}

/** ¿Es un comando para el DJ que requiere buscar datos del vídeo? Devuelve el id. */
export function playCommandVideo(text: string): string | null {
  const m = text.trim().match(/^\/(?:play|p|poner)\s+(.+)$/i);
  return m ? parseYouTubeId(m[1]) : null;
}

/** Aplica un mensaje (o comando) de un jugador. Inmutable. */
export function applyChat(prev: Social | undefined, who: Who, raw: unknown, now: number, meta: PlayMeta = {}): ChatResult {
  if (typeof raw !== 'string') return { ok: false, error: 'Mensaje vacío.' };
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, error: 'Mensaje vacío.' };
  if (text.length > CHAT_MAX_LEN) return { ok: false, error: `Máximo ${CHAT_MAX_LEN} caracteres.` };
  const s: Social = prev ? (JSON.parse(JSON.stringify(prev)) as Social) : emptySocial();
  const recent = s.chat.filter((m) => m.by === who.id && now - m.at < RATE_WINDOW_MS).length;
  if (recent >= RATE_MAX) return { ok: false, error: 'Más despacio, que el DJ no da abasto 🐑' };

  if (!text.startsWith('/')) {
    push(s, { at: now, by: who.id, name: who.name, text });
    return { ok: true, social: s };
  }

  const [cmdRaw, ...rest] = text.slice(1).split(' ');
  const cmd = cmdRaw.toLowerCase();
  const arg = rest.join(' ').trim();
  switch (cmd) {
    case 'play':
    case 'p':
    case 'poner': {
      if (!arg) {
        dj(s, now, 'Pásame un enlace de YouTube: /play https://youtu.be/…', who.id);
        break;
      }
      const videoId = parseYouTubeId(arg);
      if (!videoId) {
        dj(s, now, 'No reconozco ese enlace. Solo acepto vídeos de YouTube.', who.id);
        break;
      }
      if (meta.rejected) {
        dj(s, now, meta.rejected, who.id);
        break;
      }
      const track: Track = { kind: 'yt', key: `t${s.seq + 1}`, videoId, title: meta.title?.slice(0, 120), by: who.id, byName: who.name };
      push(s, { at: now, by: who.id, name: who.name, text });
      if (!s.now || s.now.kind === 'radio') {
        s.now = { ...track, startedAt: now };
        dj(s, now, `🎶 Ahora suena: ${trackLabel(track)} (pedida por ${who.name})`);
      } else if (s.queue.length >= QUEUE_MAX) {
        dj(s, now, `La cola está llena (${QUEUE_MAX}). Espera un poco.`, who.id);
      } else {
        s.queue.push(track);
        dj(s, now, `➕ En cola (#${s.queue.length}): ${trackLabel(track)}`);
      }
      break;
    }
    case 'radio': {
      const st = arg.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') as StationId;
      if (!(st in STATIONS)) {
        dj(s, now, `Emisoras: ${Object.entries(STATIONS).map(([k, v]) => `${v.icon} ${k}`).join(' · ')}. Ej.: /radio granja`, who.id);
        break;
      }
      push(s, { at: now, by: who.id, name: who.name, text });
      s.now = { kind: 'radio', key: `t${s.seq + 1}`, station: st, by: who.id, byName: who.name, startedAt: now };
      dj(s, now, `📻 ${STATIONS[st].icon} Radio ${STATIONS[st].name}: ${STATIONS[st].text}.`);
      break;
    }
    case 'skip':
    case 'siguiente':
    case 'next': {
      if (!s.now) {
        dj(s, now, 'No suena nada ahora mismo.', who.id);
        break;
      }
      push(s, { at: now, by: who.id, name: who.name, text });
      startNext(s, now);
      break;
    }
    case 'stop':
    case 'parar': {
      if (!s.now && !s.queue.length) {
        dj(s, now, 'Ya está en silencio.', who.id);
        break;
      }
      push(s, { at: now, by: who.id, name: who.name, text });
      s.now = null;
      s.queue = [];
      dj(s, now, `🔇 ${who.name} apagó la música.`);
      break;
    }
    case 'cola':
    case 'queue':
    case 'q': {
      const lines = [s.now ? `Sonando: ${trackLabel(s.now)}` : 'No suena nada.'];
      s.queue.forEach((t, i) => lines.push(`${i + 1}. ${trackLabel(t)} — ${t.byName}`));
      if (!s.queue.length) lines.push('La cola está vacía.');
      dj(s, now, lines.join('\n'), who.id);
      break;
    }
    case 'ayuda':
    case 'help':
    case 'h':
      dj(s, now, HELP, who.id);
      break;
    default:
      dj(s, now, `No conozco /${cmd}. Escribe /ayuda.`, who.id);
  }
  return { ok: true, social: s };
}

export const MIN_PLAY_MS = 5000;

/**
 * Un cliente avisa de que terminó la canción `key`. Solo avanza si sigue siendo la actual (evita saltos dobles)
 * y si lleva al menos unos segundos sonando (un reproductor que falla al cargar no debe saltarla para todos).
 */
export function trackEnded(prev: Social | undefined, key: string, now: number): Social | null {
  if (!prev?.now || prev.now.key !== key || prev.now.kind !== 'yt') return null;
  if (now - prev.now.startedAt < MIN_PLAY_MS) return null;
  const s = JSON.parse(JSON.stringify(prev)) as Social;
  startNext(s, now);
  return s;
}

/** Lo que ve un jugador: sin las respuestas privadas de otros. */
export function socialView(s: Social | undefined, playerId: string | null): SocialView {
  if (!s) return { chat: [], now: null, queue: [] };
  return { chat: s.chat.filter((m) => !m.only || m.only === playerId), now: s.now, queue: s.queue };
}
