'use client';
// Motor de animaciones de cartas ("vuelo compartido" por id de carta).
// Cada CardView se registra con su id. Si una carta desaparece de un sitio y aparece en otro
// (mano → Campo, Campo → mano, mano → rebaño, rebaño → descarte...), un clon vuela del sitio viejo al nuevo.
// Las cartas que aparecen sin historia (robadas del mazo, jugadas por un rival) o que desaparecen hacia
// un sitio oculto (la mano de un rival) usan las pistas que calcula la mesa en cada actualización.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const RECENT_MS = 1500;

const live = new Map<string, Set<HTMLElement>>();
const last = new Map<string, { rect: Rect; at: number; el: HTMLElement }>();
const forcedOrigin = new Map<string, Rect>();
let pendingNew: { id: string; el: HTMLElement }[] = [];
let gone: { id: string; rect: Rect; el: HTMLElement }[] = [];
let layer: HTMLDivElement | null = null;

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function fxLayer(): HTMLDivElement {
  if (layer && document.body.contains(layer)) return layer;
  layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:60;overflow:hidden';
  document.body.appendChild(layer);
  return layer;
}

/** Clon visual de una carta, colocado en posición fija sobre todo lo demás. */
function makeGhost(source: HTMLElement, at: Rect): HTMLElement {
  const g = source.cloneNode(true) as HTMLElement;
  g.removeAttribute('data-card-id');
  g.querySelectorAll('[data-card-id]').forEach((n) => n.removeAttribute('data-card-id'));
  g.style.cssText += `;position:fixed;left:${at.x}px;top:${at.y}px;width:${at.w}px;height:${at.h}px;margin:0;transform-origin:top left;opacity:1;transition:none;z-index:60`;
  g.classList.remove('-translate-y-3', 'opacity-25', 'opacity-50');
  fxLayer().appendChild(g);
  return g;
}

function flightKeyframes(from: Rect, to: Rect, lift = true): Keyframe[] {
  const sx = to.w / from.w || 1;
  const sy = to.h / from.h || 1;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const arc = lift ? Math.min(80, 20 + Math.hypot(dx, dy) / 6) : 0;
  const spin = dx > 0 ? 8 : -8;
  return [
    { transform: 'translate(0,0) scale(1,1) rotate(0deg)', offset: 0 },
    { transform: `translate(${dx / 2}px,${dy / 2 - arc}px) scale(${(1 + sx) / 2 + 0.08},${(1 + sy) / 2 + 0.08}) rotate(${spin}deg)`, offset: 0.5 },
    { transform: `translate(${dx}px,${dy}px) scale(${sx},${sy}) rotate(0deg)`, offset: 1 },
  ];
}

function duration(from: Rect, to: Rect): number {
  return Math.min(750, 320 + Math.hypot(to.x - from.x, to.y - from.y) * 0.45);
}

/** Hace volar un clon de `el` desde `from` hasta donde está `el`, que se oculta mientras tanto. */
export function flyInto(el: HTMLElement, from: Rect, delay = 0) {
  if (reducedMotion()) return;
  const to = rectOf(el);
  if (Math.abs(to.x - from.x) < 2 && Math.abs(to.y - from.y) < 2) return;
  const ghost = makeGhost(el, from);
  const prev = el.style.opacity;
  el.style.opacity = '0';
  const anim = ghost.animate(flightKeyframes(from, to), {
    duration: duration(from, to),
    delay,
    easing: 'cubic-bezier(.2,.8,.25,1)',
    fill: 'both',
  });
  const done = () => {
    ghost.remove();
    el.style.opacity = prev;
    el.animate([{ transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 180, easing: 'ease-out' });
  };
  anim.onfinish = done;
  anim.oncancel = done;
}

/** Clon que vuela desde `from` hacia `to` y se desvanece (carta que va a un sitio oculto). */
export function flyAway(source: HTMLElement, from: Rect, to: Rect | null, style: 'normal' | 'chomp' = 'normal', delay = 0) {
  if (reducedMotion()) return;
  const ghost = makeGhost(source, from);
  let frames: Keyframe[];
  if (to) {
    const target = { x: to.x + to.w / 2 - from.w * 0.2, y: to.y + to.h / 2 - from.h * 0.2, w: from.w * 0.4, h: from.h * 0.4 };
    frames = flightKeyframes(from, target).map((k, i) => ({ ...k, opacity: i === 2 ? 0.2 : 1 }));
  } else if (style === 'chomp') {
    frames = [
      { transform: 'scale(1) rotate(0)', filter: 'none', opacity: 1 },
      { transform: 'scale(1.15) rotate(-8deg)', filter: 'sepia(1) hue-rotate(-50deg) saturate(4)', opacity: 1, offset: 0.35 },
      { transform: 'scale(0.1) rotate(40deg)', filter: 'sepia(1) hue-rotate(-50deg) saturate(4)', opacity: 0 },
    ];
  } else {
    frames = [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(1.25) translateY(-20px)', opacity: 0 },
    ];
  }
  const anim = ghost.animate(frames, { duration: style === 'chomp' ? 700 : 520, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
  anim.onfinish = () => ghost.remove();
  anim.oncancel = () => ghost.remove();
}

/** Dorso de carta que vuela entre dos zonas (p. ej., del mazo a la mano de un rival). */
export function flyBack(from: Rect, to: Rect, delay = 0) {
  if (reducedMotion()) return;
  const el = document.createElement('div');
  el.className = 'rounded-lg border-2 border-white/80 shadow-lg bg-[repeating-linear-gradient(45deg,#5d4037_0_6px,#6d4c41_6px_12px)]';
  const w = 40;
  const h = 56;
  const start = { x: from.x + from.w / 2 - w / 2, y: from.y + from.h / 2 - h / 2, w, h };
  const end = { x: to.x + to.w / 2 - w / 2, y: to.y + to.h / 2 - h / 2, w, h };
  el.style.cssText = `position:fixed;left:${start.x}px;top:${start.y}px;width:${w}px;height:${h}px;transform-origin:top left`;
  fxLayer().appendChild(el);
  const frames = flightKeyframes(start, end).map((k, i) => ({ ...k, opacity: i === 2 ? 0 : 1 }));
  const anim = el.animate(frames, { duration: duration(start, end), delay, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'both' });
  anim.onfinish = () => el.remove();
}

/** Pequeño "pop" en el sitio para cartas que aparecen sin origen conocido. */
export function popIn(el: HTMLElement, delay = 0) {
  if (reducedMotion()) return;
  el.animate(
    [
      { transform: 'scale(0.4) rotate(-10deg)', opacity: 0 },
      { transform: 'scale(1.1) rotate(3deg)', opacity: 1, offset: 0.6 },
      { transform: 'scale(1) rotate(0)', opacity: 1 },
    ],
    { duration: 420, delay, easing: 'ease-out', fill: 'backwards' },
  );
}

// ───────────── registro de cartas ─────────────

export function recordCard(id: string, el: HTMLElement) {
  last.set(id, { rect: rectOf(el), at: Date.now(), el });
}

/** Lo llama CardView al montarse. Devuelve la función de limpieza para el desmontaje. */
export function registerCard(id: string, el: HTMLElement): () => void {
  const set = live.get(id) ?? new Set<HTMLElement>();
  const hadLive = set.size > 0;
  set.add(el);
  live.set(id, set);

  const forced = forcedOrigin.get(id);
  forcedOrigin.delete(id);
  const prev = last.get(id);
  if (forced) flyInto(el, forced);
  else if (!hadLive && prev && Date.now() - prev.at < RECENT_MS) flyInto(el, prev.rect);
  else if (!hadLive) pendingNew.push({ id, el });
  recordCard(id, el);

  return () => {
    const s = live.get(id);
    s?.delete(el);
    const info = last.get(id);
    if (s && s.size === 0) {
      live.delete(id);
      if (info) {
        info.at = Date.now();
        gone.push({ id, rect: info.rect, el: info.el });
      }
    }
  };
}

/** La próxima vez que aparezca la carta `id`, volará desde `rect` (p. ej., donde se soltó al arrastrar). */
export function setForcedOrigin(id: string, rect: Rect) {
  forcedOrigin.set(id, rect);
}

export function clearForcedOrigin(id: string) {
  forcedOrigin.delete(id);
}

export interface MotionHints {
  /** Origen para cartas nuevas según la zona donde aparecen. */
  originFor: (zone: string | null, el: HTMLElement) => Rect | null;
  /** Destino para cartas que desaparecieron sin volver a aparecer. */
  targetFor: (id: string) => { rect: Rect | null; style: 'normal' | 'chomp' };
}

/** Procesa las cartas aparecidas y desaparecidas en esta actualización. */
export function flushMotion(hints: MotionHints | null) {
  const news = pendingNew;
  const olds = gone.filter((g) => !live.has(g.id));
  pendingNew = [];
  gone = [];
  if (!hints || reducedMotion()) return;
  news.forEach(({ el }, i) => {
    if (!el.isConnected) return;
    const zone = el.closest('[data-zone]')?.getAttribute('data-zone') ?? null;
    const origin = hints.originFor(zone, el);
    if (origin) flyInto(el, origin, i * 70);
    else popIn(el, i * 50);
  });
  olds.forEach((g, i) => {
    const t = hints.targetFor(g.id);
    flyAway(g.el, g.rect, t.rect, t.style, i * 60);
  });
}

/** Mantiene al día las posiciones al hacer scroll o cambiar el tamaño de la ventana. */
let listening = false;
export function trackScroll() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  let queued = false;
  const update = () => {
    queued = false;
    for (const [id, set] of live) {
      const el = set.values().next().value;
      if (el) recordCard(id, el);
    }
  };
  const schedule = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  };
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule, { passive: true });
}
