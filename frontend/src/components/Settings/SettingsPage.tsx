import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Compass,
  ArrowRight,
  Bell,
  Check,
  Database,
  Download,
  Keyboard,
  Loader2,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  RefreshCcw,
  Settings as SettingsIcon,
  Sun,
  Target,
  Trash2,
  UserRound,
  Volume2,
} from 'lucide-react';

import { startTour } from '../Tour/tourStore';
import { cn } from '../../lib/utils';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { authHeaders } from '../../lib/http';
import { getStoredAuthToken } from '../../utils/auth';
import { useToast } from '../ui/toast';
import { usePalette, modKey } from '../CommandPalette/paletteStore';
import { Shortcut } from '../CommandPalette/CommandPalette';
import { addDays, fetchEntries, fetchProjects, fetchTags, formatDuration, isMarker, loadPrefs, savePrefs, startOfDay, type TimerPrefs } from '../TimeTracker/timerData';
import { downloadCsv, entriesCsv } from '../Workspace/workspaceData';
import { PageTitle } from '../Workspace/kit';
import { DAY_START_CHOICES, getDayStartHour, hourLabel, setDayStartHour } from '../../lib/day';

const CHAT_DOCKED_KEY = 'alterego_chat_docked';

/** localStorage keys the app uses purely as caches / sync throttles. */
const LOCAL_CACHE_KEYS = [
  'cached_projects',
  'cached_tags',
  'alterego-app-sync-ts',
  'alterego-agentic-backfill-ts',
  'alterego-agentic-onboarding-sync-ts',
  'alterego-agentic-time-backfill-ts',
  'alterego-agentic-backfill-version',
];

const THEME_OPTIONS = [
  { value: 'light' as const, label: 'Light', icon: Sun },
  { value: 'dark' as const, label: 'Dark', icon: Moon },
  { value: 'system' as const, label: 'System', icon: Monitor },
];

const SECTIONS = [
  { id: 'tracking', label: 'Tracking', icon: Target },
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'keyboard', label: 'Keyboard', icon: Keyboard },
  { id: 'data', label: 'Your data', icon: Database },
  { id: 'account', label: 'Account', icon: UserRound },
];

const GOAL_PRESETS = [4, 5, 6, 7, 8];

const Section = ({
  id,
  title,
  description,
  icon: Icon,
  children,
}: {
  id: string;
  title: string;
  description: string;
  icon: typeof SettingsIcon;
  children: ReactNode;
}) => (
  <section id={id} className="scroll-mt-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="mb-4 flex items-start gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
    {children}
  </section>
);

const Toggle = ({
  checked,
  onChange,
  label,
  hint,
  icon: Icon,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
  icon: typeof SettingsIcon;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-3 text-left transition-colors hover:bg-accent/40"
  >
    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium text-foreground">{label}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </span>
    <span className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-muted')}>
      <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-card shadow transition-all', checked ? 'left-[1.125rem]' : 'left-0.5')} />
    </span>
  </button>
);

const Choice = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={cn(
      'rounded-xl border px-3 py-3 text-sm font-medium transition-colors',
      active ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary' : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
    )}
  >
    {children}
  </button>
);

/** When habits, to-dos and the daily plan move on to the next day. */
const DayStartPicker = () => {
  const [hour, setHour] = useState(getDayStartHour);
  const pick = (next: number) => {
    setDayStartHour(next);
    setHour(next);
  };
  return (
    <div className="mt-5">
      <p className="text-sm font-medium text-foreground">New day starts at</p>
      <div role="radiogroup" aria-label="New day starts at" className="mt-2 flex flex-wrap gap-1.5">
        {DAY_START_CHOICES.map((choice) => (
          <button
            key={choice}
            type="button"
            role="radio"
            aria-checked={hour === choice}
            onClick={() => pick(choice)}
            className={cn(
              'h-9 min-w-[3.25rem] rounded-lg border px-3 text-sm font-medium tabular-nums transition-colors',
              hour === choice ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-foreground hover:bg-accent',
            )}
          >
            {hourLabel(choice)}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {hour === 0
          ? 'Habits and today’s plan roll over at midnight.'
          : `Up past midnight? Until ${hourLabel(hour)}, habits you tick and to-dos you finish still count for the day you’re in. On this device.`}
      </p>
    </div>
  );
};

const SettingsPage = () => {
  const { mode, setMode } = useTheme();
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const [chatDocked, setChatDocked] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [prefs, setPrefsState] = useState<TimerPrefs>(loadPrefs);
  const [active, setActive] = useState('tracking');

  useEffect(() => {
    try {
      setChatDocked(window.localStorage.getItem(CHAT_DOCKED_KEY) === '1');
    } catch {
      /* ignore */
    }
  }, []);

  // Highlight the section in view in the side list.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (items) => {
        const visible = items.filter((item) => item.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: '-10% 0px -60% 0px' },
    );
    SECTIONS.forEach((section) => {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, []);

  const setPrefs = (next: TimerPrefs) => {
    setPrefsState(next);
    savePrefs(next);
  };

  const updateChatDocked = useCallback((next: boolean) => {
    setChatDocked(next);
    try {
      window.localStorage.setItem(CHAT_DOCKED_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, []);

  const setNotify = async (next: boolean) => {
    if (next && 'Notification' in window && Notification.permission !== 'granted') {
      const answer = await Notification.requestPermission();
      if (answer !== 'granted') {
        toast({ title: 'Notifications are blocked', description: 'Allow them for this site in your browser settings, then try again.', variant: 'destructive' });
        return;
      }
    }
    setPrefs({ ...prefs, notify: next });
  };

  const handleResync = useCallback(async () => {
    setSyncing(true);
    // Cookie sessions have no token in memory; the cookie still signs the request.
    const headers = { 'Content-Type': 'application/json', ...authHeaders(getStoredAuthToken()) };
    try {
      const results = await Promise.allSettled([
        fetch('/api/onboarding/syncAgenticSnapshot', { method: 'POST', headers, credentials: 'include' }),
        fetch('/api/timers/sync/agentic/backfill?limit=100', { method: 'POST', headers, credentials: 'include' }),
      ]);
      const failed = results.filter((r) => r.status === 'rejected' || (r.status === 'fulfilled' && !r.value.ok));
      if (failed.length === results.length) {
        toast({ title: 'Re-sync failed', description: 'Could not reach the sync service. Try again in a moment.', variant: 'destructive' });
      } else {
        toast({ title: 'Re-sync started', description: 'Your setup and recent entries were sent over.' });
      }
    } finally {
      setSyncing(false);
    }
  }, [toast]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const today = startOfDay(new Date());
      const [entries, projects, tags] = await Promise.all([fetchEntries(addDays(today, -365), addDays(today, 1)), fetchProjects(), fetchTags()]);
      const real = entries.filter((entry) => !isMarker(entry));
      if (real.length === 0) {
        toast({ title: 'Nothing to export yet', description: 'No time tracked in the last year.' });
        return;
      }
      downloadCsv(entriesCsv(real, projects, tags), `alterego-time-${today.toISOString().slice(0, 10)}.csv`);
      toast({ title: 'Export ready', description: `${real.length} entries from the last 12 months.` });
    } catch (error) {
      toast({ title: 'Export failed', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  const handleClearCache = useCallback(() => {
    try {
      LOCAL_CACHE_KEYS.forEach((key) => window.localStorage.removeItem(key));
      toast({ title: 'Local cache cleared', description: 'Cached projects, tags, and sync timers were reset. Reload to refetch.' });
    } catch {
      toast({ title: 'Could not clear cache', description: 'Browser storage is unavailable.', variant: 'destructive' });
    }
  }, [toast]);

  const goalHours = prefs.dailyGoal / 60;

  return (
    <div className="min-h-full bg-background px-4 py-6 sm:px-6 md:px-8">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <PageTitle
          icon={SettingsIcon}
          title="Settings"
          description="How it looks, how it behaves, and what syncs to the other half."
          actions={
            <button
              type="button"
              onClick={startTour}
              className="inline-flex min-h-10 items-center gap-2 self-start rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Compass className="h-4 w-4" />
              Show me around
            </button>
          }
        />

        <div className="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
          <nav aria-label="Settings sections" className="hidden lg:block">
            <ul className="sticky top-6 space-y-0.5">
              {SECTIONS.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(section.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      setActive(section.id);
                    }}
                    className={cn(
                      'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      active === section.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                    )}
                  >
                    <section.icon className="h-4 w-4" />
                    {section.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 space-y-5">
            <Section id="tracking" title="Tracking" description="Your daily target and how the timer gets your attention." icon={Target}>
              <p className="mb-2 text-sm font-medium text-foreground">Daily goal</p>
              <div className="flex flex-wrap items-center gap-2">
                {GOAL_PRESETS.map((hours) => (
                  <button
                    key={hours}
                    type="button"
                    onClick={() => setPrefs({ ...prefs, dailyGoal: hours * 60 })}
                    aria-pressed={goalHours === hours}
                    className={cn(
                      'h-9 min-w-[3.25rem] rounded-lg border px-3 text-sm font-medium tabular-nums transition-colors',
                      goalHours === hours ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-foreground hover:bg-accent',
                    )}
                  >
                    {hours}h
                  </button>
                ))}
                <label className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
                  Other
                  <input
                    type="number"
                    min={0.5}
                    max={16}
                    step={0.5}
                    value={GOAL_PRESETS.includes(goalHours) ? '' : goalHours}
                    placeholder="h"
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (value > 0 && value <= 16) setPrefs({ ...prefs, dailyGoal: Math.round(value * 60) });
                    }}
                    aria-label="Daily goal in hours"
                    className="w-12 bg-transparent text-foreground outline-none"
                  />
                </label>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Currently {formatDuration(prefs.dailyGoal * 60)} a day. The calendar, timer and reports measure against it.
              </p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <Toggle
                  icon={Volume2}
                  checked={prefs.chime}
                  onChange={(chime) => setPrefs({ ...prefs, chime })}
                  label="Chime when a timebox ends"
                  hint="A soft sound, on this device"
                />
                <Toggle
                  icon={Bell}
                  checked={prefs.notify}
                  onChange={(next) => void setNotify(next)}
                  label="Desktop notifications"
                  hint="When a timebox ends or a timer runs long"
                />
              </div>
              <DayStartPicker />
            </Section>

            <Section id="appearance" title="Appearance" description="Applies across the whole app, on this device." icon={Sun}>
              <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
                {THEME_OPTIONS.map((option) => {
                  const isActive = mode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() => setMode(option.value)}
                      className={cn(
                        'flex flex-col items-center gap-2 rounded-xl border p-3 text-sm font-medium transition-colors',
                        isActive ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary' : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {/* A tiny picture of the theme. */}
                      <span
                        className={cn(
                          'flex h-12 w-full overflow-hidden rounded-lg border border-border',
                          option.value === 'light' ? 'bg-[#f8fafc]' : option.value === 'dark' ? 'bg-[#0f1420]' : 'bg-gradient-to-r from-[#f8fafc] from-50% to-[#0f1420] to-50%',
                        )}
                        aria-hidden="true"
                      >
                        <span className={cn('m-1.5 w-1/4 rounded', option.value === 'light' ? 'bg-[#e2e8f0]' : 'bg-[#1e2638]')} />
                        <span className="my-1.5 mr-1.5 flex flex-1 flex-col gap-1">
                          <span className="h-1.5 w-2/3 rounded bg-[#6366f1]" />
                          <span className={cn('h-1.5 w-full rounded', option.value === 'dark' ? 'bg-[#1e2638]' : 'bg-[#cbd5e1]')} />
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <option.icon className="h-4 w-4" />
                        {option.label}
                        {isActive && <Check className="h-3.5 w-3.5 text-primary" />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">“System” follows your operating system’s light or dark setting.</p>
            </Section>

            <Section id="chat" title="Chat" description="How the assistant opens when you tap Ask or Talk." icon={MessageSquare}>
              <div className="grid grid-cols-2 gap-2">
                <Choice active={!chatDocked} onClick={() => updateChatDocked(false)}>
                  Full screen
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">A focused conversation</span>
                </Choice>
                <Choice active={chatDocked} onClick={() => updateChatDocked(true)}>
                  Docked
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">Keep working alongside it</span>
                </Choice>
              </div>
            </Section>

            <Section id="keyboard" title="Keyboard" description="Most things are one key away. They work anywhere except while you type." icon={Keyboard}>
              <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {[
                  { label: 'Command menu', keys: [modKey, 'K'] },
                  { label: 'New task', keys: ['N'] },
                  { label: 'Focus mode', keys: ['F'] },
                  { label: 'Go to the timer', keys: ['G', 'T'] },
                  { label: 'Add time (dashboard)', keys: ['A'] },
                  { label: 'Start or stop (timer)', keys: ['Space'] },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-3 border-b border-border/60 py-2 text-sm">
                    <span className="text-foreground">{row.label}</span>
                    <Shortcut keys={row.keys} className="flex" />
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => usePalette.setState({ shortcutsOpen: true })}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                See every shortcut
                <ArrowRight className="h-4 w-4" />
              </button>
            </Section>

            <Section id="data" title="Your data" description="Take your time with you, and keep the Coach’s knowledge up to date." icon={Database}>
              <div className="grid gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => void handleExport()}
                  disabled={exporting}
                  className="flex items-start gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:bg-accent/40 disabled:opacity-60"
                >
                  {exporting ? <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-primary" /> : <Download className="mt-0.5 h-4 w-4 text-primary" />}
                  <span>
                    <span className="block text-sm font-medium text-foreground">Export a year</span>
                    <span className="block text-xs text-muted-foreground">Every entry as CSV</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleResync()}
                  disabled={syncing}
                  className="flex items-start gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:bg-accent/40 disabled:opacity-60"
                >
                  <RefreshCcw className={cn('mt-0.5 h-4 w-4 text-primary', syncing && 'animate-spin')} />
                  <span>
                    <span className="block text-sm font-medium text-foreground">{syncing ? 'Re-syncing…' : 'Re-sync the Coach'}</span>
                    <span className="block text-xs text-muted-foreground">Send setup and recent entries</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleClearCache}
                  className="flex items-start gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:bg-accent/40"
                >
                  <Trash2 className="mt-0.5 h-4 w-4 text-muted-foreground" />
                  <span>
                    <span className="block text-sm font-medium text-foreground">Clear local cache</span>
                    <span className="block text-xs text-muted-foreground">This browser only</span>
                  </span>
                </button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Clearing the cache deletes nothing from your account.</p>
            </Section>

            <Section id="account" title="Account" description="Who you are signed in as, and where the rest of your setup lives." icon={UserRound}>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
                  {(user?.name || user?.email || '?').slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{user?.name || 'Signed in'}</p>
                  <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-accent"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {[
                  { to: '/profile', label: 'Profile & routine', hint: 'Role, tone, work hours, check-ins' },
                  { to: '/projects', label: 'Projects', hint: 'Colours and clients' },
                  { to: '/invoices', label: 'Invoices', hint: 'Rates, currency, rounding' },
                ].map((item) => (
                  <Link key={item.to} to={item.to} className="group rounded-xl border border-border px-3 py-3 transition-colors hover:bg-accent/40">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{item.label}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{item.hint}</p>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </Link>
                ))}
              </div>
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
