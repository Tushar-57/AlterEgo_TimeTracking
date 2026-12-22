import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Timer, Target, Flame, AlertTriangle, ArrowRight, Sun } from 'lucide-react';
import { Skeleton } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { authHeaders } from '../../lib/http';
import { loadTaskBoard, useTaskBoardStatus } from '../../store/taskBoardSync';
import { projectIdForTimer, switchTimer, useActiveTimer } from '../../store/activeTimer';
import { useToast } from '../../hooks/use-toast';
import { plannedFor, toDateKey, todayKey, useTaskStore } from '../../store/taskStore';
import { fetchTrackedEntries, type TrackedEntry } from '../Workspace/trackedTime';

/**
 * What the dashboard says before the calendar starts.
 *
 * The dashboard was a bare week grid. Opening the app put you at midnight on a
 * column of empty hours — twelve of them before the first entry of the day —
 * and answered none of the questions someone opens a tracker to ask: what am I
 * doing, did I do what I said I would, and is my time going where I said it
 * mattered.
 *
 * A calendar is a record. This is the answer.
 */

type Goal = { title?: string; priority?: string };

/** The user's own ordering. Anything unrecognised sorts last rather than first. */
const PRIORITY_RANK: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const priorityRank = (value?: string) =>
  PRIORITY_RANK[String(value || '').toLowerCase()] ?? 9;

const formatHours = (value: number) => {
  const minutes = Math.round(value);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return minutes === 0 ? (value > 0 ? '<1m' : '0m') : `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
};

const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

/** `refreshOn` is whatever the calendar below is showing, so editing an entry updates the totals. */
export const TodayBand = ({ refreshOn }: { refreshOn?: unknown }) => {
  const navigate = useNavigate();
  const { token, user } = useAuth();
  const email = user?.email;
  const tasks = useTaskStore((state) => state.tasks);
  const boardLoad = useTaskBoardStatus((state) => state.load);
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [goalsFailed, setGoalsFailed] = useState(false);
  const [entries, setEntries] = useState<TrackedEntry[] | null>(null);
  const [entriesFailed, setEntriesFailed] = useState(false);
  // Starts and stops from the sidebar or command menu change today's total.
  const timerVersion = useActiveTimer((state) => state.externalVersion);
  const timerRunning = useActiveTimer((state) => Boolean(state.timer));
  const timerBusy = useActiveTimer((state) => state.busy);
  const { toast } = useToast();

  useEffect(() => {
    void loadTaskBoard(email);
  }, [email]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/onboarding/getOnboardingData', { headers: authHeaders(token), credentials: 'include' })
      .then(async (response) => {
        // 404 is someone who has not answered yet, not a failure.
        if (response.status === 404) return null;
        if (!response.ok) throw new Error('load failed');
        return response.json();
      })
      .then((profile) => {
        if (!cancelled) setGoals(Array.isArray(profile?.goals) ? profile.goals : []);
      })
      .catch(() => {
        if (!cancelled) setGoalsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    const start = startOfToday();
    const end = new Date(start);
    start.setDate(start.getDate() - 6);
    end.setDate(end.getDate() + 1);

    fetchTrackedEntries({ start, end }, { headers: authHeaders(token), credentials: 'include' })
      .then((loaded) => {
        if (cancelled) return;
        setEntries(loaded);
        setEntriesFailed(false);
      })
      .catch(() => {
        if (!cancelled) setEntriesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, refreshOn, timerVersion]);

  const today = todayKey();

  const habits = useMemo(() => tasks.filter((task) => task.type === 'habit'), [tasks]);
  const habitsLeft = habits.filter((habit) => !habit.completedDates.includes(today));
  const habitsDoneCount = habits.length - habitsLeft.length;
  const openTasks = tasks.filter((task) => task.type === 'todo' && task.status !== 'completed');

  const overdue = openTasks.filter((task) => task.deadline && task.deadline < today);
  const dueToday = openTasks.filter((task) => task.deadline === today);
  const plan = plannedFor(tasks, today);
  const planDone = plan.filter((task) => task.status === 'completed').length;
  const planLeft = plan.filter((task) => task.status !== 'completed');
  const nextPlanned = planLeft[0] ?? null;

  const startPlanned = async () => {
    if (!nextPlanned) return;
    const result = await switchTimer(nextPlanned.title, {
      taskId: nextPlanned.id,
      projectId: projectIdForTimer(nextPlanned.projectId),
    });
    if (!result.ok) {
      toast({ title: 'Couldn’t start the timer', description: result.message, variant: 'destructive' });
      return;
    }
    if (nextPlanned.status === 'todo') useTaskStore.getState().updateTaskStatus(nextPlanned.id, 'in-progress');
    toast({ title: 'Tracking', description: nextPlanned.title });
  };

  /**
   * Hours against each stated goal over the last seven days, ordered by the priority the user
   * gave it — not by the hours. A critical goal with nothing against it is the
   * most useful thing this screen can say, and sorting by size would bury it.
   */
  const goalProgress = useMemo(() => {
    const minutes = new Map<string, number>();
    for (const entry of entries ?? []) {
      if (!entry.linkedGoal) continue;
      minutes.set(entry.linkedGoal, (minutes.get(entry.linkedGoal) || 0) + entry.seconds / 60);
    }

    return (goals ?? [])
      .map((goal) => ({
        title: String(goal.title || '').trim(),
        priority: String(goal.priority || '').trim(),
        minutes: minutes.get(String(goal.title || '').trim()) || 0,
      }))
      .filter((goal) => goal.title)
      .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority));
  }, [goals, entries]);

  // Without the entries, "had no time" would be a guess.
  const neglected = entries
    ? goalProgress.filter((goal) => goal.minutes === 0 && priorityRank(goal.priority) <= 1)
    : [];

  const todaysEntries = (entries ?? []).filter((entry) => toDateKey(entry.start) === today);
  const trackedToday = todaysEntries.reduce((total, entry) => total + entry.seconds, 0) / 60;
  const running = timerRunning || todaysEntries.some((entry) => entry.active);

  const settled =
    (entries || entriesFailed) && (goals || goalsFailed) && (boardLoad !== 'loading' || tasks.length > 0);
  if (!settled) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3" aria-busy="true" aria-label="Loading today">
        {[0, 1, 2].map((card) => (
          <Skeleton key={card} className="h-40 rounded-2xl" />
        ))}
      </div>
    );
  }

  // Phones: one swipeable row, so the calendar is a thumb away instead of three cards down.
  return (
    <div data-tour="today" className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 lg:mx-0 lg:grid lg:snap-none lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0">
      {/* Today */}
      <section className="w-[86%] shrink-0 snap-center rounded-2xl border border-border bg-card p-4 sm:w-[60%] lg:w-auto">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Today
        </h2>
        <p className="mt-2 text-3xl font-semibold text-foreground">
          {!entries ? '—' : trackedToday > 0 || running ? formatHours(trackedToday) : 'Nothing yet'}
        </p>
        <p className="text-sm text-muted-foreground">
          {!entries
            ? 'Your time could not be loaded. Refresh to try again.'
            : running
              ? 'tracked so far, timer running'
              : trackedToday > 0
                ? 'tracked so far'
                : 'no timer has run today'}
        </p>
        {!running && nextPlanned ? (
          // With a plan, the obvious next move is its first open item, one tap away.
          <div className="mt-4 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <button
              type="button"
              onClick={() => void startPlanned()}
              disabled={timerBusy}
              className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
              title={`Start a timer on “${nextPlanned.title}”`}
            >
              <Play className="h-4 w-4 shrink-0" />
              <span className="truncate">Start “{nextPlanned.title}”</span>
            </button>
            <button type="button" onClick={() => navigate('/timer')} className="text-sm font-medium text-primary hover:underline">
              Open timer
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => navigate('/timer')}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {running ? <Timer className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {running ? 'Open timer' : trackedToday > 0 ? 'Track more' : 'Start tracking'}
          </button>
        )}
      </section>

      {/* Commitments */}
      <section className="w-[86%] shrink-0 snap-center rounded-2xl border border-border bg-card p-4 sm:w-[60%] lg:w-auto">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          What you said you&rsquo;d do
        </h2>

        {boardLoad === 'error' && tasks.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Your tasks could not be loaded. Refresh to try again.</p>
        ) : plan.length > 0 ? (
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold text-foreground">
              {planDone}/{plan.length}
            </span>
            <span className="text-sm text-muted-foreground">of today&rsquo;s plan done</span>
          </div>
        ) : habits.length > 0 ? (
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold text-foreground">
              {habitsDoneCount}/{habits.length}
            </span>
            <span className="text-sm text-muted-foreground">habits done</span>
          </div>
        ) : (
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold text-foreground">{openTasks.length}</span>
            <span className="text-sm text-muted-foreground">open {openTasks.length === 1 ? 'task' : 'tasks'}</span>
          </div>
        )}

        {plan.length > 0 ? (
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {planLeft.length > 0
              ? `Next: ${planLeft.map((task) => task.title).filter(Boolean).join(', ')}`
              : 'All done. The rest of today is a bonus.'}
            {habits.length > 0 && ` · habits ${habitsDoneCount}/${habits.length}`}
          </p>
        ) : (
          habitsLeft.length > 0 && (
            <p className="mt-1 truncate text-sm text-muted-foreground">
              Left: {habitsLeft.map((habit) => habit.title).filter(Boolean).join(', ')}
            </p>
          )
        )}

        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {overdue.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-1 font-medium text-destructive">
              <AlertTriangle className="h-3.5 w-3.5" />
              {overdue.length} overdue
            </span>
          )}
          {dueToday.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2.5 py-1 font-medium text-warning">
              {dueToday.length} due today
            </span>
          )}
          {overdue.length === 0 && dueToday.length === 0 && boardLoad !== 'error' && (
            <span className="text-muted-foreground">Nothing due today.</span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          {plan.length === 0 && boardLoad !== 'error' && (
            <button
              type="button"
              onClick={() => navigate('/tasks?plan=1')}
              className="inline-flex items-center gap-1 text-sm font-medium text-warning hover:underline"
            >
              <Sun className="h-3.5 w-3.5" /> Plan today
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/tasks')}
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Open tasks <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Goals against reality */}
      <section className="w-[86%] shrink-0 snap-center rounded-2xl border border-border bg-card p-4 sm:w-[60%] lg:w-auto">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Last 7 days, against what matters
        </h2>

        {goalProgress.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {goalsFailed
              ? 'Your goals could not be loaded. Refresh to try again.'
              : 'No goals set yet. Add one and time logged against it shows up here.'}
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {goalProgress.slice(0, 4).map((goal) => (
              <li key={goal.title} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <Target
                    className={
                      goal.minutes === 0
                        ? 'h-3.5 w-3.5 shrink-0 text-muted-foreground'
                        : 'h-3.5 w-3.5 shrink-0 text-success'
                    }
                  />
                  <span className="truncate text-foreground">{goal.title}</span>
                  {goal.priority && (
                    <span className="shrink-0 text-xs text-muted-foreground">{goal.priority}</span>
                  )}
                </span>
                <span
                  className={
                    goal.minutes === 0
                      ? 'shrink-0 font-medium text-muted-foreground'
                      : 'shrink-0 font-medium text-foreground'
                  }
                >
                  {entries ? formatHours(goal.minutes) : '—'}
                </span>
              </li>
            ))}
          </ul>
        )}

        {/* The finding worth interrupting someone for. */}
        {neglected.length > 0 && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-warning/10 p-2 text-sm text-warning">
            <Flame className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {neglected.length === 1
                ? `${neglected[0].title} is ${neglected[0].priority.toLowerCase()} priority and had no time in the last 7 days.`
                : `${neglected.length} of your highest-priority goals had no time in the last 7 days.`}
            </span>
          </p>
        )}
      </section>
    </div>
  );
};

export default TodayBand;
