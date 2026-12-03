/**
 * Devuelve solo el origen de la Project URL (https://xxxx.supabase.co).
 * Tolera que se pegue la URL de la API REST (…/rest/v1/) o con barra final: supabase-js añade las rutas por su cuenta.
 */
export function supabaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/^["']|["']$/g, '');
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}
