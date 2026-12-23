import { create } from 'zustand';
import { TOUR_STOPS } from './tourStops';

export const WELCOME = -1;
export const FINISH = TOUR_STOPS.length;

const KEY = 'alterego-tour';

/** Back from the alter ego's own tour: its link says `?tour=continue`. Followed once. */
const cameBack = (): number | null => {
  const url = new URL(window.location.href);
  if (url.searchParams.get('tour') !== 'continue') return null;
  url.searchParams.delete('tour');
  window.history.replaceState(window.history.state, '', url);
  return TOUR_STOPS.findIndex((stop) => stop.opens) + 1;
};

// Kept for this tab, so a reload carries on from the same stop.
const read = (): number | null => {
  try {
    const next = cameBack();
    if (next !== null) {
      window.sessionStorage.setItem(KEY, String(next));
      return next;
    }
    const raw = window.sessionStorage.getItem(KEY);
    const at = raw === null ? NaN : Number(raw);
    return Number.isInteger(at) && at >= WELCOME && at <= FINISH ? at : null;
  } catch {
    return null;
  }
};

/** Which stop the tour is on. Null when it is not running. */
export const useTour = create<{ at: number | null }>()(() => ({ at: read() }));

export const goToStop = (at: number | null) => {
  useTour.setState({ at });
  try {
    if (at === null) window.sessionStorage.removeItem(KEY);
    else window.sessionStorage.setItem(KEY, String(at));
  } catch {
    // Private browsing: a reload ends the tour.
  }
};

export const startTour = () => goToStop(0);
/** For someone who just signed up: asks first. */
export const offerTour = () => goToStop(WELCOME);
export const endTour = () => goToStop(null);
