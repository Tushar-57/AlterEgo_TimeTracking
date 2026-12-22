import { useCallback, useEffect, useState } from 'react';

const WAIT_SECONDS = 30;

/** Counts down to when asking for another code makes sense, so nobody asks for five at once. */
export const useResend = (startWaiting: boolean) => {
  const [left, setLeft] = useState(startWaiting ? WAIT_SECONDS : 0);

  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLeft((now) => now - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

  return { left, restart: useCallback(() => setLeft(WAIT_SECONDS), []) };
};
