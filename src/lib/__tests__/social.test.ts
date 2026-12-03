import { describe, expect, it } from 'vitest';
import { CHAT_KEEP, DJ_ID, applyChat, emptySocial, parseYouTubeId, socialView, trackEnded, trackUnplayable, votesNeeded, type Social } from '../social';

const ana = { id: 'a', name: 'Ana' };
const beto = { id: 'b', name: 'Beto' };
const ok = (r: ReturnType<typeof applyChat>): Social => {
  if (!r.ok) throw new Error(r.error);
  return r.social;
};

describe('Enlaces de YouTube', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('%s', (url, id) => expect(parseYouTubeId(url)).toBe(id));
  it('rechaza otros sitios y basura', () => {
    expect(parseYouTubeId('https://vimeo.com/123')).toBeNull();
    expect(parseYouTubeId('https://evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeId('hola')).toBeNull();
  });
});

describe('Chat y DJ', () => {
  it('mensajes normales; vacíos o largos se rechazan', () => {
    const s = ok(applyChat(undefined, ana, '  hola   a todos ', 1000));
    expect(s.chat).toMatchObject([{ by: 'a', name: 'Ana', text: 'hola a todos' }]);
    expect(applyChat(s, ana, '   ', 1000).ok).toBe(false);
    expect(applyChat(s, ana, 'x'.repeat(201), 1000).ok).toBe(false);
    expect(applyChat(s, ana, 42, 1000).ok).toBe(false);
  });

  it('/play pone la canción y la siguiente va a la cola; /skip avanza; /stop apaga', () => {
    let s = ok(applyChat(undefined, ana, '/play https://youtu.be/dQw4w9WgXcQ', 1000, { title: 'Canción A' }));
    expect(s.now).toMatchObject({ kind: 'yt', videoId: 'dQw4w9WgXcQ', title: 'Canción A', byName: 'Ana', startedAt: 1000 });
    s = ok(applyChat(s, beto, '/play https://youtu.be/aaaaaaaaaaa', 2000));
    expect(s.queue).toHaveLength(1);
    expect(s.chat.at(-1)).toMatchObject({ by: DJ_ID, text: expect.stringContaining('En cola') });
    s = ok(applyChat(s, beto, '/skip', 3000));
    expect(s.now).toMatchObject({ videoId: 'aaaaaaaaaaa', startedAt: 3000 });
    expect(s.queue).toHaveLength(0);
    s = ok(applyChat(s, ana, '/stop', 4000));
    expect(s.now).toBeNull();
  });

  it('el fin de la canción solo avanza una vez aunque lo avisen todos los clientes', () => {
    let s = ok(applyChat(undefined, ana, '/play dQw4w9WgXcQ', 1000));
    s = ok(applyChat(s, beto, '/play aaaaaaaaaaa', 1000));
    const key = s.now!.key;
    expect(trackEnded(s, key, 2000)).toBeNull(); // demasiado pronto: un reproductor que falló al cargar
    const after = trackEnded(s, key, 9000)!;
    expect(after.now).toMatchObject({ videoId: 'aaaaaaaaaaa' });
    expect(trackEnded(after, key, 9001)).toBeNull();
  });

  it('/radio cambia de emisora (sin tildes ni mayúsculas) y un vídeo la reemplaza', () => {
    let s = ok(applyChat(undefined, ana, '/radio TENSIÓN', 1000));
    expect(s.now).toMatchObject({ kind: 'radio', station: 'tension' });
    s = ok(applyChat(s, beto, '/play dQw4w9WgXcQ', 2000));
    expect(s.now).toMatchObject({ kind: 'yt' });
    expect(s.queue).toHaveLength(0);
  });

  it('las respuestas de ayuda y errores son privadas', () => {
    let s = ok(applyChat(undefined, ana, '/ayuda', 1000));
    s = ok(applyChat(s, ana, '/play https://vimeo.com/1', 1000));
    s = ok(applyChat(s, ana, '/play dQw4w9WgXcQ', 1000, { rejected: 'Ese vídeo no existe o es privado.' }));
    expect(s.now).toBeNull();
    expect(socialView(s, 'a').chat).toHaveLength(3);
    expect(socialView(s, 'b').chat).toHaveLength(0);
  });

  it('limita la frecuencia y el historial', () => {
    let s = emptySocial();
    for (let i = 0; i < 5; i++) s = ok(applyChat(s, ana, `m${i}`, 1000 + i));
    expect(applyChat(s, ana, 'otro', 1006)).toMatchObject({ ok: false });
    expect(applyChat(s, beto, 'yo sí', 1006).ok).toBe(true);
    for (let i = 0; i < 100; i++) s = ok(applyChat(s, { id: `p${i}`, name: 'X' }, 'hola', 10_000 + i * 10_000));
    expect(s.chat).toHaveLength(CHAT_KEEP);
  });
});

describe('Votaciones del DJ', () => {
  const cami = { id: 'c', name: 'Cami' };
  it('mayoría estricta', () => {
    expect([1, 2, 3, 4, 5, 6].map(votesNeeded)).toEqual([1, 2, 2, 3, 3, 4]);
  });

  it('saltar la canción de otro necesita mayoría; los votos repetidos no cuentan', () => {
    let s = ok(applyChat(undefined, ana, '/play dQw4w9WgXcQ', 1000, { voters: 3 }));
    s = ok(applyChat(s, beto, '/play aaaaaaaaaaa', 1000, { voters: 3 }));
    s = ok(applyChat(s, beto, '/skip', 2000, { voters: 3 }));
    s = ok(applyChat(s, beto, '/skip', 2100, { voters: 3 }));
    expect(s.now).toMatchObject({ videoId: 'dQw4w9WgXcQ' });
    expect(socialView(s, 'a').skipVotes).toEqual(['b']);
    s = ok(applyChat(s, cami, '/skip', 2200, { voters: 3 }));
    expect(s.now).toMatchObject({ videoId: 'aaaaaaaaaaa' });
    expect(s.skipVotes).toEqual([]);
  });

  it('quien pidió la canción la salta sin votar', () => {
    let s = ok(applyChat(undefined, ana, '/play dQw4w9WgXcQ', 1000, { voters: 4 }));
    s = ok(applyChat(s, ana, '/skip', 2000, { voters: 4 }));
    expect(s.now).toBeNull();
  });

  it('apagar también va por votación', () => {
    let s = ok(applyChat(undefined, ana, '/radio granja', 1000, { voters: 2 }));
    s = ok(applyChat(s, ana, '/stop', 2000, { voters: 2 }));
    expect(s.now).not.toBeNull();
    s = ok(applyChat(s, beto, '/stop', 2100, { voters: 2 }));
    expect(s.now).toBeNull();
    expect(s.stopVotes).toEqual([]);
  });

  it('un vídeo bloqueado por su dueño se salta para todos al momento, una sola vez', () => {
    let s = ok(applyChat(undefined, ana, '/play dQw4w9WgXcQ', 1000));
    s = ok(applyChat(s, beto, '/play aaaaaaaaaaa', 1000));
    const key = s.now!.key;
    const after = trackUnplayable(s, key, 1500)!;
    expect(after.now).toMatchObject({ videoId: 'aaaaaaaaaaa' });
    expect(after.chat.some((m) => m.by === DJ_ID && m.text.includes('bloquea'))).toBe(true);
    expect(trackUnplayable(after, key, 1600)).toBeNull();
  });
});
