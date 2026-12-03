// POST /api/rooms/[code]/intent { version, intent } -> aplica la intención y responde la vista nueva o un error legible.
import { applyIntent } from '@/engine/reducer';
import type { Intent } from '@/engine/types';
import { HttpError, authenticate, errorResponse, mutateRoom, viewResponse } from '@/lib/rooms';

const INTENT_TYPES = new Set([
  'playAction',
  'doubleYank',
  'fieldTrade',
  'buy',
  'payExpose',
  'playWildFlock',
  'niceTry',
  'passResponse',
  'answerChoice',
  'endTurn',
]);

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const body = await req.json().catch(() => null);
    const intent = body?.intent as Intent | undefined;
    if (!intent || typeof intent !== 'object' || !INTENT_TYPES.has(intent.type)) throw new HttpError(400, 'Intención inválida.');
    let playerId = '';
    const row = await mutateRoom(code, (r) => {
      playerId = authenticate(req, r);
      let res;
      try {
        res = applyIntent(r.state, playerId, intent, Date.now());
      } catch {
        throw new HttpError(400, 'Intención mal formada.');
      }
      if (!res.ok) throw new HttpError(422, res.error);
      return { state: res.state };
    });
    return Response.json(viewResponse(row, playerId));
  } catch (e) {
    return errorResponse(e);
  }
}
