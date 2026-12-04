// Pruebas de las rutas de API con el almacén en memoria (sin Supabase).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as create } from '../rooms/route';
import { POST as join } from '../rooms/[code]/join/route';
import { POST as start } from '../rooms/[code]/start/route';
import { GET as view } from '../rooms/[code]/view/route';
import { POST as intent } from '../rooms/[code]/intent/route';
import { POST as chat } from '../rooms/[code]/chat/route';

interface Seat {
  code: string;
  playerId: string;
  playerToken: string;
}

const ctx = (code: string) => ({ params: Promise.resolve({ code }) });
const headers = (s?: Seat) => ({ 'content-type': 'application/json', ...(s ? { 'x-player-id': s.playerId, 'x-player-token': s.playerToken } : {}) });
const post = (body: unknown, s?: Seat) => new Request('http://test/api', { method: 'POST', headers: headers(s), body: JSON.stringify(body) });
const get = (s?: Seat) => new Request('http://test/api', { headers: headers(s) });

async function getView(s: Seat) {
  const r = await view(get(s), ctx(s.code));
  return { status: r.status, body: await r.json(), raw: '' };
}

beforeAll(() => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('Salas por HTTP', () => {
  let host: Seat;
  let guest: Seat;

  it('crea sala y une a un segundo jugador', async () => {
    const r = await create(post({ name: 'Ana' }));
    expect(r.status).toBe(201);
    host = await r.json();
    expect(host.code).toMatch(/^[A-Z]{5}$/);
    const j = await join(post({ name: 'Beto' }), ctx(host.code.toLowerCase()));
    expect(j.status).toBe(201);
    guest = { ...(await j.json()), code: host.code };
  });

  it('rechaza peticiones sin token válido', async () => {
    expect((await view(get(), ctx(host.code))).status).toBe(401);
    expect((await view(get({ ...host, playerToken: 'x'.repeat(48) }), ctx(host.code))).status).toBe(401);
    expect((await view(get(host), ctx('ZZZZZ'))).status).toBe(404);
  });

  it('reconectar con el mismo asiento no crea otro jugador', async () => {
    const j = await join(post({ name: 'Ana' }, host), ctx(host.code));
    expect((await j.json()).playerId).toBe(host.playerId);
  });

  it('solo el anfitrión puede empezar', async () => {
    expect((await start(post({}, guest), ctx(host.code))).status).toBe(403);
    const r = await start(post({}, host), ctx(host.code));
    expect(r.status).toBe(200);
    expect((await join(post({ name: 'Tarde' }), ctx(host.code))).status).toBe(409);
  });

  it('dos jugadores ven el mismo estado y nunca la mano ajena', async () => {
    const a = await getView(host);
    const b = await getView(guest);
    expect(a.body.version).toBe(b.body.version);
    expect(a.body.view.field).toEqual(b.body.view.field);
    expect(a.body.view.discard).toEqual(b.body.view.discard);
    expect(a.body.view.players.map((p: { handCount: number }) => p.handCount)).toEqual(b.body.view.players.map((p: { handCount: number }) => p.handCount));
    const rawA = JSON.stringify(a.body);
    for (const c of b.body.view.hand) expect(rawA).not.toContain(c.id);
    const rawB = JSON.stringify(b.body);
    for (const c of a.body.view.hand) expect(rawB).not.toContain(c.id);
    expect(rawA).not.toContain('"deck"');
    expect(rawA).not.toContain('"rng"');
  });

  it('aplica una intención y rechaza las ilegales con un mensaje legible', async () => {
    const a = (await getView(host)).body;
    const [me, other] = a.view.currentId === host.playerId ? [host, guest] : [guest, host];
    const bad = await intent(post({ version: a.version, intent: { type: 'endTurn' } }, other), ctx(host.code));
    expect(bad.status).toBe(422);
    expect((await bad.json()).error).toMatch(/No es tu turno/);
    const malformed = await intent(post({ version: a.version, intent: { type: 'buy' } }, me), ctx(host.code));
    expect(malformed.status).toBeGreaterThanOrEqual(400);
    const okRes = await intent(post({ version: a.version, intent: { type: 'endTurn' } }, me), ctx(host.code));
    expect(okRes.status).toBe(200);
    const after = await okRes.json();
    expect(after.version).toBeGreaterThan(a.version);
    // si el robo sacó un depredador con elección, el turno pasa después de elegir
    if (after.view.phase !== 'choice') expect(after.view.currentId).toBe(other.playerId);
  });
});

describe('Chat y música por HTTP', () => {
  it('el chat llega a todos, sobrevive a las jugadas y las respuestas privadas del DJ no se filtran', async () => {
    const host: Seat = await (await create(post({ name: 'Ana' }))).json();
    const guest: Seat = { ...(await (await join(post({ name: 'Beto' }), ctx(host.code))).json()), code: host.code };
    expect((await chat(post({ text: 'hola' }), ctx(host.code))).status).toBe(401);
    expect((await chat(post({ text: 'hola' }, host), ctx(host.code))).status).toBe(200);
    expect((await chat(post({ text: '/ayuda' }, guest), ctx(host.code))).status).toBe(200);
    expect((await chat(post({ text: '/radio granja' }, guest), ctx(host.code))).status).toBe(200);
    expect((await chat(post({ text: '' }, guest), ctx(host.code))).status).toBe(422);
    await start(post({}, host), ctx(host.code));
    const h = (await getView(host)).body;
    const g = (await getView(guest)).body;
    expect(h.view.phase).not.toBe('lobby');
    expect(h.social.now).toMatchObject({ kind: 'radio', station: 'granja', byName: 'Beto' });
    expect(h.social.chat.some((m: { text: string }) => m.text === 'hola')).toBe(true);
    expect(h.social.chat.some((m: { only?: string }) => m.only)).toBe(false);
    expect(g.social.chat.some((m: { only?: string }) => m.only === guest.playerId)).toBe(true);
    expect(h.view).not.toHaveProperty('social');
  });

  it('/play valida el vídeo con YouTube y usa su título', async () => {
    const host: Seat = await (await create(post({ name: 'Ana' }))).json();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      String(url).includes('aaaaaaaaaaa') ? new Response('Not Found', { status: 404 }) : Response.json({ title: 'Mi canción' }),
    );
    try {
      let body = await (await chat(post({ text: '/play https://youtu.be/dQw4w9WgXcQ' }, host), ctx(host.code))).json();
      expect(body.social.now).toMatchObject({ kind: 'yt', videoId: 'dQw4w9WgXcQ', title: 'Mi canción' });
      body = await (await chat(post({ text: '/play aaaaaaaaaaa' }, host), ctx(host.code))).json();
      expect(body.social.queue).toHaveLength(0);
      expect(body.social.chat.at(-1).text).toMatch(/no existe/);
      // fin de canción: se ignora una clave vieja
      body = await (await chat(post({ ended: 'nope' }, host), ctx(host.code))).json();
      expect(body.social.now).not.toBeNull();
      const key = body.social.now.key;
      body = await (await chat(post({ ended: key }, host), ctx(host.code))).json();
      expect(body.social.now).not.toBeNull(); // recién empezada: se ignora
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.now() + 60_000);
      body = await (await chat(post({ ended: key }, host), ctx(host.code))).json();
      vi.useRealTimers();
      expect(body.social.now).toBeNull();
    } finally {
      fetchMock.mockRestore();
    }
  });
});

describe('/play por nombre y Spotify por HTTP', () => {
  it('sin YOUTUBE_API_KEY explica que falta; con clave busca, decodifica el título y lo pone', async () => {
    const host: Seat = await (await create(post({ name: 'Ana' }))).json();
    const urls: string[] = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('open.spotify.com/oembed')) return Response.json({ title: 'Blinding Lights' });
      if (u.includes('googleapis.com/youtube/v3/search'))
        return Response.json({ items: [{ id: { videoId: 'dQw4w9WgXcQ' }, snippet: { title: 'Soda Stereo - De M&uacute;sica Ligera &amp; m&#225;s' } }] });
      return new Response('Not Found', { status: 404 });
    });
    try {
      let body = await (await chat(post({ text: '/play de musica ligera' }, host), ctx(host.code))).json();
      expect(body.social.now).toBeNull();
      expect(body.social.chat.at(-1).text).toMatch(/YOUTUBE_API_KEY/);
      process.env.YOUTUBE_API_KEY = 'test-key';
      body = await (await chat(post({ text: '/play de musica ligera' }, host), ctx(host.code))).json();
      expect(body.social.now).toMatchObject({ kind: 'yt', videoId: 'dQw4w9WgXcQ' });
      expect(body.social.now.title).toContain('& más');
      expect(urls.find((u) => u.includes('/search'))).toContain('videoEmbeddable=true');
      body = await (await chat(post({ text: '/play https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b' }, host), ctx(host.code))).json();
      expect(body.social.queue).toHaveLength(1);
      expect(urls.some((u) => u.includes('q=Blinding%20Lights'))).toBe(true);
    } finally {
      delete process.env.YOUTUBE_API_KEY;
      fetchMock.mockRestore();
    }
  });
});

describe('Votación por HTTP', () => {
  it('con 2 jugadores, saltar la canción de otro necesita los 2 votos; un vídeo bloqueado se salta', async () => {
    const host: Seat = await (await create(post({ name: 'Ana' }))).json();
    const guest: Seat = { ...(await (await join(post({ name: 'Beto' }), ctx(host.code))).json()), code: host.code };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ title: 'Tema' }));
    try {
      await chat(post({ text: '/play dQw4w9WgXcQ' }, host), ctx(host.code));
      let body = await (await chat(post({ text: '/play aaaaaaaaaaa' }, guest), ctx(host.code))).json();
      expect(body.social.queue).toHaveLength(1);
      body = await (await chat(post({ text: '/skip' }, guest), ctx(host.code))).json();
      expect(body.social.now.videoId).toBe('dQw4w9WgXcQ');
      expect(body.social.skipVotes).toEqual([guest.playerId]);
      body = await (await chat(post({ text: '/skip' }, host), ctx(host.code))).json();
      expect(body.social.now.videoId).toBe('aaaaaaaaaaa');
      body = await (await chat(post({ blocked: body.social.now.key }, host), ctx(host.code))).json();
      expect(body.social.now).toBeNull();
    } finally {
      fetchMock.mockRestore();
    }
  });
});
