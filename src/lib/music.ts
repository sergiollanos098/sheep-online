// Consultas externas del DJ (solo en el servidor): títulos por oEmbed, búsqueda por nombre y canciones de Spotify.
//
// - YouTube oEmbed (sin clave): valida un vídeo o una lista y da su título.
// - Búsqueda por nombre: YouTube Data API v3 (search.list), con la clave YOUTUBE_API_KEY. Cada búsqueda gasta
//   100 unidades de la cuota diaria gratuita (10 000), así que los resultados se guardan en memoria un rato.
// - Spotify: su oEmbed público (sin clave) da el nombre de la canción, que se busca en YouTube. El audio de
//   Spotify no se puede reproducir sincronizado para todos sin que cada jugador inicie sesión en Spotify Premium.
import { playCommandTarget, type PlayMeta } from './social';

const TIMEOUT_MS = 4000;

async function getJson(url: string): Promise<{ status: number; body?: unknown }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    if (!res.ok) return { status: res.status, body: await res.json().catch(() => undefined) };
    return { status: res.status, body: await res.json() };
  } catch {
    return { status: 0 }; // sin red o lento
  }
}

const titleOf = (body: unknown) => {
  const t = (body as { title?: unknown } | undefined)?.title;
  return typeof t === 'string' ? t : undefined;
};

async function youtubeOembed(target: string) {
  return getJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(target)}`);
}

/** Valida un vídeo de YouTube y obtiene su título. */
export async function lookupVideo(videoId: string): Promise<PlayMeta> {
  const r = await youtubeOembed(`https://www.youtube.com/watch?v=${videoId}`);
  if (r.status === 401 || r.status === 403) return { rejected: 'Ese vídeo no permite reproducirse fuera de YouTube. Prueba con otro.' };
  if (r.status === 404 || r.status === 400) return { rejected: 'Ese vídeo no existe o es privado.' };
  const title = titleOf(r.body);
  return title ? { title } : {}; // sin red o lento: se pone igualmente, sin título
}

/** Título de una lista (los mixes no tienen oEmbed: se quedan con el nombre genérico). */
export async function lookupList(listId: string): Promise<string | undefined> {
  if (listId.startsWith('RD')) return undefined;
  return titleOf((await youtubeOembed(`https://www.youtube.com/playlist?list=${listId}`)).body);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decode = (t: string) =>
  t.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (ENTITIES[e.toLowerCase()]) return ENTITIES[e.toLowerCase()];
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return m;
  });

const cache = new Map<string, { at: number; result: PlayMeta }>();
const CACHE_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 300;

/** Busca un vídeo de YouTube que se pueda insertar fuera de YouTube. */
export async function searchYouTube(query: string): Promise<PlayMeta> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return { rejected: 'La búsqueda por nombre aún no está activada en este servidor (falta YOUTUBE_API_KEY). Mientras tanto, pega un enlace de YouTube.' };
  const q = query.trim().toLowerCase();
  const hit = cache.get(q);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  const url =
    'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&videoEmbeddable=true&videoSyndicated=true' +
    `&q=${encodeURIComponent(query)}&key=${encodeURIComponent(key)}`;
  const r = await getJson(url);
  if (r.status === 403 || r.status === 429) {
    const reason = JSON.stringify(r.body ?? '');
    return {
      rejected: /quota/i.test(reason)
        ? 'Se agotaron las búsquedas por nombre de hoy. Pega un enlace de YouTube (eso sigue funcionando).'
        : 'YouTube rechazó la búsqueda (revisa la clave YOUTUBE_API_KEY). Pega un enlace mientras tanto.',
    };
  }
  if (r.status !== 200) return { rejected: 'No pude buscar ahora mismo. Inténtalo otra vez o pega un enlace.' };
  const item = (r.body as { items?: { id?: { videoId?: unknown }; snippet?: { title?: unknown } }[] }).items?.[0];
  const videoId = item?.id?.videoId;
  const result: PlayMeta =
    typeof videoId === 'string' && /^[\w-]{11}$/.test(videoId)
      ? { found: { videoId, title: typeof item?.snippet?.title === 'string' ? decode(item.snippet.title) : undefined } }
      : {};
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(q, { at: Date.now(), result });
  return result;
}

/** Canción de Spotify → su nombre (oEmbed público) → el mismo tema en YouTube. */
export async function lookupSpotifyTrack(id: string): Promise<PlayMeta> {
  const r = await getJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`);
  if (r.status === 404 || r.status === 400) return { rejected: 'Esa canción de Spotify no existe o no es pública.' };
  const title = titleOf(r.body);
  if (!title) return { rejected: 'No pude leer esa canción de Spotify. Prueba con su nombre: /play nombre.' };
  return searchYouTube(title);
}

/** Datos externos que necesita un mensaje de chat antes de aplicarse (solo para /play). */
export async function lookupPlay(text: string): Promise<PlayMeta> {
  const t = playCommandTarget(text);
  if (!t) return {};
  if (t.kind === 'search') return searchYouTube(t.query);
  if (t.kind === 'spotify') return t.type === 'track' ? lookupSpotifyTrack(t.id) : {};
  if (t.kind !== 'youtube') return {};
  const meta: PlayMeta = t.ref.videoId ? await lookupVideo(t.ref.videoId) : {};
  // «/play Thunderbolt»: 11 letras sueltas parecen un id de vídeo; si no existe, se busca como nombre.
  const arg = text.replace(/\s+/g, ' ').trim().split(' ').slice(1).join(' ');
  if (meta.rejected && arg === t.ref.videoId) {
    const found = await searchYouTube(arg);
    if (found.found) return found;
  }
  // En una lista no se rechaza por el vídeo inicial: la lista sigue aunque esa canción falle.
  if (t.ref.listId) {
    delete meta.rejected;
    meta.listTitle = await lookupList(t.ref.listId);
  }
  return meta;
}
