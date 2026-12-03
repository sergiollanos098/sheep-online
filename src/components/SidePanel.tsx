'use client';
// Columna derecha: reproductor de música y pestañas Registro | Chat.
import { useEffect, useRef, useState } from 'react';
import { DJ_ID, CHAT_MAX_LEN, type ChatMsg, type SocialView } from '@/lib/social';
import { LogList } from './LogPanel';
import { MusicPanel } from './Music';
import { playSound } from './sound';

export interface SocialProps {
  social: SocialView;
  /** Envía un mensaje o comando; devuelve un error legible o null. */
  onChat: (text: string) => Promise<string | null>;
  onTrackEnded: (key: string, pos?: { index: number; last?: boolean }) => void;
  /** El dueño del vídeo bloquea su reproducción fuera de YouTube: se salta para todos. */
  onTrackBlocked: (key: string, index?: number) => void;
  /** Cuántas canciones tiene la lista que suena (lo informa el primer reproductor que la carga). */
  onListInfo: (key: string, count: number) => void;
  /** Jugadores que pueden votar para saltar/apagar. */
  voters: number;
  /** Mi id, para resaltar mis mensajes y no contarlos como no leídos. */
  me: string | null;
  clockOffset?: number;
}

const NAME_COLORS = ['text-sky-300', 'text-pink-300', 'text-amber-300', 'text-lime-300', 'text-violet-300', 'text-orange-300'];
function colorFor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return NAME_COLORS[h % NAME_COLORS.length];
}

function ChatList({ chat, me }: { chat: ChatMsg[]; me: string | null }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [chat.length]);
  if (!chat.length)
    return (
      <div className="flex-1 text-xs italic text-white/60">
        Aún no hay mensajes. Saluda, o escribe <b>/ayuda</b> para hablar con el DJ.
      </div>
    );
  return (
    <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs leading-snug" aria-live="polite">
      {chat.map((m) => (
        <div
          key={m.id}
          className={`animate-pop rounded-lg px-2 py-1 ${m.by === DJ_ID ? 'bg-fuchsia-900/60' : m.by === me ? 'bg-white/10' : ''} ${m.only ? 'border border-dashed border-fuchsia-400/60' : ''}`}
        >
          <span className={`font-bold ${m.by === DJ_ID ? 'text-fuchsia-300' : colorFor(m.by)}`}>{m.name}</span>
          {m.only && <span className="ml-1 text-[10px] text-fuchsia-300/80">(solo tú)</span>}
          <span className="whitespace-pre-line break-words">: {m.text}</span>
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

function ChatInput({ onChat }: { onChat: SocialProps['onChat'] }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    const err = await onChat(t);
    setBusy(false);
    if (err) {
      setError(err);
      setTimeout(() => setError(null), 3000);
    } else setText('');
  }
  return (
    <form onSubmit={submit} className="mt-2">
      {error && <p className="mb-1 text-[11px] font-bold text-red-300">{error}</p>}
      <div className="flex gap-1">
        <input
          value={text}
          maxLength={CHAT_MAX_LEN}
          onChange={(e) => setText(e.target.value)}
          placeholder="Escribe… o /ayuda"
          className="min-w-0 flex-1 rounded-lg bg-white/10 px-2 py-1.5 text-xs placeholder:text-white/40"
          aria-label="Mensaje de chat"
        />
        <button className="rounded-lg bg-amber-500 px-3 text-xs font-bold text-white disabled:opacity-40" disabled={!text.trim() || busy}>
          Enviar
        </button>
      </div>
    </form>
  );
}

export function SidePanel({ log, socialProps }: { log: string[]; socialProps?: SocialProps }) {
  const [tab, setTab] = useState<'log' | 'chat'>('log');
  const chat = socialProps?.social.chat ?? [];
  const lastSeen = useRef<number | null>(null);
  const [unread, setUnread] = useState(0);

  // Mensajes nuevos de otros mientras miras el registro: contador y un sonidito.
  useEffect(() => {
    const lastId = chat.length ? chat[chat.length - 1].id : 0;
    if (lastSeen.current === null || tab === 'chat') {
      lastSeen.current = lastId;
      setUnread(0);
      return;
    }
    const fresh = chat.filter((m) => m.id > lastSeen.current! && m.by !== socialProps?.me);
    if (fresh.length) {
      setUnread(fresh.length);
      playSound('pickup');
    }
  }, [chat, tab, socialProps?.me]);

  if (!socialProps)
    return (
      <aside className="flex min-h-0 flex-col rounded-2xl bg-stone-900/80 p-3 text-stone-100 shadow-inner">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-amber-300">Registro</h2>
        <LogList log={log} />
      </aside>
    );

  const tabBtn = (id: 'log' | 'chat', label: React.ReactNode) => (
    <button
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${tab === id ? 'bg-amber-400 text-stone-900' : 'text-amber-300 hover:bg-white/10'}`}
    >
      {label}
    </button>
  );

  return (
    <aside className="flex min-h-0 flex-col gap-2 lg:max-h-screen">
      <MusicPanel
        social={socialProps.social}
        voters={socialProps.voters}
        me={socialProps.me}
        clockOffset={socialProps.clockOffset}
        onCommand={(t) => void socialProps.onChat(t)}
        onEnded={socialProps.onTrackEnded}
        onBlocked={socialProps.onTrackBlocked}
        onListInfo={socialProps.onListInfo}
      />
      <section className="flex min-h-[260px] flex-1 flex-col rounded-2xl bg-stone-900/80 p-3 text-stone-100 shadow-inner">
        <div role="tablist" className="mb-2 flex gap-1">
          {tabBtn('log', 'Registro')}
          {tabBtn(
            'chat',
            <>
              Chat
              {unread > 0 && <span className="ml-1 animate-pop rounded-full bg-red-500 px-1.5 text-[10px] text-white">{unread}</span>}
            </>,
          )}
        </div>
        {tab === 'log' ? (
          <LogList log={log} />
        ) : (
          <>
            <ChatList chat={chat} me={socialProps.me} />
            <ChatInput onChat={socialProps.onChat} />
          </>
        )}
      </section>
    </aside>
  );
}
