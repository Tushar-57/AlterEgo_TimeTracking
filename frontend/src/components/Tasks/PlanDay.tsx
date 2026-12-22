import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CalendarCheck, Check, Clock3, History, Plus, Sun, Sunset, Trophy } from 'lucide-react';
import { cn } from '../../lib/utils';
import { celebrate } from '../../lib/celebrate';
import { rankNextUp } from '../../lib/nextUp';
import {
  buildTask,
  countWinsToday,
  dayKeyFromToday,
  leftFromBefore,
  plannedFor,
  savePlan,
  todayKey,
  useTaskStore,
  type Task,
} from '../../store/taskStore';
import { inLateNight } from '../../lib/day';
import { loadPrefs } from '../TimeTracker/timerData';
import { useToast } from '../../hooks/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../Calendar_updated/components/ui/dialog';

/** Past this, a plan stops being a plan and becomes the whole list again. */
const SWEET_SPOT = 3;
const SHOWN_AT_FIRST = 8;

const minutesLabel = (minutes: number) => {
  if (minutes <= 0) return '0m';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? `${h}h${m ? ` ${m}m` : ''}` : `${m}m`;
};

const weekdayOf = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' });

type Candidate = { task: Task; reason: string; carried: boolean };

/**
 * The morning question: of everything on the list, what is today actually for?
 * Leftovers from earlier days come first and are already picked, so nothing slips
 * quietly; the bar shows whether the picks fit in the day you set as your goal.
 */
export const PlanDayDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const tasks = useTaskStore((state) => state.tasks);
  const today = todayKey();
  const [selected, setSelected] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [draft, setDraft] = useState('');

  const carried = useMemo(() => leftFromBefore(tasks, today), [tasks, today]);

  // Start from what is already planned, plus what was left over. Only when the dialog opens.
  useEffect(() => {
    if (!open) return;
    const current = plannedFor(useTaskStore.getState().tasks, today)
      .filter((task) => task.status !== 'completed')
      .map((task) => task.id);
    const leftovers = leftFromBefore(useTaskStore.getState().tasks, today).map((task) => task.id);
    setSelected([...new Set([...current, ...leftovers])]);
    setShowAll(false);
    setDraft('');
  }, [open, today]);

  const candidates: Candidate[] = useMemo(() => {
    const carriedIds = new Set(carried.map((task) => task.id));
    return [
      ...carried.map((task) => ({ task, reason: `Planned for ${weekdayOf(task.plannedFor as string)}`, carried: true })),
      ...rankNextUp(tasks, { today })
        .filter((entry) => !carriedIds.has(entry.task.id))
        .map((entry) => ({
          task: entry.task,
          reason: entry.reason === 'On today’s plan' || entry.reason === 'Next on your list' ? '' : entry.reason,
          carried: false,
        })),
    ];
  }, [tasks, carried, today]);

  const shown = showAll ? candidates : candidates.slice(0, SHOWN_AT_FIRST);
  // Keep anything already picked visible even when it sits below the fold.
  const hiddenPicked = showAll ? [] : candidates.slice(SHOWN_AT_FIRST).filter((entry) => selected.includes(entry.task.id));
  const rows = [...shown, ...hiddenPicked];

  const budget = Math.max(30, loadPrefs().dailyGoal || 0);
  const pickedTasks = tasks.filter((task) => selected.includes(task.id));
  const planned = pickedTasks.reduce((sum, task) => sum + Math.max(0, task.estimatedDuration - task.timeSpent / 60), 0);
  const fill = Math.min(100, (planned / budget) * 100);
  const over = planned > budget;
  const tooMany = selected.length > SWEET_SPOT;

  const toggle = (id: string) =>
    setSelected((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]));

  const addNew = (event: FormEvent) => {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    const task = buildTask('todo', title);
    useTaskStore.getState().addTask(task);
    setSelected((ids) => [...ids, task.id]);
    setDraft('');
  };

  const save = () => {
    savePlan(selected, today);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-lg sm:pb-0">
        <DialogHeader className="space-y-1 border-b border-border p-5 pb-4 text-left">
          <DialogTitle className="flex items-center gap-2">
            <Sun className="h-5 w-5 text-warning" />
            Plan today
          </DialogTitle>
          <DialogDescription>Pick up to three things that would make today count. Fewer is fine.</DialogDescription>

          <div className="pt-3">
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-medium text-foreground">
                {selected.length === 0 ? 'Nothing picked yet' : `${selected.length} picked · about ${minutesLabel(planned)}`}
              </span>
              <span className="text-muted-foreground">your day: {minutesLabel(budget)}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className={cn('h-full rounded-full transition-all', over ? 'bg-destructive' : fill > 80 ? 'bg-warning' : 'bg-primary')}
                style={{ width: `${fill}%` }}
              />
            </div>
            {(over || tooMany) && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-warning">
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                {over
                  ? 'That is more than your day holds. Drop one, and anything you finish early is a bonus.'
                  : 'Three is plenty. More is allowed, it just rarely all happens.'}
              </p>
            )}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {rows.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">Your list is empty. Add what today is for below.</p>
          ) : (
            <ul className="space-y-1">
              {rows.map(({ task, reason, carried: isCarried }) => {
                const on = selected.includes(task.id);
                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggle(task.id)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        on ? 'border-primary/40 bg-primary/10' : 'border-transparent hover:bg-accent',
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors',
                          on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40',
                        )}
                      >
                        {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{task.title}</span>
                        {reason && (
                          <span
                            className={cn(
                              'mt-0.5 inline-flex items-center gap-1 text-xs',
                              isCarried ? 'text-warning' : reason.startsWith('Overdue') || reason.startsWith('Was due') ? 'text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            {isCarried && <History className="h-3 w-3" />}
                            {reason}
                          </span>
                        )}
                      </span>
                      {task.estimatedDuration > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground">
                          <Clock3 className="h-3 w-3" />
                          {minutesLabel(task.estimatedDuration)}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {!showAll && candidates.length > SHOWN_AT_FIRST && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="mt-1 w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-primary hover:bg-accent"
            >
              Show {candidates.length - SHOWN_AT_FIRST} more
            </button>
          )}

          <form onSubmit={addNew} className="mt-2 flex items-center gap-2 rounded-xl border border-dashed border-border px-3 py-1.5">
            <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Something not on the list yet…"
              aria-label="Add a new task to today's plan"
              className="h-8 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            {draft.trim() && (
              <button type="submit" className="text-xs font-medium text-primary hover:underline">
                Add
              </button>
            )}
          </form>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border p-4">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CalendarCheck className="h-4 w-4" />
            {selected.length === 0 ? 'Clear today’s plan' : `Plan ${selected.length} for today`}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

type Fate = 'tomorrow' | 'let-go';

/**
 * The evening half of the plan. Say what got done first, so the day ends on
 * what happened rather than what didn't; then decide, one by one, whether each
 * unfinished pick moves to tomorrow or is let go. Nothing is left dangling.
 */
export const WrapUpDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const tasks = useTaskStore((state) => state.tasks);
  const { toast } = useToast();
  const today = todayKey();
  const tomorrow = dayKeyFromToday(1);
  const [fates, setFates] = useState<Record<string, Fate>>({});

  const finished = tasks.filter((task) => task.type === 'todo' && task.completedDates.includes(today));
  const habitsDone = tasks.filter((task) => task.type === 'habit' && task.completedDates.includes(today)).length;
  const unfinished = plannedFor(tasks, today).filter((task) => task.status !== 'completed');

  useEffect(() => {
    if (open) setFates({});
  }, [open]);

  const fateOf = (id: string): Fate => fates[id] ?? 'tomorrow';

  const close = () => {
    const state = useTaskStore.getState();
    let moved = 0;
    for (const task of unfinished) {
      if (fateOf(task.id) === 'tomorrow') {
        state.updateTask(task.id, { plannedFor: tomorrow });
        moved += 1;
      } else {
        state.updateTask(task.id, { plannedFor: undefined });
      }
    }
    onOpenChange(false);
    toast({
      title: 'Day closed',
      description:
        moved > 0
          ? `${moved} ${moved === 1 ? 'thing is' : 'things are'} waiting on tomorrow’s plan. Rest now.`
          : 'Nothing carried over. Rest now.',
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-lg sm:pb-0">
        <DialogHeader className="space-y-1 border-b border-border p-5 pb-4 text-left">
          <DialogTitle className="flex items-center gap-2">
            <Sunset className="h-5 w-5 text-warning" />
            Wrap up the day
          </DialogTitle>
          <DialogDescription>What happened, then what to do with what didn’t.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <section>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Trophy className={cn('h-4 w-4', finished.length + habitsDone > 0 ? 'text-success' : 'text-muted-foreground')} />
              {finished.length + habitsDone > 0
                ? `You finished ${finished.length + habitsDone} ${finished.length + habitsDone === 1 ? 'thing' : 'things'} today`
                : 'Nothing ticked off today'}
            </h3>
            {finished.length > 0 ? (
              <ul className="mt-2 space-y-1">
                {finished.slice(0, 8).map((task) => (
                  <li key={task.id} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Check className="h-3.5 w-3.5 shrink-0 text-success" />
                    <span className="truncate">{task.title}</span>
                  </li>
                ))}
                {finished.length > 8 && <li className="pl-5 text-xs text-muted-foreground">+{finished.length - 8} more</li>}
                {habitsDone > 0 && (
                  <li className="pl-5 text-xs text-muted-foreground">
                    and {habitsDone} {habitsDone === 1 ? 'habit' : 'habits'}
                  </li>
                )}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                {habitsDone > 0 ? `You kept ${habitsDone} ${habitsDone === 1 ? 'habit' : 'habits'}.` : 'Some days are like that. Showing up to close the day still counts.'}
              </p>
            )}
          </section>

          <section>
            <h3 className="text-sm font-semibold text-foreground">
              {unfinished.length > 0 ? 'Still on today’s plan' : 'Today’s plan is clear'}
            </h3>
            {unfinished.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">Nothing to carry. Tomorrow starts fresh.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {unfinished.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">{task.title}</span>
                    <div role="radiogroup" aria-label={`What to do with ${task.title}`} className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
                      {(
                        [
                          { value: 'tomorrow', label: 'Tomorrow' },
                          { value: 'let-go', label: 'Let go' },
                        ] as const
                      ).map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={fateOf(task.id) === option.value}
                          onClick={() => setFates((prev) => ({ ...prev, [task.id]: option.value }))}
                          className={cn(
                            'rounded-md px-2.5 py-1 font-medium transition-colors',
                            fateOf(task.id) === option.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {unfinished.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">Letting go only takes it off the plan. It stays on your list.</p>
            )}
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border p-4">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            Not yet
          </button>
          <button
            type="button"
            onClick={close}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Close the day
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Today's plan at a glance, beside "Do this next": the few things picked this
 * morning, tickable in place, with a count of every win today underneath.
 */
export const TodayPlanCard = () => {
  const tasks = useTaskStore((state) => state.tasks);
  const today = todayKey();
  const [open, setOpen] = useState(false);
  const [wrapOpen, setWrapOpen] = useState(false);
  const [params, setParams] = useSearchParams();

  // /tasks?plan=1 opens the planner and ?wrap=1 the wrap-up, so other pages and ⌘K can link to them.
  useEffect(() => {
    const plan = params.get('plan') === '1';
    const wrap = params.get('wrap') === '1';
    if (!plan && !wrap) return;
    if (plan) setOpen(true);
    if (wrap) setWrapOpen(true);
    const next = new URLSearchParams(params);
    next.delete('plan');
    next.delete('wrap');
    setParams(next, { replace: true });
  }, [params, setParams]);

  // Past midnight is still the evening of the day you are in.
  const evening = new Date().getHours() >= 16 || inLateNight();

  const plan = plannedFor(tasks, today);
  const carried = leftFromBefore(tasks, today);
  const tomorrowKey = dayKeyFromToday(1);
  const forTomorrow = tasks.filter((task) => task.plannedFor === tomorrowKey && task.status !== 'completed').length;
  const done = plan.filter((task) => task.status === 'completed').length;
  const wins = countWinsToday(tasks, today);
  const allDone = plan.length > 0 && done === plan.length;

  const toggle = (task: Task, origin: Element) => {
    const finishing = task.status !== 'completed';
    useTaskStore.getState().toggleTaskCompletion(task.id);
    if (finishing) celebrate(origin);
  };

  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <Sun className="h-4 w-4 text-warning" />
          Today’s plan
        </p>
        {plan.length > 0 && (
          <span className={cn('text-xs font-medium tabular-nums', allDone ? 'text-success' : 'text-muted-foreground')}>
            {done}/{plan.length} done
          </span>
        )}
      </div>

      {plan.length === 0 ? (
        <div className="mt-3 flex flex-1 flex-col">
          <p className="text-sm font-medium text-foreground">No plan yet</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {carried.length > 0
              ? `${carried.length} left over from before. Keep them or let them go.`
              : 'Pick up to three things. A short list gets done.'}
          </p>
          {forTomorrow > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              {forTomorrow} already waiting on tomorrow’s plan.
            </p>
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary transition hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:mt-auto"
          >
            <CalendarCheck className="h-4 w-4" />
            Plan today
          </button>
        </div>
      ) : (
        <>
          <div className="mt-2 flex gap-1" aria-hidden="true">
            {plan.map((task) => (
              <span key={task.id} className={cn('h-1 flex-1 rounded-full', task.status === 'completed' ? 'bg-success' : 'bg-muted')} />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5">
            {plan.slice(0, 5).map((task) => {
              const finished = task.status === 'completed';
              return (
                <li key={task.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={finished}
                    aria-label={`${finished ? 'Reopen' : 'Finish'} ${task.title}`}
                    onClick={(event) => toggle(task, event.currentTarget)}
                    className={cn(
                      'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      finished ? 'border-success bg-success text-success-foreground' : 'border-muted-foreground/40 hover:border-primary',
                    )}
                  >
                    {finished && <Check className="h-3 w-3" strokeWidth={3} />}
                  </button>
                  <span className={cn('min-w-0 flex-1 truncate text-sm', finished ? 'text-muted-foreground line-through' : 'text-foreground')}>
                    {task.title}
                  </span>
                </li>
              );
            })}
            {plan.length > 5 && <li className="pl-6 text-xs text-muted-foreground">+{plan.length - 5} more</li>}
          </ul>
          {allDone && <p className="mt-3 text-xs font-medium text-success">Plan done. Anything else today is a bonus.</p>}
          <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs">
            <span className="text-muted-foreground">
              {wins} {wins === 1 ? 'win' : 'wins'} today
            </span>
            <span className="flex items-center gap-3">
              <button type="button" onClick={() => setOpen(true)} className="font-medium text-primary hover:underline">
                Change plan
              </button>
              {evening && (
                <button
                  type="button"
                  onClick={() => setWrapOpen(true)}
                  className="inline-flex items-center gap-1 font-medium text-warning hover:underline"
                >
                  <Sunset className="h-3.5 w-3.5" />
                  Wrap up
                </button>
              )}
            </span>
          </div>
        </>
      )}

      <PlanDayDialog open={open} onOpenChange={setOpen} />
      <WrapUpDialog open={wrapOpen} onOpenChange={setWrapOpen} />
    </div>
  );
};
