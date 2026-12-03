'use client';
import { useEffect, useRef } from 'react';

/** Líneas del registro de la partida, con desplazamiento automático al final. */
export function LogList({ log }: { log: string[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [log.length]);
  return (
    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 text-xs leading-snug" aria-live="polite">
      {log.map((line, i) => (
        <p
          key={i}
          className={
            line.startsWith('⚠️') ? 'font-bold text-red-300' : line.startsWith('🏆') ? 'font-bold text-amber-300' : line.startsWith('Turno de') ? 'mt-2 border-t border-white/10 pt-1 font-bold text-lime-300' : ''
          }
        >
          {line}
        </p>
      ))}
      <div ref={end} />
    </div>
  );
}

export function LogPanel({ log }: { log: string[] }) {
  return (
    <aside className="flex min-h-0 flex-col rounded-2xl bg-stone-900/80 p-3 text-stone-100 shadow-inner">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-amber-300">Registro</h2>
      <LogList log={log} />
    </aside>
  );
}
