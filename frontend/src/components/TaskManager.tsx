import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Flag,
  ListChecks,
  ListTodo,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { countCurrentRun, normalizeTaskType, toDateKey, useTaskStore } from '../store/taskStore';
import { flushTaskBoard, loadTaskBoard, useTaskBoardStatus } from '../store/taskBoardSync';
import { useAuth } from '../context/AuthContext';
import type { Task, TaskPriority, TaskStatus, TaskType } from '../store/taskStore';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { authHeaders } from '../lib/http';
import { formatMinutesAsHoursMinutes } from '../utils/utils';
import { EmptyState, PageHeader, Skeleton } from './ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './Calendar_updated/components/ui/dialog';
import { ToastAction } from './ui/toast';
import { useToast } from '../hooks/use-toast';
import { celebrate } from '../lib/celebrate';
import { NextUpCard } from './Tasks/NextUpCard';
import { QuickAddBar } from './Tasks/QuickAddBar';
import { TaskSteps, TaskTimerButtons } from './Tasks/TaskExtras';

type DraftTask = {
  type: TaskType;
  title: string;
  description: string;
  projectId: string;
  priority: TaskPriority;
  status: TaskStatus;
  tagsInput: string;
  estimatedDuration: number;
  deadline: string;
  followUpDate: string;
  noteToAI: string;
  streakTarget: number;
};

type ProjectOption = {
  id: string;
  name: string;
};

type TagOption = {
  id: string;
  name: string;
};

type HabitContributionCell = {
  dateKey: string;
  label: string;
  count: number;
  level: 0 | 1 | 2 | 3;
  inRange: boolean;
};

type HabitSeriesPoint = {
  dateKey: string;
  label: string;
  completedHabits: number;
};

type HabitTrendSnapshot = {
  contributionWeeks: HabitContributionCell[][];
  contributionMonthLabels: string[];
  contributionRangeLabel: string;
  maxContributionCount: number;
  dailySeries: HabitSeriesPoint[];
  currentRun: number;
  longestRun: number;
  activeDays: number;
  totalCompletionEvents: number;
};

type HabitSyncPayload = {
  capturedAt: string;
  summary: {
    totalHabits: number;
    completedToday: number;
    highestStreak: number;
    totalCompletionEvents: number;
    activeDays: number;
    currentRun: number;
    longestRun: number;
  };
  dailyCompletionCounts: Record<string, number>;
  habits: Array<{
    id: string;
    title: string;
    description: string;
    tags: string[];
    priority: string;
    currentStreak: number;
    streakTarget: number;
    completionCount: number;
    completionRate7d: number;
    completionRate30d: number;
    completedDates: string[];
    lastCompletedDate: string | null;
    pattern: string;
    estimatedDuration?: number;
    totalTimeSpent?: number;
    noteToAI?: string;
    updatedAt: string;
  }>;
};

const priorityStyles: Record<TaskPriority, string> = {
  low: 'bg-secondary text-secondary-foreground',
  medium: 'bg-warning/15 text-warning',
  high: 'bg-destructive/10 text-destructive',
};

const priorityLabels: Record<TaskPriority, string> = { low: 'Low', medium: 'Medium', high: 'High' };

const modeThemes: Record<TaskType, { cardBorder: string; title: string; subtitle: string }> = {
  todo: {
    cardBorder: 'border-border',
    title: 'Tasks',
    subtitle: 'Capture outcomes, due dates, and clear execution blocks.',
  },
  habit: {
    cardBorder: 'border-border',
    title: 'Habits',
    subtitle: 'Build repeatable routines with visible streak momentum.',
  },
};

const CONTRIBUTION_WINDOW_DAYS = 140;
const HABIT_LINE_WINDOW_DAYS = 30;

const parseDateKey = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const shiftDays = (date: Date, days: number) => {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + days);
  return shifted;
};

const sortDateKeysAsc = (left: string, right: string) => left.localeCompare(right);

const buildHabitCompletionMap = (habitTasks: Task[]) => {
  const completionMap = new Map<string, number>();

  habitTasks.forEach((habit) => {
    const uniqueDates = Array.from(new Set(habit.completedDates));
    uniqueDates.forEach((dateKey) => {
      if (!dateKey || typeof dateKey !== 'string') {
        return;
      }
      completionMap.set(dateKey, (completionMap.get(dateKey) || 0) + 1);
    });
  });

  return completionMap;
};

const resolveContributionLevel = (count: number, maxCount: number): 0 | 1 | 2 | 3 => {
  if (count <= 0 || maxCount <= 0) {
    return 0;
  }

  const lowerThreshold = Math.max(1, Math.ceil(maxCount * 0.34));
  const midThreshold = Math.max(lowerThreshold + 1, Math.ceil(maxCount * 0.67));

  if (count <= lowerThreshold) {
    return 1;
  }

  if (count < midThreshold) {
    return 2;
  }

  return 3;
};

const buildHabitContributionWeeks = (completionMap: Map<string, number>) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const windowStart = shiftDays(today, -(CONTRIBUTION_WINDOW_DAYS - 1));
  const calendarStart = shiftDays(windowStart, -windowStart.getDay());
  const calendarEnd = shiftDays(today, 6 - today.getDay());

  const cells: HabitContributionCell[] = [];
  for (let cursor = new Date(calendarStart); cursor <= calendarEnd; cursor = shiftDays(cursor, 1)) {
    const dateKey = toDateKey(cursor);
    const inRange = cursor >= windowStart && cursor <= today;
    const count = inRange ? completionMap.get(dateKey) || 0 : 0;

    cells.push({
      dateKey,
      label: cursor.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      count,
      level: 0,
      inRange,
    });
  }

  const maxCount = cells.reduce((max, cell) => (cell.inRange ? Math.max(max, cell.count) : max), 0);

  const normalizedCells = cells.map((cell) => ({
    ...cell,
    level: cell.inRange ? resolveContributionLevel(cell.count, maxCount) : 0,
  }));

  const contributionWeeks: HabitContributionCell[][] = [];
  for (let index = 0; index < normalizedCells.length; index += 7) {
    contributionWeeks.push(normalizedCells.slice(index, index + 7));
  }

  const contributionMonthLabels = contributionWeeks.map((week) => {
    const monthMarker = week.find((cell) => {
      if (!cell.inRange) {
        return false;
      }
      const date = parseDateKey(cell.dateKey);
      return date.getDate() === 1;
    });

    if (!monthMarker) {
      return '';
    }

    return parseDateKey(monthMarker.dateKey).toLocaleDateString('en-US', { month: 'short' });
  });

  const contributionRangeLabel = `${windowStart.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })} - ${today.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })}`;

  return {
    contributionWeeks,
    contributionMonthLabels,
    contributionRangeLabel,
    maxContributionCount: maxCount,
  };
};

const buildDailyHabitSeries = (completionMap: Map<string, number>) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = shiftDays(today, -(HABIT_LINE_WINDOW_DAYS - 1));

  const dailySeries: HabitSeriesPoint[] = [];
  for (let offset = 0; offset < HABIT_LINE_WINDOW_DAYS; offset += 1) {
    const date = shiftDays(start, offset);
    const dateKey = toDateKey(date);
    dailySeries.push({
      dateKey,
      label: date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      }),
      completedHabits: completionMap.get(dateKey) || 0,
    });
  }

  return dailySeries;
};

const computeHabitRuns = (completionMap: Map<string, number>) => {
  const currentRun = countCurrentRun((dateKey) => (completionMap.get(dateKey) || 0) > 0);

  const sortedKeys = Array.from(completionMap.keys()).sort(sortDateKeysAsc);
  let longestRun = 0;
  let running = 0;
  let previousDate: Date | null = null;
  let activeDays = 0;

  sortedKeys.forEach((key) => {
    if ((completionMap.get(key) || 0) <= 0) {
      return;
    }

    activeDays += 1;
    const date = parseDateKey(key);

    if (!previousDate) {
      running = 1;
      longestRun = Math.max(longestRun, running);
      previousDate = date;
      return;
    }

    const expectedNext = shiftDays(previousDate, 1);
    if (toDateKey(expectedNext) === key) {
      running += 1;
    } else {
      running = 1;
    }

    longestRun = Math.max(longestRun, running);
    previousDate = date;
  });

  return {
    currentRun,
    longestRun,
    activeDays,
  };
};

const buildHabitTrendSnapshot = (habitTasks: Task[]): HabitTrendSnapshot => {
  const completionMap = buildHabitCompletionMap(habitTasks);
  const contribution = buildHabitContributionWeeks(completionMap);
  const dailySeries = buildDailyHabitSeries(completionMap);
  const runs = computeHabitRuns(completionMap);
  const totalCompletionEvents = Array.from(completionMap.values()).reduce((sum, value) => sum + value, 0);

  return {
    contributionWeeks: contribution.contributionWeeks,
    contributionMonthLabels: contribution.contributionMonthLabels,
    contributionRangeLabel: contribution.contributionRangeLabel,
    maxContributionCount: contribution.maxContributionCount,
    dailySeries,
    currentRun: runs.currentRun,
    longestRun: runs.longestRun,
    activeDays: runs.activeDays,
    totalCompletionEvents,
  };
};

const buildHabitSyncPayload = (habitTasks: Task[], trendSnapshot: HabitTrendSnapshot): HabitSyncPayload => {
  const completionMap = buildHabitCompletionMap(habitTasks);
  const todayKey = toDateKey(new Date());
  const weekStartKey = toDateKey(shiftDays(new Date(), -6));
  const monthStartKey = toDateKey(shiftDays(new Date(), -29));

  const sortedDailyKeys = Array.from(completionMap.keys()).sort(sortDateKeysAsc);
  const dailyCompletionCounts = Object.fromEntries(
    sortedDailyKeys.map((key) => [key, completionMap.get(key) || 0])
  );

  const analyzeCompletionPattern = (dates: string[]): string => {
    if (dates.length === 0) return 'not_started';
    if (dates.length === 1) return 'started';
    
    const recentCompletions = dates.filter((dateKey) => dateKey >= weekStartKey).length;

    if (recentCompletions >= 5) return 'very_consistent';
    if (recentCompletions >= 3) return 'consistent';
    if (recentCompletions >= 1) return 'struggling';
    return 'stalled';
  };

  const sortedHabits = [...habitTasks]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((habit) => {
      const completedDates = Array.from(new Set(habit.completedDates)).sort(sortDateKeysAsc);
      const last7Days = completedDates.filter((dateKey) => dateKey >= weekStartKey);
      const last30Days = completedDates.filter((dateKey) => dateKey >= monthStartKey);
      
      return {
        id: habit.id,
        title: habit.title,
        description: habit.description || '',
        tags: [...habit.tags].sort(),
        priority: habit.priority,
        currentStreak: habit.currentStreak,
        streakTarget: habit.streakTarget || 1,
        completionCount: completedDates.length,
        completionRate7d: Math.round((last7Days.length / 7) * 100),
        completionRate30d: Math.round((last30Days.length / 30) * 100),
        completedDates: last30Days, // Only send last 30 days to keep payload reasonable
        lastCompletedDate: completedDates[completedDates.length - 1] || null,
        pattern: analyzeCompletionPattern(completedDates),
        estimatedDuration: habit.estimatedDuration,
        totalTimeSpent: habit.timeSpent,
        noteToAI: habit.noteToAI || '',
        updatedAt: habit.updatedAt,
      };
    });

  const capturedAt =
    sortedHabits.reduce((latest, habit) => {
      if (!latest) {
        return habit.updatedAt;
      }
      return habit.updatedAt > latest ? habit.updatedAt : latest;
    }, '') || 'no-habit-updates';

  const highestStreak = habitTasks.reduce((max, habit) => Math.max(max, habit.currentStreak), 0);

  return {
    capturedAt,
    summary: {
      totalHabits: habitTasks.length,
      completedToday: completionMap.get(todayKey) || 0,
      highestStreak,
      totalCompletionEvents: trendSnapshot.totalCompletionEvents,
      activeDays: trendSnapshot.activeDays,
      currentRun: trendSnapshot.currentRun,
      longestRun: trendSnapshot.longestRun,
    },
    dailyCompletionCounts,
    habits: sortedHabits,
  };
};

const formatSeriesTick = (dateKey: string) => parseDateKey(dateKey).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const formatDuration = (minutes: number) => {
  const safeMinutes = Math.max(0, Math.floor(Number.isFinite(minutes) ? minutes : 0));
  return safeMinutes > 0 && safeMinutes < 60 ? `${safeMinutes}m` : formatMinutesAsHoursMinutes(safeMinutes);
};

const formatDate = (value?: string) => {
  if (!value) {
    return 'Not set';
  }

  const parsed = parseDateKey(value.slice(0, 10));
  if (Number.isNaN(parsed.getTime())) {
    return 'Not set';
  }

  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const isCompletedToday = (task: Task) => task.completedDates.includes(toDateKey(new Date()));

const isOverdue = (task: Task) =>
  task.status !== 'completed' && Boolean(task.deadline) && task.deadline!.slice(0, 10) < toDateKey(new Date());

/**
 * Open tasks by deadline, finished ones last. The list used to sort by last
 * change, so ticking something moved it out from under your cursor.
 */
const compareTasks = (left: Task, right: Task) => {
  const byCreated = left.createdAt.localeCompare(right.createdAt);
  if (normalizeTaskType(left.type) === 'habit') return byCreated;

  const leftDone = left.status === 'completed';
  const rightDone = right.status === 'completed';
  if (leftDone !== rightDone) return leftDone ? 1 : -1;
  if (leftDone) return right.updatedAt.localeCompare(left.updatedAt);
  // No deadline sorts after every real one.
  return (left.deadline || '9999').localeCompare(right.deadline || '9999') || byCreated;
};

const defaultDraft = (mode: TaskType): DraftTask => ({
  type: mode,
  title: '',
  description: '',
  projectId: '',
  priority: 'medium',
  status: mode === 'habit' ? 'in-progress' : 'todo',
  tagsInput: '',
  estimatedDuration: mode === 'habit' ? 15 : 30,
  deadline: '',
  followUpDate: '',
  noteToAI: '',
  streakTarget: 7,
});

const draftFromTask = (task: Task): DraftTask => ({
  type: normalizeTaskType(task.type),
  title: task.title,
  description: task.description,
  projectId: task.projectId ? String(task.projectId) : '',
  priority: task.priority,
  status: task.status,
  tagsInput: task.tags.join(', '),
  estimatedDuration: task.estimatedDuration,
  deadline: task.deadline || '',
  followUpDate: task.followUpDate || '',
  noteToAI: task.noteToAI || '',
  streakTarget: task.streakTarget || 7,
});

const TaskManager = () => {
  const { tasks, addTask, updateTask, deleteTask, updateTaskStatus, toggleTaskCompletion, addStarterHabits } =
    useTaskStore();
  const { load: boardLoad, saveFailed } = useTaskBoardStatus();
  const { toast } = useToast();
  const lastHabitSyncSignatureRef = useRef<string>('');
  const hasChosenModeRef = useRef(false);

  const [activeMode, setActiveMode] = useState<TaskType>('todo');
  const [showEditor, setShowEditor] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [taskSearch, setTaskSearch] = useState('');
  const [draft, setDraft] = useState<DraftTask>(defaultDraft('todo'));
  const [savedDraft, setSavedDraft] = useState<DraftTask>(draft);
  const [availableProjects, setAvailableProjects] = useState<ProjectOption[]>([]);
  const [availableTags, setAvailableTags] = useState<TagOption[]>([]);
  const [loadingTaskMeta, setLoadingTaskMeta] = useState(false);
  const { token, user } = useAuth();
  const email = user?.email;

  useEffect(() => {
    void loadTaskBoard(email);
  }, [email]);

  useEffect(() => {
    let cancelled = false;

    const loadTaskMeta = async () => {
      setLoadingTaskMeta(true);
      const init: RequestInit = { headers: authHeaders(token), credentials: 'include' };

      try {
        const [projectsResponse, tagsResponse] = await Promise.all([
          fetch('/api/projects/userProjects', init),
          fetch('/api/tags', init),
        ]);

        const projectsPayload = projectsResponse.ok
          ? ((await projectsResponse.json().catch(() => [])) as Array<{ id?: number | string; name?: string }>)
          : [];
        const tagsPayload = tagsResponse.ok
          ? ((await tagsResponse.json().catch(() => [])) as Array<{ id?: number | string; name?: string }>)
          : [];

        if (cancelled) {
          return;
        }

        const normalizedProjects = (Array.isArray(projectsPayload) ? projectsPayload : [])
          .map((project) => {
            const id = String(project.id ?? '').trim();
            const name = String(project.name ?? '').trim();
            if (!id || !name) {
              return null;
            }
            return { id, name };
          })
          .filter((project): project is ProjectOption => project !== null);

        const normalizedTags = (Array.isArray(tagsPayload) ? tagsPayload : [])
          .map((tag) => {
            const id = String(tag.id ?? '').trim();
            const name = String(tag.name ?? '').trim();
            if (!id || !name) {
              return null;
            }
            return { id, name };
          })
          .filter((tag): tag is TagOption => tag !== null);

        setAvailableProjects(normalizedProjects);
        setAvailableTags(normalizedTags);
      } catch {
        if (!cancelled) {
          setAvailableProjects([]);
          setAvailableTags([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingTaskMeta(false);
        }
      }
    };

    void loadTaskMeta();

    return () => {
      cancelled = true;
    };
  }, [token]);

  // Someone who only keeps habits should land on them. Decided once, when the
  // board arrives: doing it on every change moved people to Habits the moment
  // they removed their last task.
  useEffect(() => {
    if (boardLoad === 'loading' || hasChosenModeRef.current) return;
    hasChosenModeRef.current = true;
    const { tasks: loaded } = useTaskStore.getState();
    if (loaded.length > 0 && loaded.every((task) => normalizeTaskType(task.type) === 'habit')) {
      setActiveMode('habit');
    }
  }, [boardLoad]);

  const modeTasks = useMemo(() => {
    return tasks.filter((task) => normalizeTaskType(task.type) === activeMode).sort(compareTasks);
  }, [activeMode, tasks]);

  const allHabitTasks = useMemo(
    () => tasks.filter((task) => normalizeTaskType(task.type) === 'habit'),
    [tasks]
  );

  const habitTrendSnapshot = useMemo(
    () => buildHabitTrendSnapshot(allHabitTasks),
    [allHabitTasks]
  );

  useEffect(() => {
    // Before the board has loaded this would report "no habits" to the coach.
    if (boardLoad !== 'ready') {
      return;
    }

    const payload = buildHabitSyncPayload(allHabitTasks, habitTrendSnapshot);
    const signature = JSON.stringify(payload);

    if (signature === lastHabitSyncSignatureRef.current) {
      return;
    }

    lastHabitSyncSignatureRef.current = signature;

    const syncHabitsToAgentic = async () => {
      try {
        await fetch('/api/agentic/habits/snapshot', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(token),
          },
          credentials: 'include',
          body: JSON.stringify(payload),
        });
      } catch (error) {
        console.warn('Habit snapshot sync failed:', error);
      }
    };

    void syncHabitsToAgentic();
  }, [allHabitTasks, boardLoad, habitTrendSnapshot, token]);

  const filteredTasks = useMemo(() => {
    const words = taskSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return modeTasks
      .filter((task) => (statusFilter === 'all' ? true : task.status === statusFilter))
      .filter((task) => (priorityFilter === 'all' ? true : task.priority === priorityFilter))
      .filter((task) => {
        if (words.length === 0) return true;
        const haystack = [task.title, task.description, ...task.tags].join(' ').toLowerCase();
        return words.every((word) => haystack.includes(word));
      });
  }, [modeTasks, priorityFilter, statusFilter, taskSearch]);

  // Tasks fall into when they are due, so the list reads like a plan. Habits stay as one list.
  const taskGroups = useMemo(() => {
    if (activeMode !== 'todo') {
      return [{ key: 'all', label: '', tone: '', tasks: filteredTasks }];
    }
    const today = toDateKey(new Date());
    const weekAhead = new Date();
    weekAhead.setDate(weekAhead.getDate() + 7);
    const weekKey = toDateKey(weekAhead);
    const buckets: Record<string, Task[]> = { overdue: [], today: [], week: [], later: [], none: [], done: [] };
    for (const task of filteredTasks) {
      const due = task.deadline ? task.deadline.slice(0, 10) : '';
      if (task.status === 'completed') buckets.done.push(task);
      else if (!due) buckets.none.push(task);
      else if (due < today) buckets.overdue.push(task);
      else if (due === today) buckets.today.push(task);
      else if (due <= weekKey) buckets.week.push(task);
      else buckets.later.push(task);
    }
    return [
      { key: 'overdue', label: 'Overdue', tone: 'text-destructive', tasks: buckets.overdue },
      { key: 'today', label: 'Due today', tone: 'text-warning', tasks: buckets.today },
      { key: 'week', label: 'Next 7 days', tone: 'text-foreground', tasks: buckets.week },
      { key: 'later', label: 'Later', tone: 'text-foreground', tasks: buckets.later },
      { key: 'none', label: 'No due date', tone: 'text-muted-foreground', tasks: buckets.none },
      { key: 'done', label: 'Done', tone: 'text-success', tasks: buckets.done },
    ].filter((group) => group.tasks.length > 0);
  }, [activeMode, filteredTasks]);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({ done: true });

  const projectNameById = useMemo(() => {
    return new Map(availableProjects.map((project) => [project.id, project.name]));
  }, [availableProjects]);

  const modeStats = useMemo(() => {
    const total = modeTasks.length;
    const completed = modeTasks.filter((task) => task.status === 'completed').length;
    const todayKey = toDateKey(new Date());
    const soonKey = toDateKey(shiftDays(new Date(), 3));
    const open = modeTasks.filter((task) => task.status !== 'completed' && task.deadline);
    const dueSoon = open.filter((task) => task.deadline! >= todayKey && task.deadline! <= soonKey).length;
    const overdue = open.filter(isOverdue).length;

    const completedTodayCount = modeTasks.filter((task) => normalizeTaskType(task.type) === 'habit' && isCompletedToday(task)).length;
    const highestStreak = modeTasks.reduce((max, task) => Math.max(max, task.currentStreak), 0);
    const averageEstimatedDurationMinutes =
      total > 0 ? Math.round(modeTasks.reduce((sum, task) => sum + task.estimatedDuration, 0) / total) : 0;

    /**
     * Follow-through over the last thirty days: the share of the
     * habit-days on offer that were actually ticked.
     *
     * A habit only has the days since it was created on offer. One made this
     * morning used to count thirty missed chances against itself.
     *
     * The card beside it said "Completed", which for a habit is not a
     * number that means anything — habits recur, they are not finished. So
     * the page could show a tidy contribution grid, a streak, and a trend
     * line while never stating the one figure that says how it is going. On
     * this account that figure is around 13%, and nothing on the screen
     * said so.
     */
    const habits = modeTasks.filter((task) => normalizeTaskType(task.type) === 'habit');
    const windowDays = HABIT_LINE_WINDOW_DAYS;
    let opportunities = 0;
    let ticks = 0;

    if (habits.length > 0) {
      const windowStartKey = toDateKey(shiftDays(new Date(), -(windowDays - 1)));

      for (const habit of habits) {
        // Ticks can predate creation (imported habits), so start from whichever came first.
        const firstKey = [toDateKey(new Date(habit.createdAt)), ...habit.completedDates].sort(sortDateKeysAsc)[0];
        const startKey = firstKey > windowStartKey ? firstKey : windowStartKey;
        const days = Math.round((parseDateKey(todayKey).getTime() - parseDateKey(startKey).getTime()) / 86_400_000) + 1;
        opportunities += Math.max(1, days);
        ticks += new Set(habit.completedDates.filter((key) => key >= startKey && key <= todayKey)).size;
      }
    }

    const followThrough30d =
      opportunities > 0 ? Math.round((ticks / opportunities) * 100) : null;

    return {
      total,
      completed,
      dueSoon,
      overdue,
      completedTodayCount,
      highestStreak,
      averageEstimatedDurationMinutes,
      followThrough30d,
    };
  }, [modeTasks]);

  const openCreate = (mode: TaskType) => {
    setEditingTaskId(null);
    const blank = defaultDraft(mode);
    setDraft(blank);
    setSavedDraft(blank);
    setShowAdvanced(false);
    setShowEditor(true);
  };

  const openEdit = (task: Task) => {
    setEditingTaskId(task.id);
    const current = draftFromTask(task);
    setDraft(current);
    setSavedDraft(current);
    setShowAdvanced(Boolean(task.description || task.tags.length || task.followUpDate || task.noteToAI || task.projectId));
    setShowEditor(true);
  };

  const removeWithUndo = (task: Task) => {
    deleteTask(task.id);
    toast({
      title: `Removed “${task.title}”`,
      action: (
        <ToastAction altText="Undo remove" onClick={() => addTask(task)}>
          Undo
        </ToastAction>
      ),
    });
  };

  const closeEditor = () => {
    setShowEditor(false);
    setEditingTaskId(null);
    setShowAdvanced(false);
  };

  const { isDiscardPromptOpen, requestClose, discardAndClose, keepEditing } = useUnsavedChangesGuard({
    isOpen: showEditor,
    isDirty: JSON.stringify(draft) !== JSON.stringify(savedDraft),
    onClose: closeEditor,
  });

  const appendTagToDraft = (tagName: string) => {
    const normalized = tagName.trim();
    if (!normalized) {
      return;
    }

    setDraft((prev) => {
      const existingTags = prev.tagsInput
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0);

      const existsAlready = existingTags.some((tag) => tag.toLowerCase() === normalized.toLowerCase());
      if (existsAlready) {
        return prev;
      }

      return {
        ...prev,
        tagsInput: [...existingTags, normalized].join(', '),
      };
    });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedTitle = draft.title.trim();
    if (!trimmedTitle) {
      return;
    }

    const tags = draft.tagsInput
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    const nowIso = new Date().toISOString();
    const normalizedDraftType = normalizeTaskType(draft.type);

    if (editingTaskId) {
      updateTask(editingTaskId, {
        type: normalizedDraftType,
        title: trimmedTitle,
        description: draft.description.trim(),
        projectId: draft.projectId || undefined,
        priority: draft.priority,
        status: normalizedDraftType === 'habit' ? 'in-progress' : draft.status,
        tags,
        estimatedDuration: Math.max(0, Number(draft.estimatedDuration) || 0),
        deadline: draft.deadline || undefined,
        followUpDate: draft.followUpDate || undefined,
        noteToAI: draft.noteToAI.trim() || undefined,
        streakTarget: normalizedDraftType === 'habit' ? Math.max(1, Number(draft.streakTarget) || 1) : undefined,
        updatedAt: nowIso,
      });
      closeEditor();
      return;
    }

    addTask({
      id: crypto.randomUUID(),
      type: normalizedDraftType,
      title: trimmedTitle,
      description: draft.description.trim(),
      projectId: draft.projectId || undefined,
      tags,
      priority: draft.priority,
      status: normalizedDraftType === 'habit' ? 'in-progress' : draft.status,
      estimatedDuration: Math.max(0, Number(draft.estimatedDuration) || 0),
      timeSpent: 0,
      deadline: draft.deadline || undefined,
      followUpDate: draft.followUpDate || undefined,
      noteToAI: draft.noteToAI.trim() || undefined,
      streakTarget: normalizedDraftType === 'habit' ? Math.max(1, Number(draft.streakTarget) || 1) : undefined,
      currentStreak: 0,
      completedDates: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    closeEditor();
  };

  const theme = modeThemes[activeMode];
  const isTaskMode = activeMode === 'todo';

  return (
    <div className="min-h-full bg-background p-4 sm:p-6 md:p-8">
      <div className="mx-auto max-w-6xl">
        <PageHeader
          className="mb-6"
          icon={ListChecks}
          title={theme.title}
          description={
            isTaskMode
              ? [
                  modeStats.overdue > 0 ? `${modeStats.overdue} overdue` : '',
                  modeStats.dueSoon > 0 ? `${modeStats.dueSoon} due in the next three days` : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || theme.subtitle
              : modeStats.followThrough30d === null
                ? theme.subtitle
                : `${modeStats.completedTodayCount} of ${modeStats.total} done today · ${modeStats.followThrough30d}% follow-through over 30 days.`
          }
          actions={
            <>
              <div role="tablist" aria-label="Show" className="inline-flex rounded-lg border border-border bg-muted p-1">
                {(['todo', 'habit'] as const).map((mode) => {
                  const selected = activeMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => {
                        hasChosenModeRef.current = true;
                        setActiveMode(mode);
                        setStatusFilter('all');
                      }}
                      className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        selected
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {mode === 'todo' ? 'Tasks' : 'Habits'}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => openCreate(activeMode)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Plus className="h-4 w-4" />
                {isTaskMode ? 'New task' : 'New habit'}
              </button>
            </>
          }
        />

        {(saveFailed || boardLoad === 'error') && (
          <div
            role="alert"
            className="mb-6 flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
          >
            <p>
              {boardLoad === 'error'
                ? 'Your tasks could not be loaded. Changes you make are kept on this device until they can be saved.'
                : 'Your latest changes are not saved yet. They are kept on this device.'}
            </p>
            <button
              type="button"
              onClick={() => void (boardLoad === 'error' ? loadTaskBoard(email) : flushTaskBoard())}
              className="shrink-0 rounded-lg border border-border bg-card px-3 py-2 font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Try again
            </button>
          </div>
        )}

        {isTaskMode && boardLoad !== 'loading' && <NextUpCard />}

        <div className="mb-5 grid grid-cols-4 gap-2 sm:mb-6 sm:gap-3">
          <div className={`rounded-xl border ${theme.cardBorder} bg-card px-2.5 py-2 shadow-sm sm:p-4`}>
            <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs">{isTaskMode ? 'Tasks' : 'Habits'}</p>
            <p className="mt-0.5 text-lg font-semibold sm:mt-1 sm:text-2xl text-foreground">{modeStats.total}</p>
          </div>
          {isTaskMode ? (
            <div className={`rounded-xl border ${theme.cardBorder} bg-card px-2.5 py-2 shadow-sm sm:p-4`}>
              <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs"><span className="sm:hidden">Done</span><span className="hidden sm:inline">Completed</span></p>
              <p className="mt-0.5 text-lg font-semibold sm:mt-1 sm:text-2xl text-success">{modeStats.completed}</p>
            </div>
          ) : (
            <div className={`rounded-xl border ${theme.cardBorder} bg-card px-2.5 py-2 shadow-sm sm:p-4`}>
              <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs">Kept</p>
              <p
                className={`mt-0.5 text-lg font-semibold sm:mt-1 sm:text-2xl ${
                  modeStats.followThrough30d === null
                    ? 'text-foreground'
                    : modeStats.followThrough30d >= 50
                      ? 'text-success'
                      : 'text-warning'
                }`}
              >
                {modeStats.followThrough30d === null ? '—' : `${modeStats.followThrough30d}%`}
              </p>
              <p className="hidden text-xs text-muted-foreground sm:block">last 30 days</p>
            </div>
          )}
          {isTaskMode ? (
            <div className={`rounded-xl border ${theme.cardBorder} bg-card px-2.5 py-2 shadow-sm sm:p-4`}>
              <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs"><span className="sm:hidden">Due soon</span><span className="hidden sm:inline">Due within 3 days</span></p>
              <p className={`mt-0.5 text-lg font-semibold sm:mt-1 sm:text-2xl ${modeStats.dueSoon > 0 ? 'text-warning' : 'text-foreground'}`}>{modeStats.dueSoon}</p>
            </div>
          ) : (
            <div className={`rounded-xl border ${theme.cardBorder} bg-card px-2.5 py-2 shadow-sm sm:p-4`}>
              <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs">Done today</p>
              <p className="mt-0.5 text-lg font-semibold sm:mt-1 sm:text-2xl text-foreground">{modeStats.completedTodayCount}</p>
            </div>
          )}
          {isTaskMode ? (
            <div className={`rounded-xl border ${theme.cardBorder} bg-card px-2.5 py-2 shadow-sm sm:p-4`}>
              <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs"><span className="sm:hidden">Avg size</span><span className="hidden sm:inline">Average effort</span></p>
              <p className="mt-0.5 text-lg font-semibold sm:mt-1 sm:text-2xl text-foreground">{formatDuration(modeStats.averageEstimatedDurationMinutes)}</p>
            </div>
          ) : (
            <div className={`rounded-xl border ${theme.cardBorder} bg-card px-2.5 py-2 shadow-sm sm:p-4`}>
              <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground sm:text-xs">Best streak</p>
              <p className="mt-0.5 text-lg font-semibold sm:mt-1 sm:text-2xl text-foreground">{modeStats.highestStreak}</p>
            </div>
          )}
        </div>

        {!isTaskMode && modeStats.total > 0 && (
          <div className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-[1.35fr_1fr]">
            <div className={`rounded-2xl border ${theme.cardBorder} bg-card p-4 shadow-sm`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Every day, at a glance</p>
                  <h2 className="mt-1 text-lg font-semibold text-foreground">Your streaks</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{habitTrendSnapshot.contributionRangeLabel}</p>
                </div>

                <div className="grid grid-cols-3 gap-2 text-right">
                  <div className="rounded-lg border border-border bg-success/10 px-2.5 py-1.5">
                    <p className="text-[10px] uppercase tracking-wide text-success">Right now</p>
                    <p className="text-sm font-semibold text-foreground">{habitTrendSnapshot.currentRun}d</p>
                  </div>
                  <div className="rounded-lg border border-border bg-primary/10 px-2.5 py-1.5">
                    <p className="text-[10px] uppercase tracking-wide text-primary">Best ever</p>
                    <p className="text-sm font-semibold text-foreground">{habitTrendSnapshot.longestRun}d</p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted px-2.5 py-1.5">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Days active</p>
                    <p className="text-sm font-semibold text-foreground">{habitTrendSnapshot.activeDays}</p>
                  </div>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto pb-2">
                <div className="min-w-[410px]">
                  <div className="mb-2 flex pl-8">
                    {habitTrendSnapshot.contributionMonthLabels.map((label, index) => (
                      <div key={`month-${index}`} className="w-[16px] text-[10px] text-muted-foreground">
                        {label}
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <div className="flex flex-col justify-between py-[1px] text-[10px] text-muted-foreground/80">
                      <span>Sun</span>
                      <span>Tue</span>
                      <span>Thu</span>
                      <span>Sat</span>
                    </div>

                    <div className="flex gap-1">
                      {habitTrendSnapshot.contributionWeeks.map((week, weekIndex) => (
                        <div key={`week-${weekIndex}`} className="flex flex-col gap-1">
                          {week.map((cell, dayIndex) => {
                            const levelClass = !cell.inRange
                              ? 'border-transparent bg-transparent'
                              : cell.level === 0
                                ? 'border-border bg-muted'
                                : cell.level === 1
                                  ? 'border-transparent bg-success/35'
                                  : cell.level === 2
                                    ? 'border-transparent bg-success/65'
                                    : 'border-transparent bg-success';

                            const title = cell.inRange
                              ? `${cell.label}: ${cell.count} habit${cell.count === 1 ? '' : 's'} completed`
                              : '';

                            return (
                              <div
                                key={`${cell.dateKey}-${weekIndex}-${dayIndex}`}
                                title={title}
                                className={`h-3.5 w-3.5 rounded-sm border ${levelClass}`}
                              />
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-1 text-[11px] text-muted-foreground">
                <span>Less</span>
                <span className="h-3 w-3 rounded-sm border border-border bg-muted" />
                <span className="h-3 w-3 rounded-sm bg-success/35" />
                <span className="h-3 w-3 rounded-sm bg-success/65" />
                <span className="h-3 w-3 rounded-sm bg-success" />
                <span>More</span>
                <span className="ml-2 text-muted-foreground/80">
                  Peak day: {habitTrendSnapshot.maxContributionCount} habit{habitTrendSnapshot.maxContributionCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            <div className={`rounded-2xl border ${theme.cardBorder} bg-card p-4 shadow-sm`}>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">How it is trending</p>
              <h2 className="mt-1 text-lg font-semibold text-foreground">Kept per day</h2>
              <p className="mt-1 text-sm text-muted-foreground">Last {HABIT_LINE_WINDOW_DAYS} days of completed habits</p>

              <div className="mt-3 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={habitTrendSnapshot.dailySeries} margin={{ top: 12, right: 10, left: -14, bottom: 8 }}>
                    <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="dateKey"
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                      tickFormatter={(value: string, index: number) => (index % 5 === 0 ? formatSeriesTick(value) : '')}
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <RechartsTooltip
                      labelFormatter={(value: string) => formatSeriesTick(value)}
                      formatter={(value: number | string) => [`${value}`, 'Habits done']}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid hsl(var(--border))',
                        backgroundColor: 'hsl(var(--popover))',
                        color: 'hsl(var(--popover-foreground))',
                        fontSize: '12px',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="completedHabits"
                      stroke="hsl(var(--success))"
                      strokeWidth={2.5}
                      dot={false}
                      activeDot={{ r: 4, fill: 'hsl(var(--success))' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <p className="mt-3 text-xs text-muted-foreground">
                Streaks make themselves. A day you showed up makes the next one easier.
              </p>
            </div>
          </div>
        )}

        <QuickAddBar type={activeMode} />

        {modeStats.total > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[10rem] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={taskSearch}
                onChange={(event) => setTaskSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setTaskSearch('');
                    event.currentTarget.blur();
                  }
                }}
                placeholder={isTaskMode ? 'Find a task' : 'Find a habit'}
                aria-label={isTaskMode ? 'Find a task' : 'Find a habit'}
                className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
              />
            </div>
            <div role="group" aria-label="Filter by status" className="inline-flex rounded-lg bg-muted p-0.5">
              {(isTaskMode
                ? [
                    ['all', 'All'],
                    ['todo', 'To do'],
                    ['in-progress', 'Doing'],
                    ['completed', 'Done'],
                  ]
                : [
                    ['all', 'All'],
                    ['in-progress', 'Left today'],
                    ['completed', 'Done today'],
                  ]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value as 'all' | TaskStatus)}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    statusFilter === value
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Filter by priority" className="inline-flex rounded-lg bg-muted p-0.5">
              {(['all', 'high', 'medium', 'low'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={priorityFilter === value}
                  onClick={() => setPriorityFilter(value)}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    priorityFilter === value
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {value === 'all' ? 'Any priority' : priorityLabels[value]}
                </button>
              ))}
            </div>
            {(statusFilter !== 'all' || priorityFilter !== 'all' || taskSearch) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setPriorityFilter('all');
                  setTaskSearch('');
                }}
                className="text-xs font-medium text-primary hover:underline"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {boardLoad === 'loading' && tasks.length === 0 ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading your tasks">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-24 rounded-2xl" />
            ))}
          </div>
        ) : modeStats.total === 0 ? (
          <EmptyState
            icon={isTaskMode ? ListTodo : Repeat}
            title={isTaskMode ? 'No tasks yet' : 'No habits yet'}
            description={
              isTaskMode
                ? 'Write down the next thing you need to do. A title is enough.'
                : 'Pick something small enough to do every day, then tick it off here.'
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openCreate(activeMode)}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {isTaskMode ? 'Add a task' : 'Add a habit'}
                </button>
                {!isTaskMode && (
                  <button
                    type="button"
                    onClick={addStarterHabits}
                    className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Start with two examples
                  </button>
                )}
              </div>
            }
          />
        ) : filteredTasks.length === 0 ? (
          <EmptyState
            icon={ListTodo}
            title="Nothing matches these filters"
            action={
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setPriorityFilter('all');
                  setTaskSearch('');
                }}
                className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Clear filters
              </button>
            }
          />
        ) : (
          <div className="space-y-6">
            {taskGroups.map((group) => {
              const collapsed = Boolean(collapsedGroups[group.key]) && taskGroups.length > 1;
              return (
              <section key={group.key} aria-label={group.label || undefined}>
                {group.label && (
                  <button
                    type="button"
                    onClick={() => setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
                    aria-expanded={!collapsed}
                    className="mb-2 flex w-full items-center gap-2 text-left"
                  >
                    <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${collapsed ? '-rotate-90' : ''}`} />
                    <h2 className={`text-sm font-semibold ${group.tone}`}>{group.label}</h2>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{group.tasks.length}</span>
                    <span className="h-px flex-1 bg-border" />
                  </button>
                )}
                {!collapsed && (
                <div className="space-y-2">
            {group.tasks.map((task) => {
              const taskType = normalizeTaskType(task.type);
              const completedToday = taskType === 'habit' && isCompletedToday(task);
              const isSampleHabit = taskType === 'habit' && task.tags.some((tag) => tag.toLowerCase() === 'sample');
              return (
                <div key={task.id} className={`rounded-xl border ${theme.cardBorder} bg-card p-3.5 transition hover:shadow-md ${task.status === 'completed' && taskType === 'todo' ? 'opacity-70' : ''}`}>
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3
                          className={`min-w-0 break-words text-base font-semibold ${
                            taskType === 'todo' && task.status === 'completed'
                              ? 'text-muted-foreground line-through'
                              : 'text-foreground'
                          }`}
                        >
                          {task.title}
                        </h3>
                        {isSampleHabit && (
                          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">Sample habit</span>
                        )}
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${priorityStyles[task.priority]}`}>
                          {priorityLabels[task.priority]}
                        </span>
                      </div>

                      {task.description && <p className="mt-2 text-sm text-muted-foreground">{task.description}</p>}

                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1">
                          <Flag className="h-3.5 w-3.5" />
                          {task.timeSpent > 0
                            ? `${formatDuration(task.timeSpent)} of ${formatDuration(task.estimatedDuration)}`
                            : `About ${formatDuration(task.estimatedDuration)}`}
                        </span>

                        {task.projectId && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-primary">
                            <Target className="h-3.5 w-3.5" />
                            {projectNameById.get(task.projectId) || 'Project'}
                          </span>
                        )}

                        {taskType === 'todo' ? (
                          <>
                            {task.deadline && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                                  isOverdue(task) ? 'bg-destructive/10 font-medium text-destructive' : 'bg-muted'
                                }`}
                              >
                                <CalendarDays className="h-3.5 w-3.5" />
                                {isOverdue(task) ? 'Overdue since' : 'Due'} {formatDate(task.deadline)}
                              </span>
                            )}
                            {task.followUpDate && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1">
                                <Target className="h-3.5 w-3.5" />
                                Follow up {formatDate(task.followUpDate)}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-primary">
                            <Repeat className="h-3.5 w-3.5" />
                            Streak {task.currentStreak}/{task.streakTarget || 1}
                          </span>
                        )}
                      </div>

                      {task.tags.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {task.tags.map((tagValue) => (
                            <span key={`${task.id}-${tagValue}`} className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                              {tagValue}
                            </span>
                          ))}
                        </div>
                      )}

                      {taskType === 'todo' && <TaskSteps task={task} />}

                      {task.noteToAI && (
                        <div className="mt-3 rounded-xl border border-primary/20 bg-accent p-3 text-xs text-muted-foreground">
                          <p className="inline-flex items-center gap-1 font-medium text-foreground">
                            <Sparkles className="h-3.5 w-3.5 text-primary" />
                            Note for your alter ego
                          </p>
                          <p className="mt-1 whitespace-pre-wrap">{task.noteToAI}</p>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap md:justify-end">
                      {taskType === 'habit' ? (
                        <button
                          type="button"
                          aria-pressed={completedToday}
                          onClick={(event) => {
                            if (!completedToday) celebrate(event.currentTarget);
                            toggleTaskCompletion(task.id);
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium transition ${
                            completedToday
                              ? 'bg-success text-success-foreground hover:bg-success/90'
                              : 'bg-primary text-primary-foreground hover:bg-primary/90'
                          }`}
                        >
                          <Check className="h-4 w-4" />
                          {completedToday ? 'Done today' : 'Tick off today'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(event) => {
                            if (task.status !== 'completed') celebrate(event.currentTarget);
                            toggleTaskCompletion(task.id);
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium transition ${
                            task.status === 'completed'
                              ? 'border border-border bg-card text-foreground hover:bg-accent'
                              : 'bg-success text-success-foreground hover:bg-success/90'
                          }`}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {task.status === 'completed' ? 'Reopen' : 'Complete'}
                        </button>
                      )}

                      {taskType === 'todo' && (
                        <select
                          aria-label={`Status of ${task.title}`}
                          value={task.status}
                          onChange={(event) => updateTaskStatus(task.id, event.target.value as TaskStatus)}
                          className="hidden min-w-[7.5rem] flex-1 rounded-lg sm:block md:flex-none border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <option value="todo">To do</option>
                          <option value="in-progress">In progress</option>
                          <option value="completed">Done</option>
                        </select>
                      )}

                      {taskType === 'todo' && task.status !== 'completed' && <TaskTimerButtons task={task} />}

                      <button
                        type="button"
                        onClick={() => openEdit(task)}
                        aria-label={`Edit ${task.title}`}
                        title="Edit"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => removeWithUndo(task)}
                        aria-label={`Remove ${task.title}`}
                        title="Remove"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
                </div>
                )}
              </section>
              );
            })}
          </div>
        )}

        <Dialog open={showEditor} onOpenChange={(open) => !open && (isDiscardPromptOpen ? keepEditing() : requestClose())}>
          <DialogContent
            onInteractOutside={(event) => event.preventDefault()}
            className="flex h-[100dvh] max-w-none flex-col gap-0 overflow-hidden rounded-none border-border bg-card p-0 shadow-2xl sm:h-auto sm:max-h-[92dvh] sm:max-w-2xl sm:rounded-2xl"
          >
              <div className="border-b border-border px-5 py-4 sm:px-6">
                <DialogTitle className="text-xl">
                  {editingTaskId ? 'Edit' : 'New'} {draft.type === 'todo' ? 'task' : 'habit'}
                </DialogTitle>
                <DialogDescription className="mt-1">A title is enough. Add the rest now or later.</DialogDescription>
              </div>

              <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
                  <label className="block space-y-1 text-sm text-foreground">
                    <span className="font-medium">Title</span>
                    <input
                      type="text"
                      value={draft.title}
                      onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                      placeholder={draft.type === 'todo' ? 'Send the invoice to Acme' : 'Evening reflection check-in'}
                      required
                      autoFocus
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {draft.type === 'todo' ? (
                      <label className="space-y-1 text-sm text-foreground">
                        <span className="font-medium">Priority</span>
                        <select
                          value={draft.priority}
                          onChange={(event) => setDraft((prev) => ({ ...prev, priority: event.target.value as TaskPriority }))}
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </label>
                    ) : (
                      <label className="space-y-1 text-sm text-foreground">
                        <span className="font-medium">Streak target (days)</span>
                        <input
                          type="number"
                          min={1}
                          value={draft.streakTarget}
                          onChange={(event) => setDraft((prev) => ({ ...prev, streakTarget: Number(event.target.value) || 1 }))}
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </label>
                    )}

                    <label className="space-y-1 text-sm text-foreground">
                      <span className="font-medium">Estimated time (minutes)</span>
                      <input
                        type="number"
                        min={0}
                        value={draft.estimatedDuration}
                        onChange={(event) => setDraft((prev) => ({ ...prev, estimatedDuration: Number(event.target.value) || 0 }))}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      <p className="text-xs text-muted-foreground">{formatDuration(draft.estimatedDuration)}</p>
                    </label>

                    <label className="space-y-1 text-sm text-foreground sm:col-span-2">
                      <span className="font-medium">Project</span>
                      <select
                        value={draft.projectId}
                        onChange={(event) => setDraft((prev) => ({ ...prev, projectId: event.target.value }))}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        <option value="">No project</option>
                        {availableProjects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                      {loadingTaskMeta && (
                        <p className="text-xs text-muted-foreground">Loading projects and tags…</p>
                      )}
                    </label>
                  </div>

                  {draft.type === 'todo' && (
                    <label className="block space-y-1 text-sm text-foreground">
                      <span className="font-medium">Deadline</span>
                      <input
                        type="date"
                        value={draft.deadline}
                        onChange={(event) => setDraft((prev) => ({ ...prev, deadline: event.target.value }))}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </label>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowAdvanced((prev) => !prev)}
                    className="rounded-lg border border-border bg-muted px-3 py-2 text-xs font-medium text-foreground transition hover:bg-accent"
                  >
                    {showAdvanced ? 'Hide extra fields' : 'More fields'}
                  </button>

                  {showAdvanced && (
                    <div className="space-y-4 rounded-xl border border-border bg-muted p-4">
                      <label className="block space-y-1 text-sm text-foreground">
                        <span className="font-medium">Description</span>
                        <textarea
                          value={draft.description}
                          onChange={(event) => setDraft((prev) => ({ ...prev, description: event.target.value }))}
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                          rows={3}
                          placeholder="What done looks like"
                        />
                      </label>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <label className="space-y-1 text-sm text-foreground">
                          <span className="font-medium">Tags</span>
                          <input
                            type="text"
                            value={draft.tagsInput}
                            onChange={(event) => setDraft((prev) => ({ ...prev, tagsInput: event.target.value }))}
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                            placeholder="focus, sprint"
                            list="task-tag-suggestions"
                          />
                          <datalist id="task-tag-suggestions">
                            {availableTags.map((tag) => (
                              <option key={tag.id} value={tag.name} />
                            ))}
                          </datalist>
                          {availableTags.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {availableTags.slice(0, 10).map((tag) => (
                                <button
                                  key={tag.id}
                                  type="button"
                                  onClick={() => appendTagToDraft(tag.name)}
                                  className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
                                >
                                  {tag.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </label>

                        <label className="space-y-1 text-sm text-foreground">
                          <span className="font-medium">Follow-up date</span>
                          <input
                            type="date"
                            value={draft.followUpDate}
                            onChange={(event) => setDraft((prev) => ({ ...prev, followUpDate: event.target.value }))}
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                        </label>
                      </div>

                      {draft.type === 'todo' && (
                        <label className="block space-y-1 text-sm text-foreground">
                          <span className="font-medium">Status</span>
                          <select
                            value={draft.status}
                            onChange={(event) => setDraft((prev) => ({ ...prev, status: event.target.value as TaskStatus }))}
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
                          >
                            <option value="todo">To do</option>
                            <option value="in-progress">In progress</option>
                            <option value="completed">Done</option>
                          </select>
                        </label>
                      )}

                      <label className="block space-y-1 text-sm text-foreground">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Sparkles className="h-4 w-4 text-primary" />
                          Note for your alter ego
                        </span>
                        <textarea
                          value={draft.noteToAI}
                          onChange={(event) => setDraft((prev) => ({ ...prev, noteToAI: event.target.value }))}
                          className="w-full rounded-lg border border-primary/20 bg-accent px-3 py-2 text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          rows={3}
                          placeholder="Anything it should know when it helps with this"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {isDiscardPromptOpen ? (
                  <div
                    role="alertdialog"
                    aria-label="Discard changes?"
                    className="flex flex-col gap-3 border-t border-border bg-warning/10 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <p className="text-sm font-medium text-foreground">Discard what you have typed?</p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={discardAndClose}
                        className="rounded-lg px-4 py-2 text-sm font-medium text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        autoFocus
                        onClick={keepEditing}
                        className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Keep editing
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col-reverse gap-2 border-t border-border bg-card px-5 py-3 sm:flex-row sm:justify-end sm:px-6">
                    <button
                      type="button"
                      onClick={requestClose}
                      className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      {editingTaskId ? 'Save changes' : draft.type === 'todo' ? 'Add task' : 'Add habit'}
                    </button>
                  </div>
                )}
              </form>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

export default TaskManager;
