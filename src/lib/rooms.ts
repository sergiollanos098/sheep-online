import 'server-only';
// Almacén de salas: Supabase Postgres (tabla `rooms`) con control optimista de versión.
// Sin variables de Supabase (solo en desarrollo local) se usa un almacén en memoria.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { tick } from '@/engine/reducer';
import type { GameState } from '@/engine/types';
import { viewFor, type GameView } from '@/engine/view';
import { socialView, type Social, type SocialView } from './social';
import { broadcastVersion, supabaseAdmin, supabaseConfigured } from './supabase/server';

/** Estado guardado: el del juego más el chat/música (que el motor no toca). */
export type RoomState = GameState & { social?: Social };

export interface RoomRow {
  code: string;
  state: RoomState;
  version: number;
  tokens: Record<string, string>;
  updated_at?: string;
}

interface RoomStore {
  get(code: string): Promise<RoomRow | null>;
  /** false si el código ya existe. */
  insert(row: RoomRow): Promise<boolean>;
  /** Escribe solo si la versión sigue siendo `expected`; devuelve la nueva versión o null si hubo conflicto. */
  update(code: string, expected: number, state: RoomState, tokens: Record<string, string>): Promise<number | null>;
  deleteInactive(olderThan: Date): Promise<number>;
}

// ───────────────── Supabase ─────────────────

const supabaseStore: RoomStore = {
  async get(code) {
    const { data, error } = await supabaseAdmin().from('rooms').select('code,state,version,tokens,updated_at').eq('code', code).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data as RoomRow | null) ?? null;
  },
  async insert(row) {
    const { error } = await supabaseAdmin().from('rooms').insert({ code: row.code, state: row.state, version: row.version, tokens: row.tokens });
    if (error) {
      if (error.code === '23505') return false; // clave duplicada
      throw new Error(`Supabase: ${error.message}`);
    }
    return true;
  },
  async update(code, expected, state, tokens) {
    // update rooms set state=$1, version=version+1 where code=$2 and version=$3
    const { data, error } = await supabaseAdmin()
      .from('rooms')
      .update({ state, tokens, version: expected + 1, updated_at: new Date().toISOString() })
      .eq('code', code)
      .eq('version', expected)
      .select('version');
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data && data.length ? (data[0].version as number) : null;
  },
  async deleteInactive(olderThan) {
    const { data, error } = await supabaseAdmin().from('rooms').delete().lt('updated_at', olderThan.toISOString()).select('code');
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data?.length ?? 0;
  },
};

// ───────────────── memoria (solo desarrollo) ─────────────────

const g = globalThis as unknown as { __rdRooms?: Map<string, RoomRow> };
const mem = (g.__rdRooms ??= new Map<string, RoomRow>());
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

const memoryStore: RoomStore = {
  async get(code) {
    const r = mem.get(code);
    return r ? copy(r) : null;
  },
  async insert(row) {
    if (mem.has(row.code)) return false;
    mem.set(row.code, copy({ ...row, updated_at: new Date().toISOString() }));
    return true;
  },
  async update(code, expected, state, tokens) {
    const r = mem.get(code);
    if (!r || r.version !== expected) return null;
    mem.set(code, copy({ code, state, tokens, version: expected + 1, updated_at: new Date().toISOString() }));
    return expected + 1;
  },
  async deleteInactive(olderThan) {
    let n = 0;
    for (const [k, r] of mem) if (new Date(r.updated_at!).getTime() < olderThan.getTime()) (mem.delete(k), n++);
    return n;
  },
};

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function store(): RoomStore {
  if (supabaseConfigured()) return supabaseStore;
  if (process.env.VERCEL) throw new HttpError(500, 'El servidor no tiene configurado Supabase (revisa las variables de entorno en Vercel).');
  return memoryStore;
}

export function usingMemoryStore(): boolean {
  return !supabaseConfigured();
}

// ───────────────── identidad ─────────────────

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';

export function newCode(): string {
  const bytes = randomBytes(5);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function newPlayer(): { playerId: string; playerToken: string } {
  return { playerId: randomUUID(), playerToken: randomBytes(24).toString('hex') };
}

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function cleanName(name: unknown): string {
  if (typeof name !== 'string') throw new HttpError(400, 'Escribe un nombre.');
  const n = name.replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!n) throw new HttpError(400, 'Escribe un nombre.');
  return n;
}

/** Comprueba x-player-id y x-player-token contra rooms.tokens. Devuelve el playerId. */
export function authenticate(req: Request, row: RoomRow): string {
  const id = req.headers.get('x-player-id') ?? '';
  const token = req.headers.get('x-player-token') ?? '';
  const expected = row.tokens[id];
  if (!id || !token || !expected) throw new HttpError(401, 'No tienes asiento en esta sala.');
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(401, 'No tienes asiento en esta sala.');
  return id;
}

export async function loadRoom(code: string): Promise<RoomRow> {
  const row = await store().get(normalizeCode(code));
  if (!row) throw new HttpError(404, 'Esa sala no existe.');
  return row;
}

/**
 * Aplica un cambio con control optimista: si otra petición escribió antes, recarga y reintenta una vez.
 * `fn` devuelve el nuevo estado (y tokens) o null si no hay nada que guardar. Tras escribir publica la versión.
 */
export async function mutateRoom(
  code: string,
  fn: (row: RoomRow) => { state: GameState; tokens?: Record<string, string>; social?: Social } | null,
): Promise<RoomRow> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await loadRoom(code);
    const next = fn(row);
    if (!next) return row;
    const tokens = next.tokens ?? row.tokens;
    // El chat y la música se conservan aunque la función solo devuelva el estado del juego.
    const social = next.social ?? row.state.social;
    const state: RoomState = social ? { ...next.state, social } : next.state;
    const version = await store().update(row.code, row.version, state, tokens);
    if (version !== null) {
      await broadcastVersion(row.code, version);
      return { ...row, state, tokens, version };
    }
  }
  throw new HttpError(409, 'La sala cambió a la vez que tu jugada. Inténtalo de nuevo.');
}

/** Resuelve ventanas vencidas (y lo guarda) antes de devolver la vista. */
export async function freshRoom(code: string, now = Date.now()): Promise<RoomRow> {
  return mutateRoom(code, (row) => {
    const t = tick(row.state, now);
    return t.changed ? { state: t.state } : null;
  });
}

export interface ViewResponse {
  code: string;
  version: number;
  view: GameView;
  social: SocialView;
  serverNow: number;
}

export function viewResponse(row: RoomRow, playerId: string): ViewResponse {
  const { social, ...game } = row.state;
  return { code: row.code, version: row.version, view: viewFor(game, playerId), social: socialView(social, playerId), serverNow: Date.now() };
}

/** Convierte errores en respuestas JSON legibles. */
export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: 'Error interno del servidor.' }, { status: 500 });
}
