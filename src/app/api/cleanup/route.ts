// GET /api/cleanup -> borra salas sin actividad en 24 h. La llama un Cron Job de Vercel una vez al día.
import { errorResponse, store } from '@/lib/rooms';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'No autorizado.' }, { status: 401 });
    const deleted = await store().deleteInactive(new Date(Date.now() - 24 * 60 * 60 * 1000));
    return Response.json({ deleted });
  } catch (e) {
    return errorResponse(e);
  }
}
