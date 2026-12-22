import { useCallback, useEffect, useState } from 'react';
import { MoonStar, Sunrise, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CHECK_IN_DUE } from '../../hooks/useNudges';
import { authHeaders } from '../../lib/http';
import { getStoredAuthToken } from '../../utils/auth';

/**
 * Says a check-in is waiting, and opens it.
 *
 * This used to be a second check-in: its own form, asking for hours and a score
 * out of ten that are already tracked, and its own record of having been done,
 * so one done with the alter ego was asked for again here. The check-in now has
 * one home, the alter ego's Today page, and the same service that keeps it says
 * whether one is due.
 */

type CheckupType = 'morning' | 'evening';

type CheckInStatus = {
  date: string;
  next: CheckupType | null;
  due: boolean;
  morning?: { commitment?: string };
};

const DISMISSED_KEY = 'alterego-checkin-dismissed';
const REFRESH_MS = 5 * 60 * 1000;

const readDismissed = (): string | null => {
  try {
    return window.localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
};

const CheckupPrompt = () => {
  const navigate = useNavigate();
  const onCoach = useLocation().pathname.startsWith('/coach');
  const [status, setStatus] = useState<CheckInStatus | null>(null);
  const [remindersOn, setRemindersOn] = useState(false);
  const [dismissed, setDismissed] = useState(readDismissed);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const response = await fetch('/api/onboarding/getOnboardingData', {
          headers: authHeaders(getStoredAuthToken()),
          credentials: 'include',
        });
        if (!response.ok) return;
        const saved = (await response.json()) as { planner?: { notifications?: { remindersEnabled?: boolean } } };
        if (live) setRemindersOn(saved.planner?.notifications?.remindersEnabled ?? true);
      } catch {
        // Without their answer, say nothing.
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (document.hidden || !navigator.onLine) return;
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const response = await fetch(`/agentic-api/api/knowledge/checkups/status?timezone=${encodeURIComponent(zone)}`, {
        headers: authHeaders(getStoredAuthToken()),
        credentials: 'include',
        cache: 'no-store',
      });
      if (response.ok) setStatus((await response.json()) as CheckInStatus);
    } catch {
      // The alter ego is asleep or offline. The next look tries again.
    }
  }, []);

  useEffect(() => {
    if (!remindersOn) return;
    const look = () => void refresh();
    look();
    const timer = window.setInterval(look, REFRESH_MS);
    // Coming back to this tab is when it may have been done in another one.
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    window.addEventListener(CHECK_IN_DUE, look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener(CHECK_IN_DUE, look);
    };
  }, [remindersOn, refresh]);

  if (!remindersOn || onCoach || !status?.due || !status.next) return null;

  const flow = status.next;
  const key = `${status.date}:${flow}`;
  if (dismissed === key) return null;

  const morning = flow === 'morning';
  const Icon = morning ? Sunrise : MoonStar;
  const promised = status.morning?.commitment?.trim();

  return (
    // Bottom corner, out of the way of every page's header buttons.
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 animate-in fade-in-0 slide-in-from-bottom-4 motion-reduce:animate-none md:bottom-24 md:justify-end md:px-8">
      <section
        aria-label={morning ? 'Morning check-in' : 'Evening check-in'}
        className="pointer-events-auto flex w-full max-w-[420px] items-center gap-3 rounded-xl border border-border bg-card py-2.5 pl-3 pr-1.5 shadow-lg"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">
            {morning ? 'What is today for?' : 'How did today go?'}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {!morning && promised ? `You said: ${promised}` : 'Takes two minutes'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate(`/coach/notifications?checkin=${flow}`)}
          className="min-h-9 shrink-0 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {morning ? 'Plan today' : 'Close the day'}
        </button>
        <button
          type="button"
          onClick={() => {
            setDismissed(key);
            try {
              window.localStorage.setItem(DISMISSED_KEY, key);
            } catch {
              // Private browsing: it stays away until the page is reloaded.
            }
          }}
          aria-label="Not today"
          title="Not today"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
      </section>
    </div>
  );
};

export default CheckupPrompt;
