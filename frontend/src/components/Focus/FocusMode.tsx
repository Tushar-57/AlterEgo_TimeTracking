import { useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Check, Coffee, Minimize2, Plus, Sparkles, Square, Target, X } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { useNow } from '../../hooks/useNow';
import { celebrate, chime } from '../../lib/celebrate';
import { rankNextUp } from '../../lib/nextUp';
import { projectIdForTimer, stopTimer, switchTimer, useActiveTimer } from '../../store/activeTimer';
import { toggleTaskStep, useTaskStore } from '../../store/taskStore';
import { FOCUS_LENGTHS, hideFocus, resetFocus, useFocus, type FocusSession } from './focusStore';

const BREAK_MINUTES = 5;

const pad = (value: number) => String(value).padStart(2, '0');
const clock = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

/** A "time timer": the coloured part is the time left, and it visibly shrinks. */
const Ring = ({ fraction, tone, children }: { fraction: number; tone: 'focus' | 'break'; children: React.ReactNode }) => {
  const radius = 120;
  const circumference = 2 * Math.PI * radius;
  const left = Math.min(1, Math.max(0, fraction));
  return (
    <div className="relative mx-auto aspect-square w-[min(72vw,19rem)]">
      <svg viewBox="0 0 280 280" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="140" cy="140" r={radius} fill="none" strokeWidth="18" className="stroke-muted" />
        <circle
          cx="140"
          cy="140"
          r={radius}
          fill="none"
          strokeWidth="18"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - left)}
          className={`transition-[stroke-dashoffset] duration-1000 ease-linear ${tone === 'break' ? 'stroke-success' : 'stroke-primary'}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
};

const chip = (selected: boolean) =>
  `rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
    selected
      ? 'border-primary bg-primary text-primary-foreground'
      : 'border-border bg-card text-foreground hover:border-primary/50 hover:bg-primary/5'
  }`;

/**
 * Full-screen focus: one thing, a countdown you can see draining, the next tiny
 * step, and nothing else. Starts the real timer so the time is tracked, ends
 * with a chime, and offers a break before the next round.
 */
export const FocusMode = () => {
  const { open, draft, session } = useFocus();
  const tasks = useTaskStore((state) => state.tasks);
  const runningTimer = useActiveTimer((state) => state.timer);
  const { toast } = useToast();
  const now = useNow(Boolean(session));
  const [title, setTitle] = useState(draft.title);
  const [taskId, setTaskId] = useState<string | null>(draft.taskId);
  const [minutes, setMinutes] = useState(draft.minutes);
  const [track, setTrack] = useState(true);
  const [starting, setStarting] = useState(false);
  const chimedFor = useRef<number | null>(null);

  useEffect(() => {
    if (!open || session) return;
    setTitle(draft.title);
    setTaskId(draft.taskId);
    setMinutes(draft.minutes);
  }, [open, session, draft]);

  const task = tasks.find((candidate) => candidate.id === (session?.taskId ?? taskId)) ?? null;
  const suggestions = useMemo(() => rankNextUp(tasks).slice(0, 3), [tasks]);
  const remaining = session ? session.endsAt - now : 0;
  const ended = Boolean(session) && remaining <= 0;

  // Time's up: a chime and a small reward, once per session, even if the overlay was hidden.
  useEffect(() => {
    if (!session || !ended || chimedFor.current === session.startedAt) return;
    chimedFor.current = session.startedAt;
    chime();
    useFocus.setState({ open: true });
    if (session.kind === 'focus') window.setTimeout(() => celebrate(), 150);
  }, [ended, session]);

  const stopOwnTimer = async (current: FocusSession) => {
    if (current.timerId && useActiveTimer.getState().timer?.id === current.timerId) {
      const result = await stopTimer();
      if (!result.ok) toast({ title: 'Couldn’t stop the timer', description: result.message, variant: 'destructive' });
    }
  };

  const begin = async () => {
    const text = title.trim();
    if (!text) return;
    setStarting(true);
    let timerId: number | null = null;
    if (track) {
      const result = await switchTimer(text, { taskId, projectId: projectIdForTimer(task?.projectId) });
      if (!result.ok) {
        setStarting(false);
        toast({ title: 'Couldn’t start the timer', description: result.message, variant: 'destructive' });
        return;
      }
      timerId = useActiveTimer.getState().timer?.id ?? null;
      if (task?.status === 'todo') useTaskStore.getState().updateTaskStatus(task.id, 'in-progress');
    }
    const startedAt = Date.now();
    useFocus.setState({
      draft: { taskId, title: text, minutes },
      session: { kind: 'focus', taskId, title: text, minutes, startedAt, endsAt: startedAt + minutes * 60_000, timerId },
    });
    setStarting(false);
  };

  const extend = (extra: number) =>
    useFocus.setState((state) =>
      state.session
        ? { session: { ...state.session, endsAt: Math.max(state.session.endsAt, Date.now()) + extra * 60_000 } }
        : state,
    );

  const finish = async () => {
    const current = useFocus.getState().session;
    if (current) await stopOwnTimer(current);
    resetFocus();
  };

  const takeBreak = async () => {
    const current = useFocus.getState().session;
    if (current) await stopOwnTimer(current);
    const startedAt = Date.now();
    useFocus.setState({
      session: {
        kind: 'break',
        taskId: current?.taskId ?? null,
        title: current?.title ?? '',
        minutes: BREAK_MINUTES,
        startedAt,
        endsAt: startedAt + BREAK_MINUTES * 60_000,
        timerId: null,
      },
    });
  };

  const markDone = async (origin: Element | null) => {
    const current = useFocus.getState().session;
    if (current?.taskId) {
      const target = useTaskStore.getState().tasks.find((candidate) => candidate.id === current.taskId);
      if (target && target.status !== 'completed') useTaskStore.getState().toggleTaskCompletion(target.id);
    }
    celebrate(origin);
    toast({ title: 'Done. Nice work.', description: current?.title });
    await finish();
  };

  const nextStep = task?.steps?.find((step) => !step.done) ?? null;
  const stepsLeft = task?.steps?.filter((step) => !step.done).length ?? 0;
  const stepsTotal = task?.steps?.length ?? 0;
  const isBreak = session?.kind === 'break';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && hideFocus()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[70] flex flex-col overflow-y-auto bg-background text-foreground data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <div className="flex items-center justify-between px-4 pb-2 pt-[calc(env(safe-area-inset-top)+1rem)] sm:px-8">
            <DialogPrimitive.Title className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <Target className="h-4 w-4 text-primary" />
              {isBreak ? 'Break' : 'Focus'}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={session ? 'Hide focus mode, keep the countdown going' : 'Close'}
            >
              {session ? <Minimize2 className="h-4 w-4" /> : <X className="h-4 w-4" />}
              <span className="hidden sm:inline">{session ? 'Hide' : 'Close'}</span>
            </DialogPrimitive.Close>
          </div>

          <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-4">
            {!session ? (
              <form
                className="space-y-7"
                onSubmit={(event) => {
                  event.preventDefault();
                  void begin();
                }}
              >
                <div className="text-center">
                  <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">What’s the one thing?</h2>
                  <p className="mt-2 text-sm text-muted-foreground">Just this, for a little while. Everything else can wait.</p>
                </div>

                <input
                  autoFocus
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setTaskId(null);
                  }}
                  placeholder="Write the report intro"
                  aria-label="What you will focus on"
                  className="h-14 w-full rounded-2xl border border-input bg-card px-5 text-center text-lg text-foreground shadow-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
                />

                {suggestions.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-2">
                    {suggestions.map(({ task: option, reason }) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          setTitle(option.title);
                          setTaskId(option.id);
                        }}
                        className={`max-w-full truncate rounded-full border px-3 py-1.5 text-xs transition-colors ${
                          taskId === option.id
                            ? 'border-primary bg-primary/10 text-foreground'
                            : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
                        }`}
                        title={reason}
                      >
                        {option.title}
                      </button>
                    ))}
                  </div>
                )}

                <div>
                  <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">For</p>
                  <div className="flex flex-wrap justify-center gap-2" role="radiogroup" aria-label="Length">
                    {FOCUS_LENGTHS.map((length) => (
                      <button
                        key={length}
                        type="button"
                        role="radio"
                        aria-checked={minutes === length}
                        onClick={() => setMinutes(length)}
                        className={chip(minutes === length)}
                      >
                        {length} min{length === 5 ? ' · just start' : ''}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={track}
                    onChange={(event) => setTrack(event.target.checked)}
                    className="h-4 w-4 rounded border-input accent-[hsl(var(--primary))]"
                  />
                  Track this time on the timer
                  {track && runningTimer && <span className="text-xs">(stops “{runningTimer.description}”)</span>}
                </label>

                <button
                  type="submit"
                  disabled={!title.trim() || starting}
                  className="mx-auto flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-2xl bg-primary text-base font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  Start {minutes} minutes
                </button>
              </form>
            ) : (
              <div className="space-y-8 text-center">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    {isBreak ? 'Stand up, drink water, look away from the screen' : 'Now'}
                  </p>
                  <h2 className="mt-2 break-words text-2xl font-semibold tracking-tight sm:text-3xl">
                    {isBreak ? 'Breathe' : session.title}
                  </h2>
                </div>

                <Ring fraction={remaining / (session.minutes * 60_000)} tone={isBreak ? 'break' : 'focus'}>
                  {ended ? (
                    <>
                      <span className="text-4xl font-semibold">{isBreak ? 'Ready?' : 'Time!'}</span>
                      <span className="mt-1 text-sm text-muted-foreground">
                        {isBreak ? 'Break’s over' : `${session.minutes} minutes of focus`}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-mono text-5xl font-semibold tabular-nums sm:text-6xl" role="timer" aria-live="off">
                        {clock(remaining)}
                      </span>
                      <span className="mt-1 text-sm text-muted-foreground">left of {session.minutes} min</span>
                    </>
                  )}
                </Ring>

                {!isBreak && nextStep && (
                  <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-4 text-left shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      Next tiny step · {stepsTotal - stepsLeft} of {stepsTotal} done
                    </p>
                    <button
                      type="button"
                      onClick={(event) => {
                        toggleTaskStep(task!.id, nextStep.id);
                        celebrate(event.currentTarget);
                      }}
                      className="mt-2 flex w-full items-center gap-3 rounded-lg text-left text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-primary/60 text-transparent transition-colors hover:bg-primary/10 hover:text-primary">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                      {nextStep.text}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2">
                  {ended && isBreak ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          useFocus.setState({ session: null, draft: { taskId: session.taskId, title: session.title, minutes: draft.minutes } });
                        }}
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        <Sparkles className="h-4 w-4" />
                        Another round
                      </button>
                      <button type="button" onClick={() => void finish()} className="rounded-xl border border-border px-5 py-3 text-sm font-medium hover:bg-accent">
                        I’m done for now
                      </button>
                    </>
                  ) : ended ? (
                    <>
                      {session.taskId && (
                        <button
                          type="button"
                          onClick={(event) => void markDone(event.currentTarget)}
                          className="inline-flex items-center gap-2 rounded-xl bg-success px-5 py-3 text-sm font-semibold text-success-foreground hover:bg-success/90"
                        >
                          <Check className="h-4 w-4" />
                          Task finished
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void takeBreak()}
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        <Coffee className="h-4 w-4" />
                        {BREAK_MINUTES}-minute break
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          chimedFor.current = null;
                          extend(10);
                        }}
                        className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-3 text-sm font-medium hover:bg-accent"
                      >
                        <Plus className="h-4 w-4" />
                        10 more minutes
                      </button>
                      <button type="button" onClick={() => void finish()} className="rounded-xl px-4 py-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
                        Stop here
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => extend(5)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2.5 text-sm font-medium hover:bg-accent"
                      >
                        <Plus className="h-4 w-4" />5 min
                      </button>
                      {!isBreak && session.taskId && (
                        <button
                          type="button"
                          onClick={(event) => void markDone(event.currentTarget)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-success px-4 py-2.5 text-sm font-semibold text-success-foreground hover:bg-success/90"
                        >
                          <Check className="h-4 w-4" />
                          Finished it
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void finish()}
                        className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <Square className="h-3.5 w-3.5" />
                        {isBreak ? 'Skip break' : 'Stop'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default FocusMode;
