'use client';
import { useEffect, useState } from 'react';

/** Hora actual (ajustada al reloj del servidor con `offset`) que se refresca cada `ms`. */
export function useNow(offset = 0, ms = 250): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset), ms);
    return () => clearInterval(id);
  }, [offset, ms]);
  return now;
}
