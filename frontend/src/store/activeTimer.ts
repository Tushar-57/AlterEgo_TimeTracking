import { create } from 'zustand';
import { authHeaders } from '../lib/http';
import { getStoredAuthToken } from '../utils/auth';
import { useTaskStore } from './taskStore';

/**
 * The running timer, for the parts of the app outside the Timer page: the
 * sidebar, the phone top bar, the tab title and the command palette.
 *
 * The Timer page keeps its own, richer state (countdown, pomodoro, backdating)
 * and tells this store when it starts or stops something. Starts and stops made
 * from here bump `externalVersion`, which the Timer page watches so it can
 * reload instead of showing a timer that is no longer running.
 */

export type ActiveTimer = {
  id: number;
  description: string;
  /** Local wall-clock time as the server sent it, e.g. "2026-12-19T09:30:00". */
  startTime: string;
  start: Date;
  projectId: number | null;
  projectName: string | null;
  projectColor: string | null;
  tagIds: number[];
  billable: boolean;
  /** The task this timer was started from, if any. Its time is added to the task when it stops. */
  taskId: string | null;
};

type ActiveTimerState = {
  timer: ActiveTimer | null;
  loaded: boolean;
  busy: boolean;
  externalVersion: number;
};

export const useActiveTimer = create<ActiveTimerState>()(() => ({
  timer: null,
  loaded: false,
  busy: false,
  externalVersion: 0,
}));

const pad = (value: number) => String(value).padStart(2, '0');

export const toLocalIso = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`;

const parseLocal = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return new Date(value);
  const [, y, mo, d, h, mi, s] = match;
  return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
};

/** "1:02:03", or "12:03" under an hour. */
export const formatElapsed = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

type RawEntry = {
  id: number;
  description?: string | null;
  startTime: string;
  project?: { id: number; name?: string; color?: string } | null;
  tagIds?: number[] | null;
  billable?: boolean;
};

const toTimer = (raw: RawEntry): ActiveTimer => ({
  id: raw.id,
  description: (raw.description ?? '').trim() || 'Untitled',
  startTime: raw.startTime,
  start: parseLocal(raw.startTime),
  projectId: raw.project?.id ?? null,
  projectName: raw.project?.name ?? null,
  projectColor: raw.project?.color ?? null,
  tagIds: Array.isArray(raw.tagIds) ? raw.tagIds : [],
  billable: Boolean(raw.billable),
  taskId: readLinks()[String(raw.id)]?.taskId ?? null,
});

/*
 * Task links. The server has no idea which task a timer belongs to, so this
 * device remembers it: timer id -> task id. Once the timer has stopped, from
 * anywhere, the entry's real duration is added to the task's time spent and
 * the link is dropped, so nothing is counted twice.
 */
type TaskLink = { taskId: string; startTime: string };
const LINKS_KEY = 'alterego_timer_task_links';

const readLinks = (): Record<string, TaskLink> => {
  try {
    const value = JSON.parse(localStorage.getItem(LINKS_KEY) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

const writeLinks = (links: Record<string, TaskLink>) => {
  if (Object.keys(links).length === 0) localStorage.removeItem(LINKS_KEY);
  else localStorage.setItem(LINKS_KEY, JSON.stringify(links));
};

const MAX_LINK_AGE_MS = 14 * 24 * 60 * 60 * 1000;
let settling: Promise<void> | null = null;

/** Adds the time of every linked timer that has stopped to its task. */
const settleTaskLinks = (activeId: number | null) => {
  if (settling) return settling;
  settling = (async () => {
    const pending = Object.entries(readLinks()).filter(([timerId]) => Number(timerId) !== activeId);
    if (pending.length === 0) return;
    const earliest = pending.reduce((min, [, link]) => {
      const start = parseLocal(link.startTime).getTime();
      return Number.isFinite(start) ? Math.min(min, start) : min;
    }, Date.now());
    const from = new Date(earliest - 60_000);
    const to = new Date(Date.now() + 60_000);
    const response = await request(
      `/api/timers?start=${encodeURIComponent(toLocalIso(from))}&end=${encodeURIComponent(toLocalIso(to))}`,
    );
    if (!response.ok) return;
    const body = await response.json().catch(() => null);
    const entries: { id: number; endTime?: string | null; duration?: number | null }[] = Array.isArray(body)
      ? body
      : body?.data ?? [];
    const byId = new Map(entries.map((entry) => [String(entry.id), entry]));

    // Re-read: another tab may have settled some of these meanwhile.
    const links = readLinks();
    const tasks = useTaskStore.getState();
    for (const [timerId] of pending) {
      const link = links[timerId];
      if (!link) continue;
      const entry = byId.get(timerId);
      if (entry?.endTime) {
        const minutes = Math.round(Math.max(0, Number(entry.duration ?? 0)) / 60);
        const task = tasks.tasks.find((candidate) => candidate.id === link.taskId);
        if (task && minutes > 0) tasks.updateTask(task.id, { timeSpent: (task.timeSpent || 0) + minutes });
        delete links[timerId];
      } else if (!entry && Date.now() - parseLocal(link.startTime).getTime() > MAX_LINK_AGE_MS) {
        delete links[timerId]; // Deleted entry, or one we will never see again.
      }
    }
    writeLinks(links);
  })()
    .catch(() => undefined)
    .finally(() => {
      settling = null;
    });
  return settling;
};

const request = (url: string, init: RequestInit = {}) =>
  fetch(url, {
    ...init,
    credentials: 'include',
    headers: { ...authHeaders(getStoredAuthToken()), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });

const readMessage = async (response: Response, fallback: string) => {
  const body = await response.json().catch(() => null);
  return body?.errors?.message || body?.message || fallback;
};

export const refreshActiveTimer = async () => {
  try {
    const response = await request('/api/timers/active');
    if (!response.ok) return;
    const body = await response.json().catch(() => null);
    const timer = body?.data ? toTimer(body.data) : null;
    useActiveTimer.setState({ timer, loaded: true });
    void settleTaskLinks(timer?.id ?? null);
  } catch {
    // Offline: keep showing what we last knew.
  }
};

type Result = { ok: true } | { ok: false; message: string };

type StartOptions = {
  projectId?: number | null;
  taskId?: string | null;
  tagIds?: number[];
  billable?: boolean;
  /** Backdate the start, for "I began ten minutes ago". Never in the future. */
  startAt?: Date | null;
};

export const startTimer = async (
  description: string,
  { projectId = null, taskId = null, tagIds = [], billable = false, startAt = null }: StartOptions = {},
): Promise<Result> => {
  const text = description.trim();
  if (!text) return { ok: false, message: 'Say what you are working on first.' };
  const now = new Date();
  if (startAt && startAt.getTime() > now.getTime() + 5_000) return { ok: false, message: 'The start can’t be in the future.' };
  useActiveTimer.setState({ busy: true });
  const startTime = toLocalIso(startAt ?? now);
  try {
    const response = await request('/api/timers/start', {
      method: 'POST',
      body: JSON.stringify({
        description: text,
        startTime,
        projectId,
        tagIds,
        billable,
        category: null,
      }),
    });
    if (!response.ok) {
      return {
        ok: false,
        message:
          response.status === 409
            ? 'A timer is already running. Stop it first.'
            : await readMessage(response, 'The timer could not be started.'),
      };
    }
    const body = await response.json();
    if (taskId) writeLinks({ ...readLinks(), [String(body.data.id)]: { taskId, startTime: body.data.startTime || startTime } });
    useActiveTimer.setState((state) => ({ timer: toTimer(body.data), externalVersion: state.externalVersion + 1 }));
    return { ok: true };
  } catch {
    return { ok: false, message: 'Could not reach the server.' };
  } finally {
    useActiveTimer.setState({ busy: false });
  }
};

export type RunningPatch = {
  description?: string;
  projectId?: number | null;
  tagIds?: number[];
  billable?: boolean;
  start?: Date;
};

/**
 * Changes the running timer without stopping it. Shown at once, put back if
 * the server says no.
 */
export const updateRunningTimer = async (patch: RunningPatch): Promise<Result> => {
  const { timer } = useActiveTimer.getState();
  if (!timer) return { ok: false, message: 'No timer is running.' };
  const description = (patch.description ?? timer.description).trim();
  if (!description) return { ok: false, message: 'It needs a name.' };
  const start = patch.start ?? timer.start;
  if (start.getTime() > Date.now() + 5_000) return { ok: false, message: 'The start can’t be in the future.' };

  const next: ActiveTimer = {
    ...timer,
    description,
    start,
    startTime: toLocalIso(start),
    projectId: patch.projectId !== undefined ? patch.projectId : timer.projectId,
    tagIds: patch.tagIds ?? timer.tagIds,
    billable: patch.billable ?? timer.billable,
  };
  if (next.projectId !== timer.projectId) {
    next.projectName = null;
    next.projectColor = null;
  }
  useActiveTimer.setState({ timer: next });
  try {
    const response = await request('/api/timers/active', {
      method: 'PUT',
      body: JSON.stringify({
        description: next.description,
        startTime: next.startTime,
        projectId: next.projectId,
        tagIds: next.tagIds,
        billable: next.billable,
        category: null,
      }),
    });
    if (!response.ok) {
      if (useActiveTimer.getState().timer?.id === timer.id) useActiveTimer.setState({ timer });
      return { ok: false, message: await readMessage(response, 'The change could not be saved.') };
    }
    const body = await response.json().catch(() => null);
    if (body?.data && useActiveTimer.getState().timer?.id === timer.id) {
      useActiveTimer.setState((state) => ({ timer: toTimer(body.data), externalVersion: state.externalVersion + 1 }));
    }
    return { ok: true };
  } catch {
    if (useActiveTimer.getState().timer?.id === timer.id) useActiveTimer.setState({ timer });
    return { ok: false, message: 'Could not reach the server.' };
  }
};

/** Throws the running timer away: nothing is saved. */
export const discardRunningTimer = async (): Promise<Result> => {
  const { timer } = useActiveTimer.getState();
  if (!timer) return { ok: false, message: 'No timer is running.' };
  useActiveTimer.setState({ busy: true });
  try {
    const response = await request(`/api/timers/${timer.id}`, { method: 'DELETE' });
    if (!response.ok) return { ok: false, message: await readMessage(response, 'The timer could not be discarded.') };
    const links = readLinks();
    delete links[String(timer.id)];
    writeLinks(links);
    useActiveTimer.setState((state) => ({ timer: null, externalVersion: state.externalVersion + 1 }));
    return { ok: true };
  } catch {
    return { ok: false, message: 'Could not reach the server.' };
  } finally {
    useActiveTimer.setState({ busy: false });
  }
};

export const stopTimer = async (): Promise<Result> => {
  const { timer } = useActiveTimer.getState();
  if (!timer) return { ok: false, message: 'No timer is running.' };
  useActiveTimer.setState({ busy: true });
  try {
    const response = await request(`/api/timers/${timer.id}/stop`, {
      method: 'POST',
      body: JSON.stringify({
        description: timer.description,
        startTime: timer.startTime,
        endTime: toLocalIso(new Date()),
        projectId: timer.projectId,
        tagIds: timer.tagIds,
        billable: timer.billable,
      }),
    });
    if (!response.ok) return { ok: false, message: await readMessage(response, 'The timer could not be stopped.') };
    useActiveTimer.setState((state) => ({ timer: null, externalVersion: state.externalVersion + 1 }));
    void settleTaskLinks(null);
    return { ok: true };
  } catch {
    return { ok: false, message: 'Could not reach the server.' };
  } finally {
    useActiveTimer.setState({ busy: false });
  }
};

/**
 * Stops whatever is running, then starts this. `switched` says whether
 * something had to be stopped first, for the confirmation message.
 */
export const switchTimer = async (
  description: string,
  options: StartOptions = {},
): Promise<Result & { switched?: string }> => {
  const running = useActiveTimer.getState().timer;
  if (running) {
    const stopped = await stopTimer();
    if (!stopped.ok) return stopped;
  }
  const started = await startTimer(description, options);
  return started.ok && running ? { ok: true, switched: running.description } : started;
};

/** Task ids are strings; the timer API wants a numeric project id or nothing. */
export const projectIdForTimer = (value: string | number | null | undefined) => {
  const id = Number(value);
  return value !== null && value !== undefined && value !== '' && Number.isInteger(id) && id > 0 ? id : null;
};

export type RecentTimer = {
  description: string;
  projectId: number | null;
  projectName: string | null;
  projectColor: string | null;
  lastStart: Date;
};

/** What you tracked lately, newest first, one row per description and project. */
export const fetchRecentTimers = async (days = 14, limit = 5): Promise<RecentTimer[]> => {
  const to = new Date(Date.now() + 60_000);
  const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  try {
    const response = await request(
      `/api/timers?start=${encodeURIComponent(toLocalIso(from))}&end=${encodeURIComponent(toLocalIso(to))}`,
    );
    if (!response.ok) return [];
    const body = await response.json().catch(() => null);
    const raw: RawEntry[] = Array.isArray(body) ? body : body?.data ?? [];
    const seen = new Set<string>();
    return raw
      .map(toTimer)
      .filter((entry) => entry.description !== 'Untitled')
      .sort((a, b) => b.start.getTime() - a.start.getTime())
      .filter((entry) => {
        const key = `${entry.description.toLowerCase()}|${entry.projectId ?? ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, limit)
      .map((entry) => ({
        description: entry.description,
        projectId: entry.projectId,
        projectName: entry.projectName,
        projectColor: entry.projectColor,
        lastStart: entry.start,
      }));
  } catch {
    return [];
  }
};

/** Clear on sign-out so the next account never sees this one's timer. */
export const resetActiveTimer = () => useActiveTimer.setState({ timer: null, loaded: false, busy: false });
