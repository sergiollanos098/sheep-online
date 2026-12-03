// POST /api/rooms { name } -> crea una sala y devuelve code, playerId, playerToken.
import { createLobby } from '@/engine/reducer';
import { HttpError, cleanName, errorResponse, newCode, newPlayer, store } from '@/lib/rooms';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = cleanName(body?.name);
    const { playerId, playerToken } = newPlayer();
    const state = createLobby({ id: playerId, name });
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = newCode();
      if (await store().insert({ code, state, version: 0, tokens: { [playerId]: playerToken } }))
        return Response.json({ code, playerId, playerToken }, { status: 201 });
    }
    throw new HttpError(503, 'No se pudo generar un código de sala libre. Inténtalo otra vez.');
  } catch (e) {
    return errorResponse(e);
  }
}
