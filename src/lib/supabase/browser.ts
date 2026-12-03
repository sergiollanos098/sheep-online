'use client';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseUrl } from './url';

let client: SupabaseClient | null = null;

/** Cliente del navegador con la anon key: solo para suscribirse al canal Broadcast de la sala. */
export function supabaseBrowser(): SupabaseClient | null {
  const url = supabaseUrl();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anon) return null;
  client ??= createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}
