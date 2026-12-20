import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clock, Moon, Pencil, Play, Plus, Sunrise, Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Skeleton } from '../ui/Skeleton';
import { ProjectPicker } from './Pickers';
import {
  NO_PROJECT_COLOR,
  clock,
  entrySeconds,
  findGaps,
  findOverlaps,
  formatClockDuration,
  formatDuration,
  isMarker,
  sameDay,
  type Entry,
  type Gap,
  type Project,
  type Tag,
} from './timerData';

type Item = { kind: 'entry'; entry: Entry; at: number } | { kind: 'gap'; gap: Gap; at: number };

const InlineName = ({ entry, onRename }: { entry: Entry; onRename: (entry: Entry, text: string) => void }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(entry.description);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setText(entry.description);
  }, [entry.description, editing]);
  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);

  const commit = () => {
    setEditing(false);
    const next = text.trim();
    if (next && next !== entry.description) onRename(entry, next);
    else setText(entry.description);
  };

  if (editing) {
    return (
      <input
        ref={ref}
        value={text}
        maxLength={255}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') {
            setText(entry.description);
            setEditing(false);
          }
        }}
        aria-label="Rename entry"
        className="h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      title="Click to rename"
      className="block max-w-full truncate rounded-md px-1 py-0.5 text-left text-sm font-medium text-foreground hover:bg-accent"
    >
      {entry.description}
    </button>
  );
};

export const EntryList = ({
  day,
  entries,
  projects,
  tags,
  now,
  loading,
  onAdd,
  onEdit,
  onContinue,
  onDelete,
  onRename,
  onProject,
  onFillGap,
}: {
  day: Date;
  entries: Entry[];
  projects: Project[];
  tags: Tag[];
  now: Date;
  loading: boolean;
  onAdd: () => void;
  onEdit: (entry: Entry) => void;
  onContinue: (entry: Entry) => void;
  onDelete: (entry: Entry) => void;
  onRename: (entry: Entry, text: string) => void;
  onProject: (entry: Entry, projectId: number | null) => void;
  onFillGap: (gap: Gap) => void;
}) => {
  const items = useMemo<Item[]>(() => {
    const list: Item[] = entries.map((entry) => ({ kind: 'entry', entry, at: entry.start.getTime() }));
    for (const gap of findGaps(entries, now)) list.push({ kind: 'gap', gap, at: gap.start.getTime() });
    return list.sort((a, b) => b.at - a.at);
  }, [entries, now]);
  const overlaps = useMemo(() => findOverlaps(entries, now), [entries, now]);
  const tagById = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const isToday = sameDay(day, now);
  const work = entries.filter((entry) => !isMarker(entry));
  const title = isToday
    ? 'Today'
    : day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section aria-label="Entries" className="rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-3 sm:px-4">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
          <p className="text-xs text-muted-foreground">
            {work.length === 0 ? 'No entries' : `${work.length} ${work.length === 1 ? 'entry' : 'entries'}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onAdd}
          title="Add time you forgot to track · A"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-semibold text-foreground hover:bg-accent"
        >
          <Plus className="h-3.5 w-3.5" />
          Add time
        </button>
      </div>

      {loading && entries.length === 0 ? (
        <div className="space-y-2 p-3 sm:p-4">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Clock className="h-5 w-5" />
          </span>
          <p className="text-sm font-medium text-foreground">
            {isToday ? 'Nothing tracked yet today' : 'Nothing tracked this day'}
          </p>
          <p className="max-w-xs text-xs text-muted-foreground">
            {isToday
              ? 'Type what you are doing above and press Enter. Forgot to start one? Add it here.'
              : 'If you worked, you can still add the time now.'}
          </p>
          <button
            type="button"
            onClick={onAdd}
            className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-3.5 w-3.5" />
            Add time
          </button>
        </div>
      ) : (
        <ul className="divide-y divide-border/70">
          {items.map((item) => {
            if (item.kind === 'gap') {
              const { gap } = item;
              return (
                <li key={`gap-${item.at}`}>
                  <button
                    type="button"
                    onClick={() => onFillGap(gap)}
                    className="group flex w-full items-center gap-3 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-warning/10 sm:px-4"
                  >
                    <span className="timeline-gap h-6 w-1 shrink-0 rounded-full border border-dashed border-warning/60" />
                    <span className="flex-1">
                      <span className="font-medium text-foreground/80">{formatDuration(gap.seconds)} untracked</span>
                      <span className="ml-1.5 tabular-nums">
                        {clock(gap.start)} – {clock(gap.end)}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-warning opacity-80 group-hover:opacity-100">
                      <Plus className="h-3.5 w-3.5" />
                      Fill it
                    </span>
                  </button>
                </li>
              );
            }

            const { entry } = item;
            if (isMarker(entry)) {
              const Icon = entry.description === 'Wake-up' ? Sunrise : Moon;
              return (
                <li key={entry.id} className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground sm:px-4">
                  <Icon className="h-3.5 w-3.5" />
                  <span>
                    {entry.description === 'Wake-up' ? 'Woke up' : 'Signed off'} at{' '}
                    <span className="font-medium tabular-nums text-foreground">{clock(entry.start)}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onDelete(entry)}
                    aria-label={`Remove the ${entry.description} marker`}
                    className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-md opacity-60 hover:bg-destructive/10 hover:text-destructive hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            }

            const seconds = entrySeconds(entry, now.getTime());
            const entryTags = entry.tagIds.map((id) => tagById.get(id)).filter((tag): tag is Tag => Boolean(tag));
            return (
              <li
                key={entry.id}
                className={cn(
                  'group relative py-2 pl-4 pr-2 transition-colors sm:pl-5 sm:pr-3',
                  entry.running ? 'bg-primary/5' : 'hover:bg-accent/40',
                )}
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2 left-1.5 w-1 rounded-full"
                  style={{ backgroundColor: entry.projectColor || NO_PROJECT_COLOR }}
                />

                {/* What, how long, and what you can do with it */}
                <div className="flex min-w-0 items-center gap-1.5">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {entry.running ? (
                      <span className="flex min-w-0 items-center gap-2 px-1 py-0.5">
                        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                          <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
                        </span>
                        <span className="truncate text-sm font-medium text-foreground">{entry.description}</span>
                      </span>
                    ) : (
                      <InlineName entry={entry} onRename={onRename} />
                    )}
                    {overlaps.has(entry.id) && (
                      <span title="Overlaps the entry before it" className="shrink-0 text-warning">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span className="sr-only">Overlaps the entry before it</span>
                      </span>
                    )}
                  </div>

                  {!entry.running && (
                    <div className="flex shrink-0 items-center md:opacity-0 md:transition-opacity md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => onContinue(entry)}
                        aria-label={`Continue “${entry.description}”`}
                        title="Continue"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-primary hover:bg-primary/10"
                      >
                        <Play className="h-4 w-4 fill-current" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(entry)}
                        aria-label={`Edit “${entry.description}”`}
                        title="Edit"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(entry)}
                        aria-label={`Delete “${entry.description}”`}
                        title="Delete"
                        className="hidden h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:inline-flex"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                  <span
                    className={cn(
                      'shrink-0 font-mono text-sm font-semibold tabular-nums',
                      entry.running ? 'text-primary' : 'text-foreground',
                    )}
                  >
                    {formatClockDuration(seconds)}
                  </span>
                </div>

                {/* Where it belongs and when */}
                <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                  {entry.running ? (
                    <span className="inline-flex h-7 items-center gap-1.5 px-1.5 text-xs text-muted-foreground">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.projectColor || NO_PROJECT_COLOR }} />
                      {entry.projectName || 'No project'}
                    </span>
                  ) : (
                    <ProjectPicker
                      projects={projects}
                      value={entry.projectId}
                      onChange={(id) => onProject(entry, id)}
                      className="h-7 max-w-[12rem] border-transparent px-1.5 text-xs hover:border-border"
                    />
                  )}
                  {entryTags.map((tag) => (
                    <span
                      key={tag.id}
                      className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-px text-[10px] font-medium text-muted-foreground"
                    >
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color || NO_PROJECT_COLOR }} />
                      {tag.name}
                    </span>
                  ))}
                  {entry.billable && (
                    <span className="rounded-md bg-success/15 px-1.5 py-0.5 text-[10px] font-bold text-success" title="Billable">
                      $ billable
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onEdit(entry)}
                    disabled={entry.running}
                    className="ml-auto whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground hover:bg-accent hover:text-foreground disabled:hover:bg-transparent"
                    title={entry.running ? undefined : 'Change the times'}
                  >
                    {clock(entry.start)} – {entry.end ? clock(entry.end) : 'now'}
                  </button>
                </div>
                {entry.notes && <p className="mt-0.5 truncate px-1.5 text-xs text-muted-foreground">{entry.notes}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
