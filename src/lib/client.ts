'use client';
// Cliente HTTP del navegador: guarda el asiento (playerId + playerToken) en localStorage.
import type { Intent } from '@/engine/types';
import type { GameView } from '@/engine/view';
import type { SocialView } from './social';

export interface Seat {
  code: string;
  playerId: string;
  playerToken: string;
}

export interface ViewResponse {
  code: string;
  version: number;
  view: GameView;
  social?: SocialView;
  serverNow: number;
}

const seatKey = (code: string) => `rd:seat:${code.toUpperCase()}`;

export function loadSeat(code: string): Seat | null {
  try {
    const raw = localStorage.getItem(seatKey(code));
    return raw ? (JSON.parse(raw) as Seat) : null;
  } catch {
    return null;
  }
}

export function saveSeat(seat: Seat) {
  localStorage.setItem(seatKey(seat.code), JSON.stringify(seat));
}

export function forgetSeat(code: string) {
  localStorage.removeItem(seatKey(code));
}

export function savedName(): string {
  return (typeof window !== 'undefined' && localStorage.getItem('rd:name')) || '';
}

export function saveName(name: string) {
  localStorage.setItem('rd:name', name);
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { seat?: Seat | null } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (init.seat) {
    headers['x-player-id'] = init.seat.playerId;
    headers['x-player-token'] = init.seat.playerToken;
  }
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'Sin conexión con el servidor.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body?.error ?? `Error ${res.status}`);
  return body as T;
}

export const api = {
  create: (name: string) => call<Seat>('/api/rooms', { method: 'POST', body: JSON.stringify({ name }) }),
  join: (code: string, name: string, seat?: Seat | null) =>
    call<Seat>(`/api/rooms/${encodeURIComponent(code)}/join`, { method: 'POST', body: JSON.stringify({ name }), seat }),
  start: (seat: Seat) => call<ViewResponse>(`/api/rooms/${seat.code}/start`, { method: 'POST', seat }),
  view: (seat: Seat) => call<ViewResponse>(`/api/rooms/${seat.code}/view`, { seat }),
  intent: (seat: Seat, version: number, intent: Intent) =>
    call<ViewResponse>(`/api/rooms/${seat.code}/intent`, { method: 'POST', body: JSON.stringify({ version, intent }), seat }),
  chat: (seat: Seat, text: string) => call<ViewResponse>(`/api/rooms/${seat.code}/chat`, { method: 'POST', body: JSON.stringify({ text }), seat }),
  trackBlocked: (seat: Seat, key: string, index?: number) =>
    call<ViewResponse>(`/api/rooms/${seat.code}/chat`, { method: 'POST', body: JSON.stringify({ blocked: key, index }), seat }),
  trackEnded: (seat: Seat, key: string, pos?: { index: number; last?: boolean }) =>
    call<ViewResponse>(`/api/rooms/${seat.code}/chat`, { method: 'POST', body: JSON.stringify({ ended: key, ...pos }), seat }),
  listInfo: (seat: Seat, key: string, count: number) =>
    call<ViewResponse>(`/api/rooms/${seat.code}/chat`, { method: 'POST', body: JSON.stringify({ listInfo: key, count }), seat }),
};
