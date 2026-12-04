# Decisiones de interpretación

Cuando la spec es ambigua se elige la interpretación más simple y se anota aquí.

## Nombres propios (regla 4)

El producto se llama **Rebaño Disfrazado** y no usa nombres, textos ni arte del juego original. Equivalencias con la spec:

| Spec (original) | Nombre en el juego | Id interno |
| --- | --- | --- |
| Nice Try | ¡Ni hablar! | `cancel` |
| Expose | Delatar | `expose` |
| Steal | Birlar | `steal` |
| Draw 2 | Roba 2 | `draw2` |
| Take 2 | Cosecha | `take2` |
| Gimme | Pásamela | `request` |
| Dig | Escarbar | `dig` |
| Yank | Arrastre | `raid` |
| Double Yank | Doble Arrastre | intención `doubleYank` |
| Yoink | Tirón | `snatch` |
| Restock | Renovar | `restock` |
| Ataque | Depredador (Lobo, Zorro, Águila, Oso, Puma, Coyote) | `attack` |

Los números (copias, rebaños para ganar, efectos de los depredadores, ventanas) están en `src/engine/deck.config.json`, que `src/engine/config.ts` lee.

## Reglas

1. **Elecciones de Renovar y Pásamela.** El modo de Pásamela (nombrar carta o dejar elegir) y su objetivo se eligen al jugarla, para que los rivales sepan qué están cancelando. Renovar se elige (mano o Campo) cuando se resuelve, con `answerChoice`.
2. **Renovar «mano» termina el turno sin el robo normal de fin de turno.** Las 5 cartas robadas sustituyen al robo final.
3. **Quién puede responder con ¡Ni hablar!** A la Acción original puede responder cualquier jugador salvo quien la jugó. Tras cada cancelación puede responder cualquiera salvo quien jugó la última (incluido el autor original). Cada cancelación reinicia el plazo y la lista de quienes pasaron. Quien ya pasó en la ventana actual no puede cancelar en ella.
4. **Resolución de la pila.** Número impar de cancelaciones: la Acción se cancela. Par: se resuelve. Todas las cartas jugadas van al descarte (Delatar resuelto se queda sobre el rebaño).
5. **Objetivos que dejan de ser válidos** al resolverse (p. ej., el rival se quedó sin cartas porque gastó la última en cancelar): la Acción no tiene efecto y va al descarte.
6. **Rebaño comodín: «máximo uno en juego»** se interpreta como uno por jugador. Solo admite ovejas normales (no Doradas). Su tipo es `wild`: no puedes llevarte con Arrastre un comodín si ya tienes uno.
7. **Tirón** puede usarse sobre cualquier rebaño completo, incluso propio. La carta de arriba es la última añadida. Si el rebaño estaba delatado, el Delatar va al descarte.
8. **Izquierda = siguiente jugador** en el orden de turno (sentido horario); derecha = el anterior.
9. **Pases y descartes de depredador** son simultáneos: todos eligen y luego se mueven las cartas a la vez (nadie pasa la carta que acaba de recibir). Quien no tiene cartas no elige, pero recibe.
10. **Coyote («quien tenga más cartas»)**: si hay empate, descartan 2 todos los empatados, cada uno elige cuáles.
11. **Plazo para elegir.** Las elecciones (pases, descartes, Pásamela, Renovar) tienen un plazo (`choiceWindowMs`, 45 s) para que un jugador desconectado no bloquee la partida; al vencer se elige al azar.
12. **Comprobación de victoria** tras cada paso resuelto, para todos los jugadores, empezando por el jugador en turno y siguiendo el orden de turno. Puede ganar alguien fuera de su turno (p. ej., al recibir un pase).
13. **Jugador inicial** al azar con el RNG del servidor.
14. **Mazo vacío.** Se baraja el descarte. Si el descarte está vacío **o solo contiene depredadores**, el robo no ocurre (esto último evita un bucle infinito de depredador → reemplazo → depredador).
15. **El depredador va al descarte** después de aplicar su efecto y antes del robo de reemplazo.
16. **Comprar** con 2 Ovejas Doradas iguales está permitido (son cartas iguales).
17. **Pedir con Pásamela** no puede nombrar depredadores (nunca están en una mano).

## Técnica

1. **`awaitingChoice`** se generaliza respecto a la spec: `{ kind, playerIds, answers, count, context, deadline }`, porque los depredadores piden elegir a varios jugadores a la vez.
2. **Log con visibilidad.** Cada entrada puede llevar `only: playerId[]`; `viewFor` filtra las privadas (qué carta robaste, qué te pasaron).
3. **Tiempo como parámetro.** `applyIntent(state, playerId, intent, now)` recibe la hora para ser puro; `tick(state, now)` resuelve ventanas vencidas de forma perezosa.
4. **Cola de tareas interna** (`state.queue`): robos, depredadores, reposición del Campo y fin de turno se procesan en orden y se pausan cuando hace falta una respuesta o una elección.
5. **`version` del cliente** en `POST /intent` es informativa: el servidor siempre valida la intención contra el estado más reciente.
6. **Modo sin Supabase (solo desarrollo).** Si faltan las variables de Supabase, las rutas de API usan un almacén en memoria y el cliente consulta `/view` cada segundo. En Vercel siempre hace falta Supabase.
7. **Ventana de respuesta en modo local (hot seat):** sin plazo práctico y con `autoPassIfNoCancel`, para no pasar el dispositivo a quien no puede cancelar.

## Reglas de la casa

1. **Rebaños para ganar: 5 con 2 jugadores, 4 con 3–4 y 3 con 5–6** (a petición del usuario; antes se usó 3 para todos). Se edita en `flocksToWin` de `src/engine/deck.config.json`.

## Chat y música (DJ Oveja)

- El chat y la música se guardan dentro de `rooms.state` como `state.social` (no hace falta migración).
  El motor no lo lee ni lo modifica; `mutateRoom` lo conserva en cada escritura y `viewResponse` lo separa de la vista del juego.
- Lógica pura y compartida en `src/lib/social.ts` (servidor y partida local). Historial: 60 mensajes; máx. 200 caracteres;
  5 mensajes cada 5 s por jugador. Las respuestas de ayuda/errores del DJ son privadas (`only`).
- Música a elección: solo vídeos de YouTube mediante el **reproductor oficial incrustado** (IFrame API), visible y de al menos
  200×200 px como exigen sus condiciones. No se descarga ni se extrae audio. El servidor valida el enlace con el oEmbed público
  de YouTube (sin clave) para obtener el título y rechazar vídeos privados o que no permiten insertarse.
- "Radio de la casa": 4 emisoras de música original generada con Web Audio (`src/components/radio.ts`), sin grabaciones.
- Lo que suena es común a la sala; el volumen y el silencio son de cada jugador (localStorage).
- Estilo "bot de música": el reproductor de YouTube va sin controles (nadie pausa ni adelanta por su cuenta) y cada cliente
  se resincroniza si se desfasa más de 4 s. **No se oculta el vídeo**: las condiciones de YouTube exigen que el reproductor
  sea visible (mín. 200×200) y prohíben separar el audio; se muestra al tamaño mínimo.
- Saltar (`/skip`) y apagar (`/stop`) van por votación con mayoría estricta de los jugadores de la sala (2 de 2, 2 de 3,
  3 de 4...; en local votan solo las personas). Quien pidió la canción puede saltarla sin votar. Los votos se reinician
  al cambiar de canción.
- Vídeos cuyo dueño bloquea la reproducción fuera de YouTube (errores 101/150 del reproductor, p. ej. muchos de discográficas):
  no se pueden detectar antes de cargarlos; el primer reproductor que lo detecta lo avisa y el DJ lo salta para todos.
- Fin de canción: cada cliente avisa con la clave de la pista; el servidor avanza solo si sigue siendo la actual y lleva ≥5 s
  sonando. Cualquier otro error de carga se muestra solo a ese jugador y no salta la canción a los demás.
- En `127.0.0.1` YouTube no permite el reproductor incrustado; en `localhost` y en el dominio de Vercel sí.
- Listas y mixes de YouTube: se reproducen con el propio reproductor oficial (`loadPlaylist`), así no hace falta la API de
  datos de YouTube (que pide clave y no admite mixes `RD…`). La sala guarda la lista como un único elemento de la cola con
  la posición actual (`index`) y la sincroniza: el primer reproductor informa de cuántas canciones tiene; al terminar una
  canción (o si el reproductor pasa solo a la siguiente) se avisa con la posición y el servidor solo avanza si coincide.
  `/skip` salta una canción de la lista (por votación); `/skip todo` salta la lista entera y solo puede hacerlo quien la pidió.
  Un enlace `watch?v=X&list=RD…` (mix que empieza en una canción) pone primero esa canción y después el mix.
  Listas personales (WL, LL, LM) no se aceptan porque solo las ve su dueño.

### /play por nombre y enlaces de Spotify

- **Por nombre** (`/play de música ligera`): el servidor busca con la YouTube Data API v3 (`search.list`, solo vídeos que se pueden insertar). Necesita `YOUTUBE_API_KEY`; sin ella el DJ lo explica y los enlaces siguen funcionando. Cada búsqueda gasta 100 de las 10 000 unidades diarias gratis, por eso se guardan 6 h en memoria. No se raspa la web de YouTube (lo prohíben sus términos).
- **Spotify**: el audio de Spotify no se puede reproducir sincronizado para todos (su reproductor insertado da 30 s sin sesión y la Web Playback SDK exige Premium e inicio de sesión de cada jugador; además, desde febrero de 2026 su Web API exige Premium al dueño de la app). Como los bots de Discord, se lee el nombre de la canción con el oEmbed público de Spotify (sin clave) y se pone ese tema desde YouTube. Solo canciones sueltas: el oEmbed de un álbum o lista no trae sus canciones.
- Una palabra suelta de 11 letras (`/play Thunderbolt`) parece un id de vídeo: si YouTube dice que no existe, se busca como nombre.
- La partida local usa `POST /api/music/lookup` (con un límite de 10 por minuto por IP) para resolver el `/play` antes de aplicarlo en el navegador.
