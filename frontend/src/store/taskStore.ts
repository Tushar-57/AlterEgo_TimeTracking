import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { dayOf } from '../lib/day';

export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'todo' | 'in-progress' | 'completed';
export type TaskType = 'todo' | 'habit';

/** One small, concrete piece of a task. Small enough to start without thinking. */
export interface TaskStep {
  id: string;
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  type: TaskType;
  title: string;
  description: string;
  projectId?: string;
  tags: string[];
  assigneeId?: string;
  startDate?: string;
  endDate?: string;
  priority: TaskPriority;
  status: TaskStatus;
  estimatedDuration: number;
  timeSpent: number;
  deadline?: string;
  /** The day (YYYY-MM-DD) this to-do was picked for in "Plan today". Not a deadline. */
  plannedFor?: string;
  followUpDate?: string;
  noteToAI?: string;
  streakTarget?: number;
  currentStreak: number;
  completedDates: string[];
  steps?: TaskStep[];
  createdAt: string;
  updatedAt: string;
}

/** A new task or habit with sensible defaults, ready for addTask. */
export const buildTask = (type: TaskType, title: string, extra: Partial<Task> = {}): Task => {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    type,
    title,
    description: '',
    tags: [],
    priority: 'medium',
    status: type === 'habit' ? 'in-progress' : 'todo',
    estimatedDuration: type === 'habit' ? 15 : 30,
    timeSpent: 0,
    streakTarget: type === 'habit' ? 7 : undefined,
    currentStreak: 0,
    completedDates: [],
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
};

/** What still has to reach the server, by task id. */
export type PendingChange = 'upsert' | 'delete';

interface TaskState {
  tasks: Task[];
  /** Email of the account these tasks belong to. Null only for data saved before this was tracked. */
  owner: string | null;
  pending: Record<string, PendingChange>;
  adoptOwner: (email: string) => void;
  clearIfSaved: () => void;
  mergeFromServer: (tasks: Task[]) => void;
  markSaved: (savedTasks: Task[]) => void;
  refreshHabits: () => void;
  addTask: (task: Task) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  updateTaskStatus: (id: string, status: TaskStatus) => void;
  /** Ticks or unticks a habit for `dayKey` (default: the day you are in). To-dos ignore it. */
  toggleTaskCompletion: (id: string, dayKey?: string) => void;
  addStarterHabits: () => void;
}

export const toDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * The day you are in, as YYYY-MM-DD. Past midnight it is still yesterday
 * until the day-start hour (see lib/day), so late-night ticks land on the
 * day you were living.
 */
export const todayKey = (now: Date = new Date()) => toDateKey(dayOf(now));

/** The day `days` away from the one you are in. */
export const dayKeyFromToday = (days: number, now: Date = new Date()) => {
  const date = dayOf(now);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
};

export const normalizeTaskType = (rawType: unknown): TaskType => {
  const normalized = String(rawType || '').trim().toLowerCase();
  return normalized === 'habit' ? 'habit' : 'todo';
};

const normalizeTaskStatus = (rawStatus: unknown): TaskStatus => {
  const normalized = String(rawStatus || '').trim().toLowerCase();
  return normalized === 'completed' || normalized === 'in-progress' ? normalized : 'todo';
};

/**
 * Days in a row, ending now. If today is not ticked yet the run still stands and
 * is counted from yesterday: a streak is broken by a missed day, not by it being
 * the morning.
 */
export const countCurrentRun = (isDone: (dateKey: string) => boolean) => {
  const cursor = dayOf();
  if (!isDone(toDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let run = 0;
  while (isDone(toDateKey(cursor))) {
    run += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return run;
};

/**
 * A habit's status and streak follow from the days it was ticked. Storing them
 * separately left yesterday's "completed" standing the next morning.
 */
const normalizeTask = (task: Task): Task => {
  const type = normalizeTaskType(task.type);
  const completedDates = Array.isArray(task.completedDates)
    ? task.completedDates.filter((date): date is string => typeof date === 'string')
    : [];
  const days = new Set(completedDates);
  const nowIso = new Date().toISOString();

  return {
    ...task,
    type,
    title: task.title ?? '',
    description: task.description ?? '',
    priority: ['low', 'medium', 'high'].includes(task.priority) ? task.priority : 'medium',
    status:
      type === 'habit'
        ? days.has(todayKey())
          ? 'completed'
          : 'in-progress'
        : normalizeTaskStatus(task.status),
    tags: Array.isArray(task.tags) ? task.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    estimatedDuration: Number(task.estimatedDuration) || 0,
    timeSpent: Number(task.timeSpent) || 0,
    completedDates,
    steps: Array.isArray(task.steps)
      ? task.steps
          .filter((step): step is TaskStep => Boolean(step) && typeof step.text === 'string' && step.text.trim() !== '')
          .map((step) => ({ id: String(step.id || crypto.randomUUID()), text: step.text, done: Boolean(step.done) }))
      : [],
    currentStreak: type === 'habit' ? countCurrentRun((key) => days.has(key)) : 0,
    createdAt: task.createdAt || nowIso,
    updatedAt: task.updatedAt || nowIso,
  };
};

/** A to-do remembers the day it was finished, however it was marked finished. */
const withTodoStatus = (task: Task, status: TaskStatus): Task => ({
  ...task,
  status,
  completedDates:
    status !== 'completed' ? [] : task.status === 'completed' ? task.completedDates : [todayKey()],
});

const buildStarterHabit = (overrides: Pick<Task, 'title' | 'description' | 'estimatedDuration' | 'streakTarget'>): Task => {
  const nowIso = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    type: 'habit',
    tags: [],
    priority: 'medium',
    status: 'in-progress',
    timeSpent: 0,
    currentStreak: 0,
    completedDates: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
};

const ownerKey = (email: string) => email.trim().toLowerCase();

export const useTaskStore = create<TaskState>()(
  persist(
    (set) => {
      /** Change one task, and note that the server does not have the change yet. */
      const change = (id: string, apply: (task: Task) => Task) =>
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? normalizeTask({ ...apply(task), updatedAt: new Date().toISOString() }) : task
          ),
          pending: { ...state.pending, [id]: 'upsert' as const },
        }));

      const append = (tasks: Task[]) =>
        set((state) => ({
          tasks: [...state.tasks, ...tasks],
          pending: {
            ...state.pending,
            ...Object.fromEntries(tasks.map((task) => [task.id, 'upsert' as const])),
          },
        }));

      return {
        tasks: [],
        owner: null,
        pending: {},
        adoptOwner: (email) =>
          set((state) => {
            const owner = ownerKey(email);
            if (!owner || state.owner === owner) return state;
            // Someone else's board on a shared browser. Never show it, never push it.
            return state.owner === null ? { owner } : { owner, tasks: [], pending: {} };
          }),
        clearIfSaved: () =>
          set((state) => (Object.keys(state.pending).length > 0 ? state : { tasks: [], owner: null })),
        mergeFromServer: (serverTasks) =>
          set((state) => {
            const local = new Map(state.tasks.map((task) => [task.id, task]));
            const onServer = new Set(serverTasks.map((task) => task.id));

            const merged = serverTasks
              .filter((task) => state.pending[task.id] !== 'delete')
              .map((task) => {
                const mine = state.pending[task.id] === 'upsert' ? local.get(task.id) : undefined;
                return mine && mine.updatedAt >= (task.updatedAt || '') ? mine : task;
              });
            const created = state.tasks.filter(
              (task) => state.pending[task.id] === 'upsert' && !onServer.has(task.id)
            );

            return { tasks: [...merged, ...created].map(normalizeTask) };
          }),
        // Anything edited while the save was in flight stays pending for the next one.
        markSaved: (savedTasks) => set((state) => (state.tasks === savedTasks ? { pending: {} } : state)),
        refreshHabits: () => set((state) => ({ tasks: state.tasks.map(normalizeTask) })),
        addTask: (task) => append([normalizeTask({ ...task, updatedAt: new Date().toISOString() })]),
        updateTask: (id, updates) =>
          change(id, (task) => {
            const next = { ...task, ...updates };
            return normalizeTaskType(next.type) === 'todo' && updates.status
              ? { ...next, completedDates: withTodoStatus(task, updates.status).completedDates }
              : next;
          }),
        deleteTask: (id) =>
          set((state) => ({
            tasks: state.tasks.filter((task) => task.id !== id),
            pending: { ...state.pending, [id]: 'delete' as const },
          })),
        updateTaskStatus: (id, status) => change(id, (task) => withTodoStatus(task, status)),
        toggleTaskCompletion: (id, dayKey = todayKey()) =>
          change(id, (task) => {
            if (normalizeTaskType(task.type) === 'todo') {
              return withTodoStatus(task, task.status === 'completed' ? 'todo' : 'completed');
            }
            return {
              ...task,
              completedDates: task.completedDates.includes(dayKey)
                ? task.completedDates.filter((date) => date !== dayKey)
                : [...task.completedDates, dayKey],
            };
          }),
        addStarterHabits: () =>
          append([
            buildStarterHabit({
              title: 'Plan the day',
              description: 'Ten minutes to pick the one thing that would make today count.',
              estimatedDuration: 10,
              streakTarget: 7,
            }),
            buildStarterHabit({
              title: 'Evening look back',
              description: 'Write down one thing that moved and one thing in the way.',
              estimatedDuration: 10,
              streakTarget: 5,
            }),
          ]),
      };
    },
    {
      name: 'task-storage',
      partialize: ({ tasks, owner, pending }) => ({ tasks, owner, pending }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<TaskState>;
        return {
          ...current,
          owner: saved.owner ?? null,
          pending: saved.pending ?? {},
          tasks: Array.isArray(saved.tasks) ? saved.tasks.map(normalizeTask) : [],
        };
      },
    }
  )
);

/* Steps. Kept as plain helpers over updateTask so they sync like any other edit. */

const editSteps = (taskId: string, edit: (steps: TaskStep[]) => TaskStep[]) => {
  const state = useTaskStore.getState();
  const task = state.tasks.find((candidate) => candidate.id === taskId);
  if (task) state.updateTask(taskId, { steps: edit(task.steps ?? []) });
};

export const addTaskStep = (taskId: string, text: string) => {
  const value = text.trim();
  if (value) editSteps(taskId, (steps) => [...steps, { id: crypto.randomUUID(), text: value, done: false }]);
};

export const toggleTaskStep = (taskId: string, stepId: string) =>
  editSteps(taskId, (steps) => steps.map((step) => (step.id === stepId ? { ...step, done: !step.done } : step)));

export const removeTaskStep = (taskId: string, stepId: string) =>
  editSteps(taskId, (steps) => steps.filter((step) => step.id !== stepId));

/* Today's plan: a few to-dos picked each morning. Stored on the task so it syncs with the board. */

const isOpenTodo = (task: Task) => normalizeTaskType(task.type) === 'todo' && task.status !== 'completed';

/** To-dos picked for `today`, open or finished today, in the order they were picked. */
export const plannedFor = (tasks: Task[], today = todayKey()) =>
  tasks.filter(
    (task) =>
      normalizeTaskType(task.type) === 'todo' &&
      task.plannedFor === today &&
      (task.status !== 'completed' || task.completedDates.includes(today)),
  );

/** Open to-dos that were planned for an earlier day and did not happen. */
export const leftFromBefore = (tasks: Task[], today = todayKey()) =>
  tasks.filter((task) => isOpenTodo(task) && Boolean(task.plannedFor) && (task.plannedFor as string) < today);

/** Puts exactly `ids` on today's plan. Unpicked leftovers from earlier days are let go, not carried forever. */
export const savePlan = (ids: string[], today = todayKey()) => {
  const state = useTaskStore.getState();
  const picked = new Set(ids);
  for (const task of state.tasks) {
    if (picked.has(task.id)) {
      if (task.plannedFor !== today) state.updateTask(task.id, { plannedFor: today });
    } else if (task.plannedFor && isOpenTodo(task) && task.plannedFor <= today) {
      state.updateTask(task.id, { plannedFor: undefined });
    }
  }
};

export const togglePlannedToday = (id: string, today = todayKey()) => {
  const state = useTaskStore.getState();
  const task = state.tasks.find((candidate) => candidate.id === id);
  if (task) state.updateTask(id, { plannedFor: task.plannedFor === today ? undefined : today });
};

/** Today's finished to-dos and ticked habits. */
export const countWinsToday = (tasks: Task[], today = todayKey()) =>
  tasks.filter((task) => task.completedDates.includes(today)).length;
