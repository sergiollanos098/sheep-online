'use client';
// Mantiene la vista de la sala al día. Nunca acepta una versión más antigua que la que ya tiene.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, type Seat, type ViewResponse } from './client';

const POLL_MS = 1000;

export function useRoom(seat: Seat | null) {
  const [data, setData] = useState<ViewResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const latest = useRef(-1);

  const accept = useCallback((r: ViewResponse) => {
    if (r.version < latest.current) return;
    latest.current = r.version;
    setClockOffset(r.serverNow - Date.now());
    setData(r);
    setError(null);
  }, []);

  const refresh = useCallback(async () => {
    if (!seat) return;
    try {
      accept(await api.view(seat));
    } catch (e) {
      setError(e as ApiError);
    }
  }, [seat, accept]);

  useEffect(() => {
    if (!seat) return;
    refresh();
    const id = setInterval(refresh, POLL_MS);
    return () => clearInterval(id);
  }, [seat, refresh]);

  return { data, error, clockOffset, refresh, accept, mode: 'polling' as 'polling' | 'realtime' };
}
