import { useEffect, useState } from 'react';

/**
 * Current time corrected to the server's clock, re-rendering every `intervalMs`.
 * `serverOffset` = serverNow − Date.now() at the moment the server answered.
 * Display only: the server decides every outcome.
 */
export function useNow(serverOffset: number, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now() + serverOffset);
  useEffect(() => {
    setNow(Date.now() + serverOffset);
    const id = setInterval(() => setNow(Date.now() + serverOffset), intervalMs);
    return () => clearInterval(id);
  }, [serverOffset, intervalMs]);
  return now;
}
