// POST /api/rooms/[code]/start -> solo el anfitrión; reparte y empieza.
import { randomInt } from 'node:crypto';
import { startGame } from '@/engine/reducer';
import { HttpError, authenticate, errorResponse, mutateRoom, viewResponse } from '@/lib/rooms';

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    let playerId = '';
    const row = await mutateRoom(code, (r) => {
      playerId = authenticate(req, r);
      if (r.state.hostId !== playerId) throw new HttpError(403, 'Solo el anfitrión puede empezar la partida.');
      const res = startGame(r.state, randomInt(2 ** 31), Date.now());
      if (!res.ok) throw new HttpError(409, res.error);
      return { state: res.state };
    });
    return Response.json(viewResponse(row, playerId));
  } catch (e) {
    return errorResponse(e);
  }
}
