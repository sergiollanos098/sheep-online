// POST /api/rooms/[code]/join { name } -> une a la sala en lobby (máx. 6). Si ya tienes asiento, lo devuelve.
import { addPlayer } from '@/engine/reducer';
import { HttpError, authenticate, cleanName, errorResponse, loadRoom, mutateRoom, newPlayer } from '@/lib/rooms';

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const current = await loadRoom(code);
    // Reconexión: si las cabeceras ya identifican un asiento válido, no se crea otro.
    if (req.headers.get('x-player-id')) {
      try {
        const playerId = authenticate(req, current);
        return Response.json({ code: current.code, playerId, playerToken: current.tokens[playerId] });
      } catch {
        /* asiento inválido: se une como jugador nuevo */
      }
    }
    const body = await req.json().catch(() => ({}));
    const name = cleanName(body?.name);
    const { playerId, playerToken } = newPlayer();
    const row = await mutateRoom(code, (r) => {
      const res = addPlayer(r.state, { id: playerId, name });
      if (!res.ok) throw new HttpError(409, res.error);
      return { state: res.state, tokens: { ...r.tokens, [playerId]: playerToken } };
    });
    return Response.json({ code: row.code, playerId, playerToken }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
