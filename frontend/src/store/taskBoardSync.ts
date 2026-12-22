import { create } from 'zustand';
import { authHeaders } from '../lib/http';
import { getStoredAuthToken } from '../utils/auth';
import { todayKey, useTaskStore, type Task } from './taskStore';
import { DAY_START_EVENT } from '../lib/day';

/**
 * Keeps the task board and the server in step, independent of which page is open.
 *
 * This used to live inside the Tasks page: the save waited 700ms and was thrown
 * away if you left the page first, and the next visit then loaded the server's
 * copy over yours. Now changes are recorded as pending until the server confirms
 * them, and loading merges them in instead of overwriting them.
 *
 * Loads and saves run one at a time, in order, so a slow load can never land on
 * top of a newer save.
 */

const STATE_URL = '/api/task-board/state';
const SAVE_DELAY_MS = 700;
const REQUEST_TIMEOUT_MS = 20_000;
/** Browsers refuse `keepalive` requests with bodies over 64KB. */
const KEEPALIVE_LIMIT_BYTES = 60_000;

type BoardStatus = {
  load: 'loading' | 'ready' | 'error';
  saveFailed: boolean;
};

export const useTaskBoardStatus = create<BoardStatus>()(() => ({ load: 'loading', saveFailed: false }));

/** Whose board has been loaded since the page opened. Nothing is saved before that. */
let loadedOwner: string | null = null;
let queue: Promise<void> = Promise.resolve();
let saveTimer: number | undefined;

const enqueue = (job: () => Promise<void>) => {
  queue = queue.then(job, job);
  return queue;
};

const hasPending = () => Object.keys(useTaskStore.getState().pending).length > 0;

const request = async (init: RequestInit) => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(STATE_URL, { ...init, credentials: 'include', signal: controller.signal });
    if (!response.ok) throw new Error(`Task board request failed with status ${response.status}`);
    return (await response.json()) as { tasks?: Task[] };
  } finally {
    window.clearTimeout(timer);
  }
};

/** Save now instead of waiting for the delay. Resolves when the attempt is over. */
export const flushTaskBoard = (): Promise<void> => {
  window.clearTimeout(saveTimer);
  // Read now, not when the job runs: signing out clears both right after calling this.
  const headers = authHeaders(getStoredAuthToken());
  const { owner: requestedBy } = useTaskStore.getState();

  return enqueue(async () => {
    const { tasks, owner, markSaved } = useTaskStore.getState();
    if (!owner || owner !== requestedBy || loadedOwner !== owner || !hasPending()) return;

    const body = JSON.stringify({ tasks });
    try {
      await request({
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body,
        keepalive: new Blob([body]).size < KEEPALIVE_LIMIT_BYTES,
      });
      markSaved(tasks);
      useTaskBoardStatus.setState({ saveFailed: false });
    } catch {
      useTaskBoardStatus.setState({ saveFailed: true });
    }
  });
};

/** Fetch the signed-in user's board, keeping any local change the server has not seen. */
export const loadTaskBoard = (email: string | null | undefined): Promise<void> => {
  if (!email) return Promise.resolve();
  useTaskStore.getState().adoptOwner(email);
  const { owner } = useTaskStore.getState();
  if (loadedOwner !== owner) useTaskBoardStatus.setState({ load: 'loading', saveFailed: false });

  void flushTaskBoard();
  return enqueue(async () => {
    if (useTaskStore.getState().owner !== owner) return;
    try {
      const payload = await request({ headers: authHeaders(getStoredAuthToken()) });
      if (!Array.isArray(payload.tasks)) throw new Error('Task board response had no tasks');
      if (useTaskStore.getState().owner !== owner) return;
      loadedOwner = owner;
      useTaskStore.getState().mergeFromServer(payload.tasks);
      useTaskBoardStatus.setState({ load: 'ready' });
    } catch {
      // A board loaded earlier is still good to work from; only a first load can fail.
      if (loadedOwner !== owner) useTaskBoardStatus.setState({ load: 'error' });
    }
  });
};

/** On sign-out: save what is left, then leave nothing behind for the next person. */
export const releaseTaskBoard = () => {
  const { owner } = useTaskStore.getState();
  void flushTaskBoard().then(() => {
    if (useTaskStore.getState().owner !== owner || getStoredAuthToken()) return;
    loadedOwner = null;
    useTaskStore.getState().clearIfSaved();
  });
};

useTaskStore.subscribe((state, previous) => {
  if (state.tasks === previous.tasks || !hasPending()) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void flushTaskBoard(), SAVE_DELAY_MS);
});

window.addEventListener('pagehide', () => void flushTaskBoard());
window.addEventListener('online', () => void flushTaskBoard());

// A tab left open overnight still says "done today" in the morning. The day
// turns at the day-start hour, not at midnight, and that hour can change.
let shownDay = todayKey();
const refreshIfNewDay = (force = false) => {
  const today = todayKey();
  if (force || today !== shownDay) {
    shownDay = today;
    useTaskStore.getState().refreshHabits();
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    void flushTaskBoard();
    return;
  }
  refreshIfNewDay();
});
window.addEventListener(DAY_START_EVENT, () => refreshIfNewDay(true));
window.setInterval(() => refreshIfNewDay(), 60_000);
