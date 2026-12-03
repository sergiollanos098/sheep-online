# Despliegue paso a paso (Supabase + GitHub + Vercel)

Todo lo de esta guía lo haces tú en los paneles web. El código ya está listo: no hace falta tocarlo.
Donde pone `<...>` va un valor que copias de tu panel; no hay ninguno inventado en el repositorio.

## 1. Supabase (base de datos y tiempo real)

1. Entra en <https://supabase.com/dashboard> → **New project**.
   - Region: **South America (São Paulo)**.
   - Apunta la contraseña de la base de datos en un sitio seguro (la app no la usa, pero Supabase te la pide).
2. Cuando el proyecto esté listo: menú izquierdo → **SQL Editor** → **New query**.
   Pega el contenido completo de `supabase/migrations/001_rooms.sql` y pulsa **Run**. Debe decir *Success. No rows returned*. (Incluye los permisos para el servidor; si creaste la tabla con una versión anterior del archivo, ejecuta también `002_grants.sql`.)
3. Comprueba en **Table Editor** que existe la tabla `rooms` y que aparece con RLS activado (candado). Sin políticas: así solo el servidor puede leerla.
4. **Realtime:** en **Project Settings → Realtime**, deja activada la opción que permite canales públicos
   (*Allow public access* o similar). El juego usa un canal Broadcast público por sala que solo transmite el número de versión, nunca cartas.
5. Copia las claves en **Project Settings → API Keys** (en algunos paneles, **Settings → API**):
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL` (también aparece en **Project Settings → Data API**).
   - **anon public** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   - **service_role secret** → `SUPABASE_SERVICE_ROLE_KEY`.

   Si tu panel muestra claves nuevas (*publishable* / *secret*), usa la pestaña **Legacy API Keys** para copiar `anon` y `service_role`: el aviso de tiempo real usa la API REST de Realtime, que las acepta tal cual.

> La `service_role` salta todas las protecciones de la base de datos. No la pegues en el chat, en el código ni en ninguna variable que empiece por `NEXT_PUBLIC_`.

## 2. Probar en local

1. En la carpeta del proyecto ya existe `.env.local` con las variables vacías. Ábrelo y pega los tres valores del paso 1.5.
2. Ejecuta:
   ```bash
   npm install
   npm test
   npm run dev
   ```
3. Abre <http://localhost:3000>, crea una sala y, en otro navegador (o en <http://127.0.0.1:3000>, que tiene su propio almacenamiento), únete con el código.
   Junto al código de sala verás 🟢 si el tiempo real está conectado (🟡 = consultando cada pocos segundos).

Sin `.env.local` la app también funciona en local con un almacén en memoria (útil para probar), pero en Vercel siempre hace falta Supabase.

## 3. GitHub

1. Crea un repositorio **privado** vacío en <https://github.com/new> (sin README ni .gitignore).
2. En la carpeta del proyecto:
   ```bash
   git status            # .env.local NO debe aparecer en la lista
   git remote add origin <URL de tu repositorio>
   git push -u origin main
   ```
   `.env.local` está en `.gitignore`; compruébalo con `git check-ignore -v .env.local` (debe responder con la línea de `.gitignore`).

## 4. Vercel

1. <https://vercel.com/new> → **Add New → Project** → importa el repositorio de GitHub.
   Vercel detecta Next.js solo: **no cambies los comandos de build**.
2. Antes de pulsar Deploy, despliega **Environment Variables** y añade las tres variables (para **Production** y **Preview**):

   | Variable | Valor | ¿Pública? |
   | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL | Sí |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key | Sí |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key | **No** |
   | `CRON_SECRET` *(opcional)* | una cadena larga aleatoria que inventes tú | No |

   Alternativa: instala la integración de Supabase desde el Marketplace de Vercel, que sincroniza las variables sola (revisa que los nombres coincidan con la tabla).
3. Pulsa **Deploy**.
4. **Región de funciones:** `vercel.json` ya pide `gru1` (São Paulo). Comprueba en **Settings → Functions** que la región es `gru1`; si no, elígela ahí y vuelve a desplegar.
5. **Cron de limpieza:** `vercel.json` programa `/api/cleanup` una vez al día para borrar salas sin actividad en 24 h. Lo verás en **Settings → Cron Jobs**. Si definiste `CRON_SECRET`, Vercel la envía automáticamente.
6. A partir de aquí, cada `git push` a `main` vuelve a desplegar y cada rama genera una URL de vista previa.

> Si cambias variables de entorno después del primer despliegue, haz **Redeploy** para que se apliquen (las `NEXT_PUBLIC_` se incrustan al compilar).

## Pipeline: push → pruebas → despliegue

No hace falta configurar nada más que la importación del paso 4:

| Qué haces | Qué pasa |
| --- | --- |
| `git push` a `main` | GitHub Actions (`.github/workflows/ci.yml`) pasa tipos, pruebas y build, y muestra ✅/❌ en GitHub. A la vez, Vercel ejecuta `npm run vercel-build` (**pruebas + build**) y, si todo pasa, publica en producción. |
| `git push` a otra rama | Igual, pero Vercel crea una **URL de vista previa** y no toca producción. |
| Una prueba falla | El build de Vercel falla y **no se publica**: producción sigue con la última versión buena. |

- Las pruebas nunca tocan tu base de datos: `src/test/setup.ts` quita las claves de Supabase y usan un almacén en memoria.
- Para ver un despliegue: Vercel → tu proyecto → **Deployments** (cada uno muestra el commit y su log).
- Para volver atrás: en **Deployments**, elige uno anterior → **⋯ → Promote to Production** (o Instant Rollback).

## 5. Prueba final (criterio de la Fase 5)

1. Abre la URL pública de Vercel en **tres dispositivos distintos** (p. ej. PC, móvil y portátil).
2. En uno, escribe tu nombre → **Crear sala**. Comparte el código o el enlace.
3. En los otros dos, **Unirse** con el código.
4. El anfitrión pulsa **Empezar partida**. Jugad hasta que alguien gane.
5. Comprueba: las jugadas aparecen en los demás en menos de 1 s (🟢 junto al código), la cancelación en cadena funciona y recargar la página conserva el asiento.

## Problemas frecuentes

| Síntoma | Causa probable |
| --- | --- |
| «El servidor no tiene configurado Supabase» | Faltan variables en Vercel o no hiciste Redeploy tras añadirlas. |
| «Supabase: relation "rooms" does not exist» | No ejecutaste `001_rooms.sql` en el SQL Editor. |
| «Supabase: permission denied for table rooms» (error 500 al crear sala) | Tu proyecto no da permisos automáticamente a tablas nuevas. Ejecuta `supabase/migrations/002_grants.sql` en el SQL Editor. |
| Error 500 y en `NEXT_PUBLIC_SUPABASE_URL` pusiste `…/rest/v1/` | Usa solo la URL base `https://xxxx.supabase.co` (el código ya ignora la ruta extra, pero mejor corregirla). |
| 🟡 en vez de 🟢 junto al código | El canal Realtime no conecta: revisa `NEXT_PUBLIC_SUPABASE_ANON_KEY` y que Realtime permita canales públicos. El juego sigue funcionando (consulta cada 5 s). |
| La sala no existe al volver días después | El Cron borra salas con más de 24 h sin actividad, o Supabase pausó el proyecto (plan gratuito): reactívalo desde su panel. |

## Avisos

- En el plan gratuito, Supabase pausa un proyecto tras unos días sin uso; se reactiva desde el panel en un clic.
- El plan Hobby de Vercel es para uso personal y no comercial, lo que encaja con jugar entre amigos.
