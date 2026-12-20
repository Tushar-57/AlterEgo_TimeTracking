import { useCallback, useEffect, useRef, useState } from 'react';
import { Moon, Sunrise } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { ToastAction } from '../ui/toast';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../Calendar_updated/components/ui/dialog';
import { toTimeInput } from '../TimeTracker/timerData';
import { MINUTE, at, hm, loadSnooze, logMarker, saveSnooze, snoozeFor } from './sleepModel';
import { useSleep } from './useSleep';

type Ask =
  /** The snooze ran out while the app was closed, at night. */
  | { kind: 'missed-night'; planned: Date }
  /** The snooze ran out while the app was closed, and it's morning now. */
  | { kind: 'missed-morning'; planned: Date }
  /** Signed off a while ago, and here you are. */
  | { kind: 'still-up'; signedOff: Date; id: number }
  /** Signed off last night, no wake-up yet. */
  | { kind: 'morning'; signedOff: Date };

const ASKED_KEY = 'alterego_sleep_asked';
const asked = () => localStorage.getItem(ASKED_KEY) ?? '';
const markAsked = (key: string) => localStorage.setItem(ASKED_KEY, key);

/** The latest past time the clock read `hhmm`. */
const pastAt = (hhmm: string, now: Date) => {
  const [h, m] = hhmm.split(':').map(Number);
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0);
  if (date > now) date.setDate(date.getDate() - 1);
  return date;
};

/** `hhmm` on whichever day puts it closest to `near`: a bedtime "00:20" near a planned 23:50 is the next day. */
const closeTo = (hhmm: string, near: Date) => {
  const [h, m] = hhmm.split(':').map(Number);
  const date = new Date(near.getFullYear(), near.getMonth(), near.getDate(), h || 0, m || 0);
  const diff = date.getTime() - near.getTime();
  if (diff < -12 * 60 * MINUTE) date.setDate(date.getDate() + 1);
  if (diff > 12 * 60 * MINUTE) date.setDate(date.getDate() - 1);
  return date;
};

/**
 * Runs everywhere in the app. Logs a snoozed sign-off when its time comes;
 * when you come back to the app later than you meant to be asleep, asks
 * whether you're still up; in the morning, asks when you got up.
 */
export const SleepWatcher = () => {
  const sleep = useSleep(4);
  const { toast } = useToast();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [time, setTime] = useState('');
  const [alsoWake, setAlsoWake] = useState(true);
  const [busy, setBusy] = useState(false);
  const firing = useRef(false);
  const state = useRef(sleep);
  state.current = sleep;

  // The snooze firing while the app is open.
  useEffect(() => {
    const tick = async () => {
      const snooze = loadSnooze();
      if (!snooze || firing.current) return;
      const planned = new Date(snooze.at);
      const late = Date.now() - planned.getTime();
      if (late < 0) return;
      if (late <= 5 * MINUTE && document.visibilityState === 'visible') {
        firing.current = true;
        try {
          saveSnooze(null);
          await logMarker('Sign-off', planned, state.current.markers, 'Sign-off logged by the snooze.');
          toast({
            title: `Signed off at ${at(planned)}`,
            description: 'Sleep well.',
            action: (
              <ToastAction altText="I'm still up" onClick={() => snoozeFor(15)}>
                15 more min
              </ToastAction>
            ),
          });
        } catch {
          saveSnooze(snooze);
        } finally {
          firing.current = false;
        }
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 10_000);
    return () => window.clearInterval(id);
  }, [toast]);

  // Coming back to the app: is there something to ask?
  const check = useCallback(() => {
    const { loaded, tonight: plan, markers } = state.current;
    if (!loaded || document.visibilityState !== 'visible') return;
    const now = new Date();
    const snooze = loadSnooze();
    if (snooze) {
      const planned = new Date(snooze.at);
      if (now.getTime() - planned.getTime() > 5 * MINUTE) {
        const morning = now.getHours() >= 5 && now.getHours() < 14 && now.getTime() - planned.getTime() > 3 * 60 * MINUTE;
        const kind = morning ? 'missed-morning' : 'missed-night';
        if (asked() === `${kind}:${snooze.at}`) return;
        setTime(toTimeInput(planned));
        setAsk({ kind, planned });
      }
      return;
    }
    if (plan.phase === 'asleep' && plan.signOff) {
      const off = plan.signOff.start;
      const since = now.getTime() - off.getTime();
      const beforeAlarm = plan.wake.getTime() - now.getTime();
      if (since >= 20 * MINUTE && beforeAlarm > 90 * MINUTE && asked() !== `up:${plan.signOff.id}`) {
        setAsk({ kind: 'still-up', signedOff: off, id: plan.signOff.id });
        return;
      }
      const wokeSince = markers.some((entry) => entry.description === 'Wake-up' && entry.start > off);
      const today = now.toDateString();
      if (!wokeSince && beforeAlarm <= 2 * 60 * MINUTE && since >= 4 * 60 * MINUTE && asked() !== `morning:${today}`) {
        setTime(toTimeInput(now));
        setAsk({ kind: 'morning', signedOff: off });
      }
    }
  }, []);

  useEffect(() => {
    check();
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [check, sleep.loaded]);

  const close = () => {
    if (ask?.kind === 'still-up') markAsked(`up:${ask.id}`);
    if (ask?.kind === 'morning') markAsked(`morning:${new Date().toDateString()}`);
    if (ask?.kind === 'missed-night') markAsked(`missed-night:${ask.planned.toISOString()}`);
    // Waved away in the morning: the plan from last night is stale.
    if (ask?.kind === 'missed-morning') saveSnooze(null);
    setAsk(null);
  };

  const act = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast({ title: done });
      close();
    } catch (error) {
      toast({ title: 'Couldn’t save that', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const markers = sleep.markers;
  const now = new Date();

  const signOffAt = (when: Date) =>
    act(async () => {
      saveSnooze(null);
      await logMarker('Sign-off', when, markers);
    }, `Signed off at ${at(when)}`);

  const morningLog = (bed: Date | null, wake: Date | null) =>
    act(async () => {
      saveSnooze(null);
      if (bed) await logMarker('Sign-off', bed, markers);
      if (wake) await logMarker('Wake-up', wake, markers);
    }, 'Good morning. Night logged.');

  if (!ask) return null;

  const button =
    'w-full rounded-xl border border-border px-4 py-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-60';
  const primary =
    'w-full rounded-xl bg-[#1d2147] px-4 py-3 text-left text-sm font-medium text-[#f3e3bd] transition-colors hover:bg-[#262b5c] disabled:opacity-60';
  const night = ask.kind === 'missed-night' || ask.kind === 'still-up';
  const ago = (date: Date) => hm(Math.round((now.getTime() - date.getTime()) / MINUTE));

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-sm gap-0 p-0">
        <div className="relative overflow-hidden rounded-t-2xl px-5 pb-4 pt-7 sm:rounded-t-lg">
          <div
            className="pointer-events-none absolute inset-0 opacity-90"
            style={{
              background: night
                ? 'radial-gradient(120% 90% at 85% 0%, #2a2f66 0%, #151935 55%, transparent 100%)'
                : 'radial-gradient(120% 90% at 85% 0%, #6b4a2b 0%, #2a2238 55%, transparent 100%)',
            }}
          />
          <div className="relative">
            {night ? <Moon className="mb-3 h-6 w-6 text-[#f3e3bd]" /> : <Sunrise className="mb-3 h-6 w-6 text-[#f1c27d]" />}
            <DialogTitle className="text-lg text-[#f6ecd6]">{night ? 'Still awake?' : 'Good morning'}</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-[#d9d3e6]">
              {ask.kind === 'missed-night' && <>You meant to sign off at {at(ask.planned)}, {ago(ask.planned)} ago.</>}
              {ask.kind === 'still-up' && <>You signed off at {at(ask.signedOff)}, {ago(ask.signedOff)} ago.</>}
              {ask.kind === 'missed-morning' && <>Last night you set sign-off for {at(ask.planned)}. When did you actually go to bed?</>}
              {ask.kind === 'morning' && <>You signed off at {at(ask.signedOff)}. Log that you’re up and see how the night went.</>}
            </DialogDescription>
          </div>
        </div>

        <div className="space-y-2 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-1">
          {ask.kind === 'missed-night' && (
            <>
              <button type="button" disabled={busy} className={primary} onClick={() => void signOffAt(ask.planned)}>
                I went to bed around {at(ask.planned)}
              </button>
              <button type="button" disabled={busy} className={button} onClick={() => void signOffAt(new Date())}>
                Still up · sign off now
              </button>
              <button
                type="button"
                disabled={busy}
                className={button}
                onClick={() => {
                  snoozeFor(15);
                  setAsk(null);
                }}
              >
                Give me 15 more minutes
              </button>
            </>
          )}

          {ask.kind === 'still-up' && (
            <>
              <button type="button" disabled={busy} className={primary} onClick={() => void signOffAt(new Date())}>
                Yes · move sign-off to now
              </button>
              <button
                type="button"
                disabled={busy}
                className={button}
                onClick={() => {
                  markAsked(`up:${ask.id}`);
                  snoozeFor(15);
                  setAsk(null);
                }}
              >
                Sign me off in 15 minutes
              </button>
              <button type="button" className="w-full py-2 text-sm text-muted-foreground hover:text-foreground" onClick={close}>
                Just checking something
              </button>
            </>
          )}

          {ask.kind === 'missed-morning' && (
            <>
              <button type="button" disabled={busy} className={primary} onClick={() => void morningLog(ask.planned, alsoWake ? new Date() : null)}>
                Around {at(ask.planned)}, as planned
              </button>
              <TimeRow
                label="Later, at"
                value={time}
                onChange={setTime}
                disabled={busy || !time}
                onSave={() => void morningLog(closeTo(time, ask.planned), alsoWake ? new Date() : null)}
              />
              <label className="flex items-center gap-2 px-1 pt-1 text-sm text-muted-foreground">
                <input type="checkbox" checked={alsoWake} onChange={(event) => setAlsoWake(event.target.checked)} className="h-4 w-4 accent-primary" />
                Also log that I’m up now ({at(now)})
              </label>
            </>
          )}

          {ask.kind === 'morning' && (
            <>
              <button type="button" disabled={busy} className={primary} onClick={() => void morningLog(null, new Date())}>
                I’m up now · {at(now)}
              </button>
              <TimeRow label="I got up at" value={time} onChange={setTime} disabled={busy || !time} onSave={() => void morningLog(null, pastAt(time, now))} />
              <button type="button" className="w-full py-2 text-sm text-muted-foreground hover:text-foreground" onClick={close}>
                Not now
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const TimeRow = ({
  label,
  value,
  onChange,
  onSave,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  disabled: boolean;
}) => (
  <form
    onSubmit={(event) => {
      event.preventDefault();
      onSave();
    }}
    className="flex items-center gap-2 rounded-xl border border-border px-4 py-2"
  >
    <span className="text-sm font-medium text-foreground">{label}</span>
    <input
      type="time"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="ml-auto rounded-md bg-muted px-2 py-1 text-sm tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
    />
    <button type="submit" disabled={disabled} className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50">
      Save
    </button>
  </form>
);
