import { useMemo } from 'react';
import { AlertTriangle, Check, DollarSign, Flag, Folder, Tag as TagIcon, Target } from 'lucide-react';
import { cn } from '../../lib/utils';
import { PriorityBadge } from '../TimeTracker/Pickers';
import {
  PRIORITY_LEVELS,
  PRIORITY_STYLE,
  isMarker,
  startOfDay,
  type Entry,
  type Goal,
  type Priority,
  type Project,
  type Tag,
} from '../TimeTracker/timerData';
import { compactDuration, solid, type CalendarFilter } from './calendarModel';

const sameFilter = (a: CalendarFilter, b: CalendarFilter) => Boolean(a && b && a.kind === b.kind && a.value === b.value);

const Card = ({ title, icon: Icon, children, aside }: { title: string; icon: typeof Flag; children: React.ReactNode; aside?: React.ReactNode }) => (
  <section className="rounded-2xl border border-border bg-card p-4">
    <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      <Icon className="h-3.5 w-3.5" />
      {title}
      {aside && <span className="ml-auto normal-case tracking-normal">{aside}</span>}
    </h2>
    {children}
  </section>
);

/**
 * What the visible days add up to, and where the time went: by priority, by
 * goal, by project and by tag. Each row filters the calendar to just that.
 */
export const PeriodSummary = ({
  label,
  days,
  entries,
  now,
  dailyGoalMinutes,
  projects,
  tags,
  goals,
  filter,
  onFilter,
}: {
  label: string;
  days: Date[];
  entries: Entry[];
  now: Date;
  dailyGoalMinutes: number;
  projects: Project[];
  tags: Tag[];
  goals: Goal[];
  filter: CalendarFilter;
  onFilter: (filter: CalendarFilter) => void;
}) => {
  const stats = useMemo(() => {
    const work = entries.filter((entry) => !isMarker(entry));
    const seconds = (entry: Entry) => Math.max(0, ((entry.end ?? now).getTime() - entry.start.getTime()) / 1000);
    const total = work.reduce((sum, entry) => sum + seconds(entry), 0);
    const billable = work.filter((entry) => entry.billable).reduce((sum, entry) => sum + seconds(entry), 0);
    const activeDays = new Set(work.map((entry) => entry.start.toDateString())).size;

    const byPriority = new Map<Priority | null, number>();
    const byGoal = new Map<string, number>();
    const byProject = new Map<number | null, number>();
    const byTag = new Map<number, number>();
    for (const entry of work) {
      const value = seconds(entry);
      byPriority.set(entry.priority, (byPriority.get(entry.priority) ?? 0) + value);
      if (entry.linkedGoal) byGoal.set(entry.linkedGoal, (byGoal.get(entry.linkedGoal) ?? 0) + value);
      byProject.set(entry.projectId, (byProject.get(entry.projectId) ?? 0) + value);
      for (const tagId of entry.tagIds) byTag.set(tagId, (byTag.get(tagId) ?? 0) + value);
    }
    return { total, billable, activeDays, count: work.length, byPriority, byGoal, byProject, byTag };
  }, [entries, now]);

  // The daily goal, for each weekday so far (or the one day in Day view).
  const goalDays = days.filter(
    (day) => startOfDay(day).getTime() <= now.getTime() && (days.length === 1 || (day.getDay() !== 0 && day.getDay() !== 6)),
  ).length;
  const target = dailyGoalMinutes * 60 * goalDays;
  const ratio = target ? Math.min(1, stats.total / target) : 0;

  // Goals: the person's own list, plus anything entries were linked to that is not on it.
  const goalRows = useMemo(() => {
    const listed = goals.map((goal) => ({ title: goal.title, priority: goal.priority, seconds: stats.byGoal.get(goal.title) ?? 0 }));
    const extra = [...stats.byGoal.entries()]
      .filter(([title]) => !goals.some((goal) => goal.title === title))
      .map(([title, seconds]) => ({ title, priority: null as Priority | null, seconds }));
    return [...listed, ...extra];
  }, [goals, stats.byGoal]);
  const neglected = goalRows.filter((goal) => goal.seconds === 0 && (goal.priority === 'urgent' || goal.priority === 'high'));

  const projectRows = [...stats.byProject.entries()]
    .map(([id, seconds]) => {
      const project = projects.find((item) => item.id === id);
      return { id, name: project?.name ?? 'No project', color: solid(project?.color), seconds };
    })
    .sort((a, b) => b.seconds - a.seconds);
  const tagRows = [...stats.byTag.entries()]
    .map(([id, seconds]) => ({ id, name: tags.find((tag) => tag.id === id)?.name ?? 'tag', seconds }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 10);

  const toggle = (next: NonNullable<CalendarFilter>) => onFilter(sameFilter(filter, next) ? null : next);

  return (
    <div className="space-y-4">
      <Card title={label} icon={Check}>
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums text-foreground">{compactDuration(stats.total)}</span>
          {target > 0 && <span className="text-sm text-muted-foreground">of {compactDuration(target)}</span>}
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div className={cn('h-full rounded-full', ratio >= 1 ? 'bg-success' : 'bg-primary')} style={{ width: `${ratio * 100}%` }} />
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-muted/50 px-1 py-2">
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Per day</dt>
            <dd className="text-sm font-semibold tabular-nums text-foreground">
              {stats.activeDays ? compactDuration(stats.total / stats.activeDays) : '—'}
            </dd>
          </div>
          <div className="rounded-lg bg-muted/50 px-1 py-2">
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Billable</dt>
            <dd className="flex items-center justify-center gap-0.5 text-sm font-semibold tabular-nums text-foreground">
              <DollarSign className="h-3 w-3 text-success" />
              {stats.total ? `${Math.round((stats.billable / stats.total) * 100)}%` : '—'}
            </dd>
          </div>
          <div className="rounded-lg bg-muted/50 px-1 py-2">
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Entries</dt>
            <dd className="text-sm font-semibold tabular-nums text-foreground">{stats.count}</dd>
          </div>
        </dl>
      </Card>

      <Card title="By priority" icon={Flag}>
        {stats.total === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing tracked here yet.</p>
        ) : (
          <>
            <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {[...PRIORITY_LEVELS, null].map((level) => {
                const value = stats.byPriority.get(level) ?? 0;
                if (!value) return null;
                return (
                  <span
                    key={level ?? 'none'}
                    className={level ? PRIORITY_STYLE[level].dot : 'bg-muted-foreground/30'}
                    style={{ width: `${(value / stats.total) * 100}%` }}
                  />
                );
              })}
            </div>
            <ul className="mt-2 space-y-0.5">
              {[...PRIORITY_LEVELS, null].map((level) => {
                const value = stats.byPriority.get(level) ?? 0;
                if (!value) return null;
                const next = { kind: 'priority' as const, value: level, label: level ? PRIORITY_STYLE[level].label : 'No priority' };
                return (
                  <li key={level ?? 'none'}>
                    <button
                      type="button"
                      onClick={() => toggle(next)}
                      aria-pressed={sameFilter(filter, next)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-accent',
                        sameFilter(filter, next) && 'bg-accent',
                      )}
                    >
                      <span className={cn('h-2 w-2 rounded-full', level ? PRIORITY_STYLE[level].dot : 'bg-muted-foreground/40')} />
                      <span className={cn('flex-1 text-left', level ? PRIORITY_STYLE[level].text : 'text-muted-foreground')}>
                        {next.label}
                      </span>
                      <span className="tabular-nums text-muted-foreground">{compactDuration(value)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      <Card title="Goals" icon={Target}>
        {goalRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No goals yet. Set them in your profile, then link entries with <span className="font-mono text-xs">+goal</span>.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {goalRows.map((goal) => {
              const next = { kind: 'goal' as const, value: goal.title, label: goal.title };
              return (
                <li key={goal.title}>
                  <button
                    type="button"
                    onClick={() => toggle(next)}
                    aria-pressed={sameFilter(filter, next)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-accent',
                      sameFilter(filter, next) && 'bg-accent',
                    )}
                  >
                    <Target className={cn('h-3.5 w-3.5 shrink-0', goal.seconds ? 'text-success' : 'text-muted-foreground')} />
                    <span className="min-w-0 flex-1 truncate text-foreground">{goal.title}</span>
                    <PriorityBadge value={goal.priority} />
                    <span className={cn('shrink-0 whitespace-nowrap text-right tabular-nums', goal.seconds ? 'text-foreground' : 'text-muted-foreground')}>
                      {goal.seconds ? compactDuration(goal.seconds) : '0m'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {neglected.length > 0 && (
          <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning/10 p-2 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {neglected.length === 1
              ? `“${neglected[0].title}” is ${PRIORITY_STYLE[neglected[0].priority!].label.toLowerCase()} priority and got no time here.`
              : `${neglected.length} high-priority goals got no time here.`}
          </p>
        )}
      </Card>

      <Card title="Projects" icon={Folder}>
        {projectRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing tracked here yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {projectRows.map((row) => {
              const next = { kind: 'project' as const, value: row.id, label: row.name };
              return (
                <li key={row.id ?? 'none'}>
                  <button
                    type="button"
                    onClick={() => toggle(next)}
                    aria-pressed={sameFilter(filter, next)}
                    className={cn('w-full rounded-md px-1.5 py-1 text-left hover:bg-accent', sameFilter(filter, next) && 'bg-accent')}
                  >
                    <span className="flex items-center gap-2 text-sm">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                      <span className="min-w-0 flex-1 truncate text-foreground">{row.name}</span>
                      <span className="tabular-nums text-muted-foreground">{compactDuration(row.seconds)}</span>
                    </span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${(row.seconds / (stats.total || 1)) * 100}%`, backgroundColor: row.color }}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {tagRows.length > 0 && (
        <Card title="Tags" icon={TagIcon}>
          <div className="flex flex-wrap gap-1.5">
            {tagRows.map((row) => {
              const next = { kind: 'tag' as const, value: row.id, label: `#${row.name}` };
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => toggle(next)}
                  aria-pressed={sameFilter(filter, next)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs',
                    sameFilter(filter, next)
                      ? 'border-primary/50 bg-primary/15 text-primary'
                      : 'border-border text-foreground hover:bg-accent',
                  )}
                >
                  #{row.name}
                  <span className="tabular-nums text-muted-foreground">{compactDuration(row.seconds)}</span>
                </button>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
};
