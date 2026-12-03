// Fase 4: el aviso de Broadcast y la ventana de cancelación a través de la API.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { broadcastVersion } from '@/lib/supabase/server';
import { mutateRoom } from '@/lib/rooms';
import type { GameState } from '@/engine/types';
import { POST as create } from '../rooms/route';
import { POST as join } from '../rooms/[code]/join/route';
import { POST as start } from '../rooms/[code]/start/route';
import { GET as view } from '../rooms/[code]/view/route';
import { POST as intent } from '../rooms/[code]/intent/route';

interface Seat {
  code: string;
  playerId: string;
  playerToken: string;
}
const ctx = (code: string) => ({ params: Promise.resolve({ code }) });
const h = (s?: Seat) => ({ 'content-type': 'application/json', ...(s ? { 'x-player-id': s.playerId, 'x-player-token': s.playerToken } : {}) });
const post = (body: unknown, s?: Seat) => new Request('http://test/api', { method: 'POST', headers: h(s), body: JSON.stringify(body) });
const get = (s: Seat) => new Request('http://test/api', { headers: h(s) });

describe('Broadcast', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it('publica solo { version } en el canal room:{code}', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://ejemplo.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-de-prueba';
    const fetchMock = vi.fn(async () => new Response('{}', { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    await broadcastVersion('OVEJA', 7);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ejemplo.supabase.co/realtime/v1/api/broadcast');
    expect(JSON.parse(init.body as string)).toEqual({ messages: [{ topic: 'room:OVEJA', event: 'version', payload: { version: 7 } }] });
  });

  it('sin Supabase no intenta publicar', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await broadcastVersion('OVEJA', 1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Ventana de cancelación por HTTP', () => {
  beforeAll(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('cadena de 2 cancelaciones: la Acción sigue adelante; el plazo vencido se resuelve al pedir /view', async () => {
    const host: Seat = await (await create(post({ name: 'Ana' }))).json();
    const guest: Seat = { ...(await (await join(post({ name: 'Beto' }), ctx(host.code))).json()), code: host.code };
    await start(post({}, host), ctx(host.code));

    // Prepara una mano conocida: le toca a Ana con Birlar y una cancelación; Beto tiene una cancelación y una oveja.
    await mutateRoom(host.code, (r) => {
      const s: GameState = r.state;
      const [ana, beto] = [s.players.find((p) => p.id === host.playerId)!, s.players.find((p) => p.id === guest.playerId)!];
      s.current = s.players.indexOf(ana);
      s.phase = 'turn';
      s.queue = [];
      s.awaitingChoice = null;
      ana.hand = [
        { id: 'T-steal', kind: 'action', subtype: 'steal' },
        { id: 'T-no-a', kind: 'action', subtype: 'cancel' },
      ];
      beto.hand = [
        { id: 'T-no-b', kind: 'action', subtype: 'cancel' },
        { id: 'T-sheep', kind: 'sheep', subtype: 'dino' },
      ];
      return { state: s };
    });

    const send = async (s: Seat, i: unknown) => intent(post({ version: 0, intent: i }, s), ctx(host.code));
    let r = await send(host, { type: 'playAction', cardId: 'T-steal', target: { kind: 'player', playerId: guest.playerId } });
    expect(r.status).toBe(200);
    let v = (await r.json()).view;
    expect(v.phase).toBe('response');
    expect(v.pending.eligible).toEqual([guest.playerId]);

    r = await send(guest, { type: 'niceTry', cardId: 'T-no-b' });
    v = (await r.json()).view;
    expect(v.pending.eligible).toEqual([host.playerId]);

    r = await send(host, { type: 'niceTry', cardId: 'T-no-a' });
    v = (await r.json()).view;
    expect(v.pending.niceTries).toHaveLength(2);

    // Nadie responde: al vencer el plazo, la primera petición /view resuelve la pila.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60_000);
    const after = await (await view(get(host), ctx(host.code))).json();
    vi.useRealTimers();
    expect(after.view.phase).toBe('turn');
    expect(after.view.hand.map((c: { id: string }) => c.id)).toEqual(['T-sheep']);
    expect(after.view.discard.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining(['T-steal', 'T-no-a', 'T-no-b']));
  });
});
