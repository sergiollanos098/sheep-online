// POST /api/rooms/[code]/chat  { text }     -> mensaje de chat o comando para el DJ (/play, /radio, /skip...)
//                              { ended }    -> el reproductor de un cliente terminó la canción `ended`
//                              { blocked }  -> el dueño del vídeo `blocked` impide reproducirlo fuera de YouTube
import { HttpError, authenticate, errorResponse, loadRoom, mutateRoom, viewResponse } from '@/lib/rooms';
import { applyChat, playCommandVideo, trackEnded, trackUnplayable, type PlayMeta } from '@/lib/social';

export const dynamic = 'force-dynamic';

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
    const body = (await req.json().catch(() => ({}))) as { text?: unknown; ended?: unknown; blocked?: unknown };
    const playerId = authenticate(req, await loadRoom(code));
    const videoId = typeof body.text === 'string' ? playCommandVideo(body.text) : null;
    const meta = videoId ? await lookupVideo(videoId) : {};
    const row = await mutateRoom(code, (r) => {
      authenticate(req, r);
      const now = Date.now();
      if (typeof body.ended === 'string') {
        const social = trackEnded(r.state.social, body.ended, now);
        return social ? { state: r.state, social } : null;
      }
      if (typeof body.blocked === 'string') {
        const social = trackUnplayable(r.state.social, body.blocked, now);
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
