import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Check, Loader2, Play, Square, Sun } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useToast } from '../../hooks/use-toast';
import { useNow } from '../../hooks/useNow';
import { celebrate } from '../../lib/celebrate';
import { useAuth } from '../../context/AuthContext';
import { loadTaskBoard } from '../../store/taskBoardSync';
import { formatElapsed, projectIdForTimer, stopTimer, switchTimer, useActiveTimer } from '../../store/activeTimer';
import { normalizeTaskType, plannedFor, toDateKey, useTaskStore, type Task } from '../../store/taskStore';

/**
 * Today's plan on the timer page: the few things picked this morning, one tap
 * to start tracking each. Without a plan it is a single line pointing at the
 * planner, so the page never has to ask "what are you working on?" cold.
 */
export const TimerPlan = () => {
  const tasks = useTaskStore((state) => state.tasks);
  const timer = useActiveTimer((state) => state.timer);
  const busy = useActiveTimer((state) => state.busy);
  const now = useNow(Boolean(timer?.taskId));
  const { toast } = useToast();
  const { user } = useAuth();
  const today = toDateKey(new Date());

  // Opening the timer page first thing should still show this morning's plan from another device.
  useEffect(() => {
    void loadTaskBoard(user?.email);
  }, [user?.email]);
  const plan = plannedFor(tasks, today);
  const hasOpenTodos = tasks.some((task) => normalizeTaskType(task.type) === 'todo' && task.status !== 'completed');

  if (plan.length === 0) {
    if (!hasOpenTodos) return null;
    return (
      <Link
        to="/tasks?plan=1"
        className="flex items-center gap-3 self-start rounded-2xl border border-dashed border-border bg-card/60 p-4 text-sm transition-colors hover:border-primary/40 hover:bg-accent"
      >
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning">
          <Sun className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-foreground">No plan for today yet</span>
          <span className="block text-xs text-muted-foreground">Pick up to three things, then start them from here.</span>
        </span>
        <span className="shrink-0 text-xs font-medium text-primary">Plan today</span>
      </Link>
    );
  }

  const done = plan.filter((task) => task.status === 'completed').length;

  const start = async (task: Task) => {
    const result = await switchTimer(task.title, { taskId: task.id, projectId: projectIdForTimer(task.projectId) });
    if (!result.ok) {
      toast({ title: 'Couldn’t start the timer', description: result.message, variant: 'destructive' });
      return;
    }
    if (task.status === 'todo') useTaskStore.getState().updateTaskStatus(task.id, 'in-progress');
    if (result.switched) toast({ title: 'Switched timer', description: `Saved “${result.switched}”. Now: ${task.title}` });
  };

  const stop = async () => {
    const result = await stopTimer();
    if (!result.ok) toast({ title: 'Couldn’t stop the timer', description: result.message, variant: 'destructive' });
  };

  const finish = (task: Task, origin: Element) => {
    const finishing = task.status !== 'completed';
    useTaskStore.getState().toggleTaskCompletion(task.id);
    if (finishing) celebrate(origin);
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
          <Sun className="h-4 w-4 text-warning" />
          Today’s plan
        </h2>
        <span className={cn('text-xs tabular-nums', done === plan.length ? 'font-medium text-success' : 'text-muted-foreground')}>
          {done}/{plan.length} done
        </span>
      </div>
      <ul className="-mx-1.5 space-y-0.5">
        {plan.map((task) => {
          const finished = task.status === 'completed';
          const tracking = timer?.taskId === task.id;
          return (
            <li key={task.id} className="group flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-accent/60">
              {finished ? (
                <button
                  type="button"
                  onClick={(event) => finish(task, event.currentTarget)}
                  aria-label={`Reopen ${task.title}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                </button>
              ) : tracking ? (
                <button
                  type="button"
                  onClick={() => void stop()}
                  disabled={busy}
                  aria-label={`Stop tracking ${task.title}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-success/15 text-success hover:bg-success/25"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void start(task)}
                  disabled={busy}
                  aria-label={`Track time on ${task.title}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="ml-px h-3 w-3 fill-current" />}
                </button>
              )}
              <span className={cn('min-w-0 flex-1 truncate text-sm', finished ? 'text-muted-foreground line-through' : 'font-medium text-foreground')}>
                {task.title}
              </span>
              {tracking && timer ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums text-success">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success motion-reduce:animate-none" />
                  {formatElapsed((now - timer.start.getTime()) / 1000)}
                </span>
              ) : (
                !finished && (
                  <button
                    type="button"
                    onClick={(event) => finish(task, event.currentTarget)}
                    aria-label={`Finish ${task.title}`}
                    title="Mark done"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition hover:bg-success/15 hover:text-success focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
      <Link to="/tasks?plan=1" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
        <CalendarCheck className="h-3.5 w-3.5" />
        Change plan
      </Link>
    </section>
  );
};
