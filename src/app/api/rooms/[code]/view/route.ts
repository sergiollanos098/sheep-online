// GET /api/rooms/[code]/view -> viewFor(state, playerId) + version. Resuelve antes las ventanas vencidas.
import { authenticate, errorResponse, freshRoom, loadRoom, viewResponse } from '@/lib/rooms';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const playerId = authenticate(req, await loadRoom(code));
    const row = await freshRoom(code);
    return Response.json(viewResponse(row, playerId), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
