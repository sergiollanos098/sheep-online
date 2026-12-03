# 🐑 Rebaño Disfrazado

Juego de cartas web multijugador (2–6 jugadores, uso recreativo entre amigos): junta rebaños de ovejas disfrazadas, delata los de tus rivales y que no te pille el depredador. Arte, nombres y textos propios.

- **Especificación:** [docs/SPEC.md](docs/SPEC.md)
- **Decisiones de interpretación:** [docs/DECISIONS.md](docs/DECISIONS.md)
- **Despliegue paso a paso:** [docs/DEPLOY.md](docs/DEPLOY.md)

## Puesta en marcha

```bash
npm install
npm test        # motor de reglas + API (incluye 1.000 partidas simuladas)
npm run dev     # http://localhost:3000
```

- `/local`: partida en una sola PC (hot seat), con bots opcionales. No necesita servidor.
- `/` → **Crear sala** / **Unirse**: partida online. Sin `.env.local` usa un almacén en memoria (solo desarrollo); con Supabase configurado usa la base de datos y el tiempo real.

## Estructura

```
src/engine/            reglas puras (sin red ni React)
  deck.config.json     números del mazo: copias, rebaños para ganar, efectos de depredador, plazos
  config.ts            lee el JSON y define nombres/textos propios
  types.ts, deck.ts    tipos y mazo con RNG con semilla
  reducer.ts           applyIntent(state, playerId, intent, now) y tick(state, now)
  view.ts              viewFor(state, playerId): sin manos ajenas, mazo ni RNG
  hints.ts, bot.ts     pistas de jugabilidad para la UI y bot aleatorio
  __tests__/           una prueba por carta y por caso borde + simulación
src/app/               inicio, /local, /sala/[code] y rutas de API
src/components/        mesa, cartas SVG, diálogos, registro, avisos
src/lib/               almacén de salas, clientes de Supabase, sincronización
supabase/migrations/   001_rooms.sql
```

## Ajustar el mazo

Edita `src/engine/deck.config.json` (copias de cada Acción, efectos de los 6 depredadores, rebaños para ganar, plazos de respuesta) y ejecuta `npm test`. Los valores por defecto no son el reparto oficial del juego físico.
