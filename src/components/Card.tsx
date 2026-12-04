'use client';
// Cartas dibujadas con SVG/CSS propios: color por tipo de oveja, icono por Acción y borde rojo para depredadores.
import { useLayoutEffect, useRef } from 'react';
import { ACTION_INFO, ATTACK_EFFECT_TEXT, ATTACK_ICON, GOLDEN_NAME, attackConfig, sheepName } from '@/engine/config';
import type { ActionType, Card, GameConfig } from '@/engine/types';
import { recordCard, registerCard, trackScroll } from './motion';

type Size = 'xs' | 'sm' | 'md';

const SIZES: Record<Size, string> = {
  xs: 'w-9 h-12 text-[7px] rounded-md',
  sm: 'w-16 h-24 text-[9px] rounded-lg',
  md: 'w-24 h-36 text-[11px] rounded-xl',
};

export function sheepColor(config: GameConfig, type: string): string {
  return config.sheepTypes.find((s) => s.id === type)?.color ?? '#9e9e9e';
}

/** Oveja de dibujo propio con un accesorio distinto por disfraz. */
export function SheepArt({ type, className = '' }: { type: string; className?: string }) {
  return (
    <svg viewBox="0 0 100 80" className={className} aria-hidden>
      {type === 'vampire' && <path d="M18 30 Q50 8 82 30 L88 70 L12 70 Z" fill="#2b0a3d" />}
      {type === 'dino' && (
        <g fill="#2e7d32">
          <path d="M28 22 l6 -12 l6 12 z" />
          <path d="M42 16 l6 -12 l6 12 z" />
          <path d="M56 18 l6 -12 l6 12 z" />
          <path d="M78 52 q16 4 18 16 q-12 -6 -20 -8 z" />
        </g>
      )}
      {/* cuerpo lanudo */}
      <g fill="#fffdf7" stroke="#d7ccc8" strokeWidth="1.5">
        <circle cx="35" cy="45" r="16" />
        <circle cx="52" cy="38" r="17" />
        <circle cx="68" cy="46" r="15" />
        <circle cx="45" cy="56" r="15" />
        <circle cx="62" cy="58" r="14" />
      </g>
      {/* patas */}
      <g fill="#3e2723">
        <rect x="38" y="66" width="5" height="11" rx="2" />
        <rect x="60" y="66" width="5" height="11" rx="2" />
      </g>
      {type === 'robot' && (
        <g>
          <rect x="44" y="40" width="22" height="16" rx="3" fill="#b0bec5" stroke="#546e7a" />
          <circle cx="50" cy="48" r="2" fill="#ef5350" />
          <circle cx="57" cy="48" r="2" fill="#66bb6a" />
          <circle cx="63" cy="48" r="2" fill="#ffca28" />
        </g>
      )}
      {/* cabeza */}
      <ellipse cx="24" cy="40" rx="12" ry="14" fill="#4e342e" />
      <ellipse cx="13" cy="32" rx="5" ry="3" fill="#4e342e" transform="rotate(-25 13 32)" />
      <ellipse cx="35" cy="31" rx="5" ry="3" fill="#4e342e" transform="rotate(25 35 31)" />
      <circle cx="20" cy="38" r="3" fill="#fff" />
      <circle cx="28" cy="38" r="3" fill="#fff" />
      <circle cx="20.5" cy="38.5" r="1.4" fill="#111" />
      <circle cx="28.5" cy="38.5" r="1.4" fill="#111" />
      <ellipse cx="24" cy="48" rx="4" ry="2" fill="#795548" />
      {type === 'pirate' && (
        <g>
          <path d="M8 26 Q24 10 40 26 Q24 22 8 26 Z" fill="#212121" />
          <circle cx="24" cy="20" r="2" fill="#fff" />
          <circle cx="20" cy="38" r="4" fill="#111" />
          <line x1="12" y1="33" x2="36" y2="36" stroke="#111" strokeWidth="1.5" />
        </g>
      )}
      {type === 'astro' && (
        <g>
          <circle cx="24" cy="40" r="17" fill="#bbdefb" fillOpacity="0.35" stroke="#e3f2fd" strokeWidth="3" />
          <line x1="24" y1="23" x2="24" y2="14" stroke="#90a4ae" strokeWidth="2" />
          <circle cx="24" cy="13" r="3" fill="#ff7043" />
        </g>
      )}
      {type === 'dad' && (
        <g>
          <circle cx="20" cy="38" r="4.5" fill="none" stroke="#212121" strokeWidth="1.5" />
          <circle cx="28" cy="38" r="4.5" fill="none" stroke="#212121" strokeWidth="1.5" />
          <line x1="24.5" y1="38" x2="23.5" y2="38" stroke="#212121" strokeWidth="1.5" />
          <path d="M16 46 Q20 42 24 45 Q28 42 32 46 Q28 49 24 47 Q20 49 16 46 Z" fill="#8d6e63" />
          <path d="M12 28 Q24 20 36 28 L36 30 L12 30 Z" fill="#1976d2" />
          <path d="M34 29 L42 31 L34 31 Z" fill="#1976d2" />
        </g>
      )}
      {type === 'ninja' && (
        <g>
          <rect x="11" y="34" width="26" height="8" fill="#212121" />
          <circle cx="20" cy="38" r="2.5" fill="#fff" />
          <circle cx="28" cy="38" r="2.5" fill="#fff" />
          <circle cx="20" cy="38" r="1.2" fill="#111" />
          <circle cx="28" cy="38" r="1.2" fill="#111" />
          <rect x="11" y="28" width="26" height="4" fill="#d32f2f" />
          <path d="M37 29 Q46 24 50 30 M37 31 Q46 34 48 38" stroke="#d32f2f" strokeWidth="2.5" fill="none" />
        </g>
      )}
      {type === 'vampire' && (
        <g fill="#fff">
          <path d="M21 49 l1.5 4 l1.5 -4 z" />
          <path d="M25 49 l1.5 4 l1.5 -4 z" />
          <path d="M14 28 Q24 34 34 28 L34 24 Q24 30 14 24 Z" fill="#111" />
        </g>
      )}
      {type === 'chef' && (
        <g fill="#fff" stroke="#bdbdbd">
          <rect x="15" y="20" width="18" height="8" />
          <circle cx="17" cy="16" r="6" />
          <circle cx="24" cy="12" r="7" />
          <circle cx="31" cy="16" r="6" />
        </g>
      )}
      {type === 'golden' && (
        <path d="M12 26 L16 14 L21 22 L24 10 L27 22 L32 14 L36 26 Z" fill="#ffd54f" stroke="#ff8f00" />
      )}
    </svg>
  );
}

export function CardBack({ size = 'sm', className = '' }: { size?: Size; className?: string }) {
  return (
    <div
      className={`${SIZES[size]} ${className} shrink-0 border-2 border-white/80 shadow bg-[repeating-linear-gradient(45deg,#5d4037_0_6px,#6d4c41_6px_12px)] flex items-center justify-center`}
    >
      <span className="text-white/80 text-lg">🐑</span>
    </div>
  );
}

export interface CardProps {
  card: Card;
  config: GameConfig;
  size?: Size;
  selected?: boolean;
  highlight?: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
  className?: string;
  /** false para copias que no deben animarse (diálogos, carta arrastrada). */
  flip?: boolean;
  /** Atributo data-drop si la carta es un objetivo donde soltar. */
  drop?: string;
  /** Inicio de un arrastre (solo cartas de tu mano). */
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  /** Se está arrastrando: queda un hueco translúcido en su sitio. */
  ghosted?: boolean;
}

/** Registra la carta en el motor de animaciones para que vuele al cambiar de zona. */
function useCardMotion(id: string, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!enabled || !ref.current) return;
    trackScroll();
    return registerCard(id, ref.current);
  }, [id, enabled]);
  // Guarda la posición tras cada render: es el punto de partida si la carta se va a otra zona.
  useLayoutEffect(() => {
    if (enabled && ref.current) recordCard(id, ref.current);
  });
  return ref;
}

export function CardView({
  card,
  config,
  size = 'md',
  selected,
  highlight,
  disabled,
  title,
  onClick,
  className = '',
  flip = true,
  drop,
  onPointerDown,
  ghosted,
}: CardProps) {
  const ref = useCardMotion(card.id, flip);
  const base = `${SIZES[size]} relative shrink-0 select-none overflow-hidden shadow-md transition-[transform,opacity,box-shadow] duration-150 flex flex-col`;
  const state = [
    selected ? 'animate-bob ring-4 ring-sky-400' : '',
    highlight && !selected ? 'ring-4 ring-lime-300 shadow-lime-200 shadow-lg' : '',
    disabled ? 'opacity-50 grayscale-[40%]' : '',
    ghosted ? 'opacity-25 scale-95' : '',
    onClick && !disabled ? 'cursor-pointer hover:-translate-y-1 hover:-rotate-1' : onClick ? 'cursor-not-allowed' : '',
    // Las cartas de la mano se arrastran con el dedo: el gesto no debe desplazar la página.
    onPointerDown ? 'touch-none' : '',
  ].join(' ');
  const showText = size !== 'xs';

  let body: React.ReactNode;
  let style: React.CSSProperties = {};
  let border = 'border-2 border-white';
  let name = '';

  if (card.kind === 'sheep') {
    name = sheepName(config, card.subtype);
    style = { background: `linear-gradient(160deg, ${sheepColor(config, card.subtype)} 0%, ${sheepColor(config, card.subtype)}cc 100%)` };
    body = <SheepArt type={card.subtype} className="w-full flex-1 px-1" />;
  } else if (card.kind === 'golden') {
    name = GOLDEN_NAME;
    style = { background: 'linear-gradient(160deg,#ffe082,#ffb300)' };
    body = <SheepArt type="golden" className="w-full flex-1 px-1" />;
  } else if (card.kind === 'action') {
    const info = ACTION_INFO[card.subtype as ActionType];
    name = info?.name ?? card.subtype;
    style = { background: 'linear-gradient(160deg,#fff8e1,#ffe0b2)' };
    border = 'border-2 border-amber-700/60';
    body = (
      <div className="flex-1 flex flex-col items-center justify-center px-1 text-center">
        <span className={size === 'xs' ? 'text-sm' : size === 'sm' ? 'text-2xl' : 'text-4xl'}>{info?.icon}</span>
        {size === 'md' && <span className="mt-1 leading-tight text-stone-700">{info?.text}</span>}
      </div>
    );
  } else {
    const atk = attackConfig(config, card.subtype);
    name = `¡${atk.predator}!`;
    style = { background: 'linear-gradient(160deg,#ffebee,#ffcdd2)' };
    border = 'border-4 border-red-600';
    body = (
      <div className="flex-1 flex flex-col items-center justify-center px-1 text-center">
        <span className={size === 'xs' ? 'text-sm' : size === 'sm' ? 'text-2xl' : 'text-4xl'}>{ATTACK_ICON[atk.id] ?? '🐺'}</span>
        {size === 'md' && <span className="mt-1 leading-tight text-red-900">{ATTACK_EFFECT_TEXT[atk.effect]}</span>}
      </div>
    );
  }

  return (
    <div
      ref={ref}
      data-card-id={flip ? card.id : undefined}
      data-drop={drop}
      onPointerDown={onPointerDown}
      role={onClick ? 'button' : undefined}
      aria-disabled={disabled || undefined}
      aria-pressed={onClick ? !!selected : undefined}
      tabIndex={onClick ? 0 : undefined}
      title={title ?? name}
      onClick={disabled ? undefined : onClick}
      onKeyDown={(e) => {
        if (!disabled && onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      className={`${base} ${border} ${state} ${className}`}
      style={style}
    >
      {body}
      {showText && (
        <div className="bg-white/85 text-center font-bold leading-tight px-0.5 py-0.5 truncate">{name}</div>
      )}
    </div>
  );
}
