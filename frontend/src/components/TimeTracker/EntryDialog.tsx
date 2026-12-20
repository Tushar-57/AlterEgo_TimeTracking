import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  CalendarClock,
  ChevronDown,
  Copy,
  CornerDownLeft,
  Flag,
  Folder,
  History,
  ListTodo,
  Play,
  Plus,
  Sparkles,
  Tag as TagIcon,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useTaskStore } from '../../store/taskStore';
import {
  BillableToggle,
  CLOSE_PICKERS_EVENT,
  GoalPicker,
  PriorityBadge,
  PriorityPicker,
  ProjectDot,
  ProjectPicker,
  TagPicker,
} from './Pickers';
import {
  PRIORITY_LEVELS,
  PRIORITY_STYLE,
  addDays,
  formatDuration,
  fromInputs,
  isMarker,
  parseDurationInput,
  priorityRank,
  sameDay,
  startOfDay,
  toDateInput,
  toTimeInput,
  type Entry,
  type EntryDraft,
  type Goal,
  type Priority,
  type Project,
  type Tag,
} from './timerData';

export type EditorState =
  | { mode: 'add'; draft: EntryDraft }
  | { mode: 'edit'; id: number; draft: EntryDraft }
  | null;

const field =
  'h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring';
const labelClass = 'mb-1 block text-xs font-semibold text-muted-foreground';
const LENGTHS = [15, 30, 45, 60, 90, 120];

// ---------- suggestions ----------

type Suggestion =
  | {
      kind: 'recent';
      key: string;
      description: string;
      projectId: number | null;
      tagIds: number[];
      billable: boolean;
      linkedGoal: string | null;
      priority: Priority | null;
      count: number;
    }
  | { kind: 'task'; key: string; description: string; priority: Priority | null; projectId: number | null; tagIds: number[]; due?: string }
  | { kind: 'project'; key: string; project: Project }
  | { kind: 'tag'; key: string; tag: Tag }
  | { kind: 'goal'; key: string; goal: Goal }
  | { kind: 'priority'; key: string; level: Priority }
  | { kind: 'create-project'; key: string; name: string }
  | { kind: 'create-tag'; key: string; name: string }
  | { kind: 'custom-goal'; key: string; name: string };

/** `@proj`, `#tag`, `!high`, `+goal` at the end of the line. */
type Sigil = '@' | '#' | '!' | '+';
const trailingToken = (text: string): { sigil: Sigil; query: string; start: number } | null => {
  const match = text.match(/(^|\s)([@#!+])([^\s@#!+]*)$/);
  if (!match) return null;
  return { sigil: match[2] as Sigil, query: match[3], start: (match.index ?? 0) + match[1].length };
};

const PRIORITY_ALIASES: Record<string, Priority> = {
  '1': 'urgent',
  u: 'urgent',
  urgent: 'urgent',
  critical: 'urgent',
  '2': 'high',
  h: 'high',
  high: 'high',
  '3': 'medium',
  m: 'medium',
  med: 'medium',
  medium: 'medium',
  '4': 'low',
  l: 'low',
  low: 'low',
};

const matchesWords = (haystack: string, query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = haystack.toLowerCase();
  return words.every((word) => text.includes(word));
};

/** Shows the part that matched in bold. */
const Highlight = ({ text, query }: { text: string; query: string }) => {
  const words = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'ig'));
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} className="bg-transparent font-semibold text-primary">
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
};

const TASK_PRIORITY: Record<string, Priority> = { high: 'high', medium: 'medium', low: 'low' };

// ---------- small pieces ----------

const Scale = ({
  label,
  value,
  onChange,
  low,
  high,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  low: string;
  high: string;
}) => (
  <div>
    <div className="mb-1 flex items-baseline justify-between">
      <span className={labelClass}>{label}</span>
      <span className="text-xs tabular-nums text-muted-foreground">{value ? `${value}/10` : 'not rated'}</span>
    </div>
    <div className="flex gap-1" role="radiogroup" aria-label={label}>
      {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
        <button
          key={score}
          type="button"
          role="radio"
          aria-checked={value === score}
          aria-label={`${score} of 10`}
          onClick={() => onChange(value === score ? null : score)}
          className={cn(
            'h-7 flex-1 rounded-md border text-[11px] font-medium transition-colors',
            value !== null && score <= value
              ? value >= 7
                ? 'border-success/50 bg-success/25 text-success'
                : value >= 4
                  ? 'border-primary/50 bg-primary/20 text-primary'
                  : 'border-warning/50 bg-warning/20 text-warning'
              : 'border-border text-muted-foreground hover:bg-accent',
          )}
        >
          {score}
        </button>
      ))}
    </div>
    <div className="mt-0.5 flex justify-between text-[10px] text-muted-foreground">
      <span>{low}</span>
      <span>{high}</span>
    </div>
  </div>
);

const SectionLabel = ({ icon: Icon, children }: { icon: typeof History; children: ReactNode }) => (
  <div className="flex items-center gap-1.5 px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
    <Icon className="h-3 w-3" />
    {children}
  </div>
);

const IconAction = ({
  label,
  onClick,
  children,
  className,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    className={cn('inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium hover:bg-accent', className)}
  >
    {children}
    <span className="hidden sm:inline">{label}</span>
  </button>
);

// ---------- the editor ----------

/**
 * Adding or fixing one entry, built for speed: start typing and past work and
 * open tasks come up; pick one and its project, tags, goal and priority come
 * with it. `@project`, `#tag`, `!priority` and `+goal` can be typed inline.
 * Used by the Timer page and the Dashboard calendar.
 */
export const EntryDialog = ({
  state,
  projects,
  tags,
  goals = [],
  history = [],
  minutesByGoal,
  onCreateTag,
  onCreateProject,
  onClose,
  onSave,
  onDelete,
  onDuplicate,
  onContinue,
  allowFuture = false,
  lastEnd,
}: {
  state: EditorState;
  projects: Project[];
  tags: Tag[];
  goals?: Goal[];
  /** Past entries, for "you did this before" suggestions as you type. */
  history?: Entry[];
  minutesByGoal?: Map<string, number>;
  onCreateTag: (name: string) => Promise<Tag | null>;
  onCreateProject?: (name: string) => Promise<Project | null>;
  onClose: () => void;
  onSave: (draft: EntryDraft) => Promise<boolean>;
  onDelete?: () => void;
  onDuplicate?: () => void;
  onContinue?: () => void;
  /** The calendar can plan ahead; the timer page only records what happened. */
  allowFuture?: boolean;
  /** When the person's last entry ended, for "start where I left off". */
  lastEnd?: Date | null;
}) => {
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [durationText, setDurationText] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [billable, setBillable] = useState(false);
  const [notes, setNotes] = useState('');
  const [linkedGoal, setLinkedGoal] = useState<string | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const [focusScore, setFocusScore] = useState<number | null>(null);
  const [energyScore, setEnergyScore] = useState<number | null>(null);
  const [blockers, setBlockers] = useState('');
  const [aiDetail, setAiDetail] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pristine, setPristine] = useState('');
  const [addedCount, setAddedCount] = useState(0);
  const [loadVersion, setLoadVersion] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tasks = useTaskStore((store) => store.tasks);

  const snapshot = JSON.stringify([
    description,
    date,
    startTime,
    endTime,
    projectId,
    [...tagIds].sort(),
    billable,
    notes,
    linkedGoal,
    priority,
    focusScore,
    energyScore,
    blockers,
    aiDetail,
  ]);

  const load = (draft: EntryDraft) => {
    setDescription(draft.description);
    setDate(toDateInput(draft.start));
    setStartTime(toTimeInput(draft.start));
    setEndTime(toTimeInput(draft.end));
    setProjectId(draft.projectId);
    setTagIds(draft.tagIds);
    setBillable(draft.billable);
    setNotes(draft.notes);
    setLinkedGoal(draft.linkedGoal ?? null);
    setPriority(draft.priority ?? null);
    setFocusScore(draft.focusScore ?? null);
    setEnergyScore(draft.energyScore ?? null);
    setBlockers(draft.blockers ?? '');
    setAiDetail(draft.aiDetail ?? '');
    setShowMore(Boolean(draft.focusScore || draft.energyScore || draft.blockers || draft.aiDetail));
    setDurationText('');
    setTried(false);
    setSaving(false);
    setMenuOpen(false);
    setConfirmDiscard(false);
    setLoadVersion((version) => version + 1);
  };

  useEffect(() => {
    if (!state) return;
    load(state.draft);
    setAddedCount(0);
  }, [state]);

  // The yardstick for "unsaved changes" is what the form showed right after loading.
  useEffect(() => {
    setPristine(snapshot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadVersion]);
  const dirty = Boolean(state) && pristine !== '' && pristine !== snapshot;

  const requestClose = () => {
    if (dirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  // ---------- suggestions ----------

  const recents = useMemo(() => {
    type Recent = Extract<Suggestion, { kind: 'recent' }> & { last: number };
    const byKey = new Map<string, Recent>();
    for (const entry of history) {
      if (isMarker(entry) || !entry.description || entry.description === 'Untitled') continue;
      const key = `${entry.description.toLowerCase()}|${entry.projectId ?? ''}`;
      const seen = byKey.get(key);
      if (seen) {
        seen.count += 1;
        seen.last = Math.max(seen.last, entry.start.getTime());
      } else {
        byKey.set(key, {
          kind: 'recent',
          key: `recent:${key}`,
          description: entry.description,
          projectId: entry.projectId,
          tagIds: entry.tagIds,
          billable: entry.billable,
          linkedGoal: entry.linkedGoal,
          priority: entry.priority,
          count: 1,
          last: entry.start.getTime(),
        });
      }
    }
    const now = Date.now();
    // Often and lately both count: a thing done daily beats a one-off from this morning.
    const score = (item: Recent) => item.count * 2 - (now - item.last) / (24 * 3600_000);
    return [...byKey.values()].sort((a, b) => score(b) - score(a));
  }, [history]);

  const openTasks = useMemo(() => {
    const projectIds = new Set(projects.map((project) => project.id));
    return tasks
      .filter((task) => task.type === 'todo' && task.status !== 'completed' && task.title.trim())
      .map<Extract<Suggestion, { kind: 'task' }>>((task) => {
        const asNumber = Number(task.projectId);
        return {
          kind: 'task',
          key: `task:${task.id}`,
          description: task.title.trim(),
          priority: TASK_PRIORITY[task.priority] ?? null,
          projectId: Number.isInteger(asNumber) && projectIds.has(asNumber) ? asNumber : null,
          tagIds: (task.tags ?? [])
            .map(
              (name) =>
                tags.find((tag) => tag.name.toLowerCase() === String(name).toLowerCase() || String(tag.id) === String(name))?.id,
            )
            .filter((id): id is number => typeof id === 'number'),
          due: task.deadline,
        };
      })
      .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || (a.due ?? '9').localeCompare(b.due ?? '9'));
  }, [tasks, projects, tags]);

  const token = trailingToken(description);

  const suggestions = useMemo<{ section: string; icon: typeof History; items: Suggestion[] }[]>(() => {
    if (token) {
      const query = token.query.toLowerCase();
      if (token.sigil === '@') {
        const found = projects.filter((project) => project.name.toLowerCase().includes(query)).slice(0, 8);
        const items: Suggestion[] = found.map((project) => ({ kind: 'project', key: `p:${project.id}`, project }));
        if (query && onCreateProject && !projects.some((project) => project.name.toLowerCase() === query))
          items.push({ kind: 'create-project', key: 'create-project', name: token.query });
        return [{ section: 'Project', icon: Folder, items }];
      }
      if (token.sigil === '#') {
        const found = tags.filter((tag) => tag.name.toLowerCase().includes(query)).slice(0, 8);
        const items: Suggestion[] = found.map((tag) => ({ kind: 'tag', key: `t:${tag.id}`, tag }));
        if (query && !tags.some((tag) => tag.name.toLowerCase() === query))
          items.push({ kind: 'create-tag', key: 'create-tag', name: token.query });
        return [{ section: 'Tag', icon: TagIcon, items }];
      }
      if (token.sigil === '!') {
        const items: Suggestion[] = PRIORITY_LEVELS.filter(
          (level) => !query || level.startsWith(query) || PRIORITY_ALIASES[query] === level,
        ).map((level) => ({ kind: 'priority', key: `pr:${level}`, level }));
        return [{ section: 'Priority', icon: Flag, items }];
      }
      const found = goals.filter((goal) => goal.title.toLowerCase().includes(query)).slice(0, 8);
      const items: Suggestion[] = found.map((goal) => ({ kind: 'goal', key: `g:${goal.title}`, goal }));
      if (query && !goals.some((goal) => goal.title.toLowerCase() === query))
        items.push({ kind: 'custom-goal', key: 'custom-goal', name: token.query });
      return [{ section: 'Goal', icon: Target, items }];
    }

    const query = description.trim();
    const projectName = (id: number | null) => projects.find((project) => project.id === id)?.name ?? '';
    const recentMatches = (
      query ? recents.filter((item) => matchesWords(`${item.description} ${projectName(item.projectId)}`, query)) : recents
    )
      .filter((item) => item.description.toLowerCase() !== query.toLowerCase())
      .slice(0, query ? 6 : 5);
    const taskMatches = (query ? openTasks.filter((task) => matchesWords(task.description, query)) : openTasks)
      .filter((task) => task.description.toLowerCase() !== query.toLowerCase())
      .slice(0, query ? 4 : 3);
    const groups: { section: string; icon: typeof History; items: Suggestion[] }[] = [];
    if (recentMatches.length) groups.push({ section: query ? 'You did this before' : 'Recent', icon: History, items: recentMatches });
    if (taskMatches.length) groups.push({ section: 'From your tasks', icon: ListTodo, items: taskMatches });
    return groups;
  }, [token, description, projects, tags, goals, recents, openTasks, onCreateProject]);

  const flat = suggestions.flatMap((group) => group.items);
  const showMenu = menuOpen && flat.length > 0;

  useEffect(() => {
    setActive(0);
  }, [description]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const stripToken = () => (token ? description.slice(0, token.start).replace(/\s+$/, '') : description);

  const choose = async (item: Suggestion) => {
    switch (item.kind) {
      case 'recent':
        setDescription(item.description);
        setProjectId(item.projectId);
        setTagIds(item.tagIds);
        setBillable(item.billable);
        if (item.linkedGoal) setLinkedGoal(item.linkedGoal);
        if (item.priority) setPriority(item.priority);
        setMenuOpen(false);
        break;
      case 'task':
        setDescription(item.description);
        if (item.projectId !== null) setProjectId(item.projectId);
        if (item.tagIds.length) setTagIds((current) => [...new Set([...current, ...item.tagIds])]);
        if (item.priority) setPriority(item.priority);
        setMenuOpen(false);
        break;
      case 'project':
        setProjectId(item.project.id);
        setDescription(stripToken());
        break;
      case 'create-project': {
        setDescription(stripToken());
        const project = await onCreateProject?.(item.name);
        if (project) setProjectId(project.id);
        break;
      }
      case 'tag':
        setTagIds((current) => (current.includes(item.tag.id) ? current : [...current, item.tag.id]));
        setDescription(stripToken());
        break;
      case 'create-tag': {
        setDescription(stripToken());
        const tag = await onCreateTag(item.name);
        if (tag) setTagIds((current) => [...current, tag.id]);
        break;
      }
      case 'priority':
        setPriority(item.level);
        setDescription(stripToken());
        break;
      case 'goal':
        setLinkedGoal(item.goal.title);
        if (item.goal.priority && !priority) setPriority(item.goal.priority);
        setDescription(stripToken());
        break;
      case 'custom-goal':
        setLinkedGoal(item.name);
        setDescription(stripToken());
        break;
    }
    inputRef.current?.focus();
  };

  /** Tokens left in the text when saving: "#admin" or "!high" typed but never picked. */
  const resolveTokens = (text: string) => {
    const next = { projectId, tagIds: [...tagIds], priority, linkedGoal };
    const kept: string[] = [];
    for (const word of text.split(/\s+/)) {
      const sigil = word[0];
      const rest = word.slice(1).toLowerCase();
      if (sigil === '#' && rest) {
        const tag = tags.find((item) => item.name.toLowerCase() === rest);
        if (tag) {
          if (!next.tagIds.includes(tag.id)) next.tagIds.push(tag.id);
          continue;
        }
      } else if (sigil === '@' && rest) {
        const matches = projects.filter((item) => item.name.toLowerCase().startsWith(rest));
        if (matches.length === 1) {
          next.projectId = matches[0].id;
          continue;
        }
      } else if (sigil === '!' && PRIORITY_ALIASES[rest]) {
        next.priority = PRIORITY_ALIASES[rest];
        continue;
      } else if (sigil === '+' && rest) {
        const goal = goals.find((item) => item.title.toLowerCase().startsWith(rest));
        if (goal) {
          next.linkedGoal = goal.title;
          continue;
        }
      }
      kept.push(word);
    }
    return { ...next, description: kept.join(' ').trim() };
  };

  // ---------- times ----------

  const range = useMemo(() => {
    const start = fromInputs(date, startTime);
    let end = fromInputs(date, endTime);
    if (!start || !end) return null;
    // 23:00 to 01:00 runs past midnight.
    if (end.getTime() <= start.getTime()) end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
    return { start, end };
  }, [date, startTime, endTime]);

  const seconds = range ? Math.round((range.end.getTime() - range.start.getTime()) / 1000) : 0;
  const inFuture = range ? range.end.getTime() > Date.now() + 60_000 : false;
  const cleanDescription = resolveTokens(description).description;
  const problem = !cleanDescription
    ? 'Say what this was.'
    : !range
      ? 'Pick a date, a start and an end.'
      : seconds < 60
        ? 'It needs to be at least a minute long.'
        : inFuture && !allowFuture
          ? 'It ends in the future. Use the timer for time you haven’t spent yet.'
          : seconds > 16 * 60 * 60
            ? 'That’s more than 16 hours. Check the times.'
            : null;

  const setLength = (minutes: number) => {
    const start = fromInputs(date, startTime);
    if (!start || minutes <= 0) return;
    setEndTime(toTimeInput(new Date(start.getTime() + minutes * 60_000)));
  };

  const applyDuration = (text: string) => {
    const minutes = parseDurationInput(text);
    if (minutes === null || minutes <= 0) return;
    setLength(minutes);
    setDurationText('');
  };

  const setStartKeepingLength = (start: Date) => {
    const length = seconds > 0 ? seconds : 30 * 60;
    setDate(toDateInput(start));
    setStartTime(toTimeInput(start));
    setEndTime(toTimeInput(new Date(start.getTime() + length * 1000)));
  };

  const endingNow = () => {
    const end = new Date();
    end.setSeconds(0, 0);
    const length = seconds > 0 ? seconds : 30 * 60;
    const start = new Date(end.getTime() - length * 1000);
    setDate(toDateInput(start));
    setStartTime(toTimeInput(start));
    setEndTime(toTimeInput(end));
  };

  const today = startOfDay(new Date());
  const dayValue = fromInputs(date, '00:00');

  // ---------- save ----------

  const save = async (another = false) => {
    setTried(true);
    setMenuOpen(false);
    if (problem || !range) return;
    const resolved = resolveTokens(description);
    setSaving(true);
    const ok = await onSave({
      description: resolved.description,
      start: range.start,
      end: range.end,
      projectId: resolved.projectId,
      tagIds: resolved.tagIds,
      billable,
      notes,
      linkedGoal: resolved.linkedGoal,
      priority: resolved.priority,
      focusScore,
      energyScore,
      blockers: blockers.trim() || null,
      aiDetail: aiDetail.trim() || null,
    });
    setSaving(false);
    if (!ok) return;
    if (!another) {
      onClose();
      return;
    }
    // The next one starts where this ended, with the same project and tags: the
    // usual way people backfill a day is one block after another.
    const length = range.end.getTime() - range.start.getTime();
    let nextEnd = new Date(range.end.getTime() + length);
    if (!allowFuture && nextEnd.getTime() > Date.now()) nextEnd = new Date();
    load({
      description: '',
      start: range.end,
      end: nextEnd.getTime() > range.end.getTime() + 60_000 ? nextEnd : new Date(range.end.getTime() + 15 * 60_000),
      projectId: resolved.projectId,
      tagIds: resolved.tagIds,
      billable,
      notes: '',
      linkedGoal: resolved.linkedGoal,
      priority: resolved.priority,
    });
    setAddedCount((count) => count + 1);
    inputRef.current?.focus();
  };

  const isEdit = state?.mode === 'edit';
  const lastEndUsable =
    lastEnd && (!range || Math.abs(lastEnd.getTime() - range.start.getTime()) > 60_000) ? lastEnd : null;

  const onInputKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) return; // the dialog saves
    if (showMenu && event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => (index + 1) % flat.length);
    } else if (showMenu && event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (index - 1 + flat.length) % flat.length);
    } else if (showMenu && (event.key === 'Enter' || event.key === 'Tab')) {
      event.preventDefault();
      void choose(flat[active] ?? flat[0]);
    } else if (event.key === 'ArrowDown') {
      setMenuOpen(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void save();
    }
  };

  let index = -1;

  return (
    <DialogPrimitive.Root open={Boolean(state)} onOpenChange={(open) => !open && requestClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void save(event.shiftKey && !isEdit);
            }
          }}
          // Escape closes, in order: an open picker, the suggestion list, the discard question.
          onEscapeKeyDown={(event) => {
            if (panel?.querySelector('[data-radix-popper-content-wrapper]')) {
              event.preventDefault();
              window.dispatchEvent(new Event(CLOSE_PICKERS_EVENT));
            } else if (showMenu) {
              event.preventDefault();
              setMenuOpen(false);
            } else if (confirmDiscard) {
              event.preventDefault();
              setConfirmDiscard(false);
            } else if (dirty) {
              event.preventDefault();
              setConfirmDiscard(true);
            }
          }}
          // Full-screen and untransformed, so popovers placed inside it are not clipped.
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) requestClose();
          }}
          className="fixed inset-0 z-[60] flex items-end justify-center outline-none sm:items-center sm:p-4"
        >
          <div
            ref={setPanel}
            className="relative flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-2xl animate-in fade-in-0 slide-in-from-bottom-4 sm:max-w-xl sm:rounded-2xl sm:zoom-in-95 sm:slide-in-from-bottom-0"
          >
            <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5">
              <div className="min-w-0">
                <DialogPrimitive.Title className="text-lg font-semibold">
                  {isEdit ? 'Edit entry' : addedCount > 0 ? 'Add the next one' : 'Add time'}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-0.5 text-sm text-muted-foreground">
                  {addedCount > 0 ? (
                    `${addedCount} added. This one picks up where the last ended.`
                  ) : (
                    <>
                      Type a few letters to reuse past work. Shortcuts:{' '}
                      <span className="font-mono text-xs">@project #tag !priority +goal</span>
                    </>
                  )}
                </DialogPrimitive.Description>
              </div>
              <button
                type="button"
                onClick={requestClose}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
              {/* What, with suggestions */}
              <div className="relative">
                <label htmlFor="entry-description" className="sr-only">
                  What
                </label>
                <input
                  ref={inputRef}
                  id="entry-description"
                  autoFocus
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={showMenu}
                  aria-controls="entry-suggestions"
                  aria-activedescendant={showMenu ? `entry-suggestion-${active}` : undefined}
                  value={description}
                  maxLength={255}
                  onChange={(event) => {
                    setDescription(event.target.value);
                    setMenuOpen(true);
                  }}
                  onFocus={() => !isEdit && setMenuOpen(true)}
                  onBlur={() => window.setTimeout(() => setMenuOpen(false), 120)}
                  onKeyDown={onInputKey}
                  placeholder="What were you working on?"
                  className={cn(
                    'h-12 w-full rounded-xl border border-border bg-background px-4 text-base font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground focus:ring-2 focus:ring-ring',
                    tried && !cleanDescription && 'border-destructive',
                  )}
                />
                {showMenu && (
                  <div
                    ref={listRef}
                    id="entry-suggestions"
                    role="listbox"
                    // Keep focus in the input while clicking a suggestion.
                    onMouseDown={(event) => event.preventDefault()}
                    className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-xl"
                  >
                    {suggestions.map((group) => (
                      <div key={group.section}>
                        <SectionLabel icon={group.icon}>{group.section}</SectionLabel>
                        {group.items.map((item) => {
                          index += 1;
                          const position = index;
                          const selected = position === active;
                          return (
                            <button
                              key={item.key}
                              id={`entry-suggestion-${position}`}
                              data-index={position}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onMouseEnter={() => setActive(position)}
                              onClick={() => void choose(item)}
                              className={cn(
                                'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm',
                                selected ? 'bg-accent text-accent-foreground' : 'text-foreground',
                              )}
                            >
                              <SuggestionRow
                                item={item}
                                query={token ? token.query : description}
                                projects={projects}
                                tags={tags}
                              />
                              {selected && (
                                <kbd className="ml-1 hidden shrink-0 items-center gap-0.5 rounded border border-border px-1 text-[10px] text-muted-foreground sm:inline-flex">
                                  <CornerDownLeft className="h-2.5 w-2.5" />
                                </kbd>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Labels */}
              <div className="flex flex-wrap items-center gap-1.5">
                <ProjectPicker
                  container={panel}
                  projects={projects}
                  value={projectId}
                  onChange={setProjectId}
                  onCreate={onCreateProject}
                />
                <TagPicker container={panel} tags={tags} value={tagIds} onChange={setTagIds} onCreate={onCreateTag} />
                <GoalPicker
                  container={panel}
                  goals={goals}
                  value={linkedGoal}
                  minutesByGoal={minutesByGoal}
                  onChange={(goal, goalPriority) => {
                    setLinkedGoal(goal);
                    if (goal && goalPriority && !priority) setPriority(goalPriority);
                  }}
                />
                <PriorityPicker container={panel} value={priority} onChange={setPriority} />
                <BillableToggle value={billable} onChange={setBillable} />
              </div>

              {/* When */}
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {[
                    { label: 'Today', day: today },
                    { label: 'Yesterday', day: addDays(today, -1) },
                  ].map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      onClick={() => setDate(toDateInput(option.day))}
                      className={cn(
                        'h-7 rounded-md border px-2.5 text-xs font-medium transition-colors',
                        dayValue && sameDay(dayValue, option.day)
                          ? 'border-primary/50 bg-primary/15 text-primary'
                          : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                  <input
                    aria-label="Day"
                    type="date"
                    value={date}
                    max={allowFuture ? undefined : toDateInput(new Date())}
                    onChange={(event) => setDate(event.target.value)}
                    className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="ml-auto flex flex-wrap gap-1.5">
                    {lastEndUsable && (
                      <button
                        type="button"
                        onClick={() => setStartKeepingLength(lastEndUsable)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                        title="Start where your last entry ended"
                      >
                        <History className="h-3 w-3" />
                        After {toTimeInput(lastEndUsable)}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={endingNow}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                      title="Keep the length, end it now"
                    >
                      <CalendarClock className="h-3 w-3" />
                      Ending now
                    </button>
                  </span>
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                  <div>
                    <label htmlFor="entry-start" className={labelClass}>
                      From
                    </label>
                    <input
                      id="entry-start"
                      type="time"
                      value={startTime}
                      onChange={(event) => setStartTime(event.target.value)}
                      className={field}
                    />
                  </div>
                  <span className="pb-2.5 text-muted-foreground" aria-hidden="true">
                    →
                  </span>
                  <div>
                    <label htmlFor="entry-end" className={labelClass}>
                      To
                    </label>
                    <input
                      id="entry-end"
                      type="time"
                      value={endTime}
                      onChange={(event) => setEndTime(event.target.value)}
                      className={field}
                    />
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                    {range ? formatDuration(seconds) : '–'}
                  </span>
                  {LENGTHS.map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      onClick={() => setLength(minutes)}
                      className={cn(
                        'h-7 rounded-md border px-2 text-xs font-medium transition-colors',
                        seconds === minutes * 60
                          ? 'border-primary/50 bg-primary/15 text-primary'
                          : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {minutes < 60 ? `${minutes}m` : `${minutes / 60}h`}
                    </button>
                  ))}
                  <label htmlFor="entry-duration" className="sr-only">
                    Set the length
                  </label>
                  <input
                    id="entry-duration"
                    value={durationText}
                    onChange={(event) => setDurationText(event.target.value)}
                    onBlur={() => durationText && applyDuration(durationText)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
                        event.preventDefault();
                        applyDuration(durationText);
                      }
                    }}
                    placeholder="1h 20m"
                    className="h-7 w-20 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                  />
                </div>
                {inFuture && allowFuture && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-primary">
                    <Sparkles className="h-3 w-3" />
                    Ends in the future, so it counts as planned time.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="entry-notes" className={labelClass}>
                  Notes
                </label>
                <textarea
                  id="entry-notes"
                  value={notes}
                  maxLength={2000}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={2}
                  placeholder="What got done, what’s next"
                  className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setShowMore((open) => !open)}
                  aria-expanded={showMore}
                  className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium text-foreground"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    How it went
                    {(focusScore || energyScore) && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {[focusScore && `focus ${focusScore}`, energyScore && `energy ${energyScore}`].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                  <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', showMore && 'rotate-180')} />
                </button>
                {showMore && (
                  <div className="space-y-3 border-t border-border px-3 pb-3 pt-3">
                    <Scale label="Focus" value={focusScore} onChange={setFocusScore} low="scattered" high="locked in" />
                    <Scale label="Energy" value={energyScore} onChange={setEnergyScore} low="drained" high="buzzing" />
                    <div>
                      <label htmlFor="entry-blockers" className={labelClass}>
                        What got in the way
                      </label>
                      <input
                        id="entry-blockers"
                        value={blockers}
                        maxLength={500}
                        onChange={(event) => setBlockers(event.target.value)}
                        placeholder="Meetings, waiting on someone, phone…"
                        className={field}
                      />
                    </div>
                    <div>
                      <label htmlFor="entry-ai" className={labelClass}>
                        Detail for your alter ego
                      </label>
                      <textarea
                        id="entry-ai"
                        value={aiDetail}
                        maxLength={5000}
                        onChange={(event) => setAiDetail(event.target.value)}
                        rows={3}
                        placeholder="Anything the coach should remember about this session"
                        className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>
                )}
              </div>

              {tried && problem && (
                <p role="alert" className="text-sm text-destructive">
                  {problem}
                </p>
              )}
            </div>

            {/* Footer */}
            <div className="border-t border-border bg-popover px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              {confirmDiscard ? (
                <div role="alertdialog" aria-label="Discard changes?" className="flex flex-wrap items-center gap-2">
                  <p className="mr-auto text-sm font-medium text-foreground">Discard your changes?</p>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirmDiscard(false)}
                    className="h-10 rounded-lg px-4 text-sm font-medium hover:bg-accent"
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-10 rounded-lg bg-destructive px-4 text-sm font-semibold text-destructive-foreground hover:bg-destructive/90"
                  >
                    Discard
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {isEdit && onDelete && (
                    <IconAction label="Delete" onClick={onDelete} className="text-destructive hover:bg-destructive/10">
                      <Trash2 className="h-4 w-4" />
                    </IconAction>
                  )}
                  {isEdit && onDuplicate && (
                    <IconAction label="Duplicate" onClick={onDuplicate}>
                      <Copy className="h-4 w-4" />
                    </IconAction>
                  )}
                  {isEdit && onContinue && (
                    <IconAction label="Track again" onClick={onContinue} className="text-success hover:bg-success/10">
                      <Play className="h-4 w-4" />
                    </IconAction>
                  )}
                  <div className="ml-auto flex items-center gap-2">
                    <span className="hidden text-[11px] text-muted-foreground md:inline">
                      ⌘↵ save{!isEdit && ' · ⇧⌘↵ add & next'}
                    </span>
                    {!isEdit && (
                      <button
                        type="button"
                        onClick={() => void save(true)}
                        disabled={saving}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium hover:bg-accent disabled:opacity-60"
                        title="Save this and start the next one where it ends"
                      >
                        <Plus className="h-4 w-4" />
                        <span className="hidden sm:inline">Add &amp; next</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void save()}
                      disabled={saving}
                      className="h-10 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                    >
                      {saving ? 'Saving…' : isEdit ? 'Save' : 'Add'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

const SuggestionRow = ({
  item,
  query,
  projects,
  tags,
}: {
  item: Suggestion;
  query: string;
  projects: Project[];
  tags: Tag[];
}) => {
  switch (item.kind) {
    case 'recent':
    case 'task': {
      const owner = projects.find((project) => project.id === item.projectId) ?? null;
      const tagNames = item.tagIds
        .map((id) => tags.find((tag) => tag.id === id)?.name)
        .filter(Boolean)
        .slice(0, 2);
      const meta = [owner?.name, tagNames.map((name) => `#${name}`).join(' '), item.kind === 'task' && item.due ? `due ${item.due}` : '']
        .filter(Boolean)
        .join(' · ');
      return (
        <>
          {item.kind === 'task' ? <ListTodo className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ProjectDot color={owner?.color} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate">
              <Highlight text={item.description} query={query} />
            </span>
            {meta && <span className="block truncate text-[11px] text-muted-foreground">{meta}</span>}
          </span>
          <PriorityBadge value={item.priority} />
          {item.kind === 'recent' && item.count > 1 && (
            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">×{item.count}</span>
          )}
        </>
      );
    }
    case 'project':
      return (
        <>
          <ProjectDot color={item.project.color} />
          <span className="flex-1 truncate">
            <Highlight text={item.project.name} query={query} />
          </span>
          {item.project.client && <span className="truncate text-xs text-muted-foreground">{item.project.client}</span>}
        </>
      );
    case 'tag':
      return (
        <>
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.tag.color || '#94a3b8' }} />
          <span className="flex-1 truncate">
            #<Highlight text={item.tag.name} query={query} />
          </span>
        </>
      );
    case 'goal':
      return (
        <>
          <Target className="h-4 w-4 shrink-0 text-success" />
          <span className="min-w-0 flex-1 truncate">
            <Highlight text={item.goal.title} query={query} />
          </span>
          <PriorityBadge value={item.goal.priority} />
        </>
      );
    case 'priority':
      return (
        <>
          <span className={cn('h-2 w-2 shrink-0 rounded-full', PRIORITY_STYLE[item.level].dot)} />
          <span className={cn('flex-1', PRIORITY_STYLE[item.level].text)}>{PRIORITY_STYLE[item.level].label}</span>
          <span className="text-[10px] text-muted-foreground">!{PRIORITY_LEVELS.indexOf(item.level) + 1}</span>
        </>
      );
    case 'create-project':
      return (
        <>
          <Plus className="h-4 w-4 shrink-0 text-primary" />
          <span className="flex-1 truncate text-primary">Create project “{item.name}”</span>
        </>
      );
    case 'create-tag':
      return (
        <>
          <Plus className="h-4 w-4 shrink-0 text-primary" />
          <span className="flex-1 truncate text-primary">Create tag “{item.name}”</span>
        </>
      );
    case 'custom-goal':
      return (
        <>
          <Plus className="h-4 w-4 shrink-0 text-primary" />
          <span className="flex-1 truncate text-primary">Link to “{item.name}”</span>
        </>
      );
  }
};
