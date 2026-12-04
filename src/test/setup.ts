// Las pruebas nunca deben tocar la base de datos real, ni siquiera dentro del build de Vercel,
// donde existen VERCEL=1 y las claves de Supabase. Aquí se quitan para usar el almacén en memoria.
for (const k of ['VERCEL', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET', 'YOUTUBE_API_KEY']) {
  delete process.env[k];
}
