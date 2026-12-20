import { useMemo, useState } from 'react';
import { ArrowRight, BatteryLow, BatteryMedium, Check, Clock, Sparkles, Target, Trophy, Zap } from 'lucide-react';
import { celebrate } from '../../lib/celebrate';
import { QUICK_WIN_MINUTES, rankNextUp } from '../../lib/nextUp';
import { countWinsToday, toDateKey, useTaskStore } from '../../store/taskStore';
import { useToast } from '../../hooks/use-toast';
import { openFocus } from '../Focus/focusStore';

const ENERGY_KEY = 'alterego_energy';

const toneClass = {
  urgent: 'bg-destructive/10 text-destructive',
  today: 'bg-warning/15 text-warning',
  normal: 'bg-primary/10 text-primary',
};

const formatMinutes = (minutes: number) =>
  minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;

/**
 * One task, not a list: what to do next and why, with the smallest possible
 * way to begin. "Not now" moves on without guilt. Low energy narrows it to
 * quick wins. Today's wins sit beside it so progress is visible.
 */
export const NextUpCard = () => {
  const tasks = useTaskStore((state) => state.tasks);
  const { toast } = useToast();
  const [lowEnergy, setLowEnergy] = useState(() => localStorage.getItem(ENERGY_KEY) === 'low');
  const [skipped, setSkipped] = useState<string[]>([]);

  const ranked = useMemo(() => rankNextUp(tasks, { lowEnergy }), [tasks, lowEnergy]);
  const queue = ranked.filter((entry) => !skipped.includes(entry.task.id));
  const current = queue[0] ?? null;
  const today = toDateKey(new Date());
  const wins = countWinsToday(tasks, today);
  const leftToday = tasks.filter(
    (task) => task.type === 'todo' && task.status !== 'completed' && task.deadline && task.deadline <= today,
  ).length;

  const setEnergy = (low: boolean) => {
    setLowEnergy(low);
    setSkipped([]);
    localStorage.setItem(ENERGY_KEY, low ? 'low' : 'normal');
  };

  const complete = (origin: Element) => {
    if (!current) return;
    useTaskStore.getState().toggleTaskCompletion(current.task.id);
    celebrate(origin);
    toast({ title: 'Done. One less thing.', description: current.task.title });
  };

  return (
    <section aria-label="Do this next" className="mb-6 grid gap-3 lg:grid-cols-[1fr_15rem]">
      <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            <Target className="h-4 w-4" />
            Do this next
          </p>
          <div role="radiogroup" aria-label="Your energy right now" className="inline-flex rounded-full border border-border bg-background/70 p-0.5 text-xs">
            {[
              { low: false, label: 'Normal energy', icon: BatteryMedium },
              { low: true, label: 'Low energy', icon: BatteryLow },
            ].map(({ low, label, icon: Icon }) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={lowEnergy === low}
                onClick={() => setEnergy(low)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition-colors ${
                  lowEnergy === low ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {current ? (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${toneClass[current.tone]}`}>{current.reason}</span>
              {current.task.estimatedDuration > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  about {formatMinutes(current.task.estimatedDuration)}
                </span>
              )}
              {lowEnergy && (
                <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-xs text-success">
                  <Zap className="h-3 w-3" />
                  Quick win
                </span>
              )}
            </div>
            <h2 className="mt-2 break-words text-2xl font-semibold tracking-tight text-foreground sm:text-[1.65rem]">
              {current.task.title}
            </h2>
            {current.nextStep && (
              <p className="mt-2 text-sm text-muted-foreground">
                Start with: <span className="font-medium text-foreground">{current.nextStep}</span>
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openFocus({ taskId: current.task.id, minutes: 25 })}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm shadow-primary/20 transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Sparkles className="h-4 w-4" />
                Focus on it
              </button>
              <button
                type="button"
                onClick={() => openFocus({ taskId: current.task.id, minutes: 5 })}
                className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Five minutes is enough to get going. Keep going if it clicks."
              >
                Just 5 minutes
              </button>
              <button
                type="button"
                onClick={(event) => complete(event.currentTarget)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-success/40 bg-success/10 px-4 py-2.5 text-sm font-medium text-success transition hover:bg-success/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Check className="h-4 w-4" />
                Done
              </button>
              {queue.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSkipped((ids) => [...ids, current.task.id])}
                  className="ml-auto inline-flex items-center gap-1 rounded-xl px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Not now
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="mt-4">
            <h2 className="text-xl font-semibold text-foreground">
              {lowEnergy ? 'No quick wins on the list' : skipped.length > 0 ? 'That’s everything for now' : 'Your plate is clear'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {lowEnergy
                ? `Nothing here takes ${QUICK_WIN_MINUTES} minutes or less. Break a task into tiny steps, or rest. Rest counts.`
                : skipped.length > 0
                  ? 'You passed on the rest. Fair enough.'
                  : 'Nothing is waiting. Dump whatever is on your mind into the box below.'}
            </p>
            {skipped.length > 0 && (
              <button
                type="button"
                onClick={() => setSkipped([])}
                className="mt-3 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-accent"
              >
                Show them again
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm sm:gap-4 sm:p-5 lg:flex-col lg:items-start lg:justify-center">
        <span
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-12 sm:w-12 sm:rounded-2xl ${
            wins > 0 ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'
          }`}
        >
          <Trophy className="h-5 w-5 sm:h-6 sm:w-6" />
        </span>
        <div className="min-w-0">
          <p className="flex items-baseline gap-2 lg:block">
            <span className="text-2xl font-semibold tabular-nums text-foreground sm:text-3xl">{wins}</span>
            <span className="text-sm text-muted-foreground lg:block">{wins === 1 ? 'win today' : 'wins today'}</span>
          </p>
          <p className="text-xs text-muted-foreground lg:mt-1">
            {leftToday > 0 ? `${leftToday} still due today or late` : wins > 0 ? 'Nothing else due today' : 'Every finished thing counts'}
          </p>
        </div>
      </div>
    </section>
  );
};

export default NextUpCard;
