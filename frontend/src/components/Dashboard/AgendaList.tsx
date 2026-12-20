import { Copy, DollarSign, Pencil, Play, Plus, Target, Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { PriorityBadge } from '../TimeTracker/Pickers';
import { sameDay, startOfDay, type Entry, type Project, type Tag } from '../TimeTracker/timerData';
import { compactDuration, dayTotalSeconds, entriesOnDay, solid, timeLabel } from './calendarModel';

const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

/** The visible days as a plain list: the fastest view to scan, and the one that works best on a phone. */
export const AgendaList = ({
  days,
  entries,
  now,
  projects,
  tags,
  highlightId,
  dimmed,
  onAdd,
  onOpen,
  onContinue,
  onDuplicate,
  onDelete,
}: {
  days: Date[];
  entries: Entry[];
  now: Date;
  projects: Project[];
  tags: Tag[];
  highlightId: number | null;
  dimmed: (entry: Entry) => boolean;
  onAdd: (day: Date) => void;
  onOpen: (entry: Entry) => void;
  onContinue: (entry: Entry) => void;
  onDuplicate: (entry: Entry) => void;
  onDelete: (entry: Entry) => void;
}) => {
  const visible = days.filter((day) => startOfDay(day).getTime() <= now.getTime() || entriesOnDay(entries, day, now).length > 0);
  const ordered = [...visible].reverse();

  if (ordered.length === 0) {
    return <p className="p-6 text-center text-sm text-muted-foreground">This week hasn’t started yet.</p>;
  }

  return (
    <div className="h-full overflow-y-auto">
      {ordered.map((day) => {
        const list = entriesOnDay(entries, day, now).reverse();
        const total = dayTotalSeconds(entries, day, now);
        const isToday = sameDay(day, now);
        return (
          <section key={day.toDateString()} className="border-b border-border last:border-b-0">
            <header className="sticky top-0 z-10 flex items-center gap-2 bg-card/95 px-4 py-2 backdrop-blur">
              <h3 className={cn('text-sm font-semibold', isToday ? 'text-primary' : 'text-foreground')}>
                {isToday ? 'Today' : day.toLocaleDateString(undefined, { weekday: 'long' })}
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
              </h3>
              <span className="ml-auto text-xs font-medium tabular-nums text-muted-foreground">
                {total ? compactDuration(total) : 'nothing tracked'}
              </span>
              <button
                type="button"
                onClick={() => onAdd(day)}
                aria-label={`Add time on ${day.toLocaleDateString(undefined, { weekday: 'long' })}`}
                className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Plus className="h-4 w-4" />
              </button>
            </header>
            {list.length > 0 && (
              <ul className="px-2 pb-2">
                {list.map((entry) => {
                  const project = projects.find((item) => item.id === entry.projectId);
                  const tagNames = entry.tagIds.map((id) => tags.find((tag) => tag.id === id)?.name).filter(Boolean);
                  const seconds = Math.round(((entry.end ?? now).getTime() - entry.start.getTime()) / 1000);
                  return (
                    <li
                      key={entry.id}
                      className={cn(
                        'group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent/50',
                        highlightId === entry.id && 'bg-primary/10 ring-1 ring-primary/40',
                        dimmed(entry) && 'opacity-30',
                      )}
                    >
                      <span className="h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: solid(entry.projectColor) }} />
                      <button type="button" onClick={() => onOpen(entry)} className="min-w-0 flex-1 text-left">
                        <span className="flex items-center gap-1.5">
                          {entry.running && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-destructive" />}
                          <span className="truncate text-sm font-medium text-foreground">{entry.description}</span>
                          <PriorityBadge value={entry.priority} />
                        </span>
                        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="tabular-nums">
                            {timeLabel(minutesOf(entry.start))} – {entry.end ? timeLabel(minutesOf(entry.end)) : 'now'}
                          </span>
                          {project && <span className="truncate">· {project.name}</span>}
                          {tagNames.length > 0 && <span className="truncate">· {tagNames.map((name) => `#${name}`).join(' ')}</span>}
                          {entry.linkedGoal && (
                            <span className="inline-flex min-w-0 items-center gap-0.5 text-success">
                              <Target className="h-3 w-3 shrink-0" />
                              <span className="truncate">{entry.linkedGoal}</span>
                            </span>
                          )}
                          {entry.billable && <DollarSign className="h-3 w-3 shrink-0 text-success" aria-label="Billable" />}
                        </span>
                      </button>
                      <span className="hidden items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 sm:flex">
                        <RowAction label="Track again" onClick={() => onContinue(entry)} disabled={entry.running}>
                          <Play className="h-3.5 w-3.5" />
                        </RowAction>
                        <RowAction label="Duplicate" onClick={() => onDuplicate(entry)} disabled={entry.running}>
                          <Copy className="h-3.5 w-3.5" />
                        </RowAction>
                        <RowAction label="Edit" onClick={() => onOpen(entry)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </RowAction>
                        <RowAction label="Delete" onClick={() => onDelete(entry)} disabled={entry.running} danger>
                          <Trash2 className="h-3.5 w-3.5" />
                        </RowAction>
                      </span>
                      <span className="w-14 shrink-0 text-right font-mono text-sm tabular-nums text-foreground">
                        {compactDuration(seconds)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
};

const RowAction = ({
  label,
  onClick,
  children,
  disabled,
  danger,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
  danger?: boolean;
}) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className={cn(
      'rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30',
      danger && 'hover:bg-destructive/10 hover:text-destructive',
    )}
  >
    {children}
  </button>
);
