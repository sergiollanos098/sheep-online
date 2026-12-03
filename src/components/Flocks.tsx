'use client';
import { sheepName } from '@/engine/config';
import type { Flock, GameConfig } from '@/engine/types';
import { CardView, SheepArt, sheepColor } from './Card';

/** Un rebaño en la mesa: cartas apiladas, marca de Delatar y etiqueta de comodín. */
export function FlockView({
  flock,
  config,
  size = 'sm',
  onClick,
  highlight,
  flip = true,
  drop,
}: {
  flock: Flock;
  config: GameConfig;
  size?: 'xs' | 'sm';
  onClick?: () => void;
  highlight?: boolean;
  /** false en diálogos: no animar estas copias. */
  flip?: boolean;
  /** data-drop: el rebaño acepta cartas soltadas encima. */
  drop?: string;
}) {
  const label = sheepName(config, flock.type);
  const shift = size === 'xs' ? 6 : 10;
  const w = size === 'xs' ? 36 : 64;
  return (
    <div
      data-drop={drop}
      data-flock={drop}
      className={`relative shrink-0 ${onClick ? 'cursor-pointer' : ''} ${highlight ? 'rounded-lg ring-4 ring-lime-300' : ''} ${flock.exposedBy ? 'animate-exposed' : ''}`}
      style={{ width: w + shift * (flock.cards.length - 1), height: size === 'xs' ? 48 : 96 }}
      onClick={onClick}
      title={`${label}${flock.exposedBy ? ' (delatado)' : ''}`}
    >
      {flock.cards.map((c, i) => (
        <div key={c.id} className="absolute top-0" style={{ left: i * shift }}>
          <CardView card={c} config={config} size={size} flip={flip} />
        </div>
      ))}
      {flock.exposedBy && (
        <div className="animate-wobble absolute -right-1 -top-2 z-10 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
          🔦 delatado
        </div>
      )}
      {flock.wild && (
        <div className="absolute -bottom-1 left-0 z-10 rounded bg-fuchsia-600 px-1 text-[9px] font-bold text-white">comodín</div>
      )}
    </div>
  );
}

export function FlockList({
  flocks,
  config,
  size = 'sm',
  empty = 'Sin rebaños',
  ownerId,
}: {
  flocks: Flock[];
  config: GameConfig;
  size?: 'xs' | 'sm';
  empty?: string;
  /** Si se indica, cada rebaño es un objetivo de arrastre `flock|owner|tipo`. */
  ownerId?: string;
}) {
  if (!flocks.length) return <span className="text-xs italic text-white/70">{empty}</span>;
  return (
    <div className="flex flex-wrap gap-2">
      {flocks.map((f) => (
        <FlockView key={f.type} flock={f} config={config} size={size} drop={ownerId ? `flock|${ownerId}|${f.type}` : undefined} />
      ))}
    </div>
  );
}

/** Ficha pequeña de un tipo de oveja (para elegir qué carta pedir). */
export function SheepChip({ type, config }: { type: string; config: GameConfig }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: sheepColor(config, type) }}>
      <SheepArt type={type} className="h-4 w-5" />
      {sheepName(config, type)}
    </span>
  );
}
