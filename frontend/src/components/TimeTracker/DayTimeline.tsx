import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import {
  NO_PROJECT_COLOR,
  addDays,
  clock,
  coveredSeconds,
  dayKey,
  findGaps,
  formatDuration,
  isMarker,
  sameDay,
  startOfDay,
  type Entry,
  type Gap,
} from './timerData';

/* ------------------------------------------------------------------ */
/* Week strip: seven days, each a bar of how much was tracked.          */
/* ------------------------------------------------------------------ */

/** "2:05" or "45m": short enough for a day column on a phone. */
const compactDuration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}` : `${minutes}m`;
};

export const WeekStrip = ({
  weekStart,
  selected,
  onSelect,
  onShiftWeek,
  entries,
  goalMinutes,
  now,
}: {
  weekStart: Date;
  selected: Date;
  onSelect: (day: Date) => void;
  onShiftWeek: (weeks: number) => void;
  entries: Entry[];
  goalMinutes: number;
  now: Date;
}) => {
  const days = useMemo(() => {
    const byDay = new Map<string, Entry[]>();
    for (const entry of entries) {
      const key = dayKey(entry.start);
      byDay.set(key, [...(byDay.get(key) ?? []), entry]);
    }
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(weekStart, index);
      return { date, seconds: coveredSeconds(byDay.get(dayKey(date)) ?? [], now) };
    });
  }, [entries, weekStart, now]);

  const weekSeconds = days.reduce((sum, day) => sum + day.seconds, 0);
  const goalSeconds = Math.max(1, goalMinutes * 60);
  const scale = Math.max(goalSeconds, ...days.map((day) => day.seconds));
  const today = startOfDay(now);
  const isThisWeek = sameDay(weekStart, addDays(today, -((today.getDay() + 6) % 7)));
  const lastDay = addDays(weekStart, 6);
  const label = `${weekStart.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${lastDay.toLocaleDateString(
    undefined,
    { day: 'numeric', month: 'short' },
  )}`;

  return (
    <section aria-label="This week" className="rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onShiftWeek(-1)}
            aria-label="Previous week"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <p className="min-w-[8.5rem] text-center text-sm font-semibold text-foreground">
            {isThisWeek ? 'This week' : label}
          </p>
          <button
            type="button"
            onClick={() => onShiftWeek(1)}
            disabled={isThisWeek}
            aria-label="Next week"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold tabular-nums text-foreground">{formatDuration(weekSeconds)}</span>
          <span className="hidden sm:inline"> tracked</span>
        </p>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2" role="tablist" aria-label="Days">
        {days.map(({ date, seconds }) => {
          const isSelected = sameDay(date, selected);
          const isToday = sameDay(date, today);
          const future = date.getTime() > today.getTime();
          const met = seconds >= goalSeconds;
          const height = seconds > 0 ? Math.max(6, Math.round((seconds / scale) * 100)) : 0;
          return (
            <button
              key={date.toISOString()}
              type="button"
              role="tab"
              aria-selected={isSelected}
              disabled={future}
              onClick={() => onSelect(date)}
              aria-label={`${date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}: ${formatDuration(seconds)}`}
              className={cn(
                'group flex flex-col items-center gap-1.5 rounded-xl px-1 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
                isSelected ? 'bg-primary/10 ring-1 ring-primary/40' : 'hover:bg-accent',
              )}
            >
              <span
                className={cn(
                  'text-[11px] font-semibold uppercase tracking-wide',
                  isToday ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {date.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3)}
              </span>
              <span className="relative flex h-12 w-full max-w-[2.25rem] items-end overflow-hidden rounded-md bg-muted sm:h-14">
                {/* The goal line. */}
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 border-t border-dashed border-foreground/20"
                  style={{ bottom: `${(goalSeconds / scale) * 100}%` }}
                />
                <span
                  className={cn(
                    'w-full rounded-md transition-[height] duration-500',
                    met ? 'bg-success' : isSelected ? 'bg-primary' : 'bg-primary/60 group-hover:bg-primary/80',
                  )}
                  style={{ height: `${height}%` }}
                />
              </span>
              <span
                className={cn(
                  'text-[11px] tabular-nums sm:text-xs',
                  seconds ? 'font-medium text-foreground' : 'text-muted-foreground/60',
                )}
              >
                {seconds ? compactDuration(seconds) : '–'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* Day timeline: where the day went, with the gaps left visible.        */
/* ------------------------------------------------------------------ */

const HOUR = 60 * 60 * 1000;

export const DayTimeline = ({
  day,
  entries,
  now,
  onEdit,
  onFillGap,
}: {
  day: Date;
  entries: Entry[];
  now: Date;
  onEdit: (entry: Entry) => void;
  onFillGap: (gap: Gap) => void;
}) => {
  const dayStart = startOfDay(day).getTime();
  const isToday = sameDay(day, now);
  const work = entries.filter((entry) => !isMarker(entry));
  const markers = entries.filter(isMarker);
  const gaps = useMemo(() => findGaps(entries, now), [entries, now]);

  // Show working hours, stretched to whatever was actually tracked.
  const { from, to } = useMemo(() => {
    let first = dayStart + 8 * HOUR;
    let last = dayStart + 19 * HOUR;
    for (const entry of entries) {
      first = Math.min(first, entry.start.getTime());
      last = Math.max(last, (entry.end ?? now).getTime());
    }
    if (isToday) last = Math.max(last, now.getTime() + HOUR / 2);
    const fromHour = Math.max(0, Math.floor((first - dayStart) / HOUR));
    const toHour = Math.min(24, Math.ceil((last - dayStart) / HOUR));
    return { from: dayStart + fromHour * HOUR, to: dayStart + Math.max(fromHour + 1, toHour) * HOUR };
  }, [entries, dayStart, isToday, now]);

  const span = to - from;
  const pct = (time: number) => `${Math.min(100, Math.max(0, ((time - from) / span) * 100))}%`;
  const width = (start: number, end: number) =>
    `${Math.max(0.4, ((Math.min(end, to) - Math.max(start, from)) / span) * 100)}%`;

  const hours = Math.round(span / HOUR);
  const step = hours > 16 ? 3 : hours > 9 ? 2 : 1;
  const ticks = Array.from({ length: Math.floor(hours / step) + 1 }, (_, index) => from + index * step * HOUR);

  return (
    <section aria-label="Timeline" className="rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Timeline</h2>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-3 rounded-sm bg-primary/70" aria-hidden="true" /> Tracked
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="timeline-gap h-2.5 w-3 rounded-sm border border-dashed border-warning/60" aria-hidden="true" />{' '}
            Untracked
          </span>
        </div>
      </div>

      <div className="relative h-12 rounded-lg bg-muted/60">
        {gaps.map((gap) => (
          <button
            key={gap.start.toISOString()}
            type="button"
            onClick={() => onFillGap(gap)}
            title={`Untracked ${formatDuration(gap.seconds)} · ${clock(gap.start)}–${clock(gap.end)} · click to fill`}
            aria-label={`Untracked ${formatDuration(gap.seconds)} from ${clock(gap.start)} to ${clock(gap.end)}. Add an entry`}
            className="timeline-gap absolute inset-y-1 rounded-md border border-dashed border-warning/60 transition-colors hover:bg-warning/20"
            style={{ left: pct(gap.start.getTime()), width: width(gap.start.getTime(), gap.end.getTime()) }}
          />
        ))}
        {work.map((entry) => {
          const end = (entry.end ?? now).getTime();
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onEdit(entry)}
              title={`${entry.description} · ${clock(entry.start)}–${entry.end ? clock(entry.end) : 'now'} · ${formatDuration(
                (end - entry.start.getTime()) / 1000,
              )}`}
              aria-label={`${entry.description}, ${clock(entry.start)} to ${entry.end ? clock(entry.end) : 'now'}`}
              className={cn(
                'absolute inset-y-1 min-w-[3px] overflow-hidden rounded-md text-left text-[10px] font-medium leading-tight text-white shadow-sm ring-1 ring-black/5 transition-transform hover:z-10 hover:-translate-y-0.5 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                entry.running && 'animate-pulse',
              )}
              style={{
                left: pct(entry.start.getTime()),
                width: width(entry.start.getTime(), end),
                backgroundColor: entry.projectColor || NO_PROJECT_COLOR,
              }}
            >
              <span className="block truncate px-1.5 pt-1">{entry.description}</span>
            </button>
          );
        })}
        {markers.map((marker) => (
          <span
            key={marker.id}
            title={`${marker.description} ${clock(marker.start)}`}
            className="absolute -top-1 bottom-0 w-px bg-foreground/40"
            style={{ left: pct(marker.start.getTime()) }}
          >
            <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-foreground/50" />
          </span>
        ))}
        {isToday && now.getTime() >= from && now.getTime() <= to && (
          <span
            aria-hidden="true"
            className="absolute -bottom-1 -top-1 w-0.5 rounded-full bg-destructive"
            style={{ left: pct(now.getTime()) }}
          >
            <span className="absolute -left-[3px] -top-1 h-2 w-2 rounded-full bg-destructive" />
          </span>
        )}
      </div>

      <div className="relative mt-1 h-4 text-[10px] text-muted-foreground">
        {ticks.map((tick, index) => (
          <span
            key={tick}
            className={cn('absolute tabular-nums', index === 0 ? '' : index === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2')}
            style={{ left: pct(tick) }}
          >
            {new Date(tick).toLocaleTimeString([], { hour: 'numeric' })}
          </span>
        ))}
      </div>

      {work.length === 0 && (
        <p className="mt-1 text-center text-xs text-muted-foreground">
          {isToday ? 'Your day fills in here as you track.' : 'Nothing tracked this day.'}
        </p>
      )}
    </section>
  );
};
