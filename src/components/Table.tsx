'use client';
// Mesa de juego: rivales arriba, Campo/mazo/descarte al centro, tus rebaños y tu mano abajo, registro a la derecha.
// Incluye arrastrar y soltar (cartas de la mano sobre el Campo, rivales, rebaños o el centro),
// vuelos de cartas entre zonas y efectos especiales derivados de cada cambio de la vista.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ACTION_INFO, ATTACK_ICON } from '@/engine/config';
import { cardHint } from '@/engine/hints';
import type { ActionTarget, ActionType, Card, Intent } from '@/engine/types';
import type { GameView, PlayerView } from '@/engine/view';
import { CardBack, CardView } from './Card';
import { ChoiceDialog, DiscardViewer, PickExposedFlock, TargetDialog, choiceTitle } from './Dialogs';
import { dropIntent, parseDrop, type DropResult } from './dnd';
import { EffectsLayer, emitFx } from './Effects';
import { FlockList } from './Flocks';
import { SidePanel, type SocialProps } from './SidePanel';
import { Btn } from './Modal';
import { flushMotion, flyBack, rectOf, reducedMotion, setForcedOrigin, clearForcedOrigin, type MotionHints, type Rect } from './motion';
import { AttackOverlay, WinnerOverlay, describePending } from './Overlays';
import { playSound, setSoundEnabled, soundEnabled } from './sound';
import { useNow } from './useNow';

export interface TableProps {
  view: GameView;
  onIntent: (intent: Intent) => Promise<string | null>;
  /** Diferencia (ms) entre el reloj del servidor y el local. */
  clockOffset?: number;
  /** Se llama cuando vence un plazo, para forzar la resolución en el servidor. */
  onDeadline?: () => void;
  onExit?: () => void;
  topBar?: React.ReactNode;
  /** Chat y música de la sala (si no se pasa, solo se muestra el registro). */
  social?: SocialProps;
}

type Dialog =
  | { kind: 'target'; type: ActionType | 'doubleYank'; cardIds: string[]; presetPlayer?: string }
  | { kind: 'discard' }
  | { kind: 'payExpose'; cardIds: [string, string] }
  | null;

interface DragState {
  card: Card;
  src: HTMLElement;
  startX: number;
  startY: number;
  offX: number;
  offY: number;
  origin: Rect;
  started: boolean;
  pointerType: string;
  lastX: number;
  /** Posición actual del puntero (para el desplazamiento automático en los bordes). */
  curX: number;
  curY: number;
  /** Desde cuándo está el puntero en la zona del borde (0 = fuera). */
  edgeSince: number;
  tilt: number;
  over: Element | null;
  result: DropResult | null;
}

const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** true en pantallas estrechas (celular): cartas más pequeñas y mesa compacta. */
function useCompact(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia('(max-width: 639px)');
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia('(max-width: 639px)').matches,
    () => false,
  );
}

/** Margen (px) junto al borde de la pantalla en el que, al arrastrar, la página se desplaza sola… */
const EDGE = 48;
/** …tras mantener ahí el dedo este tiempo (para no mover el Campo justo cuando se apunta a él). */
const EDGE_DWELL_MS = 350;

export function Table({ view, onIntent, clockOffset = 0, onDeadline, onExit, topBar, social }: TableProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [fieldMode, setFieldMode] = useState<null | 'trade' | 'buy'>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(true);
  const [shake, setShake] = useState(false);
  const [dragging, setDragging] = useState<{ card: Card; origin: Rect } | null>(null);
  const dragCard = dragging?.card ?? null;
  const now = useNow(clockOffset);
  const compact = useCompact();
  const cardSize = compact ? 'sm' : 'md';
  const mainRef = useRef<HTMLElement>(null);

  const me = view.players.find((p) => p.id === view.you);
  const myTurn = view.phase === 'turn' && view.currentId === view.you;
  const handIds = view.hand.map((c) => c.id).join(',');
  const selCards = useMemo(() => selected.map((id) => view.hand.find((c) => c.id === id)).filter(Boolean) as Card[], [selected, view.hand]);

  // Referencias a lo último, para los manejadores del arrastre (que viven fuera del render).
  const viewRef = useRef(view);
  viewRef.current = view;
  const selRef = useRef(selCards);
  selRef.current = selCards;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => setSound(soundEnabled()), []);

  // Al cambiar la mano o el turno, limpia selecciones obsoletas.
  useEffect(() => {
    setSelected((s) => s.filter((id) => handIds.split(',').includes(id)));
  }, [handIds]);
  useEffect(() => {
    if (!myTurn) {
      setFieldMode(null);
      setSelected([]);
      setDialog((d) => (d?.kind === 'discard' ? d : null));
    }
  }, [myTurn]);

  // ───────── animaciones y efectos derivados de cada cambio de la vista ─────────
  const prevView = useRef<GameView | null>(null);
  useLayoutEffect(() => {
    const prev = prevView.current;
    const changed = prev !== null && prev !== view;
    flushMotion(changed ? computeHints(prev!, view) : null);
    if (changed) {
      const fx = diffEffects(prev!, view);
      if (fx.shake) {
        setShake(true);
        setTimeout(() => setShake(false), 650);
      }
    }
    if (view !== prev) prevView.current = view;
  });

  // Ancla de scroll: al cambiar de turno aparecen o desaparecen cosas por encima de la mano (barra de acciones,
  // Acción en curso...). Safari en iPhone no compensa ese cambio y la mano "baja" en pantalla. Antes de pintar,
  // se ajusta el scroll para que la mano se quede en el mismo sitio en el que la estaba mirando la persona.
  const handTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    const hand = document.querySelector('[data-zone="hand"]');
    if (!hand) return;
    const scroller = mainRef.current && mainRef.current.scrollHeight > mainRef.current.clientHeight + 1 && getComputedStyle(mainRef.current).overflowY !== 'visible' ? mainRef.current : null;
    const top = hand.getBoundingClientRect().top;
    const prev = handTop.current;
    if (prev !== null && Math.abs(top - prev) > 1 && prev < window.innerHeight && prev > -hand.getBoundingClientRect().height && !drag.current?.started) {
      if (scroller) scroller.scrollBy(0, top - prev);
      else window.scrollBy(0, top - prev);
    }
    handTop.current = hand.getBoundingClientRect().top;
  });
  useEffect(() => {
    const update = () => {
      const hand = document.querySelector('[data-zone="hand"]');
      if (hand) handTop.current = hand.getBoundingClientRect().top;
    };
    window.addEventListener('scroll', update, { capture: true, passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update, { capture: true });
      window.removeEventListener('resize', update);
    };
  }, []);

  // Plazos: al llegar a cero se pide la vista para forzar la resolución.
  const deadline = view.pending?.deadline ?? view.choice?.deadline ?? null;
  const fired = useRef<number | null>(null);
  useEffect(() => {
    if (deadline && now >= deadline && fired.current !== deadline && onDeadline) {
      fired.current = deadline;
      onDeadline();
    }
  }, [now, deadline, onDeadline]);

  const showError = useCallback((err: string) => {
    setError(err);
    playSound('error');
    setTimeout(() => setError((e) => (e === err ? null : e)), 4000);
  }, []);

  const send = useCallback(
    async (intent: Intent): Promise<boolean> => {
      if (busyRef.current) return false;
      setBusy(true);
      busyRef.current = true;
      const err = await onIntent(intent);
      setBusy(false);
      busyRef.current = false;
      if (err) {
        showError(err);
        return false;
      }
      playSound(intent.type === 'fieldTrade' || intent.type === 'buy' ? 'swap' : 'action');
      setSelected([]);
      setFieldMode(null);
      setDialog(null);
      return true;
    },
    [onIntent, showError],
  );

  function toggle(card: Card) {
    setFieldMode(null);
    setSelected((s) => (s.includes(card.id) ? s.filter((x) => x !== card.id) : [...s, card.id]));
  }

  function onHandClick(card: Card) {
    if (suppressClick.current) return;
    if (view.phase === 'response') {
      if (card.kind === 'action' && card.subtype === 'cancel') send({ type: 'niceTry', cardId: card.id });
      return;
    }
    if (myTurn) toggle(card);
  }

  function onFieldClick(card: Card) {
    if (!myTurn || !fieldMode) return;
    if (fieldMode === 'trade' && selCards.length === 1) send({ type: 'fieldTrade', handCardId: selCards[0].id, fieldCardId: card.id });
    if (fieldMode === 'buy' && selCards.length === 2)
      send({ type: 'buy', payCardIds: [selCards[0].id, selCards[1].id], fieldCardId: card.id });
  }

  function playSelected(card: Card) {
    const type = card.subtype as ActionType;
    if (type === 'draw2' || type === 'restock') send({ type: 'playAction', cardId: card.id, target: { kind: 'none' } });
    else setDialog({ kind: 'target', type, cardIds: [card.id] });
  }

  function onTarget(target: ActionTarget) {
    if (dialog?.kind !== 'target') return;
    if (dialog.type === 'doubleYank') send({ type: 'doubleYank', cardIds: [dialog.cardIds[0], dialog.cardIds[1]], target });
    else send({ type: 'playAction', cardId: dialog.cardIds[0], target });
  }

  // ───────── arrastrar y soltar ─────────
  const drag = useRef<DragState | null>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const parked = useRef<string | null>(null); // carta soltada esperando respuesta del servidor

  const canDrag = (card: Card) => {
    const v = viewRef.current;
    if (busyRef.current || v.phase === 'finished') return false;
    if (v.phase === 'response') return card.kind === 'action' && card.subtype === 'cancel' && !!v.pending?.eligible.includes(v.you ?? '');
    return v.phase === 'turn' && v.currentId === v.you;
  };

  function setOver(d: DragState, el: Element | null, x: number, y: number) {
    if (el !== d.over) {
      d.over?.classList.remove('drop-ok', 'drop-bad');
      d.over = el;
      d.result = null;
      if (el) {
        const t = parseDrop(el.getAttribute('data-drop'));
        d.result = t ? dropIntent(viewRef.current, d.card, selRef.current, t) : null;
        if (d.result) el.classList.add(d.result.ok ? 'drop-ok' : 'drop-bad');
      }
    }
    const label = labelRef.current;
    if (label) {
      if (d.result) {
        label.textContent = d.result.ok ? `✔ ${d.result.label}` : `✖ ${d.result.reason}`;
        label.className = `pointer-events-none fixed z-[80] max-w-xs rounded-full px-3 py-1 text-xs font-bold shadow-lg ${d.result.ok ? 'bg-lime-500 text-white' : 'bg-red-600 text-white'}`;
        label.style.left = `${x + 18}px`;
        label.style.top = `${y + 14}px`;
        label.style.display = 'block';
      } else label.style.display = 'none';
    }
  }

  function placeFloat(d: DragState, x: number, y: number) {
    const f = floatRef.current;
    if (!f) return;
    const vx = x - d.lastX;
    d.lastX = x;
    d.tilt = Math.max(-18, Math.min(18, d.tilt * 0.8 + vx * 0.9));
    f.style.transform = `translate(${x - d.offX}px, ${y - d.offY}px) rotate(${d.tilt}deg) scale(1.08)`;
  }

  function endDragUi(d: DragState) {
    d.over?.classList.remove('drop-ok', 'drop-bad');
    document.body.classList.remove('rd-dragging');
    if (labelRef.current) labelRef.current.style.display = 'none';
  }

  /** Devuelve la carta flotante a su sitio en la mano y la quita. */
  function springBack(d: DragState) {
    const f = floatRef.current;
    if (!f || reducedMotion()) {
      setDragging(null);
      return;
    }
    const r = rectOf(f);
    const a = f.animate(
      [
        { transform: `translate(${r.x}px, ${r.y}px) rotate(${d.tilt}deg) scale(1.08)` },
        { transform: `translate(${d.origin.x}px, ${d.origin.y}px) rotate(0deg) scale(1)` },
      ],
      { duration: 380, easing: 'cubic-bezier(.3,1.4,.5,1)', fill: 'forwards' },
    );
    a.onfinish = () => setDragging(null);
  }

  /** Lleva la carta flotante encima del objetivo y la deja ahí "aparcada" hasta que responda el servidor. */
  function parkOn(target: Element, d: DragState): Rect {
    const f = floatRef.current;
    const t = rectOf(target);
    const w = d.origin.w;
    const h = d.origin.h;
    const c = center(t);
    const dest = { x: c.x - w / 2, y: c.y - h / 2, w, h };
    // Si se soltó antes de que la carta flotante llegara a pintarse, no hay nada que animar.
    if (!f) return dest;
    const fr = rectOf(f);
    if (!reducedMotion())
      f.animate(
        [
          { transform: `translate(${fr.x}px, ${fr.y}px) rotate(${d.tilt}deg) scale(1.08)` },
          { transform: `translate(${dest.x}px, ${dest.y - 10}px) rotate(0deg) scale(0.92)`, offset: 0.7 },
          { transform: `translate(${dest.x}px, ${dest.y}px) rotate(0deg) scale(1)` },
        ],
        { duration: 260, easing: 'ease-out', fill: 'forwards' },
      );
    return dest;
  }

  const onPointerDownCard = (card: Card) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !canDrag(card) || drag.current) return;
    // Con ratón, evita que arrastrar seleccione texto; en táctil se deja para poder desplazar la mano.
    if (e.pointerType === 'mouse') e.preventDefault();
    const src = e.currentTarget;
    const r = rectOf(src);
    drag.current = {
      card,
      src,
      startX: e.clientX,
      startY: e.clientY,
      offX: e.clientX - r.x,
      offY: e.clientY - r.y,
      origin: r,
      started: false,
      pointerType: e.pointerType,
      lastX: e.clientX,
      curX: e.clientX,
      curY: e.clientY,
      edgeSince: 0,
      tilt: 0,
      over: null,
      result: null,
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
  };

  function removeListeners() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey);
  }

  function onMove(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (!d.started) {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.hypot(dx, dy) < 8) return;
      d.started = true;
      // Con el dedo, la carta se dibuja por encima del dedo para que se vea dónde se suelta.
      if (d.pointerType !== 'mouse') {
        d.offX = d.origin.w / 2;
        d.offY = d.origin.h + 28;
      }
      document.body.classList.add('rd-dragging');
      playSound('pickup');
      setDragging({ card: d.card, origin: d.origin });
      requestAnimationFrame(edgeScroll);
    }
    e.preventDefault();
    d.curX = e.clientX;
    d.curY = e.clientY;
    placeFloat(d, e.clientX, e.clientY);
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop]') ?? null;
    setOver(d, under, e.clientX, e.clientY);
  }

  /** Mientras se arrastra cerca del borde superior o inferior, desplaza la mesa (en el celular el Campo queda lejos de la mano). */
  function edgeScroll() {
    const d = drag.current;
    if (!d?.started) return;
    const h = window.innerHeight;
    const inEdge = d.curY < EDGE || d.curY > h - EDGE;
    if (!inEdge) d.edgeSince = 0;
    else if (!d.edgeSince) d.edgeSince = performance.now();
    const ready = inEdge && performance.now() - d.edgeSince > EDGE_DWELL_MS;
    const step = !ready ? 0 : d.curY < EDGE ? -Math.ceil((EDGE - d.curY) / 6) : Math.ceil((d.curY - (h - EDGE)) / 6);
    if (step) {
      window.scrollBy(0, step);
      mainRef.current?.scrollBy(0, step);
      const under = document.elementFromPoint(d.curX, d.curY)?.closest('[data-drop]') ?? null;
      setOver(d, under, d.curX, d.curY);
    }
    requestAnimationFrame(edgeScroll);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') onCancel();
  }

  function onCancel() {
    const d = drag.current;
    drag.current = null;
    removeListeners();
    if (d?.started) {
      endDragUi(d);
      springBack(d);
    }
  }

  async function onUp() {
    const d = drag.current;
    drag.current = null;
    removeListeners();
    if (!d || !d.started) return;
    // Evita que el "click" que sigue al soltar seleccione o active algo.
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    const target = d.over;
    const result = d.result;
    endDragUi(d);

    if (!target || !result) {
      springBack(d);
      return;
    }
    if (!result.ok) {
      showError(result.reason);
      springBack(d);
      return;
    }
    if ('dialog' in result) {
      springBack(d);
      setDialog({ kind: 'target', ...result.dialog });
      return;
    }
    const intent = result.intent;
    const parkedRect = parkOn(target, d);
    // Las cartas que salen de la mano volarán desde donde se soltaron.
    const movedIds = intent.type === 'buy' ? intent.payCardIds : intent.type === 'doubleYank' ? intent.cardIds : [d.card.id];
    movedIds.forEach((id) => setForcedOrigin(id, parkedRect));
    parked.current = d.card.id;
    if (intent.type === 'fieldTrade' || intent.type === 'buy') {
      // La carta del Campo "salta" hacia la mano mientras la tuya ocupa su sitio.
      target.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.12) rotate(4deg)' }, { transform: 'scale(1)' }], { duration: 260 });
    }
    const ok = await send(intent);
    if (!ok) {
      movedIds.forEach((id) => clearForcedOrigin(id));
      parked.current = null;
      springBack(d);
    } else if (parked.current === d.card.id) {
      parked.current = null;
      setDragging(null);
    }
  }

  // Si la vista ya refleja la jugada, retira la carta aparcada (su vuelo ya empezó desde ahí).
  useLayoutEffect(() => {
    if (parked.current && !view.hand.some((c) => c.id === parked.current)) {
      parked.current = null;
      setDragging(null);
    }
  }, [view]);

  useEffect(() => () => removeListeners(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // ───────── botones contextuales según la selección ─────────
  const actions: { label: string; onClick: () => void; title?: string; variant?: 'primary' | 'secondary' }[] = [];
  if (myTurn && me) {
    const one = selCards.length === 1 ? selCards[0] : null;
    if (one && one.kind === 'action') {
      const h = cardHint(view, one);
      if (h.playable && !(one.subtype === 'raid' && h.reason.includes('Doble')))
        actions.push({ label: `Jugar ${ACTION_INFO[one.subtype as ActionType].icon} ${ACTION_INFO[one.subtype as ActionType].name}`, onClick: () => playSelected(one) });
    }
    if (selCards.length === 2 && selCards.every((c) => c.kind === 'action' && c.subtype === 'raid'))
      actions.push({ label: '🪝🪝 Doble Arrastre', onClick: () => setDialog({ kind: 'target', type: 'doubleYank', cardIds: selected }) });
    if (one && !me.fieldTradeUsed)
      actions.push({ label: '⇄ Intercambiar con el Campo', variant: 'secondary', onClick: () => setFieldMode('trade'), title: 'Luego pulsa una carta del Campo (o arrastra tu carta encima)' });
    if (selCards.length === 2 && selCards[0].kind === selCards[1].kind && selCards[0].subtype === selCards[1].subtype)
      actions.push({ label: '🛒 Comprar del Campo', variant: 'secondary', onClick: () => setFieldMode('buy'), title: 'Paga estas 2 y luego pulsa una carta del Campo (o arrastra una encima)' });
    const exposed = me.flocks.filter((f) => f.exposedBy);
    if (selCards.length === 2 && exposed.length)
      actions.push({
        label: '🧹 Pagar para quitar Delatar',
        variant: 'secondary',
        onClick: () =>
          exposed.length === 1
            ? send({ type: 'payExpose', payCardIds: [selected[0], selected[1]], flockType: exposed[0].type })
            : setDialog({ kind: 'payExpose', cardIds: [selected[0], selected[1]] }),
      });
    const size = view.config.wildFlockSize;
    if (
      selCards.length === size &&
      selCards.every((c) => c.kind === 'sheep') &&
      new Set(selCards.map((c) => c.subtype)).size === size &&
      !me.flocks.some((f) => f.wild)
    )
      actions.push({ label: '🌈 Bajar rebaño comodín', onClick: () => send({ type: 'playWildFlock', cardIds: selected }) });
  }

  const rivals = view.players.filter((p) => p.id !== view.you);
  const pending = view.pending;
  const iCanRespond = !!pending && pending.eligible.includes(view.you ?? '');
  const myCancel = view.hand.find((c) => c.kind === 'action' && c.subtype === 'cancel');
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  const showCountdown = remaining !== null && remaining < 600;
  const current = view.players.find((p) => p.id === view.currentId);

  return (
    <div className="grid min-h-screen gap-2 p-2 sm:gap-3 sm:p-3 lg:h-screen lg:grid-cols-[1fr_300px]">
      <main ref={mainRef} className={`flex min-w-0 min-h-0 flex-col gap-2 sm:gap-3 lg:overflow-y-auto lg:pr-1 ${shake ? 'animate-table-shake' : ''}`}>
        {/* barra superior */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-2 sm:gap-3">
            <h1 className="text-lg font-black drop-shadow sm:text-xl">🐑 Rebaño Disfrazado</h1>
            {view.flocksToWin && (
              <span className="rounded-full bg-black/30 px-2 py-0.5 text-xs" title={`Para ganar: ${view.flocksToWin} rebaños sin delatar`}>
                {compact ? `🏆 ${view.flocksToWin} rebaños` : `Para ganar: ${view.flocksToWin} rebaños sin delatar`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {topBar}
            <button
              className="rounded-full bg-black/30 px-2 py-1 text-xs"
              onClick={() => {
                setSoundEnabled(!sound);
                setSound(!sound);
              }}
              title="Sonido"
            >
              {sound ? '🔊' : '🔇'}
            </button>
            {onExit && (
              <Btn variant="ghost" className="text-white" onClick={onExit}>
                Salir
              </Btn>
            )}
          </div>
        </div>

        {/* rivales */}
        {/* En el celular, los rivales van en una franja que se desliza de lado. */}
        <section className={compact ? '-mx-2 flex snap-x gap-2 overflow-x-auto px-2 pb-1' : 'flex flex-wrap gap-2'}>
          {rivals.map((p) => (
            <RivalPanel key={p.id} p={p} view={view} compact={compact} />
          ))}
        </section>

        {/* centro: estado, Campo, mazo y descarte */}
        <section
          data-drop="play"
          className="flex shrink-0 flex-col items-center justify-center gap-2 rounded-3xl border-4 border-dashed border-white/25 bg-black/10 p-2 sm:gap-3 sm:p-3"
        >
          <StatusBanner view={view} iCanRespond={iCanRespond} current={current} />
          {pending && (
            <div
              data-zone="pending"
              data-drop="pending"
              className={`w-full max-w-2xl rounded-2xl p-3 shadow-lg ${iCanRespond ? 'bg-amber-100 ring-4 ring-amber-400' : 'bg-white/90'}`}
            >
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex shrink-0 -space-x-8">
                  {[...pending.cards, ...pending.niceTries].map((c, i) => (
                    <div key={c.id} style={{ transform: `rotate(${i % 2 ? 8 : -6}deg)` }}>
                      <CardView card={c} config={view.config} size="sm" />
                    </div>
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-bold">{describePending(view)}</div>
                    {showCountdown && <div className="rounded-full bg-stone-800 px-2 py-0.5 text-xs font-bold text-white">⏱ {remaining}s</div>}
                  </div>
                  {pending.niceTries.length > 0 && (
                    <div className="mt-1 text-xs">
                      Cancelaciones en la pila:{' '}
                      {pending.niceTryBy.map((id, i) => (
                        <span key={i} className="mr-1 rounded bg-stone-200 px-1">
                          ✋ {view.players.find((p) => p.id === id)?.name}
                        </span>
                      ))}
                      → {pending.niceTries.length % 2 === 1 ? 'ahora mismo queda CANCELADA' : 'ahora mismo SIGUE adelante'}
                    </div>
                  )}
                  {iCanRespond && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Btn variant="danger" disabled={!myCancel || busy} onClick={() => myCancel && send({ type: 'niceTry', cardId: myCancel.id })} title={myCancel ? '' : 'No tienes cartas de ¡Ni hablar!'}>
                        ✋ ¡Ni hablar!
                      </Btn>
                      <Btn variant="secondary" disabled={busy} onClick={() => send({ type: 'passResponse' })}>
                        Pasar
                      </Btn>
                      {myCancel && <span className="text-xs text-stone-600">…o arrastra tu ✋ hasta aquí</span>}
                    </div>
                  )}
                  {!iCanRespond && pending.eligible.length > 0 && (
                    <div className="mt-1 text-xs text-stone-600">
                      Esperando a: {pending.eligible.map((id) => view.players.find((p) => p.id === id)?.name).join(', ')}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {view.choice && !view.choice.mustAnswer && (
            <div className="rounded-xl bg-white/90 px-3 py-2 text-sm shadow">
              Esperando a que elijan: {view.choice.playerIds.filter((id) => !view.choice!.answered.includes(id)).map((id) => view.players.find((p) => p.id === id)?.name).join(', ')}
              {showCountdown && <span className="ml-2 text-xs text-stone-500">⏱ {remaining}s</span>}
            </div>
          )}

          {(() => {
            const deck = (
              <div className={`flex items-center gap-1 ${compact ? 'flex-row' : 'flex-col'}`} data-zone="deck">
                <div className="relative">
                  {view.deckCount > 1 && <CardBack size={compact ? 'xs' : 'md'} className="absolute left-1 top-1 opacity-70" />}
                  <CardBack size={compact ? 'xs' : 'md'} className="relative" />
                </div>
                <span className="text-xs font-bold text-white">Mazo: {view.deckCount}</span>
              </div>
            );
            const discard = (
              <div className={`flex items-center gap-1 ${compact ? 'flex-row' : 'flex-col'}`} data-zone="discard">
                <button onClick={() => setDialog({ kind: 'discard' })} title="Ver el descarte">
                  {view.discard.length ? (
                    <CardView card={view.discard[view.discard.length - 1]} config={view.config} size={compact ? 'xs' : 'md'} />
                  ) : (
                    <div className={`flex items-center justify-center rounded-xl border-2 border-dashed border-white/50 text-xs text-white/70 ${compact ? 'h-12 w-9' : 'h-36 w-24'}`}>
                      {compact ? '' : 'vacío'}
                    </div>
                  )}
                </button>
                <span className="text-xs font-bold text-white">Descarte: {view.discard.length}</span>
              </div>
            );
            const field = (
              <div className="flex flex-col items-center gap-1">
                <div data-zone="field" className={`flex gap-2 rounded-2xl p-2 ${fieldMode ? 'bg-sky-300/40 ring-4 ring-sky-300' : 'bg-white/10'}`}>
                  {view.field.length === 0 && (
                    <div className={`flex items-center justify-center text-xs text-white/70 ${compact ? 'h-24 w-16' : 'h-36 w-24'}`}>vacío</div>
                  )}
                  {view.field.map((c) => (
                    <CardView
                      key={c.id}
                      card={c}
                      config={view.config}
                      size={cardSize}
                      drop={`field|${c.id}`}
                      highlight={!!fieldMode}
                      onClick={fieldMode ? () => onFieldClick(c) : undefined}
                    />
                  ))}
                </div>
                <span className="text-center text-xs font-bold text-white">
                  Campo{' '}
                  {fieldMode === 'trade'
                    ? '— pulsa la carta que quieres a cambio'
                    : fieldMode === 'buy'
                      ? '— pulsa la carta que quieres comprar'
                      : myTurn
                        ? compact
                          ? '— arrastra una carta encima'
                          : '— arrastra una carta encima para cambiarla'
                        : ''}
                </span>
              </div>
            );
            // En el celular: el Campo arriba y, debajo, mazo y descarte en pequeño.
            return compact ? (
              <div className="flex flex-col items-center gap-2">
                {field}
                <div className="flex items-center gap-6">
                  {deck}
                  {discard}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-end justify-center gap-6">
                {deck}
                {field}
                {discard}
              </div>
            );
          })()}
        </section>

        {/* yo: rebaños, acciones y mano */}
        {me && (
          <section data-player={me.id} className={`rounded-3xl p-2 shadow-lg sm:p-3 ${myTurn ? 'bg-amber-100/95 ring-4 ring-lime-300' : 'bg-amber-50/90'}`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-black">{me.name} (tú)</span>
                {myTurn && <span className="rounded-full bg-lime-500 px-2 text-xs font-bold text-white">Tu turno</span>}
                {me.fieldTradeUsed && <span className="text-xs text-stone-500">Intercambio usado</span>}
              </div>
              <span className="text-xs text-stone-600">
                Rebaños: {me.flocks.length}/{view.flocksToWin}
                {me.flocks.some((f) => f.exposedBy) && <b className="text-red-600"> · tienes un rebaño delatado: no puedes ganar</b>}
              </span>
            </div>
            <div data-zone="myflocks" className="mb-2 min-h-12 rounded-xl bg-green-800/80 p-2 sm:mb-3">
              <FlockList flocks={me.flocks} config={view.config} size={compact ? 'xs' : 'sm'} ownerId={me.id} empty="Aún no tienes rebaños: junta 3 ovejas iguales" />
            </div>

            {myTurn && (
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {actions.map((a) => (
                  <Btn key={a.label} variant={a.variant} title={a.title} disabled={busy} onClick={a.onClick}>
                    {a.label}
                  </Btn>
                ))}
                {selected.length > 0 && (
                  <Btn variant="ghost" onClick={() => (setSelected([]), setFieldMode(null))}>
                    Limpiar selección
                  </Btn>
                )}
                <div className="flex-1" />
                <Btn variant="danger" disabled={busy} onClick={() => send({ type: 'endTurn' })} title="Robas 1 carta y pasa el turno">
                  Terminar turno (robar 1)
                </Btn>
              </div>
            )}
            {myTurn && selected.length === 0 && (
              <p className="mb-1 text-xs text-stone-600">
                {compact
                  ? 'Arrastra una carta al Campo, a un rival o al centro. Toca para seleccionar.'
                  : 'Arrastra cartas: sobre el Campo para cambiarlas · Acciones sobre un rival, un rebaño o el centro. También puedes seleccionar: 2 iguales para comprar · 2 cualesquiera para quitar un Delatar · 5 ovejas distintas para un comodín.'}
              </p>
            )}

            {/* La mano se reparte en filas que caben en la pantalla (sin desplazamiento lateral). */}
            <div data-zone="hand" className="flex flex-wrap justify-center gap-1.5 pb-1 pt-3 sm:justify-start sm:gap-2 sm:pb-2 sm:pt-4">
              {view.hand.length === 0 && <span className="text-sm italic text-stone-500">Sin cartas en la mano.</span>}
              {view.hand.map((c) => {
                const h = cardHint(view, c);
                const clickable = myTurn || (view.phase === 'response' && h.playable);
                return (
                  <CardView
                    key={c.id}
                    card={c}
                    config={view.config}
                    size={cardSize}
                    selected={selected.includes(c.id)}
                    highlight={h.playable}
                    disabled={!h.usable}
                    ghosted={dragCard?.id === c.id}
                    title={`${h.reason}${clickable ? ' · Arrástrala o púlsala' : ''}`}
                    onClick={clickable ? () => onHandClick(c) : undefined}
                    onPointerDown={clickable ? onPointerDownCard(c) : undefined}
                  />
                );
              })}
            </div>
          </section>
        )}
      </main>

      <SidePanel log={view.log} socialProps={social} />

      {/* carta que se arrastra y su etiqueta */}
      {dragCard && (
        <div
          ref={floatRef}
          className="pointer-events-none fixed left-0 top-0 z-[75] drop-shadow-2xl"
          style={{ transform: `translate(${dragging!.origin.x}px, ${dragging!.origin.y}px)` }}
        >
          <CardView card={dragCard} config={view.config} size={cardSize} flip={false} />
        </div>
      )}
      <div ref={labelRef} style={{ display: 'none' }} />

      {error && (
        <div role="alert" className="animate-pop fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-red-700 px-4 py-2 font-bold text-white shadow-xl">
          {error}
        </div>
      )}
      {dialog?.kind === 'target' && (
        <TargetDialog view={view} type={dialog.type} presetPlayer={dialog.presetPlayer} onPick={onTarget} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'discard' && <DiscardViewer view={view} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'payExpose' && me && (
        <PickExposedFlock
          view={view}
          flocks={me.flocks.filter((f) => f.exposedBy)}
          onClose={() => setDialog(null)}
          onPick={(type) => send({ type: 'payExpose', payCardIds: dialog.cardIds, flockType: type })}
        />
      )}
      {view.choice?.mustAnswer && <ChoiceDialog key={`${view.choice.kind}-${view.choice.deadline}`} view={view} onAnswer={(answer) => send({ type: 'answerChoice', answer })} />}
      <AttackOverlay view={view} />
      <EffectsLayer />
      {view.phase === 'finished' && <WinnerOverlay view={view} onExit={onExit} />}
    </div>
  );
}

// ───────── pistas de movimiento y efectos a partir del cambio de vista ─────────

function zoneRect(selector: string): Rect | null {
  const el = document.querySelector(selector);
  return el ? rectOf(el) : null;
}

function computeHints(prev: GameView, cur: GameView): MotionHints {
  const prevCount = new Map(prev.players.map((p) => [p.id, p.handCount]));
  const rivals = cur.players.filter((p) => p.id !== cur.you);
  const lost = rivals.filter((p) => (prevCount.get(p.id) ?? p.handCount) > p.handCount);
  const gained = rivals.filter((p) => p.handCount > (prevCount.get(p.id) ?? p.handCount));
  const deck = zoneRect('[data-zone="deck"]');
  const panel = (id: string) => zoneRect(`[data-player="${id}"]`);
  const fromRival = lost[0] ? panel(lost[0].id) : cur.pending && cur.pending.by !== cur.you ? panel(cur.pending.by) : null;
  const drew = cur.deckCount < prev.deckCount || (cur.deckCount > prev.deckCount && cur.discard.length < prev.discard.length);
  const discardGrew = cur.discard.length > prev.discard.length;
  const attacked = !!cur.lastAttack && cur.lastAttack.seq !== prev.lastAttack?.seq && cur.lastAttack.destroyed > 0;

  // Dorsos de carta que vuelan del mazo a los rivales que roban.
  if (drew && deck) {
    let k = 0;
    for (const p of gained) {
      const to = panel(p.id);
      const n = Math.min(3, p.handCount - (prevCount.get(p.id) ?? 0));
      for (let i = 0; to && i < n; i++) flyBack(deck, to, (k++) * 110);
    }
  }

  return {
    originFor: (zone) => {
      if (zone === 'field') return deck;
      if (zone === 'hand') return fromRival ?? (drew ? deck : null);
      if (zone === 'pending' || zone === 'discard') return fromRival;
      return null;
    },
    targetFor: () => {
      if (attacked) return { rect: null, style: 'chomp' };
      if (gained[0]) return { rect: panel(gained[0].id), style: 'normal' };
      if (discardGrew) return { rect: zoneRect('[data-zone="discard"]'), style: 'normal' };
      return { rect: null, style: 'normal' };
    },
  };
}

function newLogLines(prev: GameView, cur: GameView): string[] {
  if (cur.log.length === 0) return [];
  const lastPrev = prev.log[prev.log.length - 1];
  if (lastPrev === undefined) return cur.log;
  for (let i = cur.log.length - 1; i >= 0; i--) if (cur.log[i] === lastPrev && i >= prev.log.length - 1 - 5) return cur.log.slice(i + 1);
  return cur.log.slice(Math.max(0, cur.log.length - 5));
}

/** Lanza efectos especiales según lo que cambió. Devuelve si hay que sacudir la mesa. */
function diffEffects(prev: GameView, cur: GameView): { shake: boolean } {
  const out = { shake: false };
  const flockRect = (pid: string, type: string) => zoneRect(`[data-flock="flock|${pid}|${type}"]`);
  const pendingRect = zoneRect('[data-zone="pending"]');
  const handRect = zoneRect('[data-zone="hand"]');
  const tableCenter = zoneRect('[data-drop="play"]');

  // Depredador: corre por la pantalla y sacude la mesa.
  if (cur.lastAttack && cur.lastAttack.seq !== prev.lastAttack?.seq && tableCenter) {
    const c = center(tableCenter);
    emitFx({ kind: 'predator', x: c.x, y: c.y, icon: ATTACK_ICON[cur.lastAttack.attackId] });
    out.shake = true;
  }

  // Rebaños nuevos, robados o delatados.
  const prevFlocks = new Map(prev.players.map((p) => [p.id, p.flocks]));
  const lostTypes = new Set<string>();
  for (const p of prev.players) {
    const now = cur.players.find((x) => x.id === p.id);
    for (const f of p.flocks) if (!now?.flocks.some((g) => g.type === f.type)) lostTypes.add(f.type);
  }
  for (const p of cur.players) {
    const before = prevFlocks.get(p.id) ?? [];
    for (const f of p.flocks) {
      const old = before.find((g) => g.type === f.type);
      const r = flockRect(p.id, f.type);
      if (!r) continue;
      const c = center(r);
      if (!old) {
        if (lostTypes.has(f.type)) emitFx({ kind: 'float', x: c.x, y: c.y - 20, icon: '🪝', text: p.id === cur.you ? '¡Es tuyo!' : '¡Arrastrado!', tone: p.id === cur.you ? 'good' : 'bad' });
        else {
          emitFx({ kind: 'burst', x: c.x, y: c.y, text: p.id === cur.you ? '¡Tu rebaño!' : '¡Rebaño!' });
          playSound('flock');
        }
      } else if (!old.exposedBy && f.exposedBy) {
        emitFx({ kind: 'spotlight', x: c.x, y: c.y });
        playSound('whoosh');
      } else if (old.exposedBy && !f.exposedBy) {
        emitFx({ kind: 'float', x: c.x, y: c.y - 20, icon: '🧹', text: '¡Limpio!', tone: 'good' });
      }
    }
  }

  // Cancelaciones: sello que golpea la Acción.
  let stamped = false;
  if (cur.pending && pendingRect) {
    const before = prev.pending && prev.pending.by === cur.pending.by && prev.pending.cards[0]?.id === cur.pending.cards[0]?.id ? prev.pending.niceTries.length : 0;
    if (!prev.pending || prev.pending.cards[0]?.id !== cur.pending.cards[0]?.id) playSound('whoosh');
    if (cur.pending.niceTries.length > before) {
      const c = center(pendingRect);
      emitFx({ kind: 'stamp', x: c.x, y: c.y, text: cur.pending.niceTries.length % 2 ? '¡Ni hablar!' : '¡Pues sí!' });
      stamped = true;
      playSound('stamp');
      document.querySelector('[data-zone="pending"]')?.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(0.96) rotate(-0.6deg)' }, { transform: 'scale(1.02)' }, { transform: 'scale(1)' }],
        { duration: 350, delay: 380 },
      );
    }
  }

  // Avisos privados y resultados, como textos flotantes.
  const lines = newLogLines(prev, cur);
  const c = tableCenter ? center(tableCenter) : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  // Si la Acción se resolvió en el mismo instante (p. ej., partida local), el sello sale en el centro.
  if (!stamped && lines.some((l) => l.includes('responde con'))) {
    emitFx({ kind: 'stamp', x: c.x, y: c.y, text: '¡Ni hablar!' });
    playSound('stamp');
  }
  for (const line of lines) {
    if (line.includes('queda cancelada')) emitFx({ kind: 'float', x: c.x, y: c.y, icon: '❌', text: 'Cancelada', tone: 'bad' });
    else if (handRect && line.startsWith('Te birlaron')) emitFx({ kind: 'float', x: center(handRect).x, y: handRect.y, icon: '🫳', text: line.replace(/\.$/, ''), tone: 'bad' });
    else if (handRect && (line.startsWith('Te llevaste') || line.startsWith('Recibiste'))) emitFx({ kind: 'float', x: center(handRect).x, y: handRect.y, icon: '🎉', text: line.replace(/\.$/, ''), tone: 'good' });
    else if (line.includes('no tiene') && line.includes('la petición se pierde')) emitFx({ kind: 'float', x: c.x, y: c.y, icon: '🤷', text: 'No la tenía', tone: 'info' });
  }

  // Empieza tu turno.
  const myTurnNow = cur.phase === 'turn' && cur.currentId === cur.you;
  const myTurnBefore = prev.currentId === cur.you && prev.turn === cur.turn;
  if (myTurnNow && !myTurnBefore && cur.turn !== prev.turn) emitFx({ kind: 'banner', x: 0, y: window.innerHeight * 0.28, icon: '🐑', text: '¡Tu turno!' });

  return out;
}

function StatusBanner({ view, iCanRespond, current }: { view: GameView; iCanRespond: boolean; current?: PlayerView }) {
  let text = '';
  if (view.phase === 'finished') text = 'Partida terminada';
  else if (view.choice?.mustAnswer) text = choiceTitle(view);
  else if (iCanRespond) text = '¿Cancelas la Acción?';
  else if (view.currentId === view.you) text = 'Es tu turno';
  else text = `Turno de ${current?.name ?? '?'}`;
  return (
    <div key={text} className="animate-pop rounded-full bg-black/40 px-4 py-1 text-sm font-bold text-white">
      {text}
    </div>
  );
}

function RivalPanel({ p, view, compact }: { p: PlayerView; view: GameView; compact?: boolean }) {
  const isCurrent = view.currentId === p.id && view.phase !== 'finished';
  const exposed = p.flocks.some((f) => f.exposedBy);
  return (
    <div
      data-player={p.id}
      data-drop={`player|${p.id}`}
      data-zone={`rival-${p.id}`}
      className={`${compact ? 'w-[46vw] min-w-[150px] max-w-[200px] shrink-0 snap-start' : 'min-w-[180px] flex-1'} rounded-2xl p-2 text-white shadow transition-colors ${isCurrent ? 'bg-lime-700/90 ring-4 ring-lime-300' : 'bg-black/30'}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="truncate font-bold">
          {isCurrent && <span className="mr-1 inline-block animate-bounce">▶</span>}
          {p.name} {p.isBot && <span className="text-xs">🤖</span>} {p.isHost && <span className="text-xs" title="Anfitrión">👑</span>}
        </div>
        <div className="text-xs">
          {p.flocks.length}/{view.flocksToWin} {exposed && <span title="Tiene un rebaño delatado">🔦</span>}
        </div>
      </div>
      <div className="mb-1 flex items-center gap-1">
        <div className="flex -space-x-6">
          {Array.from({ length: Math.min(p.handCount, 8) }, (_, i) => (
            <CardBack key={i} size="xs" className={i === Math.min(p.handCount, 8) - 1 ? 'animate-pop' : ''} />
          ))}
        </div>
        <span className="ml-1 text-xs">
          {p.handCount} carta{p.handCount === 1 ? '' : 's'}
        </span>
      </div>
      <FlockList flocks={p.flocks} config={view.config} size="xs" ownerId={p.id} />
    </div>
  );
}
