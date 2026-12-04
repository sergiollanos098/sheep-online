'use client';
// Capa de efectos especiales: sellos, estallidos de ovejas, banners, depredador corriendo, textos flotantes.
import { useEffect, useState } from 'react';
import { reducedMotion } from './motion';

export type FxKind = 'stamp' | 'burst' | 'banner' | 'predator' | 'float' | 'spotlight';

export interface Fx {
  id: number;
  kind: FxKind;
  x: number;
  y: number;
  text?: string;
  icon?: string;
  tone?: 'good' | 'bad' | 'info';
}

const DURATION: Record<FxKind, number> = { stamp: 1300, burst: 1300, banner: 1900, predator: 2200, float: 1400, spotlight: 1500 };

const listeners = new Set<(fx: Fx) => void>();
let seq = 0;

export function emitFx(fx: Omit<Fx, 'id'>) {
  if (reducedMotion()) return;
  const full = { ...fx, id: ++seq };
  listeners.forEach((l) => l(full));
}

export function EffectsLayer() {
  const [items, setItems] = useState<Fx[]>([]);
  useEffect(() => {
    const add = (fx: Fx) => {
      setItems((list) => [...list, fx]);
      setTimeout(() => setItems((list) => list.filter((x) => x.id !== fx.id)), DURATION[fx.kind]);
    };
    listeners.add(add);
    return () => {
      listeners.delete(add);
    };
  }, []);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
      {items.map((fx) => (
        <FxView key={fx.id} fx={fx} />
      ))}
    </div>
  );
}

function FxView({ fx }: { fx: Fx }) {
  switch (fx.kind) {
    case 'stamp':
      return (
        <div className="fx-stamp absolute -translate-x-1/2 -translate-y-1/2" style={{ left: fx.x, top: fx.y }}>
          <div className="whitespace-nowrap rounded-2xl border-4 border-red-600 bg-white/90 px-4 py-1 text-2xl font-black sm:border-8 sm:px-6 sm:py-2 sm:text-4xl uppercase tracking-wider text-red-600 shadow-2xl">
            ✋ {fx.text ?? '¡Ni hablar!'}
          </div>
        </div>
      );
    case 'burst':
      return (
        <div className="absolute" style={{ left: fx.x, top: fx.y }}>
          {Array.from({ length: 10 }, (_, i) => {
            const a = (i / 10) * Math.PI * 2;
            const d = 70 + (i % 3) * 25;
            return (
              <span
                key={i}
                className="fx-particle absolute text-2xl"
                style={{ '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d - 30}px`, animationDelay: `${(i % 4) * 30}ms` } as React.CSSProperties}
              >
                {fx.icon ?? (i % 3 === 0 ? '✨' : '🐑')}
              </span>
            );
          })}
          {fx.text && (
            <span className="fx-rise absolute -translate-x-1/2 whitespace-nowrap rounded-full bg-lime-500 px-3 py-1 text-lg font-black text-white shadow-lg">{fx.text}</span>
          )}
        </div>
      );
    case 'banner':
      return (
        <div className="fx-banner absolute left-0 right-0 flex justify-center" style={{ top: fx.y }}>
          <div className="whitespace-nowrap rounded-full border-4 border-white bg-gradient-to-r from-lime-500 to-emerald-600 px-6 py-2 text-2xl font-black sm:px-10 sm:py-3 sm:text-4xl text-white shadow-2xl">
            {fx.icon} {fx.text}
          </div>
        </div>
      );
    case 'predator':
      return (
        <>
          <div className="fx-run absolute text-6xl sm:text-8xl" style={{ top: fx.y - 60 }}>
            <span className="inline-block -scale-x-100">{fx.icon ?? '🐺'}</span>
          </div>
          <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: fx.x, top: fx.y }}>
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="fx-scratch absolute block h-2 w-48 rounded-full bg-red-600/80"
                style={{ top: i * 26 - 26, left: -96, animationDelay: `${500 + i * 90}ms` }}
              />
            ))}
          </div>
        </>
      );
    case 'spotlight':
      return (
        <div className="fx-spot absolute -translate-x-1/2 -translate-y-1/2" style={{ left: fx.x, top: fx.y }}>
          <div className="h-40 w-40 rounded-full bg-[radial-gradient(circle,rgba(255,241,118,.75)_0%,rgba(255,241,118,.25)_45%,transparent_70%)]" />
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-4xl">🔦</span>
        </div>
      );
    case 'float':
      return (
        <div
          className={`fx-rise absolute -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-base font-black shadow-lg ${
            fx.tone === 'bad' ? 'bg-red-600 text-white' : fx.tone === 'good' ? 'bg-lime-500 text-white' : 'bg-white text-stone-800'
          }`}
          style={{ left: fx.x, top: fx.y }}
        >
          {fx.icon} {fx.text}
        </div>
      );
  }
}

/** Lluvia de ovejas para celebrar la victoria. */
export function Confetti() {
  if (typeof window !== 'undefined' && reducedMotion()) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[55] overflow-hidden">
      {Array.from({ length: 36 }, (_, i) => (
        <span
          key={i}
          className="fx-fall absolute text-3xl"
          style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 12) * 0.22}s`, animationDuration: `${2.6 + (i % 5) * 0.4}s` }}
        >
          {['🐑', '✨', '🏆', '🌟'][i % 4]}
        </span>
      ))}
    </div>
  );
}
