import { normalizeTaskType, toDateKey, type Task } from '../store/taskStore';

/**
 * Picks what to do next, so there is one obvious thing instead of a list to
 * weigh. Late work first, then today's, then what is already started, then
 * priority. On a low-energy day only quick wins are offered, smallest first.
 */

export const QUICK_WIN_MINUTES = 15;

export type NextUp = {
  task: Task;
  /** Why this one, in a few words. */
  reason: string;
  tone: 'urgent' | 'today' | 'normal';
  /** First unfinished step, if the task is broken down. */
  nextStep: string | null;
};

const daysBetween = (fromKey: string, toKey: string) =>
  Math.round((new Date(`${toKey}T12:00:00`).getTime() - new Date(`${fromKey}T12:00:00`).getTime()) / 86_400_000);

const describe = (task: Task, today: string): Pick<NextUp, 'reason' | 'tone'> => {
  if (task.deadline && task.deadline < today) {
    const late = daysBetween(task.deadline, today);
    return { reason: late === 1 ? 'Was due yesterday' : `Overdue by ${late} days`, tone: 'urgent' };
  }
  if (task.deadline === today) return { reason: 'Due today', tone: 'today' };
  if (task.plannedFor === today) return { reason: 'On today’s plan', tone: 'today' };
  if (task.status === 'in-progress') return { reason: 'Already started', tone: 'normal' };
  if (task.priority === 'high') return { reason: 'High priority', tone: 'normal' };
  if (task.deadline && daysBetween(today, task.deadline) <= 3) return { reason: 'Due soon', tone: 'normal' };
  return { reason: 'Next on your list', tone: 'normal' };
};

const score = (task: Task, today: string) => {
  let value = 0;
  if (task.deadline && task.deadline < today) value += 1000 + Math.min(daysBetween(task.deadline, today), 30);
  else if (task.deadline === today) value += 800;
  else if (task.deadline) value += Math.max(0, 300 - daysBetween(today, task.deadline) * 20);
  // What you picked for today comes first. Late work you looked at and left out stays behind it:
  // the plan is the decision, and second-guessing it is what the plan is there to stop.
  if (task.plannedFor === today) value += 2000;
  if (task.status === 'in-progress') value += 400;
  value += task.priority === 'high' ? 200 : task.priority === 'medium' ? 100 : 0;
  return value;
};

export const isQuickWin = (task: Task) => {
  const left = (task.steps ?? []).filter((step) => !step.done).length;
  return (task.estimatedDuration > 0 && task.estimatedDuration <= QUICK_WIN_MINUTES) || left === 1;
};

export const rankNextUp = (tasks: Task[], { lowEnergy = false, today = toDateKey(new Date()) } = {}): NextUp[] => {
  const open = tasks.filter((task) => normalizeTaskType(task.type) === 'todo' && task.status !== 'completed');
  const pool = lowEnergy ? open.filter(isQuickWin) : open;
  return pool
    .map((task) => ({ task, score: score(task, today) }))
    .sort((a, b) =>
      lowEnergy
        ? a.task.estimatedDuration - b.task.estimatedDuration || b.score - a.score
        : b.score - a.score || a.task.createdAt.localeCompare(b.task.createdAt),
    )
    .map(({ task }) => ({
      task,
      ...describe(task, today),
      nextStep: (task.steps ?? []).find((step) => !step.done)?.text ?? null,
    }));
};
