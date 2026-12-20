type TaskPriority = 'low' | 'medium' | 'high';

/**
 * Reads a one-line task the way people type it:
 *
 *   "Send the invoice to Acme fri !high #billing"
 *
 * Due words (today, tomorrow, a weekday, "next week") and the markers
 * !high / !med / !low and #tag are taken off the end or anywhere in the line;
 * the rest is the title. Nothing is guessed from words in the middle of a
 * sentence other than those exact markers.
 */
export type QuickTask = {
  title: string;
  deadline?: string;
  priority?: TaskPriority;
  tags: string[];
};

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const pad = (value: number) => String(value).padStart(2, '0');
const dateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const addDays = (base: Date, days: number) => {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
};

const PRIORITIES: Record<string, TaskPriority> = {
  '!high': 'high',
  '!h': 'high',
  '!urgent': 'high',
  '!med': 'medium',
  '!medium': 'medium',
  '!m': 'medium',
  '!low': 'low',
  '!l': 'low',
};

/** A due word at the end of the line, e.g. "tomorrow" or "next week". */
const trailingDue = (words: string[], today: Date): { deadline: string; used: number } | null => {
  const last = (words[words.length - 1] ?? '').toLowerCase();
  const beforeLast = (words[words.length - 2] ?? '').toLowerCase();

  if (beforeLast === 'next' && last === 'week') return { deadline: dateKey(addDays(today, 7)), used: 2 };
  if (last === 'today' || last === 'tod') return { deadline: dateKey(today), used: 1 };
  if (last === 'tomorrow' || last === 'tmr' || last === 'tmrw') return { deadline: dateKey(addDays(today, 1)), used: 1 };

  const weekday = WEEKDAYS.indexOf(last) >= 0 ? WEEKDAYS.indexOf(last) : WEEKDAY_NAMES.indexOf(last);
  if (weekday >= 0) {
    // The coming one: "fri" said on a Friday means next Friday.
    const ahead = (weekday - today.getDay() + 7) % 7 || 7;
    const used = beforeLast === 'on' || beforeLast === 'by' ? 2 : 1;
    return { deadline: dateKey(addDays(today, ahead)), used };
  }
  return null;
};

export const parseQuickTask = (input: string, today = new Date()): QuickTask => {
  const tags: string[] = [];
  let priority: TaskPriority | undefined;

  const words = input
    .trim()
    .split(/\s+/)
    .filter((word) => {
      const lower = word.toLowerCase();
      if (PRIORITIES[lower]) {
        priority = PRIORITIES[lower];
        return false;
      }
      if (/^#[\p{L}\p{N}_-]+$/u.test(word)) {
        tags.push(word.slice(1));
        return false;
      }
      return word.length > 0;
    });

  let deadline: string | undefined;
  // Only when something is left to be the title: "Friday" alone is a title.
  const due = words.length > 1 ? trailingDue(words, today) : null;
  if (due && words.length > due.used) {
    deadline = due.deadline;
    words.splice(words.length - due.used, due.used);
  }

  return { title: words.join(' '), deadline, priority, tags };
};

/** "Today", "Tomorrow", "Fri 26 Dec". */
export const describeDue = (deadline: string, today = new Date()) => {
  if (deadline === dateKey(today)) return 'Today';
  if (deadline === dateKey(addDays(today, 1))) return 'Tomorrow';
  const [y, m, d] = deadline.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};
