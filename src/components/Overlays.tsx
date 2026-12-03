'use client';
import { useEffect, useRef, useState } from 'react';
import { ACTION_INFO, ATTACK_EFFECT_TEXT, ATTACK_ICON, DOUBLE_RAID_NAME, attackConfig, cardLabel, sheepName } from '@/engine/config';
import type { ActionTarget } from '@/engine/types';
import type { GameView } from '@/engine/view';
import { Confetti } from './Effects';
import { Btn } from './Modal';
import { playSound } from './sound';

const OVERLAY_MS = 3000;

/** Aviso grande cuando sale un depredador. Se cierra solo a los 3 s (barra de tiempo) o al pulsarlo. */
export function AttackOverlay({ view }: { view: GameView }) {
  const seen = useRef<number>(view.lastAttack?.seq ?? 0);
  const [show, setShow] = useState<GameView['lastAttack']>(null);
  // Detecta ataques nuevos por su número de secuencia (la vista llega como objeto nuevo en cada sondeo).
  useEffect(() => {
    const a = view.lastAttack;
    if (a && a.seq > seen.current) {
      seen.current = a.seq;
      setShow(a);
      playSound('attack');
    }
  }, [view.lastAttack]);
  // El temporizador depende solo del aviso mostrado, así no lo reinician las actualizaciones de la vista.
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(null), OVERLAY_MS);
    return () => clearTimeout(t);
  }, [show]);
  if (!show) return null;
  const atk = attackConfig(view.config, show.attackId);
  const by = view.players.find((p) => p.id === show.by)?.name ?? '?';
  return (
    <div className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-red-900/40" onClick={() => setShow(null)} title="Pulsa para cerrar">
      <div className="animate-pop animate-shake overflow-hidden rounded-3xl border-8 border-red-600 bg-white text-center shadow-2xl">
        <div className="px-10 py-6">
          <div className="text-7xl">{ATTACK_ICON[atk.id] ?? '🐺'}</div>
          <div className="text-4xl font-black text-red-700">¡{atk.predator}!</div>
          <div className="mt-1 text-sm text-stone-600">Lo reveló {by}</div>
          <div className="mt-3 text-lg font-bold">
            {show.destroyed > 0
              ? `Devora ${show.destroyed} rebaño${show.destroyed > 1 ? 's' : ''} delatado${show.destroyed > 1 ? 's' : ''}`
              : ATTACK_EFFECT_TEXT[atk.effect]}
          </div>
        </div>
        <div className="h-2 w-full bg-red-100">
          <div key={show.seq} className="timebar h-full bg-red-600" style={{ animationDuration: `${OVERLAY_MS}ms` }} />
        </div>
      </div>
    </div>
  );
}

export function WinnerOverlay({ view, onExit }: { view: GameView; onExit?: () => void }) {
  const winner = view.players.find((p) => p.id === view.winner);
  useEffect(() => {
    if (winner) playSound('win');
  }, [winner]);
  if (!winner) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <Confetti />
      <div className="animate-pop rounded-3xl bg-amber-50 p-8 text-center shadow-2xl">
        <div className="animate-wobble inline-block text-6xl">🏆🐑</div>
        <h2 className="mt-2 text-3xl font-black">{winner.id === view.you ? '¡Has ganado!' : `¡Gana ${winner.name}!`}</h2>
        <p className="mt-1 text-stone-600">Con {winner.flocks.length} rebaño(s) en la mesa.</p>
        {onExit && (
          <Btn className="mt-5" onClick={onExit}>
            Volver al inicio
          </Btn>
        )}
      </div>
    </div>
  );
}

export function describePending(view: GameView): string {
  const p = view.pending!;
  const name = (id: string) => view.players.find((x) => x.id === id)?.name ?? '?';
  const action = p.actionType === 'doubleYank' ? `🪝🪝 ${DOUBLE_RAID_NAME}` : `${ACTION_INFO[p.actionType].icon} ${ACTION_INFO[p.actionType].name}`;
  return `${name(p.by)} juega ${action}${targetText(view, p.targets)}`;
}

function targetText(view: GameView, t: ActionTarget): string {
  const name = (id: string) => view.players.find((x) => x.id === id)?.name ?? '?';
  switch (t.kind) {
    case 'player':
      return ` contra ${name(t.playerId)}`;
    case 'flock':
      return ` contra el rebaño de ${sheepName(view.config, t.flockType)} de ${name(t.playerId)}`;
    case 'snatch':
      return t.mode === 'expose'
        ? ` para quitar el Delatar de ${sheepName(view.config, t.flockType)} de ${name(t.playerId)}`
        : ` contra el rebaño de ${sheepName(view.config, t.flockType)} de ${name(t.playerId)}`;
    case 'request':
      return t.mode === 'name' && t.named
        ? ` a ${name(t.playerId)}, pidiendo «${cardLabel(view.config, t.named.kind, t.named.subtype)}»`
        : ` a ${name(t.playerId)}`;
    case 'discardCard': {
      const c = view.discard.find((x) => x.id === t.cardId);
      return c ? ` (recupera ${cardLabel(view.config, c.kind, c.subtype)})` : '';
    }
    case 'fieldCards':
      return ' (2 cartas del Campo)';
    default:
      return '';
  }
}
