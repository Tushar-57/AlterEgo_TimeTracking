import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../../lib/http';
import { getStoredAuthToken } from '../../utils/auth';
import { useActiveTimer } from '../../store/activeTimer';
import {
  addDays,
  entrySeconds,
  fetchEntries,
  fetchGoals,
  fetchProjects,
  fetchTags,
  isMarker,
  startOfDay,
  startOfWeek,
  type Entry,
  type Goal,
  type Project,
  type Tag,
} from '../TimeTracker/timerData';

/**
 * One data layer for the pages that look back at tracked time (Reports,
 * Clients, Invoices, Projects, Tags). It reads the same entries the timer and
 * calendar write, so every page agrees on the numbers.
 */

export type Span = 'week' | 'month';
/** `end` is exclusive. */
export type Range = { start: Date; end: Date };

export const spanRange = (span: Span, offset: number, now = new Date()): Range => {
  if (span === 'week') {
    const start = addDays(startOfWeek(now), offset * 7);
    return { start, end: addDays(start, 7) };
  }
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return { start, end: new Date(start.getFullYear(), start.getMonth() + 1, 1) };
};

/** "Mon 14 – Sun 20 Dec 2026" style label for a range. */
export const formatRange = ({ start, end }: Range) => {
  const last = new Date(end.getTime() - 1);
  const sameMonth = start.getMonth() === last.getMonth() && start.getFullYear() === last.getFullYear();
  const left = start.toLocaleDateString(undefined, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
  const right = last.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${left} – ${right}`;
};

export const spanTitle = (span: Span, offset: number, range: Range) => {
  if (offset === 0) return span === 'week' ? 'This week' : 'This month';
  if (offset === -1) return span === 'week' ? 'Last week' : 'Last month';
  if (span === 'month') return range.start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return formatRange(range);
};

export const daysOf = ({ start, end }: Range) => {
  const days: Date[] = [];
  for (let day = startOfDay(start); day < end; day = addDays(day, 1)) days.push(day);
  return days;
};

export type LoadState = 'loading' | 'ready' | 'error';

const readCache = <T,>(key: string): T[] => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

const loadRangeEntries = async ({ start, end }: Range) => {
  const list = await fetchEntries(start, new Date(end.getTime() - 1000));
  return list.filter((entry) => !isMarker(entry) && entry.start >= start && entry.start < end);
};

/**
 * Entries in `range` (and optionally the range before it, for comparisons),
 * plus projects, tags and goals. Refreshes when a timer starts or stops anywhere.
 */
export const useWorkspaceData = (range: Range, previous?: Range | null) => {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [previousEntries, setPreviousEntries] = useState<Entry[]>([]);
  const [projects, setProjects] = useState<Project[]>(() => readCache<Project>('cached_projects'));
  const [tags, setTags] = useState<Tag[]>(() => readCache<Tag>('cached_tags'));
  const [goals, setGoals] = useState<Goal[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [version, setVersion] = useState(0);
  const timerVersion = useActiveTimer((store) => store.externalVersion);

  const startKey = range.start.getTime();
  const endKey = range.end.getTime();
  const previousKey = previous ? `${previous.start.getTime()}-${previous.end.getTime()}` : '';

  useEffect(() => {
    let cancelled = false;
    setState((current) => (current === 'ready' ? 'ready' : 'loading'));
    const load = async () => {
      try {
        const [current, before, projectList, tagList] = await Promise.all([
          loadRangeEntries({ start: new Date(startKey), end: new Date(endKey) }),
          previous ? loadRangeEntries(previous) : Promise.resolve([] as Entry[]),
          fetchProjects(),
          fetchTags(),
        ]);
        if (cancelled) return;
        setEntries(current);
        setPreviousEntries(before);
        setProjects(projectList);
        setTags(tagList);
        localStorage.setItem('cached_projects', JSON.stringify(projectList));
        localStorage.setItem('cached_tags', JSON.stringify(tagList));
        setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // `previous` is captured through previousKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startKey, endKey, previousKey, version, timerVersion]);

  useEffect(() => {
    fetchGoals()
      .then(setGoals)
      .catch(() => undefined);
  }, []);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { entries, previousEntries, projects, setProjects, tags, setTags, goals, state, reload };
};

// ---------- sums ----------

export const secondsOf = (entries: Entry[], now = Date.now()) =>
  entries.reduce((sum, entry) => sum + entrySeconds(entry, now), 0);

export const decimalHours = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;

/** Change from `before` to `now` as a whole percentage, or null when there is nothing to compare. */
export const percentChange = (current: number, before: number) =>
  before > 0 ? Math.round(((current - before) / before) * 100) : null;

export type Row = { key: string; label: string; color: string; seconds: number; count: number; extra?: string };

export const groupRows = (
  entries: Entry[],
  keyOf: (entry: Entry) => { key: string; label: string; color: string; extra?: string }[] | null,
  now = Date.now(),
): Row[] => {
  const map = new Map<string, Row>();
  for (const entry of entries) {
    const keys = keyOf(entry);
    if (!keys) continue;
    const seconds = entrySeconds(entry, now);
    for (const item of keys) {
      const row = map.get(item.key) ?? { ...item, seconds: 0, count: 0 };
      row.seconds += seconds;
      row.count += 1;
      map.set(item.key, row);
    }
  }
  return [...map.values()].filter((row) => row.seconds > 0).sort((a, b) => b.seconds - a.seconds);
};

export const NO_PROJECT = 'No project';
export const NO_CLIENT = 'No client';
export const isDefaultProject = (project: Project & { default?: boolean }) =>
  project.default === true || project.name === 'No Project';

export const clientOf = (entry: Entry, projects: Project[]) => {
  const project = projects.find((item) => item.id === entry.projectId);
  return (project?.client || entry.raw.project?.client || '').trim();
};

// ---------- CSV ----------

const csvCell = (value: string | number) => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const downloadCsv = (rows: (string | number)[][], fileName: string) => {
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};

export const entriesCsv = (entries: Entry[], projects: Project[], tags: Tag[], rate?: (entry: Entry) => number | null) => {
  const header = ['Date', 'Start', 'End', 'Hours', 'Description', 'Project', 'Client', 'Tags', 'Goal', 'Priority', 'Billable'];
  if (rate) header.push('Amount');
  const time = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const now = Date.now();
  return [
    header,
    ...[...entries]
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .map((entry) => {
        const hours = decimalHours(entrySeconds(entry, now));
        const row: (string | number)[] = [
          entry.start.toLocaleDateString(),
          time(entry.start),
          entry.end ? time(entry.end) : 'Running',
          hours,
          entry.description,
          entry.projectName || NO_PROJECT,
          clientOf(entry, projects) || '',
          entry.tagIds.map((id) => tags.find((tag) => tag.id === id)?.name ?? '').filter(Boolean).join('; '),
          entry.linkedGoal ?? '',
          entry.priority ?? '',
          entry.billable ? 'Yes' : 'No',
        ];
        if (rate) {
          const value = rate(entry);
          row.push(value == null ? '' : Math.round(hours * value * 100) / 100);
        }
        return row;
      }),
  ];
};

export const fileStamp = ({ start }: Range) =>
  `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;

export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export';

// ---------- writes ----------

const send = async (url: string, method: string, body?: unknown) => {
  const response = await fetch(url, {
    method,
    credentials: 'include',
    headers: { ...authHeaders(getStoredAuthToken()), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.errors?.message || data?.message || 'That didn’t save. Try again.');
  }
  return response.status === 204 ? null : response.json().catch(() => null);
};

export type ProjectInput = { name: string; color: string; client: string };

export const saveProject = async (input: ProjectInput, id?: number): Promise<Project> => {
  const body = { name: input.name.trim(), color: input.color, client: input.client.trim() };
  const data = await send(id ? `/api/projects/${id}` : '/api/projects', id ? 'PUT' : 'POST', body);
  return (data?.data ?? data) as Project;
};

export const removeProject = (id: number) => send(`/api/projects/${id}`, 'DELETE');

export const saveTag = async (input: { name: string; color: string }, id?: number): Promise<Tag> => {
  const data = await send(id ? `/api/tags/${id}` : '/api/tags', id ? 'PUT' : 'POST', { name: input.name.trim(), color: input.color });
  return (data?.data ?? data) as Tag;
};

export const removeTag = (id: number) => send(`/api/tags/${id}`, 'DELETE');

/** Seconds per day across `days`, for sparklines. */
export const dailySeries = (entries: Entry[], days: Date[], now = Date.now()) =>
  days.map((day) =>
    entries
      .filter((entry) => entry.start.getFullYear() === day.getFullYear() && entry.start.getMonth() === day.getMonth() && entry.start.getDate() === day.getDate())
      .reduce((sum, entry) => sum + entrySeconds(entry, now), 0),
  );

export const lastTracked = (entries: Entry[]) =>
  entries.reduce<Date | null>((latest, entry) => (!latest || entry.start > latest ? entry.start : latest), null);

export const relativeDay = (date: Date | null) => {
  if (!date) return 'Never';
  const days = Math.round((startOfDay(new Date()).getTime() - startOfDay(date).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

// ---------- period state ----------

export const usePeriod = (key: string, defaultSpan: Span = 'week') => {
  const [span, setSpanState] = useState<Span>(() => (localStorage.getItem(key) as Span) || defaultSpan);
  const [offset, setOffset] = useState(0);
  const setSpan = (next: Span) => {
    setSpanState(next);
    setOffset(0);
    localStorage.setItem(key, next);
  };
  // ← and → step through periods when nothing is being typed.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (event.key === 'ArrowLeft') setOffset((value) => value - 1);
      else if (event.key === 'ArrowRight') setOffset((value) => Math.min(0, value + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return { span, setSpan, offset, setOffset };
};


// ---------- colours ----------

export const SWATCHES = ['#6366f1', '#0ea5e9', '#14b8a6', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#64748b'];

export const randomSwatch = () => SWATCHES[Math.floor(Math.random() * SWATCHES.length)];
