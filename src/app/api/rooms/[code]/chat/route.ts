// POST /api/rooms/[code]/chat  { text }                  -> mensaje de chat o comando para el DJ (/play, /radio, /skip...)
//                              { ended, index?, last? }  -> el reproductor de un cliente terminó la canción `ended`
//                              { blocked, index? }       -> el dueño del vídeo impide reproducirlo fuera de YouTube
//                              { listInfo, count }       -> cuántas canciones tiene la lista que suena
import { HttpError, authenticate, errorResponse, loadRoom, mutateRoom, viewResponse } from '@/lib/rooms';
import { applyChat, listInfo, playCommandRef, trackEnded, trackUnplayable, type PlayMeta } from '@/lib/social';

export const dynamic = 'force-dynamic';

async function oembed(target: string): Promise<{ status: number; title?: string }> {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(target)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000), cache: 'no-store' });
    if (!res.ok) return { status: res.status };
    const body = (await res.json()) as { title?: unknown };
    return { status: res.status, title: typeof body.title === 'string' ? body.title : undefined };
  } catch {
    return { status: 0 }; // sin red o lento
  }
}

/** Título de una lista (los mixes no tienen oEmbed: se quedan con el nombre genérico). */
async function lookupList(listId: string): Promise<string | undefined> {
  if (listId.startsWith('RD')) return undefined;
  return (await oembed(`https://www.youtube.com/playlist?list=${listId}`)).title;
}

/** Consulta el oEmbed público de YouTube (sin clave) para validar el vídeo y obtener su título. */
async function lookupVideo(videoId: string): Promise<PlayMeta> {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000), cache: 'no-store' });
    if (res.status === 401 || res.status === 403) return { rejected: 'Ese vídeo no permite reproducirse fuera de YouTube. Prueba con otro.' };
    if (res.status === 404 || res.status === 400) return { rejected: 'Ese vídeo no existe o es privado.' };
    if (!res.ok) return {};
    const body = (await res.json()) as { title?: unknown };
    return typeof body.title === 'string' ? { title: body.title } : {};
  } catch {
    return {}; // sin red o lento: se pone igualmente, sin título
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const body = (await req.json().catch(() => ({}))) as {
      text?: unknown;
      ended?: unknown;
      blocked?: unknown;
      listInfo?: unknown;
      index?: unknown;
      last?: unknown;
      count?: unknown;
    };
    const playerId = authenticate(req, await loadRoom(code));
    const ref = typeof body.text === 'string' ? playCommandRef(body.text) : null;
    const meta: PlayMeta = {};
    if (ref?.videoId) Object.assign(meta, await lookupVideo(ref.videoId));
    // En una lista no se rechaza por el vídeo inicial: la lista sigue aunque esa canción falle.
    if (ref?.listId) {
      if (meta.rejected) delete meta.rejected;
      meta.listTitle = await lookupList(ref.listId);
    }
    const index = typeof body.index === 'number' && Number.isInteger(body.index) ? body.index : undefined;
    const row = await mutateRoom(code, (r) => {
      authenticate(req, r);
      const now = Date.now();
      if (typeof body.ended === 'string') {
        const social = trackEnded(r.state.social, body.ended, now, index === undefined ? undefined : { index, last: body.last === true });
        return social ? { state: r.state, social } : null;
      }
      if (typeof body.blocked === 'string') {
        const social = trackUnplayable(r.state.social, body.blocked, now, index);
        return social ? { state: r.state, social } : null;
      }
      if (typeof body.listInfo === 'string') {
        const social = listInfo(r.state.social, body.listInfo, Number(body.count), now);
        return social ? { state: r.state, social } : null;
      }
      const me = r.state.players.find((p) => p.id === playerId);
      if (!me) throw new HttpError(403, 'No estás en esta sala.');
      const res = applyChat(r.state.social, { id: me.id, name: me.name }, body.text, now, { ...meta, voters: r.state.players.length });
      if (!res.ok) throw new HttpError(422, res.error);
      return { state: r.state, social: res.social };
    });
    return Response.json(viewResponse(row, playerId), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
