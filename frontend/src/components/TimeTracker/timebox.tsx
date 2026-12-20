import { useEffect } from 'react';
import { create } from 'zustand';
import { ToastAction } from '../ui/toast';
import { useToast } from '../../hooks/use-toast';
import { chime } from '../../lib/celebrate';
import { stopTimer, useActiveTimer } from '../../store/activeTimer';
import { loadPrefs, loadTimebox, saveTimebox, type Timebox } from './timerData';

/**
 * A timebox on the running timer ("this gets 25 minutes"). It belongs to one
 * timer id, so a new timer starts without one, and it lives outside the Timer
 * page so the nudge still comes while you are somewhere else in the app.
 */
type TimeboxState = { box: Timebox | null };

export const useTimebox = create<TimeboxState>()(() => ({ box: loadTimebox() }));

export const setTimebox = (timerId: number, minutes: number | null) => {
  const box = minutes ? { timerId, minutes, notified: false } : null;
  saveTimebox(box);
  useTimebox.setState({ box });
};

export const extendTimebox = (extraMinutes: number) => {
  const { box } = useTimebox.getState();
  const timer = useActiveTimer.getState().timer;
  if (!box || !timer || box.timerId !== timer.id) return;
  const elapsed = Math.ceil((Date.now() - timer.start.getTime()) / 60_000);
  const next = { ...box, minutes: Math.max(box.minutes, elapsed) + extraMinutes, notified: false };
  saveTimebox(next);
  useTimebox.setState({ box: next });
};

/** The box for the timer that is running now, if it has one. */
export const useCurrentTimebox = () => {
  const box = useTimebox((state) => state.box);
  const timerId = useActiveTimer((state) => state.timer?.id ?? null);
  return box && timerId !== null && box.timerId === timerId ? box : null;
};

const notify = (title: string, body: string) => {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, tag: 'alterego-timebox' });
  } catch {
    // Some browsers only allow notifications from a service worker.
  }
};

export const useTimeboxAlert = () => {
  const { toast } = useToast();

  useEffect(() => {
    const check = () => {
      const { box } = useTimebox.getState();
      const timer = useActiveTimer.getState().timer;
      if (!box) return;
      if (!timer || timer.id !== box.timerId) {
        // Its timer has stopped: the box goes with it.
        if (useActiveTimer.getState().loaded) {
          saveTimebox(null);
          useTimebox.setState({ box: null });
        }
        return;
      }
      if (box.notified) return;
      const elapsedMinutes = (Date.now() - timer.start.getTime()) / 60_000;
      if (elapsedMinutes < box.minutes) return;

      const next = { ...box, notified: true };
      saveTimebox(next);
      useTimebox.setState({ box: next });

      const prefs = loadPrefs();
      if (prefs.chime) chime();
      if (prefs.notify) notify(`${box.minutes} minutes are up`, timer.description);
      toast({
        title: `Your ${box.minutes} minutes on “${timer.description}” are up`,
        description: 'Wrap up and stop, or give it a little longer.',
        duration: 30_000,
        action: (
          <div className="flex shrink-0 flex-col gap-1.5">
            <ToastAction altText="Stop and save the timer" onClick={() => void stopTimer()}>
              Stop &amp; save
            </ToastAction>
            <ToastAction altText="Ten more minutes" onClick={() => extendTimebox(10)}>
              +10 min
            </ToastAction>
          </div>
        ),
      });
    };

    check();
    const id = window.setInterval(check, 5_000);
    const unsubscribe = useActiveTimer.subscribe((state, previous) => {
      if (state.timer?.id !== previous.timer?.id || state.timer?.startTime !== previous.timer?.startTime) check();
    });
    return () => {
      window.clearInterval(id);
      unsubscribe();
    };
  }, [toast]);
};
