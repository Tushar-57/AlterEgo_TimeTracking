import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Loader2, Play, Sparkles, Square } from 'lucide-react';
import { ToastAction } from './ui/toast';
import { useToast } from '../hooks/use-toast';
import { useNow } from '../hooks/useNow';
import { formatElapsed, refreshActiveTimer, stopTimer, useActiveTimer } from '../store/activeTimer';
import { openPalette } from './CommandPalette/paletteStore';
import { openFocus, useFocus } from './Focus/focusStore';
import { addDays, entrySeconds, fetchEntries, formatDuration, isMarker, loadPrefs, startOfDay, type Entry } from './TimeTracker/timerData';

const HYPERFOCUS_FIRST_MIN = 90;
const HYPERFOCUS_EVERY_MIN = 45;

/**
 * Time disappears in a long stretch. After 90 minutes on one timer, and every
 * 45 after that, a gentle check-in: still the right thing, and had water?
 * Not while a focus session is running; that has its own end.
 */
export const useHyperfocusCheck = () => {
  const { toast } = useToast();
  useEffect(() => {
    const check = () => {
      const { timer } = useActiveTimer.getState();
      if (!timer || useFocus.getState().session?.kind === 'focus') return;
      const minutes = Math.floor((Date.now() - timer.start.getTime()) / 60_000);
      if (minutes < HYPERFOCUS_FIRST_MIN) return;
      const key = `alterego_checkin_${timer.id}`;
      const last = Number(sessionStorage.getItem(key) || 0);
      if (last && minutes - last < HYPERFOCUS_EVERY_MIN) return;
      sessionStorage.setItem(key, String(minutes));
      toast({
        title: `${Math.floor(minutes / 60)}h ${minutes % 60}m on “${timer.description}”`,
        description: 'Quick check-in: still the right thing? Stretch, drink some water, then carry on or stop.',
        duration: 20_000,
        action: (
          <ToastAction altText="Stop and save the timer" onClick={() => void stopTimer()}>
            Stop &amp; save
          </ToastAction>
        ),
      });
    };
    check();
    const id = window.setInterval(check, 30_000);
    // Also as soon as a timer appears, e.g. one started hours ago on another device.
    const unsubscribe = useActiveTimer.subscribe((state, previous) => {
      if (state.timer?.id !== previous.timer?.id) check();
    });
    return () => {
      window.clearInterval(id);
      unsubscribe();
    };
  }, [toast]);
};

/** While a focus session runs with its screen hidden, a way back to it. */
const FocusReturn = () => {
  const session = useFocus((state) => state.session);
  const open = useFocus((state) => state.open);
  const now = useNow(Boolean(session) && !open);
  if (!session || open) return null;
  const left = Math.max(0, session.endsAt - now);
  const label = left > 0 ? `${formatElapsed(left / 1000)} left` : 'Time’s up';
  return (
    <button
      type="button"
      onClick={() => openFocus()}
      className="mb-2 flex w-full items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Sparkles className="h-4 w-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 truncate">{session.kind === 'break' ? 'Break' : 'Focus'} · {label}</span>
      <span className="text-xs font-medium text-primary">Back</span>
    </button>
  );
};

/**
 * Keeps the running timer current: on load, when the tab comes back into view,
 * and every minute in case it was started or stopped on another device.
 */
export const useActiveTimerSync = (enabled: boolean) => {
  useEffect(() => {
    if (!enabled) return;
    void refreshActiveTimer();
    const onVisible = () => document.visibilityState === 'visible' && void refreshActiveTimer();
    document.addEventListener('visibilitychange', onVisible);
    const id = window.setInterval(() => void refreshActiveTimer(), 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(id);
    };
  }, [enabled]);
};

const useStop = () => {
  const { toast } = useToast();
  return async () => {
    const { timer } = useActiveTimer.getState();
    if (!timer) return;
    const elapsed = formatElapsed((Date.now() - timer.start.getTime()) / 1000);
    const result = await stopTimer();
    if (result.ok) toast({ title: 'Saved', description: `${timer.description} · ${elapsed}` });
    else toast({ title: 'Couldn’t stop the timer', description: result.message, variant: 'destructive' });
  };
};

const Dot = ({ color }: { color: string | null }) => (
  <span className="relative flex h-2.5 w-2.5 shrink-0">
    <span
      className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none"
      style={{ backgroundColor: color || 'hsl(var(--success))' }}
    />
    <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color || 'hsl(var(--success))' }} />
  </span>
);

/** The sidebar card: what is running and for how long, or a one-key way to start. */
export const SidebarTimer = () => (
  <div>
    <FocusReturn />
    <TodayProgress />
    <SidebarTimerCard />
  </div>
);

/**
 * Always-there answer to "how am I doing today?": tracked so far against the
 * daily goal, counting the running timer live.
 */
const TodayProgress = () => {
  const timer = useActiveTimer((state) => state.timer);
  const externalVersion = useActiveTimer((state) => state.externalVersion);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const now = useNow(Boolean(timer), 15_000);
  const timerId = timer?.id ?? null;

  useEffect(() => {
    let alive = true;
    const today = startOfDay(new Date());
    fetchEntries(today, addDays(today, 1))
      .then((list) => alive && setEntries(list.filter((entry) => !isMarker(entry))))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [timerId, externalVersion]);

  if (!entries) return null;
  const goal = Math.max(1, loadPrefs().dailyGoal) * 60;
  let seconds = 0;
  for (const entry of entries) {
    if (timer && entry.id === timer.id) continue;
    seconds += entrySeconds(entry, now);
  }
  if (timer) seconds += Math.max(0, (now - timer.start.getTime()) / 1000);
  const ratio = Math.min(1, seconds / goal);
  const met = seconds >= goal;

  return (
    <Link
      to="/reports"
      className="mb-2 block rounded-xl px-2 py-1.5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title="Tracked today against your daily goal"
    >
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-muted-foreground">Today</span>
        <span className="tabular-nums text-muted-foreground">
          <span className={met ? 'font-semibold text-success' : 'font-semibold text-foreground'}>{formatDuration(seconds)}</span> /{' '}
          {formatDuration(goal)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full transition-[width] duration-700 ${met ? 'bg-success' : 'bg-primary'}`}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </Link>
  );
};

const SidebarTimerCard = () => {
  const { timer, busy } = useActiveTimer();
  const now = useNow(Boolean(timer));
  const stop = useStop();

  if (!timer) {
    return (
      <button
        type="button"
        onClick={() => openPalette('timer')}
        className="group flex w-full items-center gap-3 rounded-xl border border-dashed border-border px-3 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Play className="h-3.5 w-3.5 translate-x-px" />
        </span>
        <span className="flex-1">Start a timer</span>
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-success/30 bg-success/5 p-3">
      <div className="flex items-center gap-2">
        <Dot color={timer.projectColor} />
        <Link
          to="/timer"
          className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:underline"
          title={timer.description}
        >
          {timer.description}
        </Link>
      </div>
      {timer.projectName && <p className="ml-[18px] truncate text-xs text-muted-foreground">{timer.projectName}</p>}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="font-mono text-lg font-semibold tabular-nums text-foreground" aria-live="off">
          {formatElapsed((now - timer.start.getTime()) / 1000)}
        </span>
        <button
          type="button"
          onClick={() => void stop()}
          disabled={busy}
          aria-label={`Stop and save ${timer.description}`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-destructive px-2.5 py-1.5 text-xs font-semibold text-destructive-foreground transition-colors hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3 w-3 fill-current" />}
          Stop
        </button>
      </div>
    </div>
  );
};

/** Phone top bar: replaces the page name while a timer runs. */
export const TopBarTimer = ({ fallback }: { fallback: React.ReactNode }) => {
  const timer = useActiveTimer((state) => state.timer);
  const now = useNow(Boolean(timer));
  const { pathname } = useLocation();

  if (!timer || pathname === '/timer') return <>{fallback}</>;

  return (
    <Link to="/timer" className="flex min-w-0 flex-col items-center" aria-label={`Timer running: ${timer.description}`}>
      <span className="flex items-center gap-1.5 font-mono text-sm font-semibold tabular-nums text-foreground">
        <Dot color={timer.projectColor} />
        {formatElapsed((now - timer.start.getTime()) / 1000)}
      </span>
      <span className="max-w-[45vw] truncate text-[11px] text-muted-foreground">{timer.description}</span>
    </Link>
  );
};

/**
 * The tab title: the running timer first, so it reads from the tab strip.
 * A component, not a hook in the shell, so the per-second tick re-renders
 * nothing but itself.
 */
export const DocumentTitle = ({ page }: { page: string }) => {
  const pageTitle = page;
  const timer = useActiveTimer((state) => state.timer);
  const now = useNow(Boolean(timer));
  useEffect(() => {
    document.title = timer
      ? `▶ ${formatElapsed((now - timer.start.getTime()) / 1000)} · ${timer.description}`
      : `${pageTitle} · Alter Ego`;
  }, [now, pageTitle, timer]);
  useEffect(() => () => void (document.title = 'Alter Ego'), []);
  return null;
};
