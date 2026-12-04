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
  /**
   * Lista o mix de YouTube: la reproduce el propio reproductor oficial; la sala solo sincroniza
   * en qué canción va (`index`, desde 0). `count` lo informa el primer reproductor que la carga.
   */
  | { kind: 'ytlist'; key: string; listId: string; index: number; count?: number; title?: string; by: string; byName: string }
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
  /** Votos para saltar la canción actual (ids de jugador); se reinician al cambiar de canción. */
  skipVotes?: string[];
  /** Votos para apagar la música. */
  stopVotes?: string[];
}

export interface SocialView {
  chat: ChatMsg[];
  now: NowPlaying | null;
  queue: Track[];
  skipVotes: string[];
  stopVotes: string[];
}

/** Votos necesarios para saltar o apagar: mayoría estricta de los jugadores (2 de 2, 2 de 3, 3 de 4...). */
export function votesNeeded(voters: number): number {
  const n = Math.max(1, Math.floor(voters));
  return n === 1 ? 1 : Math.floor(n / 2) + 1;
}

export const DJ_ID = 'dj';
export const DJ_NAME = 'DJ Oveja 🎧';
export const CHAT_MAX_LEN = 200;
export const CHAT_KEEP = 60;
export const QUEUE_MAX = 20;
export const MIN_PLAY_MS = 5000;
const RATE_WINDOW_MS = 5000;
const RATE_MAX = 5;

export function emptySocial(): Social {
  return { seq: 0, chat: [], now: null, queue: [] };
}

export interface YouTubeRef {
  videoId?: string;
  listId?: string;
  /** Posición en la lista (desde 0), si el enlace la indica. */
  index?: number;
}

const VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;
const LIST_RE = /^[A-Za-z0-9_-]{10,64}$/;
/** Listas personales que solo ve su dueño (Ver más tarde, Me gusta). */
const PRIVATE_LISTS = new Set(['WL', 'LL', 'LM']);

/** Interpreta un enlace de YouTube: vídeo (watch, youtu.be, shorts, embed, music), lista o mix, o un id suelto. */
export function parseYouTube(input: string): YouTubeRef | null {
  const s = input.trim();
  if (VIDEO_RE.test(s)) return { videoId: s };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let videoId: string | null = null;
  if (host === 'youtu.be') videoId = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') videoId = url.searchParams.get('v');
    else {
      const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      videoId = m && m[1] !== 'videoseries' ? m[1] : null;
    }
  } else return null;
  const list = url.searchParams.get('list');
  const listId = list && LIST_RE.test(list) && !PRIVATE_LISTS.has(list) ? list : undefined;
  const ref: YouTubeRef = {};
  if (videoId && VIDEO_RE.test(videoId)) ref.videoId = videoId;
  if (listId) {
    ref.listId = listId;
    const idx = Number(url.searchParams.get('index'));
    if (Number.isInteger(idx) && idx >= 1) ref.index = idx - 1;
  }
  return ref.videoId || ref.listId ? ref : null;
}

/** Solo el id de vídeo (compatibilidad). */
export function parseYouTubeId(input: string): string | null {
  return parseYouTube(input)?.videoId ?? null;
}

export const isMix = (listId: string) => listId.startsWith('RD');

export interface Who {
  id: string;
  name: string;
}

/** Datos externos opcionales que el servidor puede aportar (título del vídeo/lista, o que no existe). */
export interface PlayMeta {
  title?: string;
  listTitle?: string;
  /** Motivo por el que el vídeo no se puede poner (no existe, no permite insertarse...). */
  rejected?: string;
  /** Jugadores que pueden votar (para saltar/apagar por mayoría). Por defecto 1. */
  voters?: number;
  /** Vídeo de YouTube encontrado al buscar por nombre o a partir de un enlace de Spotify. */
  found?: { videoId: string; title?: string };
}

/** Qué pide un /play: un enlace de YouTube, una canción de Spotify, una búsqueda por nombre, o algo no válido. */
export type PlayTarget =
  | { kind: 'youtube'; ref: YouTubeRef }
  | { kind: 'spotify'; type: string; id: string }
  | { kind: 'search'; query: string }
  | { kind: 'badlink' };

const SPOTIFY_RE = /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]{10,32})/i;
const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]{10,32})$/i;

export function parsePlayTarget(arg: string): PlayTarget | null {
  const a = arg.trim();
  if (!a) return null;
  const yt = parseYouTube(a);
  if (yt) return { kind: 'youtube', ref: yt };
  const sp = a.match(SPOTIFY_RE) ?? a.match(SPOTIFY_URI_RE);
  if (sp) return { kind: 'spotify', type: sp[1].toLowerCase(), id: sp[2] };
  if (/^(https?:\/\/|www\.)\S+$/i.test(a) || /^\S+\.(com|be|link|net|org|io|app)\/\S*$/i.test(a)) return { kind: 'badlink' };
  return { kind: 'search', query: a.slice(0, 120) };
}

export type ChatResult = { ok: true; social: Social } | { ok: false; error: string };

const HELP = [
  'Comandos del DJ:',
  '• /play <nombre de la canción> — la busca en YouTube y la pone (ej.: /play despacito)',
  '• /play <enlace> — YouTube (canción, lista o mix) o una canción de Spotify',
  `• /radio ${Object.keys(STATIONS).join(' | ')} — música original de la casa`,
  '• /skip — votar para saltar la canción (quien la pidió la salta directamente)',
  '• /skip todo — saltar la lista entera (solo quien la pidió)',
  '• /stop — votar para apagar la música',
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
  if (t.kind === 'ytlist') {
    const name = t.title ?? (isMix(t.listId) ? 'Mix de YouTube' : 'Lista de YouTube');
    return `📃 ${name} (${t.index + 1}/${t.count ?? '?'})`;
  }
  return `▶️ ${t.title ?? 'vídeo de YouTube'}`;
}

const clone = (s: Social): Social => JSON.parse(JSON.stringify(s)) as Social;

function resetVotes(s: Social) {
  s.skipVotes = [];
  s.stopVotes = [];
}

function startNext(s: Social, now: number): void {
  resetVotes(s);
  const next = s.queue.shift() ?? null;
  s.now = next ? { ...next, startedAt: now } : null;
  if (s.now) dj(s, now, `🎶 Ahora suena: ${trackLabel(s.now)} (pedida por ${s.now.byName})`);
  else dj(s, now, '🔇 Se acabó la cola. Pide otra con /play o /radio.');
}

/** Siguiente canción: dentro de la lista si quedan, si no el siguiente elemento de la cola. */
function advance(s: Social, now: number): void {
  const cur = s.now;
  if (cur?.kind === 'ytlist' && (cur.count === undefined || cur.index + 1 < cur.count)) {
    resetVotes(s);
    s.now = { ...cur, index: cur.index + 1, startedAt: now };
    return;
  }
  startNext(s, now);
}

/** ¿Qué pide un /play? (para que el servidor consulte YouTube o Spotify antes de aplicarlo). */
export function playCommandTarget(text: string): PlayTarget | null {
  const m = text.replace(/\s+/g, ' ').trim().match(/^\/(?:play|p|poner) (.+)$/i);
  return m ? parsePlayTarget(m[1]) : null;
}

/** ¿Es un /play con enlace de YouTube? Devuelve lo que hay que consultar. */
export function playCommandRef(text: string): YouTubeRef | null {
  const t = playCommandTarget(text);
  return t?.kind === 'youtube' ? t.ref : null;
}

/** Compatibilidad: id de vídeo de un /play. */
export function playCommandVideo(text: string): string | null {
  return playCommandRef(text)?.videoId ?? null;
}

/** Pone un elemento a sonar o lo añade a la cola. Devuelve false si la cola está llena. */
function enqueue(s: Social, track: Track, now: number, who: Who): boolean {
  if (!s.now || s.now.kind === 'radio') {
    s.now = { ...track, startedAt: now };
    resetVotes(s);
    dj(s, now, `🎶 Ahora suena: ${trackLabel(track)} (pedida por ${who.name})`);
    return true;
  }
  if (s.queue.length >= QUEUE_MAX) {
    dj(s, now, `La cola está llena (${QUEUE_MAX}). Espera un poco.`, who.id);
    return false;
  }
  s.queue.push(track);
  dj(s, now, `➕ En cola (#${s.queue.length}): ${trackLabel(track)}`);
  return true;
}

/** Aplica un mensaje (o comando) de un jugador. Inmutable. */
export function applyChat(prev: Social | undefined, who: Who, raw: unknown, now: number, meta: PlayMeta = {}): ChatResult {
  if (typeof raw !== 'string') return { ok: false, error: 'Mensaje vacío.' };
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, error: 'Mensaje vacío.' };
  if (text.length > CHAT_MAX_LEN) return { ok: false, error: `Máximo ${CHAT_MAX_LEN} caracteres.` };
  const s: Social = prev ? clone(prev) : emptySocial();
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
      const target = parsePlayTarget(arg);
      if (!target) {
        dj(s, now, 'Dime qué poner: /play nombre de la canción, o un enlace de YouTube o Spotify.', who.id);
        break;
      }
      if (target.kind === 'badlink') {
        dj(s, now, 'No reconozco ese enlace. Acepto YouTube (canciones, listas y mixes), canciones de Spotify, o el nombre de la canción.', who.id);
        break;
      }
      if (target.kind === 'spotify' && target.type !== 'track') {
        dj(s, now, 'De Spotify solo puedo poner canciones sueltas (no álbumes, listas ni podcasts). Para una lista, pega una de YouTube.', who.id);
        break;
      }
      if (meta.rejected) {
        dj(s, now, meta.rejected, who.id);
        break;
      }
      const base = { by: who.id, byName: who.name };
      // Una palabra de 11 letras que no era un vídeo (p. ej. «Thunderbolt»): el servidor la buscó por nombre.
      if (target.kind === 'youtube' && meta.found && !target.ref.listId) {
        push(s, { at: now, by: who.id, name: who.name, text });
        enqueue(s, { kind: 'yt', key: `t${s.seq}`, videoId: meta.found.videoId, title: meta.found.title?.slice(0, 120), ...base }, now, who);
        break;
      }
      if (target.kind !== 'youtube') {
        // Búsqueda por nombre o canción de Spotify: suena el vídeo de YouTube que encontró el servidor.
        if (!meta.found) {
          dj(s, now, target.kind === 'search' ? `No encontré nada para «${target.query}». Prueba con otro nombre o pega un enlace.` : 'No pude leer esa canción de Spotify. Prueba con su nombre: /play nombre.', who.id);
          break;
        }
        push(s, { at: now, by: who.id, name: who.name, text });
        enqueue(s, { kind: 'yt', key: `t${s.seq}`, videoId: meta.found.videoId, title: meta.found.title?.slice(0, 120), ...base }, now, who);
        break;
      }
      const ref = target.ref;
      push(s, { at: now, by: who.id, name: who.name, text });
      const tracks: Track[] = [];
      if (ref.listId) {
        // Un mix que empieza en una canción: primero esa canción y después el mix.
        if (ref.videoId && ref.index === undefined && isMix(ref.listId))
          tracks.push({ kind: 'yt', key: `t${s.seq}a`, videoId: ref.videoId, title: meta.title?.slice(0, 120), ...base });
        tracks.push({ kind: 'ytlist', key: `t${s.seq}b`, listId: ref.listId, index: ref.index ?? 0, title: meta.listTitle?.slice(0, 120), ...base });
      } else tracks.push({ kind: 'yt', key: `t${s.seq}`, videoId: ref.videoId!, title: meta.title?.slice(0, 120), ...base });
      for (const t of tracks) if (!enqueue(s, t, now, who)) break;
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
      resetVotes(s);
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
      const whole = /^(todo|toda|lista|all)$/i.test(arg);
      if (whole && s.now.kind !== 'ytlist') {
        dj(s, now, '/skip todo es para listas y mixes. Usa /skip.', who.id);
        break;
      }
      if (whole && s.now.by !== who.id) {
        dj(s, now, `Solo ${s.now.byName} puede saltar la lista entera. Usa /skip para votar la canción.`, who.id);
        break;
      }
      push(s, { at: now, by: who.id, name: who.name, text });
      if (whole) {
        dj(s, now, `⏭ ${who.name} saltó su lista entera.`);
        startNext(s, now);
        break;
      }
      if (s.now.by === who.id) {
        dj(s, now, `⏭ ${who.name} saltó su propia canción.`);
        advance(s, now);
        break;
      }
      const votes = new Set(s.skipVotes ?? []).add(who.id);
      const need = votesNeeded(meta.voters ?? 1);
      s.skipVotes = [...votes];
      if (votes.size >= need) {
        dj(s, now, `⏭ Votación superada (${votes.size}/${need}): ¡siguiente!`);
        advance(s, now);
      } else dj(s, now, `🗳️ ${who.name} vota saltar (${votes.size}/${need}). Escribe /skip para apoyar.`);
      break;
    }
    case 'stop':
    case 'parar': {
      if (!s.now && !s.queue.length) {
        dj(s, now, 'Ya está en silencio.', who.id);
        break;
      }
      push(s, { at: now, by: who.id, name: who.name, text });
      const votes = new Set(s.stopVotes ?? []).add(who.id);
      const need = votesNeeded(meta.voters ?? 1);
      s.stopVotes = [...votes];
      if (votes.size >= need) {
        s.now = null;
        s.queue = [];
        resetVotes(s);
        dj(s, now, `🔇 Votación superada (${votes.size}/${need}): música apagada.`);
      } else dj(s, now, `🗳️ ${who.name} vota apagar la música (${votes.size}/${need}). Escribe /stop para apoyar.`);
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

/** Posición que informa un reproductor dentro de una lista. */
export interface ListPos {
  index: number;
  /** Era la última canción de la lista. */
  last?: boolean;
}

const isYouTube = (t: NowPlaying | null): t is Extract<NowPlaying, { kind: 'yt' | 'ytlist' }> => !!t && (t.kind === 'yt' || t.kind === 'ytlist');

/**
 * Un cliente avisa de que terminó la canción `key` (en una lista, la de posición `pos.index`).
 * Solo avanza si sigue siendo la actual (evita saltos dobles cuando avisan todos) y si lleva
 * unos segundos sonando (un reproductor que falla al cargar no debe saltarla para todos).
 */
export function trackEnded(prev: Social | undefined, key: string, now: number, pos?: ListPos): Social | null {
  const cur = prev?.now ?? null;
  if (!prev || !isYouTube(cur) || cur.key !== key) return null;
  if (now - cur.startedAt < MIN_PLAY_MS) return null;
  const s = clone(prev);
  if (cur.kind === 'ytlist') {
    if (!pos || pos.index !== cur.index) return null;
    if (pos.last) startNext(s, now);
    else advance(s, now);
  } else startNext(s, now);
  return s;
}

/**
 * Un reproductor informa de que el dueño del vídeo bloquea su reproducción fuera de YouTube (errores 101/150).
 * Es una propiedad del vídeo, no del navegador, así que se salta para todos (en una lista, solo esa canción).
 */
export function trackUnplayable(prev: Social | undefined, key: string, now: number, index?: number): Social | null {
  const cur = prev?.now ?? null;
  if (!prev || !isYouTube(cur) || cur.key !== key) return null;
  if (cur.kind === 'ytlist' && index !== cur.index) return null;
  const s = clone(prev);
  if (cur.kind === 'ytlist') {
    dj(s, now, `⚠️ La canción ${cur.index + 1} de la lista no se puede reproducir fuera de YouTube. Saltando…`);
    advance(s, now);
  } else {
    dj(s, now, `⚠️ ${trackLabel(cur)} no se puede reproducir aquí: su dueño bloquea la reproducción fuera de YouTube. Saltando…`);
    startNext(s, now);
  }
  return s;
}

/** El primer reproductor que carga una lista informa de cuántas canciones tiene. */
export function listInfo(prev: Social | undefined, key: string, count: number, now: number): Social | null {
  const cur = prev?.now ?? null;
  if (!prev || cur?.kind !== 'ytlist' || cur.key !== key || cur.count !== undefined) return null;
  if (!Number.isInteger(count) || count < 1 || count > 5000) return null;
  const s = clone(prev);
  (s.now as Extract<NowPlaying, { kind: 'ytlist' }>).count = count;
  if (cur.index >= count) startNext(s, now);
  return s;
}

/** Lo que ve un jugador: sin las respuestas privadas de otros. */
export function socialView(s: Social | undefined, playerId: string | null): SocialView {
  if (!s) return { chat: [], now: null, queue: [], skipVotes: [], stopVotes: [] };
  return {
    chat: s.chat.filter((m) => !m.only || m.only === playerId),
    now: s.now,
    queue: s.queue,
    skipVotes: s.skipVotes ?? [],
    stopVotes: s.stopVotes ?? [],
  };
}
