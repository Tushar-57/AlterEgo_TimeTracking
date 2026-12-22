import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { History, Loader2, Play, Square, Timer as TimerIcon, Trash2, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useToast } from '../../hooks/use-toast';
import { useNow } from '../../hooks/useNow';
import {
  discardRunningTimer,
  startTimer,
  stopTimer,
  updateRunningTimer,
  useActiveTimer,
} from '../../store/activeTimer';
import { BillableToggle, Popover, ProjectDot, ProjectPicker, TagPicker } from './Pickers';
import { setTimebox, useCurrentTimebox } from './timebox';
import {
  clock,
  formatClockDuration,
  formatDuration,
  loadDraft,
  saveDraft,
  toTimeInput,
  type Project,
  type Tag,
  type TrackerDraft,
} from './timerData';

export type Suggestion = {
  description: string;
  projectId: number | null;
  tagIds: number[];
  billable: boolean;
};

export type TrackerBarHandle = { focus: () => void; toggle: () => void };

const TIMEBOXES = [15, 25, 50, 90];

/** How far back "where I left off" is still a sensible start. */
const RESUME_WINDOW_MS = 12 * 60 * 60 * 1000;

type Props = {
  projects: Project[];
  tags: Tag[];
  onCreateTag: (name: string) => Promise<Tag | null>;
  suggestions: Suggestion[];
  /** When the last finished entry ended, for "start from where I left off". */
  lastEndedAt: Date | null;
};

export const TrackerBar = forwardRef<TrackerBarHandle, Props>(
  ({ projects, tags, onCreateTag, suggestions, lastEndedAt }, ref) => {
    const { toast } = useToast();
    const timer = useActiveTimer((state) => state.timer);
    const busy = useActiveTimer((state) => state.busy);
    const running = Boolean(timer);
    const now = useNow(true, 1000);
    const box = useCurrentTimebox();

    const [draft, setDraft] = useState<TrackerDraft>(loadDraft);
    const [startAt, setStartAt] = useState<Date | null>(null);
    const [pendingBox, setPendingBox] = useState<number | null>(null);
    const [name, setName] = useState('');
    const [missing, setMissing] = useState(false);
    const [listOpen, setListOpen] = useState(false);
    const [highlight, setHighlight] = useState(-1);
    const [startOpen, setStartOpen] = useState(false);
    const [discardOpen, setDiscardOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => saveDraft(draft), [draft]);

    // Keep the running name in step with the timer unless it is being typed in.
    useEffect(() => {
      if (timer && document.activeElement !== inputRef.current) setName(timer.description);
      if (!timer) setName('');
    }, [timer?.id, timer?.description]); // eslint-disable-line react-hooks/exhaustive-deps

    const fail = (message: string) =>
      toast({ title: 'That didn’t work', description: message, variant: 'destructive' });

    const matches = useMemo(() => {
      if (running) return [];
      const text = draft.description.trim().toLowerCase();
      const list = text
        ? suggestions.filter(
            (item) => item.description.toLowerCase().includes(text) && item.description.toLowerCase() !== text,
          )
        : suggestions;
      return list.slice(0, 6);
    }, [suggestions, draft.description, running]);

    const applySuggestion = (item: Suggestion) => {
      setDraft({ description: item.description, projectId: item.projectId, tagIds: item.tagIds, billable: item.billable });
      setListOpen(false);
      setHighlight(-1);
    };

    const start = async (override?: Suggestion) => {
      const source = override ?? draft;
      if (!source.description.trim()) {
        setMissing(true);
        inputRef.current?.focus();
        return;
      }
      const result = await startTimer(source.description, {
        projectId: source.projectId,
        tagIds: source.tagIds,
        billable: source.billable,
        startAt,
      });
      if (!result.ok) {
        fail(result.message);
        return;
      }
      const started = useActiveTimer.getState().timer;
      if (started && pendingBox) setTimebox(started.id, pendingBox);
      setDraft((previous) => ({ ...previous, description: '' }));
      setStartAt(null);
      setPendingBox(null);
      setListOpen(false);
      inputRef.current?.blur();
    };

    const stop = async () => {
      const result = await stopTimer();
      if (!result.ok) fail(result.message);
    };

    const commitName = async () => {
      if (!timer) return;
      const text = name.trim();
      if (!text) {
        setName(timer.description);
        return;
      }
      if (text === timer.description) return;
      const result = await updateRunningTimer({ description: text });
      if (!result.ok) fail(result.message);
    };

    const patchRunning = async (patch: Parameters<typeof updateRunningTimer>[0]) => {
      const result = await updateRunningTimer(patch);
      if (!result.ok) fail(result.message);
    };

    useImperativeHandle(ref, () => ({
      focus: () => inputRef.current?.focus(),
      toggle: () => {
        if (busy) return;
        if (useActiveTimer.getState().timer) void stop();
        else if (draft.description.trim()) void start();
        else inputRef.current?.focus();
      },
    }));

    const elapsed = timer
      ? Math.floor((now - timer.start.getTime()) / 1000)
      : startAt
        ? Math.max(0, Math.floor((now - startAt.getTime()) / 1000))
        : 0;

    const projectId = timer ? timer.projectId : draft.projectId;
    const tagIds = timer ? timer.tagIds : draft.tagIds;
    const billable = timer ? timer.billable : draft.billable;
    const project = projects.find((item) => item.id === projectId);
    const accent = project?.color || timer?.projectColor || null;

    const boxMinutes = timer ? box?.minutes ?? null : pendingBox;
    const boxProgress = timer && box ? Math.min(1, elapsed / (box.minutes * 60)) : 0;
    const boxLeft = timer && box ? box.minutes * 60 - elapsed : 0;

    const resumeFrom =
      lastEndedAt && now - lastEndedAt.getTime() < RESUME_WINDOW_MS && now - lastEndedAt.getTime() > 60_000
        ? lastEndedAt
        : null;

    /** Sets a start (idle: the backdate; running: the timer's own start) from a time of day. */
    const setStartFromTime = (value: string, base: Date) => {
      const match = value.match(/^(\d{1,2}):(\d{2})$/);
      if (!match) return;
      const next = new Date(base);
      next.setHours(Number(match[1]), Number(match[2]), 0, 0);
      if (next.getTime() > Date.now()) next.setDate(next.getDate() - 1);
      if (timer) void patchRunning({ start: next });
      else setStartAt(next);
    };

    const shiftStart = (minutes: number) => {
      const base = timer ? timer.start : new Date();
      const next = new Date(base.getTime() + minutes * 60_000);
      if (next.getTime() > Date.now()) {
        fail('The start can’t be in the future.');
        return;
      }
      if (timer) void patchRunning({ start: next });
      else setStartAt(next);
    };

    return (
      <section
        data-tour="timer"
        aria-label={running ? 'Running timer' : 'Start a timer'}
        className={cn(
          'relative z-20 rounded-2xl border bg-card shadow-sm transition-colors',
          running ? 'border-primary/40 shadow-[0_8px_30px_-12px_hsl(var(--primary)/0.45)]' : 'border-border',
        )}
      >
        {running && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-2xl opacity-[0.07]"
            style={{ background: `linear-gradient(120deg, ${accent || 'hsl(var(--primary))'} 0%, transparent 55%)` }}
          />
        )}

        <div className="relative flex flex-col gap-3 p-3 sm:p-4 lg:flex-row lg:items-center">
          {/* What */}
          <div className="relative min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              {running && (
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary" />
                </span>
              )}
              <input
                ref={inputRef}
                id="tracker-description"
                value={running ? name : draft.description}
                onChange={(event) => {
                  if (running) setName(event.target.value);
                  else {
                    setDraft((previous) => ({ ...previous, description: event.target.value }));
                    setListOpen(true);
                    setHighlight(-1);
                  }
                  setMissing(false);
                }}
                onFocus={() => !running && setListOpen(true)}
                onBlur={() => {
                  window.setTimeout(() => setListOpen(false), 120);
                  if (running) void commitName();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' && matches.length) {
                    event.preventDefault();
                    setListOpen(true);
                    setHighlight((index) => (index + 1) % matches.length);
                  } else if (event.key === 'ArrowUp' && matches.length) {
                    event.preventDefault();
                    setHighlight((index) => (index <= 0 ? matches.length - 1 : index - 1));
                  } else if (event.key === 'Escape') {
                    if (listOpen) setListOpen(false);
                    else if (running && timer) setName(timer.description);
                    (event.target as HTMLInputElement).blur();
                  } else if (event.key === 'Enter') {
                    event.preventDefault();
                    if (running) (event.target as HTMLInputElement).blur();
                    else if (listOpen && highlight >= 0 && matches[highlight]) applySuggestion(matches[highlight]);
                    else void start();
                  }
                }}
                placeholder={running ? 'Name this timer' : 'What are you working on?'}
                aria-label={running ? 'What the running timer is for' : 'What are you working on?'}
                aria-invalid={missing}
                aria-autocomplete="list"
                aria-expanded={listOpen && matches.length > 0}
                aria-controls="tracker-suggestions"
                autoComplete="off"
                maxLength={255}
                className={cn(
                  'h-12 w-full min-w-0 rounded-xl border bg-background px-3.5 text-base font-medium text-foreground outline-none transition-shadow placeholder:font-normal placeholder:text-muted-foreground focus:ring-2 focus:ring-ring sm:text-lg',
                  running ? 'border-transparent bg-transparent px-1 hover:border-border focus:border-border focus:bg-background focus:px-3.5' : 'border-border',
                  missing && 'border-destructive ring-2 ring-destructive/30',
                )}
              />
            </div>
            {missing && <p className="mt-1 px-1 text-xs text-destructive">Name it first: what are you about to do?</p>}

            {listOpen && matches.length > 0 && (
              <div
                id="tracker-suggestions"
                role="listbox"
                className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-xl"
              >
                <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {draft.description.trim() ? 'Matches' : 'Recent'}
                </p>
                {matches.map((item, index) => {
                  const itemProject = projects.find((candidate) => candidate.id === item.projectId);
                  return (
                    <div
                      key={`${item.description}-${item.projectId}`}
                      role="option"
                      aria-selected={index === highlight}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setHighlight(index)}
                      className={cn(
                        'group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm',
                        index === highlight ? 'bg-accent text-accent-foreground' : 'text-foreground',
                      )}
                      onClick={() => applySuggestion(item)}
                    >
                      <ProjectDot color={itemProject?.color} />
                      <span className="min-w-0 flex-1 truncate">{item.description}</span>
                      {itemProject && <span className="hidden truncate text-xs text-muted-foreground sm:inline">{itemProject.name}</span>}
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={(event) => {
                          event.stopPropagation();
                          void start(item);
                        }}
                        aria-label={`Start “${item.description}” now`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-primary opacity-70 hover:bg-primary/10 hover:opacity-100"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Details, time and the button */}
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:flex-none">
              <ProjectPicker
                projects={projects}
                value={projectId}
                compact
                onChange={(id) => (timer ? void patchRunning({ projectId: id }) : setDraft((d) => ({ ...d, projectId: id })))}
                className="max-w-[11rem]"
              />
              <TagPicker
                tags={tags}
                value={tagIds}
                compact
                onCreate={onCreateTag}
                onChange={(ids) => (timer ? void patchRunning({ tagIds: ids }) : setDraft((d) => ({ ...d, tagIds: ids })))}
                className="max-w-[9rem]"
              />
              <BillableToggle
                value={billable}
                onChange={(value) => (timer ? void patchRunning({ billable: value }) : setDraft((d) => ({ ...d, billable: value })))}
              />
            </div>

            <div
              className={cn(
                'w-[6.5rem] shrink-0 text-right font-mono text-2xl font-semibold tabular-nums tracking-tight sm:w-[8rem] sm:text-3xl',
                running ? 'text-foreground' : startAt ? 'text-foreground/70' : 'text-muted-foreground/60',
              )}
              aria-live="off"
              aria-label={`Elapsed ${formatDuration(elapsed)}`}
            >
              {formatClockDuration(elapsed)}
            </div>

            <button
              type="button"
              onClick={() => (running ? void stop() : void start())}
              disabled={busy}
              aria-label={running ? 'Stop and save (S)' : 'Start timer (Enter)'}
              title={running ? 'Stop and save · S' : 'Start · Enter'}
              className={cn(
                'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 disabled:opacity-60 sm:h-14 sm:w-14',
                running ? 'bg-destructive hover:bg-destructive/90' : 'bg-primary hover:bg-primary/90 hover:shadow-lg',
              )}
            >
              {busy ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : running ? (
                <Square className="h-5 w-5 fill-current" />
              ) : (
                <Play className="ml-0.5 h-6 w-6 fill-current" />
              )}
            </button>
          </div>
        </div>

        {/* Second line: when it started, timebox, discard */}
        <div className="relative flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/70 px-3 py-2 text-xs sm:px-4">
          <Popover
            open={startOpen}
            onOpenChange={setStartOpen}
            className="w-64"
            trigger={
              <button
                type="button"
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-medium transition-colors hover:bg-accent',
                  timer || startAt ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                <History className="h-3.5 w-3.5" />
                {timer ? `Started ${clock(timer.start)}` : startAt ? `Starting from ${clock(startAt)}` : 'Started earlier?'}
              </button>
            }
          >
            <p className="px-1 pb-2 text-xs font-semibold text-foreground">
              {timer ? 'When did you actually start?' : 'Count from an earlier time'}
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {(timer ? [-5, -10, -15] : [-5, -15, -30]).map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => shiftStart(minutes)}
                  className="h-8 rounded-lg border border-border text-xs font-medium hover:bg-accent"
                >
                  {timer ? `${minutes}m` : `${-minutes}m ago`}
                </button>
              ))}
            </div>
            {!timer && resumeFrom && (
              <button
                type="button"
                onClick={() => {
                  setStartAt(resumeFrom);
                  setStartOpen(false);
                }}
                className="mt-1.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 text-xs font-medium text-primary hover:bg-primary/10"
              >
                Where I left off · {clock(resumeFrom)}
              </button>
            )}
            <label className="mt-2 flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
              Exact time
              <input
                type="time"
                value={toTimeInput(timer?.start ?? startAt ?? new Date())}
                onChange={(event) => setStartFromTime(event.target.value, timer?.start ?? new Date())}
                className="h-8 rounded-lg border border-border bg-background px-2 text-sm text-foreground"
              />
            </label>
            {!timer && startAt && (
              <button
                type="button"
                onClick={() => {
                  setStartAt(null);
                  setStartOpen(false);
                }}
                className="mt-2 w-full rounded-lg py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                Start from now instead
              </button>
            )}
          </Popover>
          {!timer && startAt && (
            <button
              type="button"
              aria-label="Start from now instead"
              onClick={() => setStartAt(null)}
              className="-ml-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          <div className="flex items-center gap-1" role="group" aria-label="Timebox">
            <TimerIcon className="mr-0.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="mr-1 hidden text-muted-foreground sm:inline">Timebox</span>
            {TIMEBOXES.map((minutes) => {
              const on = boxMinutes === minutes;
              return (
                <button
                  key={minutes}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const next = on ? null : minutes;
                    if (timer) setTimebox(timer.id, next);
                    else setPendingBox(next);
                  }}
                  className={cn(
                    'h-7 rounded-md px-2 font-medium tabular-nums transition-colors',
                    on ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  {minutes}m
                </button>
              );
            })}
            {boxMinutes && !TIMEBOXES.includes(boxMinutes) && (
              <span className="h-7 rounded-md bg-primary px-2 font-medium leading-7 text-primary-foreground">{boxMinutes}m</span>
            )}
          </div>

          {timer && box && (
            <span
              className={cn(
                'font-medium tabular-nums',
                boxLeft < 0 ? 'text-warning' : boxLeft < 120 ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {boxLeft >= 0 ? `${formatDuration(boxLeft + 59)} left` : `${formatDuration(-boxLeft)} over`}
            </span>
          )}

          {timer && (
            <div className="ml-auto">
              <Popover
                open={discardOpen}
                onOpenChange={setDiscardOpen}
                align="end"
                className="w-64 p-3"
                trigger={
                  <button
                    type="button"
                    aria-label="Discard this timer"
                    title="Discard"
                    className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Discard</span>
                  </button>
                }
              >
                <p className="text-sm font-semibold text-foreground">Throw this timer away?</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDuration(elapsed)} on “{timer.description}” won’t be saved.
                </p>
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDiscardOpen(false)}
                    className="h-8 rounded-lg px-3 text-xs font-medium hover:bg-accent"
                  >
                    Keep it
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setDiscardOpen(false);
                      const result = await discardRunningTimer();
                      if (!result.ok) fail(result.message);
                      else toast({ title: 'Timer discarded', description: 'Nothing was saved.' });
                    }}
                    className="h-8 rounded-lg bg-destructive px-3 text-xs font-semibold text-destructive-foreground hover:bg-destructive/90"
                  >
                    Discard
                  </button>
                </div>
              </Popover>
            </div>
          )}
        </div>

        {timer && box && (
          <div className="absolute inset-x-0 bottom-0 h-1 overflow-hidden rounded-b-2xl bg-muted" aria-hidden="true">
            <div
              className={cn('h-full transition-[width] duration-1000 ease-linear', boxLeft < 0 ? 'bg-warning' : 'bg-primary')}
              style={{ width: `${boxProgress * 100}%` }}
            />
          </div>
        )}
      </section>
    );
  },
);
TrackerBar.displayName = 'TrackerBar';
