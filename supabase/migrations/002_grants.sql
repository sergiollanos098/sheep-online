-- Permisos explícitos para el servidor. Necesario en proyectos de Supabase que no dan permisos
-- automáticamente a las tablas nuevas (error "permission denied for table rooms").
-- Solo service_role (las rutas de API); anon y authenticated siguen sin acceso a la tabla.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.rooms to service_role;
