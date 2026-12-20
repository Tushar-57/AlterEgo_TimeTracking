import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

/**
 * Shared data layer for the Clients, Invoices and Reports pages. All three are
 * views over the same two things the backend already stores: time entries and
 * projects. Nothing here invents data the user didn't track.
 */

export type PeriodKey = 'this-week' | 'last-week' | 'this-month' | 'last-month';

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'this-week', label: 'This week' },
  { key: 'last-week', label: 'Last week' },
  { key: 'this-month', label: 'This month' },
  { key: 'last-month', label: 'Last month' },
];

export type ProjectRecord = {
  id: number;
  name: string;
  color?: string;
  client?: string;
  default?: boolean;
};

export type TrackedEntry = {
  id: number;
  description: string;
  start: Date;
  end: Date | null;
  /** Seconds. For a running timer this counts up to now. */
  seconds: number;
  billable: boolean;
  projectId: number | null;
  projectName: string;
  projectColor: string;
  client: string;
  linkedGoal: string;
  active: boolean;
};

export const NO_CLIENT = 'No client';
const NO_PROJECT = 'No Project';
const FALLBACK_COLOR = '#94a3b8';

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

export const periodRange = (key: PeriodKey, now = new Date()): { start: Date; end: Date } => {
  const today = startOfDay(now);
  // Weeks start on Monday.
  const mondayOffset = (today.getDay() + 6) % 7;
  const thisMonday = new Date(today);
  thisMonday.setDate(today.getDate() - mondayOffset);

  switch (key) {
    case 'this-week': {
      const end = new Date(thisMonday);
      end.setDate(thisMonday.getDate() + 7);
      return { start: thisMonday, end };
    }
    case 'last-week': {
      const start = new Date(thisMonday);
      start.setDate(thisMonday.getDate() - 7);
      return { start, end: thisMonday };
    }
    case 'this-month':
      return {
        start: new Date(today.getFullYear(), today.getMonth(), 1),
        end: new Date(today.getFullYear(), today.getMonth() + 1, 1),
      };
    case 'last-month':
      return {
        start: new Date(today.getFullYear(), today.getMonth() - 1, 1),
        end: new Date(today.getFullYear(), today.getMonth(), 1),
      };
  }
};

/** "Mon 14 – Sun 20 Dec" style label for the selected range (end is exclusive). */
export const formatRange = ({ start, end }: { start: Date; end: Date }) => {
  const last = new Date(end.getTime() - 1);
  const sameMonth = start.getMonth() === last.getMonth();
  const left = start.toLocaleDateString(undefined, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
  const right = last.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${left} – ${right}`;
};

const pad = (value: number) => value.toString().padStart(2, '0');
const toLocalIso = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`;

/** The backend sends local wall-clock times with no zone ("2026-12-17T09:30:00"). */
const parseLocal = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const [, y, mo, d, h, mi, s] = match;
  return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
};

type RawEntry = {
  id: number;
  description?: string | null;
  startTime?: string;
  endTime?: string | null;
  duration?: number | null;
  billable?: boolean;
  client?: string | null;
  linkedGoal?: string | null;
  active?: boolean;
  /** What the server actually sends. */
  isActive?: boolean;
  project?: ProjectRecord | null;
};

const normalizeEntry = (raw: RawEntry, now: Date): TrackedEntry | null => {
  const start = parseLocal(raw.startTime);
  if (!start) return null;
  const end = parseLocal(raw.endTime ?? null);
  // An entry with no end is still running; the server calls the flag isActive.
  const active = !end && (raw.isActive ?? raw.active ?? true);
  const seconds = active
    ? Math.max(0, Math.round((now.getTime() - start.getTime()) / 1000))
    : Math.max(0, Number(raw.duration ?? 0));
  const project = raw.project ?? null;
  const client = (project?.client || raw.client || '').trim();
  return {
    id: raw.id,
    description: (raw.description ?? '').trim(),
    start,
    end,
    seconds,
    billable: Boolean(raw.billable),
    projectId: project?.id ?? null,
    projectName: project?.name || NO_PROJECT,
    projectColor: project?.color || FALLBACK_COLOR,
    client: client || NO_CLIENT,
    linkedGoal: (raw.linkedGoal ?? '').trim(),
    active,
  };
};

/** Every entry that starts inside the range (end is exclusive), oldest first. */
export const fetchTrackedEntries = async (
  { start, end }: { start: Date; end: Date },
  init: RequestInit,
): Promise<TrackedEntry[]> => {
  const query = `start=${encodeURIComponent(toLocalIso(start))}&end=${encodeURIComponent(
    toLocalIso(new Date(end.getTime() - 1000)),
  )}`;
  const response = await fetch(`/api/timers?${query}`, init);
  if (!response.ok) throw new Error('load failed');
  const body = await response.json();
  const raw: RawEntry[] = Array.isArray(body) ? body : body?.data ?? [];
  const now = new Date();
  return raw
    .map((entry) => normalizeEntry(entry, now))
    .filter((entry): entry is TrackedEntry => entry !== null)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
};

type LoadState = 'loading' | 'ready' | 'error';

export const useTrackedTime = (period: PeriodKey) => {
  const { token, isAuthenticated } = useAuth();
  const [entries, setEntries] = useState<TrackedEntry[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [reloadKey, setReloadKey] = useState(0);

  const range = useMemo(() => periodRange(period), [period]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    // Cookie sessions have no token in memory, so only send Bearer when there is one.
    const init: RequestInit = {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    };
    setState('loading');

    const load = async () => {
      try {
        const [loadedEntries, projectsRes] = await Promise.all([
          fetchTrackedEntries(range, init),
          fetch('/api/projects/userProjects', init),
        ]);
        if (!projectsRes.ok) throw new Error('load failed');
        const rawProjects: ProjectRecord[] = await projectsRes.json();
        if (cancelled) return;
        setEntries(loadedEntries);
        setProjects(Array.isArray(rawProjects) ? rawProjects : []);
        setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, token, range, reloadKey]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  return { entries, projects, range, state, reload };
};

export const sumSeconds = (entries: TrackedEntry[]) => entries.reduce((total, entry) => total + entry.seconds, 0);

/** "3h 05m", "45m", "0m". */
export const formatHours = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${pad(m)}m`;
};

/** Decimal hours for invoices and CSV, e.g. 1.75. */
export const decimalHours = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;

export const groupBy = <K extends string | number>(entries: TrackedEntry[], keyOf: (entry: TrackedEntry) => K) => {
  const groups = new Map<K, TrackedEntry[]>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const list = groups.get(key);
    if (list) list.push(entry);
    else groups.set(key, [entry]);
  }
  return groups;
};

const csvCell = (value: string | number) => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const downloadEntriesCsv = (entries: TrackedEntry[], fileName: string) => {
  const header = ['Date', 'Start', 'End', 'Hours', 'Project', 'Client', 'Billable', 'Description'];
  const rows = entries.map((entry) => [
    entry.start.toLocaleDateString(),
    entry.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    entry.end ? entry.end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Running',
    decimalHours(entry.seconds),
    entry.projectName,
    entry.client,
    entry.billable ? 'Yes' : 'No',
    entry.description,
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};

export const fileStamp = ({ start }: { start: Date }) =>
  `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
