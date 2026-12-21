import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  CalendarDays,
  Clock3,
  DollarSign,
  Download,
  Flame,
  FolderOpen,
  Search,
  Sparkles,
  Target,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../ui';
import { PriorityBadge } from '../TimeTracker/Pickers';
import {
  PRIORITY_STYLE,
  entrySeconds,
  formatDuration,
  loadPrefs,
  sameDay,
  type Entry,
  type Priority,
  type Project,
  type Tag,
} from '../TimeTracker/timerData';
import { solid } from '../Dashboard/calendarModel';
import { Dot, LoadError, LoadingBody, NothingTracked, PageShell, PageTitle, Panel, PeriodBar, Segmented, ShareBars, StatCard } from './kit';
import {
  clientOf,
  daysOf,
  downloadCsv,
  entriesCsv,
  fileStamp,
  groupRows,
  NO_CLIENT,
  NO_PROJECT,
  percentChange,
  secondsOf,
  spanRange,
  SWATCHES,
  type Range,
  usePeriod,
  useWorkspaceData,
} from './workspaceData';

type GroupBy = 'project' | 'client' | 'tag' | 'goal' | 'priority' | 'activity';
type Key = { key: string; label: string; color: string };
type Filter = { group: GroupBy; key: string; label: string } | null;

const GROUP_LABELS: Record<GroupBy, string> = {
  project: 'Project',
  client: 'Client',
  tag: 'Tag',
  goal: 'Goal',
  priority: 'Priority',
  activity: 'Activity',
};

const PRIORITY_COLOR: Record<Priority, string> = { urgent: '#ef4444', high: '#f59e0b', medium: '#6366f1', low: '#64748b' };
const NONE_COLOR = '#94a3b8';

const hashColor = (text: string) => {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return SWATCHES[hash % SWATCHES.length];
};

const keysFor = (group: GroupBy, projects: Project[], tags: Tag[]) => (entry: Entry): Key[] => {
  switch (group) {
    case 'project':
      return [
        {
          key: `p${entry.projectId ?? 0}`,
          label: entry.projectName && entry.projectName !== 'No Project' ? entry.projectName : NO_PROJECT,
          color: solid(entry.projectColor),
        },
      ];
    case 'client': {
      const client = clientOf(entry, projects);
      return [{ key: client || NO_CLIENT, label: client || NO_CLIENT, color: client ? hashColor(client) : NONE_COLOR }];
    }
    case 'tag': {
      const known = entry.tagIds.map((id) => tags.find((item) => item.id === id)).filter((tag): tag is Tag => Boolean(tag));
      if (known.length === 0) return [{ key: 'none', label: 'Untagged', color: NONE_COLOR }];
      return known.map((tag) => ({ key: String(tag.id), label: tag.name, color: solid(tag.color) }));
    }
    case 'goal':
      return entry.linkedGoal
        ? [{ key: entry.linkedGoal, label: entry.linkedGoal, color: hashColor(entry.linkedGoal) }]
        : [{ key: 'none', label: 'Not linked to a goal', color: NONE_COLOR }];
    case 'priority':
      return entry.priority
        ? [{ key: entry.priority, label: PRIORITY_STYLE[entry.priority].label, color: PRIORITY_COLOR[entry.priority] }]
        : [{ key: 'none', label: 'No priority', color: NONE_COLOR }];
    case 'activity': {
      const text = entry.description.trim() || 'Untitled';
      return [{ key: text.toLowerCase(), label: text, color: solid(entry.projectColor) }];
    }
  }
};

// ---------- charts ----------

const DayChart = ({
  entries,
  range,
  goalMinutes,
  selected,
  onSelect,
  now,
}: {
  entries: Entry[];
  range: Range;
  goalMinutes: number;
  selected: Date | null;
  onSelect: (day: Date | null) => void;
  now: number;
}) => {
  const days = useMemo(() => {
    return daysOf(range).map((day) => {
      const onDay = entries.filter((entry) => sameDay(entry.start, day));
      const byProject = new Map<string, { color: string; seconds: number; label: string }>();
      for (const entry of onDay) {
        const key = String(entry.projectId ?? 0);
        const row = byProject.get(key) ?? { color: solid(entry.projectColor), seconds: 0, label: entry.projectName || NO_PROJECT };
        row.seconds += entrySeconds(entry, now);
        byProject.set(key, row);
      }
      const segments = [...byProject.values()].sort((a, b) => b.seconds - a.seconds);
      return { day, seconds: segments.reduce((sum, item) => sum + item.seconds, 0), segments };
    });
  }, [entries, range, now]);

  const goal = goalMinutes * 60;
  const max = Math.max(goal, ...days.map((day) => day.seconds), 1);
  const compact = days.length > 7;
  const today = new Date();

  return (
    <div>
      <div className="relative flex h-52 items-end gap-1 pt-5 sm:gap-1.5">
        {goal > 0 && (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-success/60"
            style={{ bottom: `calc((100% - 1.25rem) * ${goal / max})` }}
          >
            <span className="absolute -top-4 right-0 rounded bg-card px-1 text-[10px] font-medium text-success">
              Goal {formatDuration(goal)}
            </span>
          </div>
        )}
        {days.map(({ day, seconds, segments }) => {
          const isSelected = selected && sameDay(selected, day);
          const future = day > today && !sameDay(day, today);
          const label = day.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
          return (
            <button
              key={day.toISOString()}
              type="button"
              disabled={future}
              onClick={() => onSelect(isSelected ? null : day)}
              aria-pressed={Boolean(isSelected)}
              aria-label={`${label}: ${formatDuration(seconds)}`}
              title={`${label}\n${segments.map((item) => `${item.label}: ${formatDuration(item.seconds)}`).join('\n') || 'Nothing tracked'}`}
              className={cn(
                'group relative flex h-full min-w-0 flex-1 flex-col justify-end rounded-md transition-colors',
                isSelected ? 'bg-primary/10' : 'hover:bg-accent/50',
                selected && !isSelected && 'opacity-50',
              )}
            >
              {!compact && seconds > 0 && (
                <span className="mb-1 text-center text-[11px] font-medium tabular-nums text-muted-foreground">{formatDuration(seconds)}</span>
              )}
              <div
                className="mx-auto flex w-full max-w-[3rem] flex-col-reverse overflow-hidden rounded-md"
                style={{ height: seconds ? `${Math.max(3, (seconds / max) * 100)}%` : '3px' }}
              >
                {seconds === 0 ? (
                  <span className="h-full w-full bg-muted" />
                ) : (
                  segments.map((segment) => (
                    <span key={segment.label} style={{ height: `${(segment.seconds / seconds) * 100}%`, backgroundColor: segment.color }} />
                  ))
                )}
              </div>
            </button>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1 sm:gap-1.5">
        {days.map(({ day }) => {
          const isToday = sameDay(day, today);
          return (
            <span
              key={day.toISOString()}
              className={cn('min-w-0 flex-1 truncate text-center text-[10px] sm:text-xs', isToday ? 'font-semibold text-primary' : 'text-muted-foreground')}
            >
              {compact
                ? day.getDate() === 1 || day.getDay() === 1
                  ? day.getDate()
                  : ''
                : day.toLocaleDateString(undefined, { weekday: 'short' })}
            </span>
          );
        })}
      </div>
    </div>
  );
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Minutes worked in each hour of each weekday: when the work actually happens. */
const RhythmMap = ({ entries, now }: { entries: Entry[]; now: number }) => {
  const { grid, from, to, max } = useMemo(() => {
    const cells = Array.from({ length: 7 }, () => new Array(24).fill(0) as number[]);
    for (const entry of entries) {
      let cursor = entry.start.getTime();
      const end = entry.end?.getTime() ?? now;
      while (cursor < end) {
        const at = new Date(cursor);
        const nextHour = new Date(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours() + 1).getTime();
        const slice = Math.min(end, nextHour) - cursor;
        cells[(at.getDay() + 6) % 7][at.getHours()] += slice / 60_000;
        cursor = nextHour;
      }
    }
    let first = 24;
    let last = -1;
    cells.forEach((row) =>
      row.forEach((minutes, hour) => {
        if (minutes > 0) {
          first = Math.min(first, hour);
          last = Math.max(last, hour);
        }
      }),
    );
    return {
      grid: cells,
      from: Math.min(7, first),
      to: Math.max(21, last),
      max: Math.max(1, ...cells.flat()),
    };
  }, [entries, now]);

  const hours = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const label = (hour: number) => new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: 'numeric' });

  return (
    <div className="overflow-x-auto">
      <div className="inline-grid min-w-full gap-[3px]" style={{ gridTemplateColumns: `2.25rem repeat(${hours.length}, minmax(14px, 1fr))` }}>
        <span />
        {hours.map((hour) => (
          <span key={hour} className="text-center text-[10px] text-muted-foreground">
            {hour % 3 === 0 ? label(hour) : ''}
          </span>
        ))}
        {grid.map((row, day) => (
          <div key={WEEKDAYS[day]} className="contents">
            <span className="self-center text-[11px] text-muted-foreground">{WEEKDAYS[day]}</span>
            {hours.map((hour) => {
              const minutes = Math.round(row[hour]);
              const level = minutes / max;
              return (
                <span
                  key={hour}
                  title={`${WEEKDAYS[day]} ${label(hour)}: ${minutes ? `${minutes}m` : 'nothing'}`}
                  className="aspect-square rounded-[4px]"
                  style={{
                    backgroundColor: minutes ? `hsl(var(--primary) / ${0.15 + level * 0.85})` : 'hsl(var(--muted))',
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5 text-[10px] text-muted-foreground">
        Less
        {[0.15, 0.4, 0.65, 1].map((alpha) => (
          <span key={alpha} className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: `hsl(var(--primary) / ${alpha})` }} />
        ))}
        More
      </div>
    </div>
  );
};

// ---------- highlights ----------

const Highlights = ({ entries, now }: { entries: Entry[]; now: number }) => {
  const facts = useMemo(() => {
    if (entries.length === 0) return [];
    const withLength = entries.map((entry) => ({ entry, seconds: entrySeconds(entry, now) }));
    const longest = withLength.reduce((best, item) => (item.seconds > best.seconds ? item : best));
    const deep = withLength.filter((item) => item.seconds >= 50 * 60).length;
    const byDay = new Map<string, { day: Date; seconds: number }>();
    for (const item of withLength) {
      const key = item.entry.start.toDateString();
      const row = byDay.get(key) ?? { day: item.entry.start, seconds: 0 };
      row.seconds += item.seconds;
      byDay.set(key, row);
    }
    const busiest = [...byDay.values()].reduce((best, item) => (item.seconds > best.seconds ? item : best));
    const hours = new Array(24).fill(0) as number[];
    for (const item of withLength) hours[item.entry.start.getHours()] += item.seconds;
    const peak = hours.indexOf(Math.max(...hours));
    const average = withLength.reduce((sum, item) => sum + item.seconds, 0) / withLength.length;
    const peakLabel = `${new Date(2000, 0, 1, peak).toLocaleTimeString([], { hour: 'numeric' })}–${new Date(2000, 0, 1, peak + 1).toLocaleTimeString([], { hour: 'numeric' })}`;
    return [
      { icon: Trophy, label: 'Busiest day', value: busiest.day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }), hint: formatDuration(busiest.seconds) },
      { icon: Flame, label: 'Longest stretch', value: longest.entry.description || 'Untitled', hint: formatDuration(longest.seconds) },
      { icon: Zap, label: 'Deep-work blocks', value: `${deep}`, hint: 'sessions of 50 minutes or more' },
      { icon: Clock3, label: 'You usually start at', value: peakLabel, hint: 'the hour most of your time begins' },
      { icon: Sparkles, label: 'Typical session', value: formatDuration(average), hint: `${entries.length} sessions in all` },
    ];
  }, [entries, now]);

  return (
    <ul className="divide-y divide-border">
      {facts.map((fact) => (
        <li key={fact.label} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <fact.icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{fact.label}</p>
            <p className="truncate text-sm font-semibold text-foreground">{fact.value}</p>
            <p className="text-xs text-muted-foreground">{fact.hint}</p>
          </div>
        </li>
      ))}
    </ul>
  );
};

// ---------- entries ----------

const EntryLog = ({ entries, tags, now }: { entries: Entry[]; tags: Tag[]; now: number }) => {
  const groups = useMemo(() => {
    const map = new Map<string, { day: Date; entries: Entry[]; seconds: number }>();
    for (const entry of [...entries].sort((a, b) => b.start.getTime() - a.start.getTime())) {
      const key = entry.start.toDateString();
      const group = map.get(key) ?? { day: entry.start, entries: [], seconds: 0 };
      group.entries.push(entry);
      group.seconds += entrySeconds(entry, now);
      map.set(key, group);
    }
    return [...map.values()];
  }, [entries, now]);

  if (groups.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">No entries match.</p>;
  const time = (date: Date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.day.toDateString()}>
          <div className="mb-1 flex items-baseline justify-between border-b border-border pb-1">
            <p className="text-sm font-semibold text-foreground">
              {group.day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
            </p>
            <p className="text-xs font-medium tabular-nums text-muted-foreground">{formatDuration(group.seconds)}</p>
          </div>
          <ul>
            {group.entries.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 rounded-lg px-1 py-1.5 hover:bg-accent/40">
                <span className="h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: solid(entry.projectColor) }} />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-sm font-medium text-foreground">{entry.description || 'Untitled'}</p>
                    <PriorityBadge value={entry.priority} />
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {time(entry.start)} – {entry.end ? time(entry.end) : 'now'}
                    {entry.projectName && entry.projectName !== 'No Project' ? ` · ${entry.projectName}` : ''}
                    {entry.tagIds.length > 0 &&
                      ` · ${entry.tagIds
                        .map((id) => tags.find((tag) => tag.id === id)?.name)
                        .filter(Boolean)
                        .map((name) => `#${name}`)
                        .join(' ')}`}
                    {entry.linkedGoal ? ` · ◎ ${entry.linkedGoal}` : ''}
                  </p>
                </div>
                {entry.billable && <DollarSign className="h-3.5 w-3.5 shrink-0 text-success" aria-label="Billable" />}
                <span className="w-14 shrink-0 text-right text-sm font-medium tabular-nums text-foreground">
                  {formatDuration(entrySeconds(entry, now))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
};

// ---------- page ----------

export const ReportsPage = () => {
  const { span, setSpan, offset, setOffset } = usePeriod('alterego_reports_span');
  const range = useMemo(() => spanRange(span, offset), [span, offset]);
  const previous = useMemo(() => spanRange(span, offset - 1), [span, offset]);
  const { entries: all, previousEntries, projects, tags, state, reload } = useWorkspaceData(range, previous);
  const [groupBy, setGroupBy] = useState<GroupBy>('project');
  const [filter, setFilter] = useState<Filter>(null);
  const [day, setDay] = useState<Date | null>(null);
  const [search, setSearch] = useState('');
  const now = Date.now();
  const goalMinutes = loadPrefs().dailyGoal;

  const matches = (entry: Entry) => !filter || keysFor(filter.group, projects, tags)(entry).some((item) => item.key === filter.key);
  const entries = all.filter(matches);
  const before = previousEntries.filter(matches);

  const total = secondsOf(entries, now);
  const totalBefore = secondsOf(before, now);
  const billable = secondsOf(entries.filter((entry) => entry.billable), now);
  const goalLinked = secondsOf(entries.filter((entry) => entry.linkedGoal), now);
  const trackedDays = new Set(entries.map((entry) => entry.start.toDateString())).size;
  const perDay = trackedDays ? total / trackedDays : 0;
  const perDayBefore = (() => {
    const daysBefore = new Set(before.map((entry) => entry.start.toDateString())).size;
    return daysBefore ? totalBefore / daysBefore : 0;
  })();

  const rows = groupRows(entries, keysFor(groupBy, projects, tags), now);
  const unfiledHint = (() => {
    if (groupBy !== 'project' && groupBy !== 'client') return null;
    const none = groupBy === 'project' ? 'p0' : NO_CLIENT;
    const unfiled = rows.find((row) => row.key === none)?.seconds ?? 0;
    const sum = rows.reduce((acc, row) => acc + row.seconds, 0);
    if (!sum || unfiled / sum < 0.5) return null;
    const share = Math.round((unfiled / sum) * 100);
    return groupBy === 'project'
      ? {
          title: `${share}% of this time has no project`,
          body: 'Give entries a project and this shows where your hours really go.',
          action: projects.length ? 'Your projects' : 'Make a project',
          to: '/projects',
        }
      : {
          title: `${share}% of this time has no client`,
          body: 'Link projects to clients to see who your hours are for, and bill them.',
          action: 'Your clients',
          to: '/clients',
        };
  })();

  const logEntries = entries.filter((entry) => {
    if (day && !sameDay(entry.start, day)) return false;
    const text = search.trim().toLowerCase();
    if (!text) return true;
    const haystack = [entry.description, entry.projectName ?? '', entry.linkedGoal ?? '', ...entry.tagIds.map((id) => tags.find((tag) => tag.id === id)?.name ?? '')]
      .join(' ')
      .toLowerCase();
    return text.split(/\s+/).every((word) => haystack.includes(word));
  });

  const selectRow = (key: string) => {
    const row = rows.find((item) => item.key === key);
    if (!row) return;
    setFilter((current) => (current && current.group === groupBy && current.key === key ? null : { group: groupBy, key, label: row.label }));
  };

  return (
    <PageShell wide>
      <PageTitle
        icon={BarChart3}
        title="Reports"
        description="Where your time went, and how it compares with the period before."
        actions={
          <>
            <PeriodBar span={span} offset={offset} range={range} onSpan={setSpan} onOffset={(value) => { setOffset(value); setDay(null); }} />
            <Button
              variant="outline"
              className="gap-2"
              disabled={entries.length === 0}
              onClick={() => downloadCsv(entriesCsv(entries, projects, tags), `time-report-${fileStamp(range)}.csv`)}
            >
              <Download className="h-4 w-4" />
              CSV
            </Button>
          </>
        }
      />

      {filter && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Showing only</span>
          <span className="font-medium text-foreground">
            {GROUP_LABELS[filter.group]}: {filter.label}
          </span>
          <button type="button" onClick={() => setFilter(null)} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      )}

      {state === 'loading' ? (
        <LoadingBody />
      ) : state === 'error' ? (
        <LoadError onRetry={reload} />
      ) : all.length === 0 ? (
        <NothingTracked title="Nothing tracked in this period" description="Track time with the timer or drag it onto the calendar, and the report fills in here." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Tracked"
              icon={Clock3}
              accent="#6366f1"
              value={formatDuration(total)}
              change={percentChange(total, totalBefore)}
              hint={`${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} · ${formatDuration(totalBefore)} before`}
            />
            <StatCard
              label="Per tracked day"
              icon={CalendarDays}
              accent="#0ea5e9"
              value={formatDuration(perDay)}
              change={percentChange(perDay, perDayBefore)}
              hint={goalMinutes ? `goal ${formatDuration(goalMinutes * 60)} · ${trackedDays} day${trackedDays === 1 ? '' : 's'}` : `${trackedDays} days`}
            >
              {goalMinutes > 0 && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full', perDay >= goalMinutes * 60 ? 'bg-success' : 'bg-primary')}
                    style={{ width: `${Math.min(100, (perDay / (goalMinutes * 60)) * 100)}%` }}
                  />
                </div>
              )}
            </StatCard>
            <StatCard
              label="Billable"
              icon={DollarSign}
              accent="#10b981"
              value={total ? `${Math.round((billable / total) * 100)}%` : '0%'}
              hint={formatDuration(billable)}
            />
            <StatCard
              label="On your goals"
              icon={Target}
              accent="#f59e0b"
              value={total ? `${Math.round((goalLinked / total) * 100)}%` : '0%'}
              hint={`${formatDuration(goalLinked)} linked to a goal`}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Panel
              className="xl:col-span-2"
              title="Day by day"
              description={day ? 'Showing one day below. Click it again to see them all.' : 'Coloured by project. Click a day to see its entries.'}
            >
              <DayChart entries={entries} range={range} goalMinutes={goalMinutes} selected={day} onSelect={setDay} now={now} />
            </Panel>
            <Panel title="Highlights" icon={Sparkles}>
              <Highlights entries={entries} now={now} />
            </Panel>
          </div>

          <div className="grid gap-4 xl:grid-cols-5">
            <Panel
              className="xl:col-span-3"
              title="Breakdown"
              description="Click a row to narrow the whole report to it."
              actions={
                <div className="max-w-full overflow-x-auto">
                  <Segmented
                    size="sm"
                    label="Group by"
                    value={groupBy}
                    onChange={setGroupBy}
                    options={(Object.keys(GROUP_LABELS) as GroupBy[]).map((value) => ({ value, label: GROUP_LABELS[value] }))}
                  />
                </div>
              }
            >
              <ShareBars
                rows={rows.map((row) => ({ ...row, extra: `${row.count}×` }))}
                total={groupBy === 'tag' ? undefined : total}
                onSelect={selectRow}
                selected={filter?.group === groupBy ? filter.key : null}
                limit={8}
              />
              {unfiledHint && (
                <div className="mt-4 flex items-start gap-3 rounded-xl border border-dashed border-border bg-muted/30 p-3 text-sm">
                  <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground">{unfiledHint.title}</p>
                    <p className="text-xs text-muted-foreground">{unfiledHint.body}</p>
                  </div>
                  <Link to={unfiledHint.to} className="shrink-0 text-xs font-medium text-primary hover:underline">
                    {unfiledHint.action}
                  </Link>
                </div>
              )}
            </Panel>
            <Panel className="xl:col-span-2" title="When you work" description="Each square is one hour of the week.">
              <RhythmMap entries={entries} now={now} />
            </Panel>
          </div>

          <Panel
            title="Entries"
            description={
              day
                ? day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
                : `${logEntries.length} in this period`
            }
            actions={
              <div className="flex items-center gap-2">
                {day && (
                  <button type="button" onClick={() => setDay(null)} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                    <X className="h-3.5 w-3.5" />
                    All days
                  </button>
                )}
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search entries"
                    aria-label="Search entries"
                    className="h-8 w-44 rounded-lg border border-border bg-background pl-8 pr-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>
            }
          >
            <EntryLog entries={logEntries} tags={tags} now={now} />
          </Panel>

          <p className="text-center text-xs text-muted-foreground">
            ← and → step through {span === 'week' ? 'weeks' : 'months'}. Priority colours:{' '}
            {(['urgent', 'high', 'medium', 'low'] as Priority[]).map((level) => (
              <span key={level} className="mx-1 inline-flex items-center gap-1">
                <Dot color={PRIORITY_COLOR[level]} className="h-2 w-2" />
                {PRIORITY_STYLE[level].label}
              </span>
            ))}
          </p>
        </>
      )}
    </PageShell>
  );
};
