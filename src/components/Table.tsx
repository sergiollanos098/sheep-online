'use client';
// Mesa de juego: rivales arriba, Campo/mazo/descarte al centro, tus rebaños y tu mano abajo, registro a la derecha.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ACTION_INFO } from '@/engine/config';
import { cardHint } from '@/engine/hints';
import type { ActionTarget, ActionType, Card, Intent } from '@/engine/types';
import type { GameView, PlayerView } from '@/engine/view';
import { CardBack, CardView } from './Card';
import { ChoiceDialog, DiscardViewer, PickExposedFlock, TargetDialog, choiceTitle } from './Dialogs';
import { FlockList } from './Flocks';
import { LogPanel } from './LogPanel';
import { Btn } from './Modal';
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
}

type Dialog =
  | { kind: 'target'; type: ActionType | 'doubleYank'; cardIds: string[] }
  | { kind: 'discard' }
  | { kind: 'payExpose'; cardIds: [string, string] }
  | null;

export function Table({ view, onIntent, clockOffset = 0, onDeadline, onExit, topBar }: TableProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [fieldMode, setFieldMode] = useState<null | 'trade' | 'buy'>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(true);
  const now = useNow(clockOffset);

  const me = view.players.find((p) => p.id === view.you);
  const myTurn = view.phase === 'turn' && view.currentId === view.you;
  const handIds = view.hand.map((c) => c.id).join(',');
  const selCards = useMemo(() => selected.map((id) => view.hand.find((c) => c.id === id)).filter(Boolean) as Card[], [selected, view.hand]);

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

  // Aviso sonoro al empezar tu turno.
  const lastTurn = useRef<string | null>(null);
  useEffect(() => {
    const key = `${view.turn}:${view.currentId}`;
    if (myTurn && lastTurn.current !== key) playSound('turn');
    lastTurn.current = key;
  }, [myTurn, view.turn, view.currentId]);

  // Plazos: al llegar a cero se pide la vista para forzar la resolución.
  const deadline = view.pending?.deadline ?? view.choice?.deadline ?? null;
  const fired = useRef<number | null>(null);
  useEffect(() => {
    if (deadline && now >= deadline && fired.current !== deadline && onDeadline) {
      fired.current = deadline;
      onDeadline();
    }
  }, [now, deadline, onDeadline]);

  async function send(intent: Intent) {
    if (busy) return;
    setBusy(true);
    const err = await onIntent(intent);
    setBusy(false);
    if (err) {
      setError(err);
      setTimeout(() => setError((e) => (e === err ? null : e)), 4000);
    } else {
      playSound('action');
      setSelected([]);
      setFieldMode(null);
      setDialog(null);
    }
  }

  function toggle(card: Card) {
    setFieldMode(null);
    setSelected((s) => (s.includes(card.id) ? s.filter((x) => x !== card.id) : [...s, card.id]));
  }

  function onHandClick(card: Card) {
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

  // ── botones contextuales según la selección ──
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
      actions.push({ label: '⇄ Intercambiar con el Campo', variant: 'secondary', onClick: () => setFieldMode('trade'), title: 'Luego pulsa una carta del Campo' });
    if (selCards.length === 2 && selCards[0].kind === selCards[1].kind && selCards[0].subtype === selCards[1].subtype)
      actions.push({ label: '🛒 Comprar del Campo', variant: 'secondary', onClick: () => setFieldMode('buy'), title: 'Paga estas 2 y luego pulsa una carta del Campo' });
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
    <div className="grid min-h-screen gap-3 p-3 lg:h-screen lg:grid-cols-[1fr_300px]">
      <main className="flex min-h-0 flex-col gap-3 lg:overflow-y-auto lg:pr-1">
        {/* barra superior */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-black drop-shadow">🐑 Rebaño Disfrazado</h1>
            {view.flocksToWin && <span className="rounded-full bg-black/30 px-2 py-0.5 text-xs">Para ganar: {view.flocksToWin} rebaños sin delatar</span>}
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
        <section className="flex flex-wrap gap-2">
          {rivals.map((p) => (
            <RivalPanel key={p.id} p={p} view={view} />
          ))}
        </section>

        {/* centro: estado, Campo, mazo y descarte */}
        <section className="flex shrink-0 flex-col items-center justify-center gap-3 rounded-3xl border-4 border-dashed border-white/25 bg-black/10 p-3">
          <StatusBanner view={view} iCanRespond={iCanRespond} current={current} />
          {pending && (
            <div className={`w-full max-w-2xl rounded-2xl p-3 shadow-lg ${iCanRespond ? 'bg-amber-100 ring-4 ring-amber-400' : 'bg-white/90'}`}>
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
                <div className="mt-2 flex flex-wrap gap-2">
                  <Btn variant="danger" disabled={!myCancel || busy} onClick={() => myCancel && send({ type: 'niceTry', cardId: myCancel.id })} title={myCancel ? '' : 'No tienes cartas de ¡Ni hablar!'}>
                    ✋ ¡Ni hablar!
                  </Btn>
                  <Btn variant="secondary" disabled={busy} onClick={() => send({ type: 'passResponse' })}>
                    Pasar
                  </Btn>
                </div>
              )}
              {!iCanRespond && pending.eligible.length > 0 && (
                <div className="mt-1 text-xs text-stone-600">
                  Esperando a: {pending.eligible.map((id) => view.players.find((p) => p.id === id)?.name).join(', ')}
                </div>
              )}
            </div>
          )}
          {view.choice && !view.choice.mustAnswer && (
            <div className="rounded-xl bg-white/90 px-3 py-2 text-sm shadow">
              Esperando a que elijan: {view.choice.playerIds.filter((id) => !view.choice!.answered.includes(id)).map((id) => view.players.find((p) => p.id === id)?.name).join(', ')}
              {showCountdown && <span className="ml-2 text-xs text-stone-500">⏱ {remaining}s</span>}
            </div>
          )}

          <div className="flex flex-wrap items-end justify-center gap-6">
            <div className="flex flex-col items-center gap-1">
              <CardBack size="md" />
              <span className="text-xs font-bold text-white">Mazo: {view.deckCount}</span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <div className={`flex gap-2 rounded-2xl p-2 ${fieldMode ? 'bg-sky-300/40 ring-4 ring-sky-300' : 'bg-white/10'}`}>
                {view.field.length === 0 && <div className="flex h-36 w-24 items-center justify-center text-xs text-white/70">vacío</div>}
                {view.field.map((c) => (
                  <CardView key={c.id} card={c} config={view.config} highlight={!!fieldMode} onClick={fieldMode ? () => onFieldClick(c) : undefined} />
                ))}
              </div>
              <span className="text-xs font-bold text-white">
                Campo {fieldMode === 'trade' ? '— pulsa la carta que quieres a cambio' : fieldMode === 'buy' ? '— pulsa la carta que quieres comprar' : ''}
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <button onClick={() => setDialog({ kind: 'discard' })} title="Ver el descarte">
                {view.discard.length ? (
                  <CardView card={view.discard[view.discard.length - 1]} config={view.config} />
                ) : (
                  <div className="flex h-36 w-24 items-center justify-center rounded-xl border-2 border-dashed border-white/50 text-xs text-white/70">vacío</div>
                )}
              </button>
              <span className="text-xs font-bold text-white">Descarte: {view.discard.length}</span>
            </div>
          </div>
        </section>

        {/* yo: rebaños, acciones y mano */}
        {me && (
          <section className={`rounded-3xl p-3 shadow-lg ${myTurn ? 'bg-amber-100/95 ring-4 ring-lime-300' : 'bg-amber-50/90'}`}>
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
            <div className="mb-3 min-h-12 rounded-xl bg-green-800/80 p-2">
              <FlockList flocks={me.flocks} config={view.config} empty="Aún no tienes rebaños: junta 3 ovejas iguales" />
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
                Selecciona cartas: 1 Acción para jugarla · 1 carta para intercambiar · 2 iguales para comprar · 2 cualesquiera para quitar un Delatar · 5 ovejas distintas para un comodín.
              </p>
            )}

            <div className="flex gap-2 overflow-x-auto pb-2 pt-4">
              {view.hand.length === 0 && <span className="text-sm italic text-stone-500">Sin cartas en la mano.</span>}
              {view.hand.map((c) => {
                const h = cardHint(view, c);
                const clickable = myTurn || (view.phase === 'response' && h.playable);
                return (
                  <CardView
                    key={c.id}
                    card={c}
                    config={view.config}
                    selected={selected.includes(c.id)}
                    highlight={h.playable}
                    disabled={!h.usable}
                    title={`${h.reason}`}
                    onClick={clickable ? () => onHandClick(c) : undefined}
                  />
                );
              })}
            </div>
          </section>
        )}
      </main>

      <LogPanel log={view.log} />

      {error && (
        <div role="alert" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-red-700 px-4 py-2 font-bold text-white shadow-xl">
          {error}
        </div>
      )}
      {dialog?.kind === 'target' && <TargetDialog view={view} type={dialog.type} onPick={onTarget} onClose={() => setDialog(null)} />}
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
      {view.phase === 'finished' && <WinnerOverlay view={view} onExit={onExit} />}
    </div>
  );
}

function StatusBanner({ view, iCanRespond, current }: { view: GameView; iCanRespond: boolean; current?: PlayerView }) {
  let text = '';
  if (view.phase === 'finished') text = 'Partida terminada';
  else if (view.choice?.mustAnswer) text = choiceTitle(view);
  else if (iCanRespond) text = '¿Cancelas la Acción?';
  else if (view.currentId === view.you) text = 'Es tu turno';
  else text = `Turno de ${current?.name ?? '?'}`;
  return <div className="rounded-full bg-black/40 px-4 py-1 text-sm font-bold text-white">{text}</div>;
}

function RivalPanel({ p, view }: { p: PlayerView; view: GameView }) {
  const isCurrent = view.currentId === p.id && view.phase !== 'finished';
  const exposed = p.flocks.some((f) => f.exposedBy);
  return (
    <div className={`min-w-[180px] flex-1 rounded-2xl p-2 text-white shadow ${isCurrent ? 'bg-lime-700/90 ring-4 ring-lime-300' : 'bg-black/30'}`}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="truncate font-bold">
          {p.name} {p.isBot && <span className="text-xs">🤖</span>} {p.isHost && <span className="text-xs" title="Anfitrión">👑</span>}
        </div>
        <div className="text-xs">
          {p.flocks.length}/{view.flocksToWin} {exposed && <span title="Tiene un rebaño delatado">🔦</span>}
        </div>
      </div>
      <div className="mb-1 flex items-center gap-1">
        <div className="flex -space-x-6">
          {Array.from({ length: Math.min(p.handCount, 8) }, (_, i) => (
            <CardBack key={i} size="xs" />
          ))}
        </div>
        <span className="ml-1 text-xs">{p.handCount} carta{p.handCount === 1 ? '' : 's'}</span>
      </div>
      <FlockList flocks={p.flocks} config={view.config} size="xs" />
    </div>
  );
}
