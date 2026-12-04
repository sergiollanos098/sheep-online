// POST /api/rooms/[code]/chat  { text }                  -> mensaje de chat o comando para el DJ (/play nombre|enlace, /radio, /skip...)
//                              { ended, index?, last? }  -> el reproductor de un cliente terminó la canción `ended`
//                              { blocked, index? }       -> el dueño del vídeo impide reproducirlo fuera de YouTube
//                              { listInfo, count }       -> cuántas canciones tiene la lista que suena
import { HttpError, authenticate, errorResponse, loadRoom, mutateRoom, viewResponse } from '@/lib/rooms';
import { lookupPlay } from '@/lib/music';
import { applyChat, listInfo, trackEnded, trackUnplayable } from '@/lib/social';

export const dynamic = 'force-dynamic';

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
    // /play: título del vídeo, búsqueda por nombre o canción de Spotify (antes de bloquear la sala).
    const meta = typeof body.text === 'string' ? await lookupPlay(body.text) : {};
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
