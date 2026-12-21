import { authHeaders } from '../../lib/http';
import { getStoredAuthToken } from '../../utils/auth';
import { toLocalIso } from '../../store/activeTimer';

/**
 * Everything the Timer page reads and writes, in one place: entries for a
 * week, projects, tags, and the edits made from the page.
 */

export type Project = { id: number; name: string; color?: string; client?: string };
export type Tag = { id: number; name: string; color?: string };

/** The server's entry, kept whole so an edit can send back what it does not touch. */
export type RawEntry = {
  id: number;
  description?: string | null;
  startTime: string;
  endTime?: string | null;
  duration?: number | null;
  project?: Project | null;
  tagIds?: number[] | null;
  billable?: boolean;
  isActive?: boolean;
  positionTop?: string | null;
  positionLeft?: string | null;
  linkedGoal?: string | null;
  priority?: string | null;
  focusScore?: number | null;
  energyScore?: number | null;
  blockers?: string | null;
  contextNotes?: string | null;
  aiDetail?: string | null;
};

export type Entry = {
  id: number;
  description: string;
  start: Date;
  /** Null while it is still running. */
  end: Date | null;
  running: boolean;
  projectId: number | null;
  projectName: string | null;
  projectColor: string | null;
  tagIds: number[];
  billable: boolean;
  notes: string;
  linkedGoal: string | null;
  priority: Priority | null;
  raw: RawEntry;
};

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export const PRIORITY_LEVELS: Priority[] = ['urgent', 'high', 'medium', 'low'];
export const toPriority = (value: unknown): Priority | null => {
  const text = String(value ?? '').trim().toLowerCase();
  if (text === 'critical') return 'urgent';
  return (PRIORITY_LEVELS as string[]).includes(text) ? (text as Priority) : null;
};
export const PRIORITY_STYLE: Record<Priority, { label: string; text: string; bg: string; dot: string }> = {
  urgent: { label: 'Urgent', text: 'text-destructive', bg: 'bg-destructive/15 border-destructive/40', dot: 'bg-destructive' },
  high: { label: 'High', text: 'text-warning', bg: 'bg-warning/15 border-warning/40', dot: 'bg-warning' },
  medium: { label: 'Medium', text: 'text-primary', bg: 'bg-primary/15 border-primary/40', dot: 'bg-primary' },
  low: { label: 'Low', text: 'text-muted-foreground', bg: 'bg-muted border-border', dot: 'bg-muted-foreground' },
};

/** Lower sorts first. Unset sorts last. */
export const priorityRank = (value: unknown) => {
  const level = toPriority(value);
  return level ? PRIORITY_LEVELS.indexOf(level) : 9;
};

export const NO_PROJECT_COLOR = '#94a3b8';

/** Wake-up and sign-off are one-second markers, not work. */
export const MARKER_DESCRIPTIONS = new Set(['Wake-up', 'Sign-off']);
export const isMarker = (entry: Entry) => MARKER_DESCRIPTIONS.has(entry.description);

export const parseLocal = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const [, y, mo, d, h, mi, s] = match;
  return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
};

const toEntry = (raw: RawEntry): Entry | null => {
  const start = parseLocal(raw.startTime);
  if (!start) return null;
  const end = parseLocal(raw.endTime ?? null);
  return {
    id: raw.id,
    description: (raw.description ?? '').trim() || 'Untitled',
    start,
    end,
    running: !end,
    projectId: raw.project?.id ?? null,
    projectName: raw.project?.name ?? null,
    projectColor: raw.project?.color ?? null,
    tagIds: Array.isArray(raw.tagIds) ? raw.tagIds : [],
    billable: Boolean(raw.billable),
    notes: (raw.contextNotes ?? '').trim(),
    linkedGoal: (raw.linkedGoal ?? '').trim() || null,
    priority: toPriority(raw.priority),
    raw,
  };
};

/** Seconds, counting a running entry up to `now`. */
export const entrySeconds = (entry: Entry, now = Date.now()) =>
  Math.max(0, Math.round(((entry.end?.getTime() ?? now) - entry.start.getTime()) / 1000));

// ---------- dates ----------

export const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};
/** Weeks start on Monday, as on the Reports page. */
export const startOfWeek = (date: Date) => {
  const day = startOfDay(date);
  return addDays(day, -((day.getDay() + 6) % 7));
};
export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

export const clock = (date: Date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** "2h 05m", "45m", "0m". */
export const formatDuration = (seconds: number) => {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  // A few seconds of tracking is still something; "0m" reads as nothing at all.
  if (minutes === 0 && seconds > 0) return '<1m';
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
};

/** "1:02:03" for the rows, always with hours. */
export const formatClockDuration = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/**
 * Reads what people type for a length of time: "90", "1:30", "1h30", "1.5h",
 * "45m", "2h 15m". Returns minutes, or null.
 */
export const parseDurationInput = (value: string): number | null => {
  const text = value.trim().toLowerCase();
  if (!text) return null;
  const colon = text.match(/^(\d{1,2}):(\d{1,2})$/);
  if (colon) return Number(colon[1]) * 60 + Number(colon[2]);
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text));
  const hm = text.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/);
  if (hm && (hm[1] || hm[2])) return Math.round(Number(hm[1] || 0) * 60 + Number(hm[2] || 0));
  return null;
};

/** "HH:MM" for a time input. */
export const toTimeInput = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
/** "YYYY-MM-DD" for a date input. */
export const toDateInput = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const fromInputs = (day: string, time: string): Date | null => {
  const d = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!d || !t) return null;
  return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), 0);
};

// ---------- requests ----------

const request = (url: string, init: RequestInit = {}) =>
  fetch(url, {
    ...init,
    credentials: 'include',
    headers: { ...authHeaders(getStoredAuthToken()), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });

const failure = async (response: Response, fallback: string) => {
  const body = await response.json().catch(() => null);
  return new Error(body?.errors?.message || body?.message || fallback);
};

export const fetchEntries = async (from: Date, to: Date): Promise<Entry[]> => {
  const response = await request(
    `/api/timers?start=${encodeURIComponent(toLocalIso(from))}&end=${encodeURIComponent(toLocalIso(to))}`,
  );
  if (!response.ok) throw await failure(response, 'Your entries could not be loaded.');
  const body = await response.json().catch(() => null);
  const raw: RawEntry[] = Array.isArray(body) ? body : body?.data ?? [];
  return raw
    .map(toEntry)
    .filter((entry): entry is Entry => Boolean(entry))
    .sort((a, b) => b.start.getTime() - a.start.getTime());
};

export const fetchProjects = async (): Promise<Project[]> => {
  const response = await request('/api/projects/userProjects');
  if (!response.ok) throw await failure(response, 'Projects could not be loaded.');
  const body = await response.json().catch(() => null);
  const list: Project[] = Array.isArray(body) ? body : body?.data ?? [];
  return list.filter((project) => project && typeof project.id === 'number');
};

export const fetchTags = async (): Promise<Tag[]> => {
  const response = await request('/api/tags');
  if (!response.ok) throw await failure(response, 'Tags could not be loaded.');
  const body = await response.json().catch(() => null);
  const list: Tag[] = Array.isArray(body) ? body : body?.data ?? [];
  return list.filter((tag) => tag && typeof tag.id === 'number');
};

export type Goal = { title: string; priority: Priority | null; category: string };

/** The goals from onboarding, most important first. A person with no profile yet has none. */
export const fetchGoals = async (): Promise<Goal[]> => {
  const response = await request('/api/onboarding/getOnboardingData');
  if (response.status === 404) return [];
  if (!response.ok) throw await failure(response, 'Goals could not be loaded.');
  const body = await response.json().catch(() => null);
  const list: unknown[] = Array.isArray(body?.goals) ? body.goals : [];
  return list
    .map((goal) => {
      const item = (goal ?? {}) as Record<string, unknown>;
      return {
        title: String(item.title ?? '').trim(),
        priority: toPriority(item.priority),
        category: String(item.category ?? '').trim(),
      };
    })
    .filter((goal) => goal.title)
    .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority));
};

const PROJECT_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6'];

export const createProject = async (name: string): Promise<Project> => {
  const response = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: name.trim(),
      color: PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)],
      client: null,
    }),
  });
  if (response.status === 409) throw new Error(`There is already a project called “${name.trim()}”.`);
  if (!response.ok) throw await failure(response, 'The project could not be created.');
  const body = await response.json().catch(() => null);
  return body?.data ?? body;
};

const TAG_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#14b8a6'];

export const createTag = async (name: string): Promise<Tag> => {
  const response = await request('/api/tags', {
    method: 'POST',
    body: JSON.stringify({ name: name.trim(), color: TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)] }),
  });
  if (response.status === 409) throw new Error(`There is already a tag called “${name.trim()}”.`);
  if (!response.ok) throw await failure(response, 'The tag could not be created.');
  const body = await response.json().catch(() => null);
  return body?.data ?? body;
};

export type EntryDraft = {
  description: string;
  start: Date;
  end: Date;
  projectId: number | null;
  tagIds: number[];
  billable: boolean;
  notes: string;
  /** Left out (undefined) means "keep what the entry already has". */
  linkedGoal?: string | null;
  priority?: Priority | null;
  focusScore?: number | null;
  energyScore?: number | null;
  blockers?: string | null;
  aiDetail?: string | null;
};

const pick = <T,>(value: T | undefined, fallback: T | null | undefined): T | null =>
  value !== undefined ? value : fallback ?? null;

/** The full body PUT and addTimer expect. Details the page does not edit are passed through. */
const payload = (draft: EntryDraft, base?: RawEntry) => ({
  description: draft.description.trim(),
  startTime: toLocalIso(draft.start),
  endTime: toLocalIso(draft.end),
  category: null,
  tagIds: draft.tagIds,
  projectId: draft.projectId,
  billable: draft.billable,
  positionTop: base?.positionTop ?? null,
  positionLeft: base?.positionLeft ?? null,
  linkedGoal: pick(draft.linkedGoal, base?.linkedGoal),
  priority: pick<string | null>(draft.priority, base?.priority),
  focusScore: pick(draft.focusScore, base?.focusScore),
  energyScore: pick(draft.energyScore, base?.energyScore),
  blockers: pick(draft.blockers, base?.blockers),
  contextNotes: draft.notes.trim() || null,
  aiDetail: pick(draft.aiDetail, base?.aiDetail),
});

export const draftFromEntry = (entry: Entry): EntryDraft => ({
  description: entry.description,
  start: entry.start,
  end: entry.end ?? new Date(),
  projectId: entry.projectId,
  tagIds: entry.tagIds,
  billable: entry.billable,
  notes: entry.notes,
  linkedGoal: entry.linkedGoal,
  priority: entry.priority,
  focusScore: entry.raw.focusScore ?? null,
  energyScore: entry.raw.energyScore ?? null,
  blockers: entry.raw.blockers ?? null,
  aiDetail: entry.raw.aiDetail ?? null,
});

/** Resolves to the new entry's id, when the server says it. */
export const createEntry = async (draft: EntryDraft, base?: RawEntry): Promise<number | null> => {
  const response = await request('/api/timers/addTimer', { method: 'POST', body: JSON.stringify(payload(draft, base)) });
  if (!response.ok) throw await failure(response, 'The entry could not be added.');
  const body = await response.json().catch(() => null);
  const id = body?.data?.id ?? body?.id;
  return typeof id === 'number' ? id : null;
};

export const updateEntry = async (entry: Entry, draft: EntryDraft) => {
  const response = await request(`/api/timers/${entry.id}`, {
    method: 'PUT',
    body: JSON.stringify(payload(draft, entry.raw)),
  });
  if (!response.ok) throw await failure(response, 'The change could not be saved.');
};

export const deleteEntry = async (id: number) => {
  const response = await request(`/api/timers/${id}`, { method: 'DELETE' });
  if (!response.ok) throw await failure(response, 'The entry could not be deleted.');
};

// ---------- day shape ----------

export type Gap = { start: Date; end: Date; seconds: number };

/** Untracked stretches of at least `minMinutes` between the first and last entry of a day. */
export const findGaps = (entries: Entry[], now: Date, minMinutes = 15): Gap[] => {
  const work = entries.filter((entry) => !isMarker(entry)).sort((a, b) => a.start.getTime() - b.start.getTime());
  const gaps: Gap[] = [];
  let reach = 0;
  for (const entry of work) {
    const start = entry.start.getTime();
    if (reach && start - reach >= minMinutes * 60_000) {
      gaps.push({ start: new Date(reach), end: new Date(start), seconds: Math.round((start - reach) / 1000) });
    }
    reach = Math.max(reach, (entry.end ?? now).getTime());
  }
  return gaps;
};

/** Ids of entries that start before an earlier entry has ended. */
export const findOverlaps = (entries: Entry[], now: Date) => {
  const work = entries.filter((entry) => !isMarker(entry)).sort((a, b) => a.start.getTime() - b.start.getTime());
  const overlapping = new Set<number>();
  let reach = 0;
  for (const entry of work) {
    if (reach && entry.start.getTime() < reach - 60_000) overlapping.add(entry.id);
    reach = Math.max(reach, (entry.end ?? now).getTime());
  }
  return overlapping;
};

/** Total tracked seconds, counting overlapping time once. */
export const coveredSeconds = (entries: Entry[], now: Date) => {
  const spans = entries
    .filter((entry) => !isMarker(entry))
    .map((entry) => [entry.start.getTime(), (entry.end ?? now).getTime()] as const)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cursor = 0;
  for (const [start, end] of spans) {
    const from = Math.max(start, cursor);
    if (end > from) total += end - from;
    cursor = Math.max(cursor, end);
  }
  return Math.round(total / 1000);
};

// ---------- page preferences ----------

export type TimerPrefs = {
  /** Daily goal in minutes. */
  dailyGoal: number;
  chime: boolean;
  notify: boolean;
};

const PREFS_KEY = 'alterego_timer_prefs';
export const DEFAULT_PREFS: TimerPrefs = { dailyGoal: 6 * 60, chime: true, notify: false };

export const loadPrefs = (): TimerPrefs => {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return { ...DEFAULT_PREFS, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch {
    return DEFAULT_PREFS;
  }
};
export const savePrefs = (prefs: TimerPrefs) => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

/** What the tracker bar holds before Start, kept across visits. */
export type TrackerDraft = { description: string; projectId: number | null; tagIds: number[]; billable: boolean };
const DRAFT_KEY = 'alterego_timer_draft';
export const EMPTY_DRAFT: TrackerDraft = { description: '', projectId: null, tagIds: [], billable: false };
export const loadDraft = (): TrackerDraft => {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return EMPTY_DRAFT;
    return {
      description: typeof saved.description === 'string' ? saved.description : '',
      projectId: typeof saved.projectId === 'number' ? saved.projectId : null,
      tagIds: Array.isArray(saved.tagIds) ? saved.tagIds.filter((id: unknown) => typeof id === 'number') : [],
      billable: Boolean(saved.billable),
    };
  } catch {
    return EMPTY_DRAFT;
  }
};
export const saveDraft = (draft: TrackerDraft) => localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));

/** A timebox on the running timer: when it is reached, say so once. */
export type Timebox = { timerId: number; minutes: number; notified: boolean };
const TIMEBOX_KEY = 'alterego_timer_timebox';
export const loadTimebox = (): Timebox | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(TIMEBOX_KEY) || 'null');
    return saved && typeof saved.timerId === 'number' && typeof saved.minutes === 'number' ? saved : null;
  } catch {
    return null;
  }
};
export const saveTimebox = (box: Timebox | null) => {
  if (box) localStorage.setItem(TIMEBOX_KEY, JSON.stringify(box));
  else localStorage.removeItem(TIMEBOX_KEY);
};

/** The old page's saves, which nothing reads any more. */
export const clearLegacyStorage = () => {
  ['timerState', 'pomodoroState', 'currentTask', 'timeTracker_preferences'].forEach((key) => localStorage.removeItem(key));
};
