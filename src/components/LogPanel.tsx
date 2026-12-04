'use client';
import { useEffect, useRef } from 'react';

/**
 * Lleva una caja con scroll a su final cuando crece su contenido.
 * Desplaza solo la propia caja: scrollIntoView movía también la página entera, y en el celular
 * (donde el registro está debajo de la mesa) bajaba la pantalla cada vez que había una jugada.
 */
export function useStickToBottom<T extends HTMLElement>(dep: unknown) {
  const box = useRef<T>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [dep]);
  return box;
}

/** Líneas del registro de la partida, con desplazamiento automático al final. */
export function LogList({ log }: { log: string[] }) {
  const box = useStickToBottom<HTMLDivElement>(log.length);
  return (
    <div ref={box} className="max-h-[50vh] min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 text-xs leading-snug lg:max-h-none" aria-live="polite">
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
