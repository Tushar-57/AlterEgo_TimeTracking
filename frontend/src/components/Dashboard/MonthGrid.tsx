import { Plus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { sameDay, startOfDay, type Entry } from '../TimeTracker/timerData';
import { compactDuration, dayTotalSeconds, entriesOnDay, solid } from './calendarModel';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * A month at a glance: how much each day held, split by project, and its first
 * few entries. A day opens in the Day view; + adds time on it.
 */
export const MonthGrid = ({
  days,
  month,
  entries,
  now,
  dailyGoalMinutes,
  dimmed,
  onOpenDay,
  onAdd,
  onOpen,
}: {
  days: Date[];
  month: number;
  entries: Entry[];
  now: Date;
  dailyGoalMinutes: number;
  dimmed: (entry: Entry) => boolean;
  onOpenDay: (day: Date) => void;
  onAdd: (day: Date) => void;
  onOpen: (entry: Entry) => void;
}) => {
  const totals = days.map((day) => dayTotalSeconds(entries, day, now));
  const scale = Math.max(dailyGoalMinutes * 60, ...totals, 1);

  return (
    <div className="flex h-full min-h-[36rem] flex-col">
      <div className="grid grid-cols-7 border-b border-border">
        {WEEKDAYS.map((label) => (
          <div key={label} className="px-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </div>
        ))}
      </div>
      <div className="grid flex-1 auto-rows-fr grid-cols-7">
        {days.map((day, index) => {
          const inMonth = day.getMonth() === month;
          const isToday = sameDay(day, now);
          const future = startOfDay(day).getTime() > now.getTime();
          const list = entriesOnDay(entries, day, now);
          const total = totals[index];
          const met = dailyGoalMinutes > 0 && total / 60 >= dailyGoalMinutes;

          // Time per project, for the bar.
          const byProject = new Map<string, { color: string; seconds: number }>();
          for (const entry of list) {
            const key = String(entry.projectId ?? 'none');
            const seconds = Math.max(0, ((entry.end ?? now).getTime() - entry.start.getTime()) / 1000);
            const current = byProject.get(key) ?? { color: solid(entry.projectColor), seconds: 0 };
            current.seconds += seconds;
            byProject.set(key, current);
          }
          const projectSum = [...byProject.values()].reduce((sum, item) => sum + item.seconds, 0) || 1;

          return (
            <div
              key={day.toDateString()}
              className={cn(
                'group relative flex min-h-[6.5rem] min-w-0 flex-col gap-1 border-b border-r border-border p-1.5 [&:nth-child(7n)]:border-r-0',
                !inMonth && 'bg-muted/30',
                isToday && 'bg-primary/[0.06]',
              )}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onOpenDay(day)}
                  aria-label={`Open ${day.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`}
                  className={cn(
                    'flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold hover:bg-accent',
                    isToday ? 'bg-primary text-primary-foreground hover:bg-primary/90' : inMonth ? 'text-foreground' : 'text-muted-foreground/60',
                  )}
                >
                  {day.getDate()}
                </button>
                {total > 0 && (
                  <span className={cn('text-[11px] font-medium tabular-nums', met ? 'text-success' : 'text-muted-foreground')}>
                    {compactDuration(total)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onAdd(day)}
                  aria-label={`Add time on ${day.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`}
                  className="ml-auto rounded p-0.5 text-muted-foreground opacity-0 transition hover:bg-accent hover:text-foreground focus:opacity-100 group-hover:opacity-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {total > 0 && (
                <div
                  className="flex h-1.5 overflow-hidden rounded-full bg-muted"
                  style={{ width: `${Math.max(12, (total / scale) * 100)}%` }}
                  aria-hidden="true"
                >
                  {[...byProject.values()].map((item, itemIndex) => (
                    <span key={itemIndex} style={{ width: `${(item.seconds / projectSum) * 100}%`, backgroundColor: item.color }} />
                  ))}
                </div>
              )}

              <div className="min-h-0 space-y-0.5 overflow-hidden">
                {list.slice(0, 3).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpen(entry)}
                    className={cn(
                      'flex w-full min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] hover:bg-accent',
                      dimmed(entry) && 'opacity-30',
                    )}
                    title={entry.description}
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: solid(entry.projectColor) }} />
                    <span className={cn('truncate', entry.running ? 'font-semibold text-foreground' : 'text-foreground/90')}>
                      {entry.description}
                    </span>
                  </button>
                ))}
                {list.length > 3 && (
                  <button
                    type="button"
                    onClick={() => onOpenDay(day)}
                    className="px-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    +{list.length - 3} more
                  </button>
                )}
                {list.length === 0 && !future && inMonth && !isToday && (
                  <span className="block px-1 text-[10px] text-muted-foreground/60">—</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
