'use client';
// Mantiene la vista de la sala al día.
// - Con Supabase: se suscribe al canal Broadcast `room:{code}`, que solo transmite { version }.
//   Al recibir una versión nueva pide /view (su vista filtrada). Si el canal se corta, consulta /view cada 5 s.
// - Sin Supabase (desarrollo local con almacén en memoria): consulta /view cada segundo.
// Nunca acepta una versión más antigua que la que ya tiene.
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from './supabase/browser';
import { ApiError, api, type Seat, type ViewResponse } from './client';

const FALLBACK_POLL_MS = 5000;
const DEV_POLL_MS = 1000;

export type SyncMode = 'realtime' | 'polling';

export function useRoom(seat: Seat | null) {
  const [data, setData] = useState<ViewResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [mode, setMode] = useState<SyncMode>('polling');
  const latest = useRef(-1);
  const inflight = useRef(false);
  const again = useRef(false);

  const accept = useCallback((r: ViewResponse) => {
    if (r.version < latest.current) return;
    latest.current = r.version;
    setClockOffset(r.serverNow - Date.now());
    setData(r);
    setError(null);
  }, []);

  /** Pide la vista; si ya hay una petición en curso, encadena otra al terminar (sin solaparlas). */
  const refresh = useCallback(async () => {
    if (!seat) return;
    if (inflight.current) {
      again.current = true;
      return;
    }
    inflight.current = true;
    try {
      do {
        again.current = false;
        try {
          accept(await api.view(seat));
        } catch (e) {
          setError(e as ApiError);
        }
      } while (again.current);
    } finally {
      inflight.current = false;
    }
  }, [seat, accept]);

  // Carga inicial y reintento al volver a la pestaña o recuperar la red.
  useEffect(() => {
    if (!seat) return;
    refresh();
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
    };
  }, [seat, refresh]);

  // Canal Broadcast de la sala.
  useEffect(() => {
    if (!seat) return;
    const sb = supabaseBrowser();
    if (!sb) {
      setMode('polling');
      return;
    }
    const channel = sb
      .channel(`room:${seat.code}`)
      .on('broadcast', { event: 'version' }, (msg) => {
        const v = Number((msg.payload as { version?: number })?.version);
        if (!Number.isFinite(v) || v > latest.current) refresh();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setMode('realtime');
          refresh(); // por si hubo cambios mientras se conectaba
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setMode('polling');
        }
      });
    return () => {
      sb.removeChannel(channel);
    };
  }, [seat, refresh]);

  // Respaldo: consulta periódica mientras no haya tiempo real.
  useEffect(() => {
    if (!seat || mode === 'realtime') return;
    const ms = supabaseBrowser() ? FALLBACK_POLL_MS : DEV_POLL_MS;
    const id = setInterval(refresh, ms);
    return () => clearInterval(id);
  }, [seat, mode, refresh]);

  return { data, error, clockOffset, refresh, accept, mode };
}
