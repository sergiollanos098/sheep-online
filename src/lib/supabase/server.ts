import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

export function supabaseConfigured(): boolean {
  return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Cliente con la service_role key: solo para rutas de API, nunca en el navegador. */
export function supabaseAdmin(): SupabaseClient {
  if (!supabaseConfigured()) throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  client ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Publica solo el número de versión en el canal Broadcast `room:{code}` (API REST de Realtime). */
export async function broadcastVersion(code: string, version: number): Promise<void> {
  if (!supabaseConfigured()) return;
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY!}`,
      },
      body: JSON.stringify({ messages: [{ topic: `room:${code}`, event: 'version', payload: { version } }] }),
    });
    if (!res.ok) console.error('[broadcast] Realtime respondió', res.status, await res.text().catch(() => ''));
  } catch (e) {
    console.error('[broadcast] fallo al publicar', e);
  }
}
