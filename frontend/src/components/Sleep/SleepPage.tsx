import { useEffect, useMemo, useRef, useState } from 'react';
import { BedDouble, ChevronLeft, ChevronRight, Loader2, Moon, Pencil, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useToast } from '../../hooks/use-toast';
import { PageShell, PageTitle, Panel } from '../Workspace/kit';
import { addDays, fromInputs, toDateInput, toTimeInput } from '../TimeTracker/timerData';
import { SleepCard } from './SleepCard';
import { WeekOfNights } from './WeekOfNights';
import { useSleep, type SleepState } from './useSleep';
import { MINUTE, at, eveningOf, hm, logMarker, logNap, saveSleepPrefs, type Night } from './sleepModel';

const WAKE_SOURCE: Record<string, string> = {
  set: 'You set this.',
  learned: 'Learned from your last wake-ups.',
  profile: 'From the end of your quiet hours.',
  default: 'A starting guess. Log a few wake-ups and it learns.',
};

export const SleepPage = () => {
  const sleep = useSleep(28);
  const [weekOffset, setWeekOffset] = useState(0);
  // On a phone the week is wider than the screen: open on the latest night.
  const artRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = artRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [weekOffset, sleep.loaded]);
  const tonightEvening = eveningOf(sleep.now);
  // By day the week ends on last night; once the evening starts, tonight gets its window.
  const showTonight = ['evening', 'late', 'asleep'].includes(sleep.tonight.phase);
  const lastEvening = addDays(tonightEvening, weekOffset * 7 - (showTonight ? 0 : 1));

  const week = useMemo(() => {
    const from = addDays(lastEvening, -6).getTime();
    return sleep.nights.filter((night) => night.evening.getTime() >= from && night.evening.getTime() <= lastEvening.getTime());
  }, [sleep.nights, lastEvening]);

  const stats = useMemo(() => {
    const slept = week.filter((night) => night.slept != null).map((night) => night.slept!);
    const average = slept.length ? slept.reduce((a, b) => a + b, 0) / slept.length : null;
    const debt = slept.reduce((sum, minutes) => sum + Math.max(0, sleep.target - minutes), 0);
    const beds = week
      .filter((night) => night.signOff)
      .map((night) => {
        const date = night.signOff!.start;
        const minutes = date.getHours() * 60 + date.getMinutes();
        // Past midnight counts on from 24:00 so 23:30 and 00:30 are an hour apart, not 23.
        return minutes < 12 * 60 ? minutes + 1440 : minutes;
      });
    const spread = beds.length >= 2 ? Math.max(...beds) - Math.min(...beds) : null;
    return { count: slept.length, average, met: slept.filter((m) => m >= sleep.target).length, debt, spread };
  }, [week, sleep.target]);

  return (
    <PageShell>
      <PageTitle icon={Moon} title="Sleep" description="Bedtime worked out from when you get up, and how the week’s nights went." />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* The nap form sits under the card and the settings panel stretches, so both columns end on one line. */}
        <div className="min-w-0 space-y-4">
          <div data-tour="sleep">
            <SleepCard sleep={sleep} />
          </div>
          <NapLogger />
        </div>
        <SleepSettings sleep={sleep} />
      </div>

      <section className="overflow-hidden rounded-2xl border border-[#262a55] bg-[#0f1230] text-[#f6ecd6]">
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5">
          <div>
            <h2 className="font-serif text-xl tracking-tight text-[#f6ecd6]">A week of nights</h2>
            <p className="text-xs text-[#b9b4cf]">
              {stats.count
                ? `Taller window, longer night. The moon fills as a night reaches your goal.`
                : 'Sign off when you go to bed and tap “I’m up” in the morning. Each night draws itself here.'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setWeekOffset((value) => Math.max(-3, value - 1))}
              disabled={weekOffset <= -3}
              aria-label="Earlier week"
              className="rounded-md p-1.5 text-[#b9b4cf] hover:bg-white/10 hover:text-white disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[6.5rem] text-center text-xs tabular-nums text-[#d9d3e6]">
              {weekOffset === 0 ? 'Last 7 nights' : `${fmtDay(addDays(lastEvening, -6))} – ${fmtDay(lastEvening)}`}
            </span>
            <button
              type="button"
              onClick={() => setWeekOffset((value) => Math.min(0, value + 1))}
              disabled={weekOffset >= 0}
              aria-label="Later week"
              className="rounded-md p-1.5 text-[#b9b4cf] hover:bg-white/10 hover:text-white disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div ref={artRef} className="no-scrollbar -mx-1 overflow-x-auto px-3 pb-2 pt-3 sm:px-4">
          <div className="min-w-[30rem]">
            <WeekOfNights
              nights={sleep.nights}
              lastEvening={lastEvening}
              target={sleep.target}
              latency={sleep.prefs.latency}
              projected={weekOffset === 0 ? sleep.tonight.projected : null}
            />
          </div>
        </div>

        <dl className="grid grid-cols-2 border-t border-white/10 sm:grid-cols-4">
          <Stat label="Average night" value={stats.average != null ? hm(stats.average) : '—'} />
          <Stat label="At your goal" value={stats.count ? `${stats.met} of ${stats.count}` : '—'} />
          <Stat label="Short this week" value={stats.count ? (stats.debt ? hm(stats.debt) : 'None') : '—'} hint={stats.count ? 'added up across nights' : undefined} />
          <Stat
            label="Bedtimes vary by"
            value={stats.spread != null ? hm(stats.spread) : '—'}
            hint={stats.spread != null ? (stats.spread <= 45 ? 'steady' : stats.spread <= 90 ? 'drifting' : 'scattered') : undefined}
          />
        </dl>
      </section>

      <NightsList sleep={sleep} />
    </PageShell>
  );
};

const fmtDay = (date: Date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const Stat = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="border-white/10 px-5 py-4 [&:not(:first-child)]:border-l max-sm:[&:nth-child(3)]:border-l-0 max-sm:[&:nth-child(n+3)]:border-t">
    <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#9d98b8]">{label}</dt>
    <dd className="mt-1 text-lg font-semibold tabular-nums text-[#f6ecd6]">
      {value}
      {hint && <span className="block text-xs font-normal text-[#9d98b8] sm:ml-1.5 sm:inline">{hint}</span>}
    </dd>
  </div>
);

const SleepSettings = ({ sleep }: { sleep: SleepState }) => {
  const { prefs, wake, target } = sleep;
  const field = 'h-9 rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring';
  return (
    <Panel title="Your night" icon={SlidersHorizontal} description="What the plan is worked out from." className="lg:h-full">
      <div className="space-y-4 px-4 pb-4 sm:px-5">
        <label className="block">
          <span className="flex items-center justify-between text-sm font-medium text-foreground">
            Wake up at
            {prefs.wakeOverride && (
              <button type="button" onClick={() => saveSleepPrefs({ ...prefs, wakeOverride: null })} className="text-xs font-normal text-primary hover:underline">
                Learn it instead
              </button>
            )}
          </span>
          <input
            type="time"
            value={wake.time}
            onChange={(event) => event.target.value && saveSleepPrefs({ ...prefs, wakeOverride: event.target.value })}
            className={cn(field, 'mt-1.5 w-full')}
          />
          <span className="mt-1 block text-xs text-muted-foreground">{WAKE_SOURCE[wake.source]}</span>
        </label>

        <div>
          <span className="text-sm font-medium text-foreground">Sleep goal</span>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {[360, 420, 450, 480, 540].map((minutes) => (
              <button
                key={minutes}
                type="button"
                onClick={() => saveSleepPrefs({ ...prefs, targetOverride: minutes })}
                aria-pressed={target === minutes}
                className={cn(
                  'h-8 rounded-lg px-2.5 text-xs font-medium tabular-nums transition-colors',
                  target === minutes ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {hm(minutes)}
              </button>
            ))}
          </div>
          {!prefs.targetOverride && <span className="mt-1 block text-xs text-muted-foreground">From your profile.</span>}
        </div>

        <label className="block">
          <span className="flex items-center justify-between text-sm font-medium text-foreground">
            Time to fall asleep
            <span className="tabular-nums text-muted-foreground">{prefs.latency} min</span>
          </span>
          <input
            type="range"
            min={0}
            max={60}
            step={1}
            value={prefs.latency}
            onChange={(event) => saveSleepPrefs({ ...prefs, latency: Number(event.target.value) })}
            className="mt-2 w-full accent-[#e9c98a]"
          />
          <span className="mt-1 block text-xs text-muted-foreground">Taken off every night before it counts as sleep.</span>
        </label>
      </div>
    </Panel>
  );
};

/** Each night as a line, with its times editable in place. */
const NightsList = ({ sleep }: { sleep: SleepState }) => {
  const nights = [...sleep.nights].reverse().slice(0, 14);
  if (!nights.length) return null;
  const max = Math.max(sleep.target, ...nights.map((night) => Math.max(night.slept ?? 0, (night.main ?? 0) + night.napMinutes)));
  return (
    <Panel title="Nights" description="Tap a night to fix its times. Naps count toward the night they lead into.">
      <ul className="divide-y divide-border px-2 pb-2 sm:px-3">
        {nights.map((night) => (
          <NightRow key={night.evening.getTime()} night={night} sleep={sleep} max={max} />
        ))}
      </ul>
    </Panel>
  );
};

const NightRow = ({ night, sleep, max }: { night: Night; sleep: SleepState; max: number }) => {
  const [editing, setEditing] = useState(false);
  const [bed, setBed] = useState(night.signOff ? toTimeInput(night.signOff.start) : '23:00');
  const [up, setUp] = useState(night.wake ? toTimeInput(night.wake.start) : sleep.wake.time);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const met = night.slept != null && night.slept >= sleep.target;

  const save = async () => {
    setSaving(true);
    try {
      const [bh, bm] = bed.split(':').map(Number);
      const bedAt = new Date(night.evening);
      bedAt.setHours(bh, bm, 0, 0);
      // Before 5am is past midnight, so the next calendar day.
      if (bh < 5) bedAt.setDate(bedAt.getDate() + 1);
      const [uh, um] = up.split(':').map(Number);
      const upAt = addDays(night.evening, 1);
      upAt.setHours(uh, um, 0, 0);
      await logMarker('Sign-off', bedAt, sleep.markers);
      await logMarker('Wake-up', upAt, sleep.markers);
      setEditing(false);
      toast({ title: 'Night updated' });
    } catch (error) {
      toast({ title: 'Couldn’t save that', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const input = 'h-8 w-[6.5rem] rounded-md border border-border bg-background px-2 text-sm tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring';

  return (
    <li className="py-2.5">
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          className="flex flex-wrap items-center gap-2 px-2"
        >
          <span className="w-24 text-sm font-medium text-foreground">{nightLabel(night.evening)}</span>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Bed <input type="time" value={bed} onChange={(event) => setBed(event.target.value)} className={input} />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Up <input type="time" value={up} onChange={(event) => setUp(event.target.value)} className={input} />
          </label>
          <button type="submit" disabled={saving} className="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50">
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className="h-8 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground">
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="group flex w-full items-center gap-3 rounded-lg px-2 py-1 text-left hover:bg-accent/50">
          <span className="w-24 shrink-0 text-sm font-medium text-foreground">{nightLabel(night.evening)}</span>
          <span className="w-28 shrink-0 text-xs tabular-nums text-muted-foreground sm:w-36">
            {night.signOff ? at(night.signOff.start) : '—'} → {night.wake ? at(night.wake.start) : '—'}
            {night.naps.length > 0 && (
              <span className="block text-[11px] font-medium text-[#a8802f] dark:text-[#e9c98a]" title={night.naps.map(napSpan).join(', ')}>
                + {hm(night.napMinutes)} {night.naps.length > 1 ? `in ${night.naps.length} naps` : 'nap'}
              </span>
            )}
          </span>
          <span className="hidden h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted sm:flex">
            {night.main != null && (
              <span className={cn('block h-full', met ? 'bg-[#e9c98a]' : 'bg-[#6b6aa8]')} style={{ width: `${(night.main / max) * 100}%` }} />
            )}
            {night.napMinutes > 0 && (
              <span
                className={cn('block h-full', met ? 'bg-[#e9c98a]/60' : 'bg-[#6b6aa8]/50')}
                style={{ width: `${(night.napMinutes / max) * 100}%` }}
                title={`${hm(night.napMinutes)} of naps`}
              />
            )}
          </span>
          <span className={cn('ml-auto w-16 shrink-0 text-right text-sm font-semibold tabular-nums sm:ml-0', met ? 'text-[#c9a25a] dark:text-[#e9c98a]' : 'text-foreground')}>
            {night.slept != null ? hm(night.slept) : '—'}
          </span>
          <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </button>
      )}
    </li>
  );
};

const nightLabel = (evening: Date) => {
  const days = Math.round((eveningOf(new Date()).getTime() - evening.getTime()) / 86_400_000);
  if (days === 0) return 'Tonight';
  if (days === 1) return 'Last night';
  return evening.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};

const napSpan = (nap: Night['naps'][number]) => `${at(nap.start)}–${nap.end ? at(nap.end) : 'now'}`;

/**
 * A nap, or a few early hours before getting up again, logged as a time
 * entry. Entries named "Nap" or "Slept early", or tagged #sleep, count the
 * same way when they come from the timer or the calendar.
 */
const NapLogger = () => {
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * MINUTE);
  // Just past midnight, the last hour started yesterday.
  const [day, setDay] = useState(toDateInput(hourAgo));
  const [from, setFrom] = useState(toTimeInput(hourAgo));
  const [to, setTo] = useState(toTimeInput(now));
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const start = fromInputs(day, from);
  let end = fromInputs(day, to);
  // 22:30 → 01:00 runs past midnight.
  if (start && end && end <= start) end = addDays(end, 1);
  const minutes = start && end ? Math.round((end.getTime() - start.getTime()) / MINUTE) : 0;
  const valid = minutes >= 5 && minutes <= 14 * 60 && Boolean(start && start.getTime() <= Date.now());

  const save = async () => {
    if (!start || !end || !valid) return;
    setSaving(true);
    try {
      await logNap(start, end);
      toast({ title: `${hm(minutes)} nap logged`, description: 'Counted toward the night it leads into.' });
    } catch (error) {
      toast({ title: 'Couldn’t save that', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const input = 'h-9 min-w-0 rounded-lg border border-border bg-background px-2 text-sm tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring';
  const today = toDateInput(now);
  const yesterday = toDateInput(addDays(now, -1));

  return (
    <Panel title="Log a nap" icon={BedDouble} description="Or the few hours you slept early before getting up again.">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="px-4 pb-4 sm:px-5"
      >
        <div className="flex flex-wrap items-end gap-2 sm:gap-3">
          <div className="flex h-9 items-center gap-1" role="radiogroup" aria-label="Day">
            {[
              { value: today, label: 'Today' },
              { value: yesterday, label: 'Yesterday' },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={day === option.value}
                onClick={() => setDay(option.value)}
                className={cn(
                  'h-8 rounded-lg px-2.5 text-xs font-medium transition-colors',
                  day === option.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="grid min-w-[13rem] flex-1 grid-cols-2 gap-2 sm:max-w-[16rem]">
            <label className="grid gap-1 text-xs text-muted-foreground">
              From
              <input type="time" value={from} onChange={(event) => setFrom(event.target.value)} className={input} required />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              To
              <input type="time" value={to} onChange={(event) => setTo(event.target.value)} className={input} required />
            </label>
          </div>
          <button
            type="submit"
            disabled={!valid || saving}
            className="inline-flex h-9 w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50 sm:ml-auto sm:w-auto"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {valid ? `Log ${hm(minutes)} nap` : start && start.getTime() > Date.now() ? 'That hasn’t happened yet' : 'Pick a start and end'}
          </button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Time entries named <b className="font-medium text-foreground">Nap</b>, <b className="font-medium text-foreground">Slept - Nap</b> or{' '}
          <b className="font-medium text-foreground">Slept early</b>, or tagged <b className="font-medium text-foreground">#sleep</b>, count here too.
        </p>
      </form>
    </Panel>
  );
};
