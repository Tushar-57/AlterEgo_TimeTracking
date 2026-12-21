import {
  NO_PROJECT_COLOR,
  addDays,
  isMarker,
  sameDay,
  startOfDay,
  startOfWeek,
  type Entry,
  type Priority,
} from '../TimeTracker/timerData';

/** What the Dashboard calendar can show. */
export type CalendarView = 'day' | 'week' | 'month' | 'list';

export const VIEW_LABELS: Record<CalendarView, string> = { day: 'Day', week: 'Week', month: 'Month', list: 'List' };
export const VIEW_KEYS: Record<string, CalendarView> = { d: 'day', w: 'week', m: 'month', l: 'list' };

export const SNAP_MINUTES = 15;
export const MINUTE_MS = 60_000;

/** The days a view covers, and the range to load for it. */
export const visibleDays = (view: CalendarView, anchor: Date): Date[] => {
  if (view === 'day') return [startOfDay(anchor)];
  if (view === 'week' || view === 'list') {
    const monday = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  }
  // Month: six whole weeks from the Monday on or before the 1st.
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = startOfWeek(first);
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
};

export const loadRange = (days: Date[]) => ({ from: days[0], to: addDays(days[days.length - 1], 1) });

export const shiftAnchor = (view: CalendarView, anchor: Date, direction: 1 | -1) => {
  if (view === 'day') return addDays(anchor, direction);
  if (view === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
  return addDays(anchor, 7 * direction);
};

export const rangeLabel = (view: CalendarView, anchor: Date) => {
  if (view === 'day') {
    return anchor.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  }
  if (view === 'month') return anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const days = visibleDays('week', anchor);
  const first = days[0];
  const last = days[6];
  const sameMonth = first.getMonth() === last.getMonth();
  const left = first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const right = last.toLocaleDateString(undefined, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' });
  return `${left} – ${right}, ${last.getFullYear()}`;
};

/** Whether "today" is inside what the view shows. */
export const showsToday = (view: CalendarView, anchor: Date, now: Date) => {
  const days = visibleDays(view, anchor);
  if (view === 'month') return now.getMonth() === anchor.getMonth() && now.getFullYear() === anchor.getFullYear();
  return days.some((day) => sameDay(day, now));
};

// ---------- entries on a day ----------

export type Segment = {
  entry: Entry;
  /** Minutes from midnight, clipped to the day. */
  startMin: number;
  endMin: number;
  /** Position among entries that start at about the same time and share the width. */
  lane: number;
  lanes: number;
  /** How many entries this one sits on top of; each level is drawn a little further right. */
  indent: number;
};

const endOf = (entry: Entry, now: Date) => entry.end ?? now;

/**
 * The part of each entry that falls on `day`, laid out the way a paper diary would: entries that
 * start at about the same time split the width, and an entry that starts later inside a longer one
 * is drawn on top of it, nudged right, so the longer one keeps its full width and its title.
 * `minMinutes` is the shortest an entry is drawn and also what counts as "about the same time".
 */
export const daySegments = (entries: Entry[], day: Date, now: Date, minMinutes = 10): Segment[] => {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = dayStart + 24 * 60 * MINUTE_MS;
  const pieces = entries
    .filter((entry) => !isMarker(entry))
    .map((entry) => {
      const start = Math.max(entry.start.getTime(), dayStart);
      const end = Math.min(endOf(entry, now).getTime(), dayEnd);
      return { entry, start, end };
    })
    .filter((piece) => piece.end > piece.start || (piece.end === piece.start && piece.start >= dayStart && piece.start < dayEnd))
    .sort((a, b) => a.start - b.start || b.end - a.end);

  type Group = { start: number; indent: number; members: Segment[] };
  const segments: Segment[] = [];
  const groupOf = new Map<Segment, Group>();

  for (const piece of pieces) {
    const startMin = (piece.start - dayStart) / MINUTE_MS;
    // A short entry still needs room to be seen and clicked.
    const endMin = Math.max((piece.end - dayStart) / MINUTE_MS, startMin + minMinutes);
    const segment: Segment = { entry: piece.entry, startMin, endMin, lane: 0, lanes: 1, indent: 0 };

    // The most recently started entry still running at this point is the one we would cover.
    let top: Segment | null = null;
    for (const other of segments) {
      if (other.endMin > startMin && (!top || other.startMin >= top.startMin)) top = other;
    }
    const topGroup = top ? groupOf.get(top) : undefined;

    if (top && topGroup && startMin - topGroup.start < minMinutes) {
      topGroup.members.push(segment);
      topGroup.members.forEach((member, index) => {
        member.lane = index;
        member.lanes = topGroup.members.length;
      });
      segment.indent = topGroup.indent;
      groupOf.set(segment, topGroup);
    } else {
      segment.indent = top ? top.indent + 1 : 0;
      groupOf.set(segment, { start: startMin, indent: segment.indent, members: [segment] });
    }
    segments.push(segment);
  }
  return segments;
};

/** Tracked seconds on a day, counting overlapping time once. */
export const dayTotalSeconds = (entries: Entry[], day: Date, now: Date) => {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = dayStart + 24 * 60 * MINUTE_MS;
  const spans = entries
    .filter((entry) => !isMarker(entry))
    .map((entry) => [Math.max(entry.start.getTime(), dayStart), Math.min(endOf(entry, now).getTime(), dayEnd)] as const)
    .filter(([start, end]) => end > start)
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

export const entriesOnDay = (entries: Entry[], day: Date, now: Date) =>
  entries
    .filter((entry) => !isMarker(entry))
    .filter((entry) => {
      const dayStart = startOfDay(day).getTime();
      const dayEnd = dayStart + 24 * 60 * MINUTE_MS;
      return entry.start.getTime() < dayEnd && endOf(entry, now).getTime() > dayStart - 1;
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime());

// ---------- colour ----------

/** A project colour as a translucent fill, for blocks that must stay readable. */
export const tint = (color: string | null | undefined, alpha = 0.18) => {
  const hex = (color || NO_PROJECT_COLOR).replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex.slice(0, 6);
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return `rgba(148, 163, 184, ${alpha})`;
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};

export const solid = (color: string | null | undefined) => (color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : NO_PROJECT_COLOR);

export const compactDuration = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};

export const timeLabel = (minutes: number) => {
  const date = new Date(2000, 0, 1, 0, 0);
  date.setMinutes(Math.round(minutes));
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

export const snap = (minutes: number, step = SNAP_MINUTES) => Math.round(minutes / step) * step;
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// ---------- filter ----------

export type CalendarFilter =
  | { kind: 'project'; value: number | null; label: string }
  | { kind: 'tag'; value: number; label: string }
  | { kind: 'goal'; value: string; label: string }
  | { kind: 'priority'; value: Priority | null; label: string }
  | null;

export const matchesFilter = (entry: Entry, filter: CalendarFilter) => {
  if (!filter) return true;
  switch (filter.kind) {
    case 'project':
      return entry.projectId === filter.value;
    case 'tag':
      return entry.tagIds.includes(filter.value);
    case 'goal':
      return entry.linkedGoal === filter.value;
    case 'priority':
      return entry.priority === filter.value;
  }
};

