import { useEffect, useState } from 'react';

/**
 * Samples the display clock. The server decides every outcome.
 */
export function useNow(readNow: () => number, intervalMs = 1000): number {
  const [now, setNow] = useState(readNow);
  useEffect(() => {
    setNow(readNow());
    const id = setInterval(() => setNow(readNow()), intervalMs);
    return () => clearInterval(id);
  }, [readNow, intervalMs]);
  return now;
}
