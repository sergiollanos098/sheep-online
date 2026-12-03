-- Salas de Rebaño Disfrazado. Ejecutar una vez en el SQL Editor de Supabase.
create table if not exists rooms (
  code text primary key,              -- 5 letras, p. ej. 'OVEJA'
  state jsonb not null,
  version int not null default 0,
  tokens jsonb not null default '{}', -- playerId -> token
  updated_at timestamptz default now()
);

-- Sin políticas: con RLS activado, solo el servidor (service_role) puede leer y escribir.
alter table rooms enable row level security;

-- Para la limpieza diaria de salas inactivas.
create index if not exists rooms_updated_at_idx on rooms (updated_at);

-- Permisos explícitos solo para el servidor (algunos proyectos no los dan automáticamente).
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.rooms to service_role;
