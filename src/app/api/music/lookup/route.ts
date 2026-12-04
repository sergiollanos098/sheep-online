// POST /api/music/lookup { text } -> PlayMeta
// Para la partida local (sin sala en el servidor): resuelve un /play (título, búsqueda por nombre, Spotify)
// antes de aplicarlo en el navegador. Límite sencillo por IP para no gastar la cuota de búsquedas de YouTube.
import { lookupPlay } from '@/lib/music';
import { playCommandTarget } from '@/lib/social';

export const dynamic = 'force-dynamic';

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;
const hits = new Map<string, number[]>();

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { text?: unknown };
  if (typeof body.text !== 'string' || body.text.length > 300 || !playCommandTarget(body.text)) return Response.json({});
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) return Response.json({ rejected: 'Demasiadas peticiones seguidas. Espera un minuto.' });
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 1000) hits.clear();
  return Response.json(await lookupPlay(body.text), { headers: { 'Cache-Control': 'no-store' } });
}
