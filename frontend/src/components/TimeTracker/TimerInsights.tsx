import { useMemo, useState } from 'react';
import { Check, Moon, Pencil, Play, Sunrise } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Popover, ProjectDot } from './Pickers';
import type { Suggestion } from './TrackerBar';
import {
  NO_PROJECT_COLOR,
  clock,
  coveredSeconds,
  entrySeconds,
  findGaps,
  formatDuration,
  isMarker,
  sameDay,
  type Entry,
  type Project,
} from './timerData';

const Card = ({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) => (
  <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {action}
    </div>
    {children}
  </section>
);

/* ------------------------------------------------------------------ */

const GOAL_CHOICES = [2, 4, 5, 6, 7, 8];

export const DaySummary = ({
  day,
  entries,
  now,
  goalMinutes,
  onGoalChange,
}: {
  day: Date;
  entries: Entry[];
  now: Date;
  goalMinutes: number;
  onGoalChange: (minutes: number) => void;
}) => {
  const [goalOpen, setGoalOpen] = useState(false);
  const work = entries.filter((entry) => !isMarker(entry));
  const total = coveredSeconds(entries, now);
  const goal = Math.max(60, goalMinutes * 60);
  const progress = Math.min(1, total / goal);
  const met = total >= goal;
  const billable = work.filter((entry) => entry.billable).reduce((sum, entry) => sum + entrySeconds(entry, now.getTime()), 0);
  const longest = work.reduce((max, entry) => Math.max(max, entrySeconds(entry, now.getTime())), 0);
  const first = work.length ? work.reduce((min, entry) => (entry.start < min ? entry.start : min), work[0].start) : null;
  const untracked = findGaps(entries, now).reduce((sum, gap) => sum + gap.seconds, 0);
  const isToday = sameDay(day, now);

  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  return (
    <Card
      title={isToday ? 'Today' : day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
      action={
        <Popover
          open={goalOpen}
          onOpenChange={setGoalOpen}
          align="end"
          className="w-56"
          trigger={
            <button
              type="button"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              Goal {formatDuration(goal)}
              <Pencil className="h-3 w-3" />
            </button>
          }
        >
          <p className="px-1 pb-2 text-xs font-semibold text-foreground">Daily goal</p>
          <div className="grid grid-cols-3 gap-1.5">
            {GOAL_CHOICES.map((hours) => (
              <button
                key={hours}
                type="button"
                onClick={() => {
                  onGoalChange(hours * 60);
                  setGoalOpen(false);
                }}
                className={cn(
                  'h-8 rounded-lg border text-xs font-medium',
                  goalMinutes === hours * 60 ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent',
                )}
              >
                {hours}h
              </button>
            ))}
          </div>
          <p className="mt-2 px-1 text-[11px] text-muted-foreground">A rough aim, not a rule. The week bars mark it.</p>
        </Popover>
      }
    >
      <div className="flex items-center gap-4">
        <div className="relative h-28 w-28 shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="9" className="stroke-muted" />
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
              className={cn('transition-[stroke-dashoffset] duration-700', met ? 'stroke-success' : 'stroke-primary')}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {met ? <Check className="mb-0.5 h-4 w-4 text-success" /> : null}
            <span className="text-lg font-bold tabular-nums text-foreground">{formatDuration(total)}</span>
            <span className="text-[11px] text-muted-foreground">{Math.round(progress * 100)}%</span>
          </div>
        </div>
        <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
          <div>
            <dt className="text-muted-foreground">Started</dt>
            <dd className="font-semibold tabular-nums text-foreground">{first ? clock(first) : '–'}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Entries</dt>
            <dd className="font-semibold tabular-nums text-foreground">{work.length}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Longest</dt>
            <dd className="font-semibold tabular-nums text-foreground">{longest ? formatDuration(longest) : '–'}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Billable</dt>
            <dd className="font-semibold tabular-nums text-foreground">{billable ? formatDuration(billable) : '–'}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted-foreground">Untracked between entries</dt>
            <dd className={cn('font-semibold tabular-nums', untracked ? 'text-warning' : 'text-foreground')}>
              {untracked ? formatDuration(untracked) : 'None'}
            </dd>
          </div>
        </dl>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {met
          ? 'Goal reached. Anything more is a bonus.'
          : total === 0
            ? isToday
              ? 'One small timer is enough to get going.'
              : 'Nothing tracked this day.'
            : isToday
              ? `${formatDuration(goal - total)} to your goal.`
              : `${formatDuration(goal - total)} short of your goal.`}
      </p>
    </Card>
  );
};

/* ------------------------------------------------------------------ */

export const ProjectSplit = ({ entries, now }: { entries: Entry[]; now: Date }) => {
  const rows = useMemo(() => {
    const byProject = new Map<string, { name: string; color: string; seconds: number }>();
    for (const entry of entries) {
      if (isMarker(entry)) continue;
      const key = String(entry.projectId ?? 'none');
      const row = byProject.get(key) ?? {
        name: entry.projectName || 'No project',
        color: entry.projectColor || NO_PROJECT_COLOR,
        seconds: 0,
      };
      row.seconds += entrySeconds(entry, now.getTime());
      byProject.set(key, row);
    }
    return [...byProject.values()].sort((a, b) => b.seconds - a.seconds);
  }, [entries, now]);
  const total = rows.reduce((sum, row) => sum + row.seconds, 0);
  if (rows.length === 0) return null;

  return (
    <Card title="Where it went">
      <div className="mb-3 flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {rows.map((row) => (
          <span key={row.name} style={{ width: `${(row.seconds / total) * 100}%`, backgroundColor: row.color }} />
        ))}
      </div>
      <ul className="space-y-1.5">
        {rows.map((row) => (
          <li key={row.name} className="flex items-center gap-2 text-sm">
            <ProjectDot color={row.color} />
            <span className="min-w-0 flex-1 truncate text-foreground">{row.name}</span>
            <span className="tabular-nums text-muted-foreground">{Math.round((row.seconds / total) * 100)}%</span>
            <span className="w-16 text-right font-medium tabular-nums text-foreground">{formatDuration(row.seconds)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
};

/* ------------------------------------------------------------------ */

export const PickUpAgain = ({
  suggestions,
  projects,
  onStart,
}: {
  suggestions: Suggestion[];
  projects: Project[];
  onStart: (item: Suggestion) => void;
}) => {
  if (suggestions.length === 0) return null;
  return (
    <Card title="Pick up again">
      <ul className="-mx-1.5 space-y-0.5">
        {suggestions.slice(0, 5).map((item) => {
          const project = projects.find((candidate) => candidate.id === item.projectId);
          return (
            <li key={`${item.description}-${item.projectId}`}>
              <button
                type="button"
                onClick={() => onStart(item)}
                className="group flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-accent"
              >
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                  <Play className="ml-px h-3 w-3 fill-current" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{item.description}</span>
                  <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <ProjectDot color={project?.color} className="h-1.5 w-1.5" />
                    {project?.name || 'No project'}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
};

/* ------------------------------------------------------------------ */

export const DayMarkers = ({
  todayEntries,
  busy,
  onRecord,
}: {
  todayEntries: Entry[];
  busy: 'Wake-up' | 'Sign-off' | null;
  onRecord: (kind: 'Wake-up' | 'Sign-off') => void;
}) => {
  const wake = todayEntries.find((entry) => entry.description === 'Wake-up');
  const off = todayEntries.find((entry) => entry.description === 'Sign-off');
  const button = (kind: 'Wake-up' | 'Sign-off', existing: Entry | undefined) => {
    const Icon = kind === 'Wake-up' ? Sunrise : Moon;
    return (
      <button
        type="button"
        onClick={() => onRecord(kind)}
        disabled={busy !== null}
        className={cn(
          'flex flex-1 items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60',
          existing ? 'border-border bg-muted/50 hover:bg-accent' : 'border-dashed border-border hover:border-solid hover:bg-accent',
        )}
      >
        <Icon className={cn('h-4 w-4 shrink-0', existing ? 'text-primary' : 'text-muted-foreground')} />
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-foreground">{kind === 'Wake-up' ? 'Woke up' : 'Signed off'}</span>
          <span className="block text-[11px] text-muted-foreground">
            {busy === kind ? 'Saving…' : existing ? `${clock(existing.start)} · tap to update` : 'Tap to log now'}
          </span>
        </span>
      </button>
    );
  };
  return (
    <Card title="Day markers">
      <div className="flex gap-2">
        {button('Wake-up', wake)}
        {button('Sign-off', off)}
      </div>
    </Card>
  );
};
