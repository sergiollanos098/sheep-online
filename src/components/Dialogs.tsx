'use client';
// Diálogos de elección: objetivos de Acciones, elecciones pendientes y visor del descarte.
import { useState } from 'react';
import { ACTION_INFO, ACTION_TYPES, DOUBLE_RAID_NAME, GOLDEN_NAME, cardLabel } from '@/engine/config';
import type { ActionTarget, ActionType, Card, CardKind, Flock } from '@/engine/types';
import type { GameView, PlayerView } from '@/engine/view';
import { CardView } from './Card';
import { FlockView, SheepChip } from './Flocks';
import { Btn, Modal } from './Modal';

type TargetKind = ActionType | 'doubleYank';

export function TargetDialog({
  view,
  type,
  onPick,
  onClose,
  presetPlayer,
}: {
  view: GameView;
  type: TargetKind;
  onPick: (target: ActionTarget) => void;
  onClose: () => void;
  /** Rival ya elegido (al soltar la carta sobre él). */
  presetPlayer?: string;
}) {
  const me = view.players.find((p) => p.id === view.you)!;
  const rivals = view.players.filter((p) => p.id !== view.you);
  const title = type === 'doubleYank' ? DOUBLE_RAID_NAME : `${ACTION_INFO[type].icon} ${ACTION_INFO[type].name}`;
  const cfg = view.config;

  const flockPicker = (owners: PlayerView[], filter: (owner: PlayerView, f: Flock) => boolean, make: (owner: PlayerView, f: Flock) => ActionTarget) => {
    const rows = owners.map((o) => ({ o, flocks: o.flocks.filter((f) => filter(o, f)) })).filter((r) => r.flocks.length);
    if (!rows.length) return <p className="text-sm text-stone-600">No hay rebaños válidos.</p>;
    return (
      <div className="space-y-3">
        {rows.map(({ o, flocks }) => (
          <div key={o.id}>
            <div className="mb-1 text-sm font-bold">{o.id === view.you ? 'Tus rebaños' : o.name}</div>
            <div className="flex flex-wrap gap-3">
              {flocks.map((f) => (
                <FlockView key={f.type} flock={f} config={cfg} highlight flip={false} onClick={() => onPick(make(o, f))} />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };

  let content: React.ReactNode;
  switch (type) {
    case 'take2':
      content = <FieldPicker view={view} onPick={onPick} />;
      break;
    case 'dig': {
      const cards = view.discard.filter((c) => c.kind !== 'attack');
      content = (
        <div className="flex flex-wrap gap-2">
          {cards.map((c) => (
            <CardView key={c.id} card={c} config={cfg} size="sm" highlight flip={false} onClick={() => onPick({ kind: 'discardCard', cardId: c.id })} />
          ))}
        </div>
      );
      break;
    }
    case 'steal':
      content = (
        <div className="flex flex-wrap gap-2">
          {rivals.map((p) => (
            <Btn key={p.id} disabled={!p.handCount} onClick={() => onPick({ kind: 'player', playerId: p.id })}>
              {p.name} ({p.handCount} cartas)
            </Btn>
          ))}
        </div>
      );
      break;
    case 'request':
      content = <RequestPicker view={view} rivals={rivals} onPick={onPick} preset={presetPlayer} />;
      break;
    case 'expose':
      content = flockPicker(rivals, (_, f) => !f.exposedBy, (o, f) => ({ kind: 'flock', playerId: o.id, flockType: f.type }));
      break;
    case 'raid':
      content = (
        <>
          <p className="mb-2 text-sm text-stone-600">Solo de rivales con más rebaños que tú ({me.flocks.length}) y de un tipo que no tengas.</p>
          {flockPicker(
            rivals.filter((o) => o.flocks.length > me.flocks.length),
            (_, f) => !me.flocks.some((m) => m.type === f.type),
            (o, f) => ({ kind: 'flock', playerId: o.id, flockType: f.type }),
          )}
        </>
      );
      break;
    case 'doubleYank':
      content = (
        <>
          <p className="mb-2 text-sm text-stone-600">De cualquier rival, sin importar cuántos rebaños tenga.</p>
          {flockPicker(rivals, (_, f) => !me.flocks.some((m) => m.type === f.type), (o, f) => ({ kind: 'flock', playerId: o.id, flockType: f.type }))}
        </>
      );
      break;
    case 'snatch':
      content = <SnatchPicker view={view} onPick={onPick} />;
      break;
    default:
      content = (
        <Btn onClick={() => onPick({ kind: 'none' })} className="w-full">
          Jugar
        </Btn>
      );
  }

  return (
    <Modal title={title} onClose={onClose} wide>
      {content}
    </Modal>
  );
}

function FieldPicker({ view, onPick }: { view: GameView; onPick: (t: ActionTarget) => void }) {
  const need = Math.min(view.config.take2Count, view.field.length);
  const [sel, setSel] = useState<string[]>([]);
  return (
    <div>
      <p className="mb-2 text-sm">Elige {need} carta(s) del Campo.</p>
      <div className="mb-3 flex gap-2">
        {view.field.map((c) => (
          <CardView
            key={c.id}
            card={c}
            config={view.config}
            flip={false}
            selected={sel.includes(c.id)}
            onClick={() => setSel((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : s.length < need ? [...s, c.id] : s))}
          />
        ))}
      </div>
      <Btn disabled={sel.length !== need} onClick={() => onPick({ kind: 'fieldCards', cardIds: sel })}>
        Tomar
      </Btn>
    </div>
  );
}

function RequestPicker({ view, rivals, onPick, preset }: { view: GameView; rivals: PlayerView[]; onPick: (t: ActionTarget) => void; preset?: string }) {
  const [who, setWho] = useState<string | null>(preset ?? null);
  const cfg = view.config;
  if (!who)
    return (
      <div>
        <p className="mb-2 text-sm">¿A quién le pides?</p>
        <div className="flex flex-wrap gap-2">
          {rivals.map((p) => (
            <Btn key={p.id} disabled={!p.handCount} onClick={() => setWho(p.id)}>
              {p.name} ({p.handCount})
            </Btn>
          ))}
        </div>
      </div>
    );
  const nameable: { kind: CardKind; subtype: string }[] = [
    ...cfg.sheepTypes.map((s) => ({ kind: 'sheep' as const, subtype: s.id })),
    ...ACTION_TYPES.map((a) => ({ kind: 'action' as const, subtype: a })),
    ...(cfg.useGolden ? [{ kind: 'golden' as const, subtype: 'golden' }] : []),
  ];
  return (
    <div className="space-y-3">
      <Btn variant="secondary" onClick={() => onPick({ kind: 'request', playerId: who, mode: 'choose' })}>
        🎲 Que elija él qué darme
      </Btn>
      <p className="text-sm">…o nombra una carta concreta (si no la tiene, se pierde):</p>
      <div className="flex flex-wrap gap-1.5">
        {nameable.map((n) => (
          <button
            key={`${n.kind}:${n.subtype}`}
            className="rounded-full border border-stone-300 bg-white px-1 py-0.5 text-xs hover:bg-amber-100"
            onClick={() => onPick({ kind: 'request', playerId: who, mode: 'name', named: n })}
          >
            {n.kind === 'sheep' ? (
              <SheepChip type={n.subtype} config={cfg} />
            ) : n.kind === 'golden' ? (
              `✨ ${GOLDEN_NAME}`
            ) : (
              `${ACTION_INFO[n.subtype as ActionType].icon} ${cardLabel(cfg, n.kind, n.subtype)}`
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

function SnatchPicker({ view, onPick }: { view: GameView; onPick: (t: ActionTarget) => void }) {
  const owners = view.players.filter((p) => p.flocks.length);
  if (!owners.length) return <p className="text-sm">No hay rebaños en la mesa.</p>;
  return (
    <div className="space-y-3">
      {owners.map((o) => (
        <div key={o.id}>
          <div className="mb-1 text-sm font-bold">{o.id === view.you ? 'Tus rebaños' : o.name}</div>
          <div className="flex flex-wrap gap-4">
            {o.flocks.map((f) => (
              <div key={f.type} className="flex flex-col items-start gap-1">
                <FlockView flock={f} config={view.config} flip={false} />
                <div className="flex gap-1">
                  <Btn variant="secondary" className="text-xs" onClick={() => onPick({ kind: 'snatch', playerId: o.id, flockType: f.type, mode: 'card' })}>
                    Arrancar carta
                  </Btn>
                  {f.exposedBy && (
                    <Btn className="text-xs" onClick={() => onPick({ kind: 'snatch', playerId: o.id, flockType: f.type, mode: 'expose' })}>
                      Quitar Delatar
                    </Btn>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function choiceTitle(view: GameView): string {
  const c = view.choice!;
  const name = (id?: string) => view.players.find((p) => p.id === id)?.name ?? '?';
  const n = view.players.length;
  const myIndex = view.players.findIndex((p) => p.id === view.you);
  switch (c.kind) {
    case 'restock':
      return '🔄 Renovar: ¿qué quieres renovar?';
    case 'requestGive':
      return `🎁 ${name(c.context.requester)} te pide una carta: elige cuál darle`;
    case 'attackPass': {
      const to = view.players[c.context.direction === 'left' ? (myIndex + 1) % n : (myIndex - 1 + n) % n];
      return `Pasa 1 carta a la ${c.context.direction === 'left' ? 'izquierda' : 'derecha'} (a ${to?.name})`;
    }
    case 'attackDiscard':
      return 'Descarta 1 carta';
    case 'attackMostDiscard':
      return `Tienes más cartas que nadie: descarta ${c.myCount}`;
  }
}

export function ChoiceDialog({ view, onAnswer }: { view: GameView; onAnswer: (a: { cardIds?: string[]; option?: 'hand' | 'field' }) => void }) {
  const c = view.choice!;
  const [sel, setSel] = useState<string[]>([]);
  if (c.kind === 'restock')
    return (
      <Modal title={choiceTitle(view)}>
        <div className="grid gap-2 sm:grid-cols-2">
          <Btn onClick={() => onAnswer({ option: 'hand' })}>
            Mi mano
            <span className="block text-xs font-normal">Descarto toda la mano, robo {view.config.restockDraw} y termina mi turno</span>
          </Btn>
          <Btn variant="secondary" onClick={() => onAnswer({ option: 'field' })}>
            El Campo
            <span className="block text-xs font-normal">Se descarta y se repone; sigo jugando</span>
          </Btn>
        </div>
      </Modal>
    );
  const need = c.myCount;
  return (
    <Modal title={choiceTitle(view)} wide>
      <p className="mb-2 text-sm">
        Elige {need} carta{need > 1 ? 's' : ''} de tu mano.
      </p>
      <div className="mb-4 flex flex-wrap gap-2 pt-3">
        {view.hand.map((card: Card) => (
          <CardView
            key={card.id}
            card={card}
            config={view.config}
            size="sm"
            flip={false}
            selected={sel.includes(card.id)}
            onClick={() => setSel((s) => (s.includes(card.id) ? s.filter((x) => x !== card.id) : s.length < need ? [...s, card.id] : [...s.slice(1), card.id]))}
          />
        ))}
      </div>
      <Btn disabled={sel.length !== need} onClick={() => onAnswer({ cardIds: sel })}>
        Confirmar
      </Btn>
    </Modal>
  );
}

export function DiscardViewer({ view, onClose }: { view: GameView; onClose: () => void }) {
  return (
    <Modal title={`Descarte (${view.discard.length})`} onClose={onClose} wide>
      {view.discard.length === 0 ? (
        <p className="text-sm">Vacío.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {[...view.discard].reverse().map((c) => (
            <CardView key={c.id} card={c} config={view.config} size="sm" flip={false} />
          ))}
        </div>
      )}
    </Modal>
  );
}

export function PickExposedFlock({ flocks, view, onPick, onClose }: { flocks: Flock[]; view: GameView; onPick: (type: string) => void; onClose: () => void }) {
  return (
    <Modal title="¿Qué Delatar quieres quitar?" onClose={onClose}>
      <div className="flex flex-wrap gap-3">
        {flocks.map((f) => (
          <FlockView key={f.type} flock={f} config={view.config} highlight flip={false} onClick={() => onPick(f.type)} />
        ))}
      </div>
    </Modal>
  );
}
