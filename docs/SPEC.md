# Sheep in Disguise — Guía para una versión digital en PC

Dec 3, 2026 · @Sergio Llanos

Este documento es la especificación completa para que Claude Code construya una versión web multijugador de Sheep in Disguise y la despliegue en Vercel. Las reglas están verificadas; donde el juego original no publica datos (reparto de Acciones, efectos de Ataque, nombres de ovejas) se fijan valores propios que el código debe leer desde configuración.

## Cómo usar este documento con Claude Code

Exporta este doc a Markdown, guárdalo en un repositorio vacío como `docs/SPEC.md` y abre Claude Code en esa carpeta con el prompt de abajo.

1. Crea una carpeta vacía (por ejemplo `sheep-online`) y ejecuta `git init` dentro.
2. Exporta este doc como Markdown y guárdalo como `docs/SPEC.md`.
3. Ten listas una cuenta de GitHub, una de Vercel y una de Supabase (las tres tienen plan gratuito).
4. Abre Claude Code en la carpeta y pega el prompt.

```markdown
Vas a construir "Rebaño Disfrazado", una versión web multijugador (2–6 jugadores, solo recreativa) del juego de cartas Sheep in Disguise, y a desplegarla en Vercel.

La especificación completa está en docs/SPEC.md. Léela entera antes de escribir código. Reglas de trabajo:

1. Sigue las fases de la sección "Fases de trabajo y criterios de aceptación" en orden. No pases a la siguiente fase hasta que sus criterios se cumplan y `npm test` pase.
2. El motor de reglas va en src/engine como TypeScript puro, sin React ni red, con una prueba unitaria por carta y por cada caso borde listado en la spec.
3. Todo número del mazo (copias por carta, rebaños para ganar, efectos de Ataque) se lee de src/engine/config.ts; nada de números mágicos en la lógica.
4. Usa solo arte y nombres propios: nada de imágenes, logos ni textos del juego original.
5. El servidor es la única autoridad: el cliente nunca decide el resultado de una acción ni recibe las manos ajenas.
6. Cuando una regla de la spec sea ambigua, elige la interpretación más simple, déjala anotada en docs/DECISIONS.md y sigue.
7. Al terminar cada fase, haz commit con un mensaje claro y resume qué falta.
8. En la fase de despliegue, guíame paso a paso por lo que debo hacer yo en los paneles de Vercel y Supabase; no inventes claves ni URLs.

Empieza por la Fase 1.
```

## Resumen del juego

Es un juego de cartas de colección de sets con mucho "take that": cada jugador junta tríos de ovejas disfrazadas (Rebaños / Flocks) mientras usa cartas de Acción para robar, destapar y destruir los rebaños rivales. Gana quien primero tenga el número requerido de rebaños distintos y ninguno expuesto.

| Dato | Valor |
| --- | --- |
| Diseñadores | Ledger Gibbs, Emily Hogan |
| Ilustrador | Sam Pratt |
| Editorial | Autopublicado (Kickstarter, 2022); edición retail de Skybound Games (marzo 2024) |
| Jugadores | 2–6 (mejor con 3–4) |
| Duración | 20–45 min |
| Edad | 10+ |
| Mecánicas | Gestión de mano, emparejamiento, push your luck, colección de sets, take that |
| Versiones | Original (familiar) y NSFW (18+, mismas reglas, otro arte) |

## Componentes y composición del mazo

El mazo base tiene 142 cartas: 72 Ovejas, 64 Acciones y 6 Instantáneas (Ataques). Algunas tiendas listan 145 porque cuentan las 3 Ovejas Doradas opcionales.

| Tipo | Cantidad | Estado del dato |
| --- | --- | --- |
| Ovejas (8 tipos distintos, cada una con su color y nombre) | 72 | Confirmado |
| Ovejas por tipo | 9 de cada una (72 ÷ 8) | Inferido, no publicado |
| Cartas de Acción (10 tipos) | 64 | Total confirmado; reparto no publicado |
| Ataques (Instantáneas) | 6 | Confirmado |
| Ovejas Doradas (regla opcional) | 3 | Confirmado |

**Nombres de ovejas.** Solo está confirmado públicamente el "Dad Sheep"; los otros 7 nombres no aparecen en fuentes abiertas. La versión digital usa estos 8 disfraces propios: Oveja Dinosaurio, Oveja Pirata, Oveja Astronauta, Oveja Papá, Oveja Ninja, Oveja Vampiro, Oveja Robot, Oveja Chef; cada uno con un color único.

**Reparto propuesto de Acciones (64).** No es el oficial: es el valor por defecto de config.ts. Si alguien tiene el juego físico, se cuentan las cartas y se cambia ese archivo.

| Acción | Copias propuestas |
| --- | --- |
| Nice Try (cancelar) | 9 |
| Expose | 8 |
| Steal | 7 |
| Draw 2 | 7 |
| Take 2 | 6 |
| Gimme | 6 |
| Dig | 6 |
| Yank | 6 |
| Yoink | 5 |
| Restock | 4 |
| **Total** | **64** |

Pon estos números en un archivo de configuración (JSON) y no en el código, así los ajustas tras cada partida de prueba.

## Preparación y turno

Cada jugador empieza con 5 cartas, hay 3 cartas boca arriba en el Campo (Field), y el turno termina siempre robando 1 carta.

### Preparación

1. Saca las 6 cartas de Ataque (y las Doradas si no usas esa regla).
2. Baraja el resto y reparte 5 cartas a cada jugador.
3. Pon 3 cartas boca arriba en el centro: es el Campo.
4. Mezcla los Ataques de vuelta en el mazo; ese es el mazo de robo.
5. Elige jugador inicial; se juega en sentido horario.

En digital esto es trivial: baraja sin Ataques, reparte, luego inserta los Ataques y vuelve a barajar el mazo restante.

### Acciones del turno (en cualquier orden)

- Jugar cualquier cantidad de cartas de Acción, resolviendo una a una y mandándolas al descarte.
- Intercambiar 1 carta de tu mano por 1 del Campo (máximo una vez por turno).
- **Comprar** del Campo: pagas 2 cartas iguales al descarte y tomas 1 carta del Campo; se repone desde el mazo. Ilimitado mientras puedas pagar; no es una Acción, no se puede cancelar y no cuenta como el intercambio.
- **Rebaño comodín (Wild Flock):** 5 ovejas de tipos distintos valen como 1 rebaño. Solo en tu turno, máximo uno en juego; se puede robar y exponer como cualquier rebaño.
- Pagar 2 cartas cualesquiera para quitar un Expose de uno de tus rebaños.
- **Fin del turno:** robas 1 carta. No hay límite de mano.

### Rebaños

- 3 ovejas iguales = 1 rebaño; se bajan a la mesa inmediatamente, incluso en el turno de otro.
- Solo puedes tener un rebaño de cada tipo; las copias extra se quedan en la mano.
- Si el mazo se acaba, se baraja el descarte como nuevo mazo.

## Cartas de Acción, Expose y Ataque

Hay 10 tipos de Acción; Nice Try es la única que se puede jugar fuera de tu turno, así que tu motor necesita una "ventana de respuesta" tras cada Acción.

| Acción | Efecto (parafraseado) | Notas para programar |
| --- | --- | --- |
| Take 2 | Tomas 2 cartas del Campo a tu mano; se repone el Campo. | No consume el intercambio del turno. |
| Restock | Elige: (a) descartas toda tu mano, robas 5 y termina tu turno; o (b) descartas el Campo y lo repones sin terminar el turno. | Reponer de 1 en 1 (puede salir un Ataque). |
| Yank | Te llevas 1 rebaño de un rival que tenga más rebaños que tú. No puedes tomar un tipo que ya tienes. | El Expose viaja con el rebaño. |
| Double Yank | 2 Yank juntos: tomas 1 rebaño de cualquier jugador sin importar el conteo. | Si lo cancelan, ambas cartas van al descarte. |
| Dig | Tomas 1 carta del descarte. | No se pueden recuperar Ataques. |
| Expose | Se coloca sobre un rebaño rival; queda vulnerable al próximo Ataque. | No se puede exponer uno ya expuesto. |
| Nice Try | Cancela una Acción rival. Se puede responder con otro Nice Try (cadena). | No cancela Ataques, intercambios, compras ni el pago de Expose. |
| Draw 2 | Robas 2 cartas sin terminar tu turno (de una en una). | Si sale un Ataque, se resuelve y robas reemplazo. |
| Steal | Tomas 1 carta al azar de la mano de un rival. | Elección aleatoria en el servidor. |
| Gimme | Elige: nombras una carta concreta (si el rival la tiene, te la da; si no, se pierde el Gimme), o dejas que el rival elija qué darte. | Requiere UI de elección para el rival. |
| Yoink | Tomas la carta de arriba de cualquier rebaño completo; el rebaño roto vuelve a la mano de su dueño. También sirve para quitar un Expose (incluso de tus rebaños). | Tras el Yoink, revisa si alguien forma rebaño. |

### Expose

- Un jugador con un rebaño expuesto no puede ganar.
- En su propio turno, el afectado paga 2 cartas cualesquiera para retirar el Expose; nadie puede cancelar ese pago.
- Un rebaño expuesto puede ser objeto de Yank (con su Expose) o Yoink.

### Ataque (Instantánea, 6 cartas)

1. Al robarlo se revela de inmediato y pausa todo hasta resolverse; no se puede cancelar, guardar en la mano ni dejar en el Campo.
2. Si hay rebaños expuestos, todos van al descarte junto con sus Expose.
3. Si no había ningún Expose en juego, todos los jugadores aplican el **efecto secundario** impreso en esa carta de Ataque.
4. Se descarta el Ataque y quien lo robó roba una carta de reemplazo (también si fue el robo de fin de turno).
5. Si un Ataque sale al reponer el Campo, se resuelve igual y se repone ese hueco.

**Hueco de información:** cada Ataque tiene un depredador y un efecto secundario distinto, pero solo está documentado uno (cada jugador pasa 1 carta a la izquierda). Valores que usa config.ts para los 6 Ataques:

| Ataque | Efecto secundario propuesto |
| --- | --- |
| 1 | Todos pasan 1 carta a la izquierda (confirmado). |
| 2 | Todos pasan 1 carta a la derecha. |
| 3 | Todos descartan 1 carta a elección. |
| 4 | Todos roban 1 carta. |
| 5 | Se descarta y repone el Campo. |
| 6 | Quien tenga más cartas en mano descarta 2. |

## Victoria, reglas opcionales y casos borde

Gana el primero que tenga los rebaños requeridos, todos de tipos distintos y ninguno expuesto; con la regla opcional, juntar las 3 Ovejas Doradas da la victoria inmediata.

| Jugadores | Rebaños para ganar |
| --- | --- |
| 2–3 | 5 |
| 4 | 4 |
| 5–6 | 3 |

### Casos borde que tu código debe manejar

- **Efecto secundario sin cartas:** si debes pasar una carta y no tienes, no pasas nada, pero sí recibes la de tu vecino si él tiene.
- **Conteo para Yank:** un rebaño expuesto no cuenta para ganar, pero sí cuenta al comparar cuántos rebaños tiene cada uno. Con 3 rebaños (uno expuesto) no puedes hacer Yank a alguien que también tiene 3.
- **Cadenas de Nice Try:** se resuelven en pila; las cartas canceladas van al descarte.
- **Rebaño automático:** comprueba "¿tiene 3 iguales?" tras cualquier cambio de mano (Steal, Gimme, pases de Ataque, Yoink), no solo en tu turno.
- **Comprobación de victoria:** tras cada acción resuelta; el jugador debe quitar sus Expose antes de poder ganar.
- **Ovejas Doradas:** se quitan del mazo antes de repartir si no se usa la regla.
- **Mazo vacío:** baraja el descarte; si también está vacío, el robo simplemente no ocurre (decisión de la casa, no está en las reglas).

## Arquitectura

&#91;embedded content: arquitectura · navegador, Vercel y Supabase\]

El navegador manda una intención (1), Vercel la valida con el motor y guarda el estado (2), publica solo el número de versión (3), los demás navegadores reciben el aviso (4) y piden su vista filtrada, que nunca incluye manos ajenas (5).

## Estructura del repositorio y modelo de datos

Un solo proyecto Next.js con TypeScript: el motor de reglas es código puro y compartido, y el servidor lo ejecuta dentro de las rutas de API.

| Pieza | Elección |
| --- | --- |
| Framework | Next.js (App Router) + TypeScript + React |
| Estilos | Tailwind CSS |
| Pruebas | Vitest |
| Estado de partidas | Supabase Postgres (tabla `rooms`) |
| Tiempo real | Supabase Realtime, canal Broadcast por sala |
| Hosting | Vercel (plan Hobby, gratuito) |
| Identidad | Sin login: `playerId` + `playerToken` aleatorios guardados en localStorage |

```
sheep-online/
  docs/SPEC.md, docs/DECISIONS.md
  src/engine/        # reglas puras, sin red ni React
    config.ts        # mazo, copias, rebaños para ganar, efectos de Ataque
    types.ts         # Card, Player, Flock, GameState, Intent
    deck.ts          # crear y barajar con RNG con semilla
    reducer.ts       # applyIntent(state, playerId, intent) -> nuevo estado o error
    view.ts          # viewFor(state, playerId): oculta manos ajenas y el mazo
    __tests__/       # una prueba por carta y por caso borde
  src/app/           # páginas: inicio, /sala/[code]
  src/app/api/rooms/ # rutas de API (ver sección API)
  src/components/    # Mano, Campo, Rebaños, Descarte, Log, diálogos de elección
  src/lib/supabase/  # cliente de servidor (service role) y de navegador (anon)
  supabase/migrations/001_rooms.sql
```

### Tipos principales

```ts
type CardKind = 'sheep' | 'action' | 'attack' | 'golden';
interface Card { id: string; kind: CardKind; subtype: string; }
interface Flock { type: string; cards: Card[]; wild: boolean; exposedBy: Card | null; }
interface Player { id: string; name: string; hand: Card[]; flocks: Flock[]; fieldTradeUsed: boolean; }
interface PendingAction { by: string; card: Card[]; targets: unknown; niceTries: Card[]; deadline: number; passed: string[]; }
interface GameState {
  phase: 'lobby' | 'turn' | 'response' | 'choice' | 'finished';
  players: Player[]; current: number; deck: Card[]; discard: Card[]; field: Card[];
  pending: PendingAction | null; awaitingChoice: { playerId: string; kind: string } | null;
  log: string[]; seed: number; config: GameConfig; winner: string | null;
}
```

### Tabla en Supabase

```sql
create table rooms (
  code text primary key,             -- 5 letras, p. ej. 'OVEJA'
  state jsonb not null,
  version int not null default 0,
  tokens jsonb not null default '{}', -- playerId -> token
  updated_at timestamptz default now()
);
alter table rooms enable row level security; -- sin políticas: solo el servidor lee y escribe
```

Cada escritura usa control optimista: `update rooms set state=$1, version=version+1 where code=$2 and version=$3`; si no actualiza filas, se recarga y se reintenta una vez.

## API, tiempo real e información oculta

Los clientes envían intenciones por HTTP, el servidor valida con el motor y guarda el estado, y Supabase Realtime solo avisa "hay versión nueva"; cada cliente pide entonces su propia vista filtrada.

| Método y ruta | Cuerpo | Qué hace |
| --- | --- | --- |
| POST /api/rooms | { name } | Crea sala, devuelve code, playerId, playerToken. |
| POST /api/rooms/\[code\]/join | { name } | Une a la sala en lobby (máx. 6). |
| POST /api/rooms/\[code\]/start | — | Solo el anfitrión; reparte y empieza. |
| GET /api/rooms/\[code\]/view | — | Devuelve viewFor(state, playerId) + version. |
| POST /api/rooms/\[code\]/intent | { version, intent } | Aplica una intención; responde la vista nueva o un error legible. |

Todas las rutas leen `x-player-id` y `x-player-token` de las cabeceras y rechazan si no coinciden con `rooms.tokens`.

### Intenciones (Intent)

`playAction`, `doubleYank`, `fieldTrade`, `buy`, `payExpose`, `playWildFlock`, `niceTry`, `passResponse`, `answerChoice` (Gimme, Restock, efectos de Ataque que piden elegir carta), `endTurn`.

### Información oculta

- `viewFor` devuelve tu mano completa; de los rivales solo el número de cartas, sus rebaños y el descarte.
- El mazo nunca se envía, solo cuántas cartas quedan.
- El canal Broadcast `room:{code}` solo transmite `{ version }`. Nunca estado.
- Steal se resuelve con el RNG del servidor.

### Ventana de Nice Try sin temporizadores

Las funciones de Vercel no mantienen temporizadores entre peticiones, así que la ventana se resuelve de forma perezosa:

1. Al jugar una Acción, el estado pasa a `response` con `deadline = ahora + 6 s`.
2. Cada rival ve un botón Nice Try y otro Pasar con cuenta regresiva.
3. Se resuelve cuando todos pasaron, o en la primera petición (view o intent) que llegue después del deadline.
4. El cliente, al llegar a cero, pide `/view` para forzar la resolución.
5. Un Nice Try reinicia el deadline para que el otro bando pueda responder.

### Reconexión

Si un jugador recarga la página, recupera su asiento con el `playerId` y `playerToken` de localStorage. Si el canal de Realtime se corta, el cliente consulta `/view` cada 5 s hasta reconectar.

## Fases de trabajo y criterios de aceptación

Cinco fases en orden; cada una termina con `npm test` en verde y un commit.

| Fase | Entregable | Hecho cuando |
| --- | --- | --- |
| 1. Motor de reglas | `src/engine` completo con config, reducer y viewFor | Una prueba por cada Acción, por Expose, por Ataque y por cada caso borde de esta spec; una partida simulada de 4 jugadores con bots aleatorios termina sin errores en 1.000 semillas. |
| 2. Juego local | Página que juega una partida en una sola PC (hot seat), sin red | Se puede jugar de inicio a victoria; el log narra cada acción; las elecciones (Gimme, Restock, objetivo de Yank) tienen diálogo. |
| 3. Servidor y salas | Rutas de API + tabla `rooms` en Supabase local o remoto | Dos navegadores en la misma sala ven el mismo estado; un navegador no puede ver la mano ajena ni en la respuesta de red. |
| 4. Tiempo real | Canal Broadcast por sala + ventana de Nice Try | Una acción aparece en los demás navegadores en menos de 1 s; Nice Try funciona en cadena; recargar la página conserva el asiento. |
| 5. Pulido y despliegue | Arte propio, sonidos opcionales, despliegue en Vercel | Una partida de 3 jugadores en tres dispositivos distintos a través de la URL pública de Vercel. |

### Requisitos de interfaz

- Mesa con: mano propia abajo, Campo de 3 cartas al centro, mazo y descarte, y los rebaños de cada jugador alrededor.
- Cartas como componentes SVG o CSS propios: color por tipo de oveja, icono por Acción, borde rojo para Ataque.
- Cartas jugables resaltadas; las ilegales, deshabilitadas con la razón al pasar el cursor.
- Panel de log a la derecha y aviso grande cuando sale un Ataque.
- Pantalla de inicio: crear sala (muestra código para compartir) o unirse con código.
- Funciona con ratón en PC; en móvil basta con que sea usable.

## Despliegue en Vercel

El juego se despliega desde GitHub a Vercel; Supabase guarda las salas y reparte los avisos en tiempo real, así que no hace falta ningún servidor propio.

Vercel ya acepta WebSockets en sus funciones, pero cada conexión se cierra al llegar a la duración máxima de la función y las instancias no comparten memoria. Por eso el estado vive en Supabase y no en el servidor.

### Pasos

1. **Supabase:** crea un proyecto en la región South America (São Paulo). En el SQL Editor ejecuta `supabase/migrations/001_rooms.sql`. Copia la Project URL, la anon key y la service\_role key (Settings → API).
2. **Probar en local:** crea `.env.local` con las tres variables de la tabla de abajo y ejecuta `npm run dev`.
3. **GitHub:** crea un repositorio privado y sube el código. Verifica que `.env.local` está en `.gitignore`.
4. **Vercel:** Add New → Project → importa el repositorio. Vercel detecta Next.js solo; no cambies los comandos de build.
5. **Variables de entorno:** en Settings → Environment Variables añade las tres variables para Production y Preview (o instala la integración de Supabase del Marketplace de Vercel, que las sincroniza sola).
6. **Región de funciones:** en Settings → Functions elige `gru1` (São Paulo) para que quede junto a la base de datos.
7. **Deploy:** pulsa Deploy. Cada push a `main` vuelve a desplegar y cada rama genera una URL de vista previa.
8. **Prueba final:** abre la URL en tres dispositivos, crea una sala, únete con el código y juega una partida completa.

| Variable | Dónde se usa | Pública |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Navegador y servidor | Sí |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Navegador: solo para suscribirse al canal Broadcast | Sí |
| `SUPABASE_SERVICE_ROLE_KEY` | Solo rutas de API | **No**: nunca con prefijo `NEXT_PUBLIC_` |

### Avisos

- En el plan gratuito, Supabase pausa un proyecto tras unos días sin uso; se reactiva desde el panel en un clic.
- Borra las salas con más de 24 h sin actividad (una ruta `/api/cleanup` llamada por un Cron Job de Vercel una vez al día).
- El plan Hobby de Vercel es para uso personal y no comercial, lo que encaja con jugar entre amigos.

## Arte, derechos y fuentes

Usa arte, nombres y textos propios: las mecánicas se pueden recrear para uso privado, pero las ilustraciones de Sam Pratt, el logo y el texto del reglamento pertenecen a sus autores.

- No escanees ni subas las cartas originales a internet; para uso privado entre amigos, lo más seguro es dibujar tus propias ovejas o usar arte libre.
- Si quieres apoyar a los creadores, cada amigo puede comprar el juego físico (\~20 USD) y usar tu versión digital como complemento.
- Pendiente: si alguien tiene el juego físico, contar el reparto real de las 64 Acciones y anotar el efecto secundario de cada uno de los 6 Ataques.

### Fuentes

- [Resumen del reglamento (RulesPal)](https://rulespal.com/sheep-in-disguise/rulebook)
- [Sitio oficial: lo básico](https://get.sheepindisguisegame.com/)
- [Contenido de la caja (ICv2)](https://icv2.com/articles/news/view/55805/protect-flock-sheep-disguise)
- [Reseña con flujo de turno (The Family Gamers)](https://www.thefamilygamers.com/sheep-in-disguise/)
- [Ficha en BoardGameGeek](https://boardgamegeek.com/boardgame/339592/sheep-in-disguise)
- [WebSockets en Vercel Functions (docs)](https://vercel.com/docs/functions/websockets)
- [Soporte de WebSockets en Vercel (KB)](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections)
- [Ejemplo Vercel + Supabase Realtime (Broadcast)](https://dev.classmethod.jp/en/articles/vercel-supabase-realtime-broadcast-paddle-game/)
