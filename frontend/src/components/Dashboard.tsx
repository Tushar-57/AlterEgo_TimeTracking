import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Pencil, Play, Plus, Search, Timer, Trash2, X } from 'lucide-react';
import { useToast } from '../hooks/use-toast';
import { useNow } from '../hooks/useNow';
import { cn } from '../lib/utils';
import { switchTimer, useActiveTimer } from '../store/activeTimer';
import { ToastAction } from './ui/toast';
import { TodayBand } from './Dashboard/TodayBand';
import { TimeGrid } from './Dashboard/TimeGrid';
import { MonthGrid } from './Dashboard/MonthGrid';
import { AgendaList } from './Dashboard/AgendaList';
import { PeriodSummary } from './Dashboard/PeriodSummary';
import { ContextMenu, type ContextMenuItem } from './Dashboard/ContextMenu';
import {
  VIEW_KEYS,
  VIEW_LABELS,
  compactDuration,
  loadRange,
  matchesFilter,
  rangeLabel,
  shiftAnchor,
  showsToday,
  timeLabel,
  visibleDays,
  type CalendarFilter,
  type CalendarView,
} from './Dashboard/calendarModel';
import { EntryDialog, type EditorState } from './TimeTracker/EntryDialog';
import { BedtimeNudge } from './Sleep/BedtimeNudge';
import {
  addDays,
  createEntry,
  createProject,
  createTag,
  deleteEntry,
  draftFromEntry,
  fetchEntries,
  fetchGoals,
  fetchProjects,
  fetchTags,
  isMarker,
  loadPrefs,
  sameDay,
  startOfDay,
  startOfWeek,
  updateEntry,
  type Entry,
  type EntryDraft,
  type Goal,
  type Project,
  type Tag,
} from './TimeTracker/timerData';

const VIEW_KEY = 'alterego_calendar_view';
const MINUTE = 60_000;

const readCache = <T,>(key: string): T[] => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

const isTypingTarget = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest?.('input, textarea, select, [contenteditable="true"]'));
};

const narrowScreen = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;

const initialView = (): CalendarView => {
  const saved = localStorage.getItem(VIEW_KEY) as CalendarView | null;
  if (saved && saved in VIEW_LABELS) return saved === 'week' && narrowScreen() ? 'day' : saved;
  return narrowScreen() ? 'day' : 'week';
};

const greeting = (date: Date) => {
  const hour = date.getHours();
  return hour < 5 ? 'Working late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
};

/**
 * The dashboard: today at a glance, then a calendar of what the time went to.
 * Every entry can be moved, stretched, duplicated, restarted or opened right
 * where it is, and the side panel says what the visible days add up to.
 */
export const Dashboard = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const nowMs = useNow(true, 30_000);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const timerVersion = useActiveTimer((state) => state.externalVersion);

  const [view, setViewState] = useState<CalendarView>(initialView);
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [history, setHistory] = useState<Entry[]>([]);
  const [projects, setProjects] = useState<Project[]>(() => readCache<Project>('cached_projects'));
  const [tags, setTags] = useState<Tag[]>(() => readCache<Tag>('cached_tags'));
  const [goals, setGoals] = useState<Goal[]>([]);
  const [editor, setEditor] = useState<EditorState>(null);
  const [menu, setMenu] = useState<{ entry: Entry; x: number; y: number } | null>(null);
  const [filter, setFilter] = useState<CalendarFilter>(null);
  const [search, setSearch] = useState('');
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [narrow, setNarrow] = useState(narrowScreen);
  const dailyGoal = loadPrefs().dailyGoal;
  const loadId = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const setView = (next: CalendarView) => {
    setViewState(next);
    localStorage.setItem(VIEW_KEY, next);
  };

  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)');
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  // A week of seven columns does not fit a phone.
  const effectiveView: CalendarView = view === 'week' && narrow ? 'day' : view;

  const days = useMemo(() => visibleDays(effectiveView, anchor), [effectiveView, anchor]);
  const rangeKey = `${days[0].toDateString()}-${days.length}`;

  const fail = useCallback(
    (error: unknown) =>
      toast({
        title: 'That didn’t work',
        description: error instanceof Error ? error.message : 'Something went wrong. Try again.',
        variant: 'destructive',
      }),
    [toast],
  );

  // ---------- data ----------

  const load = useCallback(async () => {
    const id = ++loadId.current;
    const { from, to } = loadRange(days);
    try {
      const list = await fetchEntries(from, to);
      if (id !== loadId.current) return;
      setEntries(list);
      setLoadError(null);
    } catch (error) {
      if (id === loadId.current) setLoadError(error instanceof Error ? error.message : 'Your entries could not be loaded.');
    } finally {
      if (id === loadId.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey]);

  const loadHistory = useCallback(async () => {
    try {
      setHistory(await fetchEntries(addDays(startOfDay(new Date()), -30), addDays(startOfDay(new Date()), 1)));
    } catch {
      // Suggestions are a nicety; the calendar still works without them.
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    void loadHistory();
    fetchProjects()
      .then((list) => {
        setProjects(list);
        localStorage.setItem('cached_projects', JSON.stringify(list));
      })
      .catch(() => undefined);
    fetchTags()
      .then((list) => {
        setTags(list);
        localStorage.setItem('cached_tags', JSON.stringify(list));
      })
      .catch(() => undefined);
    fetchGoals()
      .then(setGoals)
      .catch(() => undefined);
  }, [loadHistory]);

  // A timer started or stopped elsewhere is a new entry here; so is anything done in another tab.
  useEffect(() => {
    if (timerVersion > 0) {
      void load();
      void loadHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerVersion]);
  useEffect(() => {
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  const refresh = () => {
    void load();
    void loadHistory();
  };

  const flash = (id: number | null) => {
    if (!id) return;
    setHighlightId(id);
    window.setTimeout(() => setHighlightId((current) => (current === id ? null : current)), 2600);
  };

  // ---------- derived ----------

  const visibleEntries = useMemo(() => entries.filter((entry) => !isMarker(entry)), [entries]);

  const projectName = useCallback((id: number | null) => projects.find((project) => project.id === id)?.name ?? '', [projects]);
  const dimmed = useCallback(
    (entry: Entry) => {
      if (!matchesFilter(entry, filter)) return true;
      const text = search.trim().toLowerCase();
      if (!text) return false;
      const haystack = [
        entry.description,
        projectName(entry.projectId),
        entry.linkedGoal ?? '',
        entry.priority ?? '',
        ...entry.tagIds.map((id) => tags.find((tag) => tag.id === id)?.name ?? ''),
      ]
        .join(' ')
        .toLowerCase();
      return !text.split(/\s+/).every((word) => haystack.includes(word));
    },
    [filter, search, projectName, tags],
  );

  const lastEnd = useMemo(() => {
    const ends = [...history, ...entries]
      .filter((entry) => entry.end && !isMarker(entry) && entry.end.getTime() <= Date.now())
      .map((entry) => entry.end!.getTime());
    return ends.length ? new Date(Math.max(...ends)) : null;
  }, [history, entries]);

  const minutesByGoal = useMemo(() => {
    const weekStart = startOfWeek(new Date()).getTime();
    const map = new Map<string, number>();
    for (const entry of history) {
      if (!entry.linkedGoal || entry.start.getTime() < weekStart) continue;
      const minutes = ((entry.end ?? new Date()).getTime() - entry.start.getTime()) / MINUTE;
      map.set(entry.linkedGoal, (map.get(entry.linkedGoal) ?? 0) + minutes);
    }
    return map;
  }, [history]);

  const todaySeconds = useMemo(
    () =>
      visibleEntries
        .filter((entry) => sameDay(entry.start, now))
        .reduce((sum, entry) => sum + ((entry.end ?? now).getTime() - entry.start.getTime()) / 1000, 0),
    [visibleEntries, now],
  );

  // ---------- actions ----------

  const blankDraft = (start: Date, end: Date): EntryDraft => ({
    description: '',
    start,
    end,
    projectId: filter?.kind === 'project' ? filter.value : null,
    tagIds: filter?.kind === 'tag' ? [filter.value] : [],
    billable: false,
    notes: '',
    linkedGoal: filter?.kind === 'goal' ? filter.value : null,
    priority: filter?.kind === 'priority' ? filter.value : null,
  });

  /** A sensible slot on `day`: after the last thing that day, or the last half hour, or 9:00. */
  const openAddOn = (day: Date) => {
    const onDay = visibleEntries.filter((entry) => sameDay(entry.start, day) && entry.end);
    const latest = onDay.reduce<Date | null>((max, entry) => (!max || entry.end! > max ? entry.end! : max), null);
    let start: Date;
    if (latest) start = latest;
    else if (sameDay(day, new Date())) start = new Date(Date.now() - 30 * MINUTE);
    else start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0);
    start.setSeconds(0, 0);
    // Today, the gap since the last entry is usually what is being filled in: end it now, not in the future.
    let end = new Date(start.getTime() + 30 * MINUTE);
    const nowFloor = new Date();
    nowFloor.setSeconds(0, 0);
    if (sameDay(day, nowFloor) && end > nowFloor && nowFloor.getTime() - start.getTime() >= 5 * MINUTE) end = nowFloor;
    setEditor({ mode: 'add', draft: blankDraft(start, end) });
  };

  const openAdd = () => openAddOn(days.some((day) => sameDay(day, now)) ? now : days[0]);

  // /dashboard?add=1 comes from the phone's quick-add button.
  const wantsAdd = searchParams.get('add') === '1';
  useEffect(() => {
    if (!wantsAdd) return;
    setSearchParams(
      (params) => {
        params.delete('add');
        return params;
      },
      { replace: true }
    );
    openAddOn(new Date());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsAdd]);

  const openEntry = (entry: Entry) => {
    setMenu(null);
    if (entry.running) {
      navigate('/timer');
      return;
    }
    setEditor({ mode: 'edit', id: entry.id, draft: draftFromEntry(entry) });
  };

  const editing = editor?.mode === 'edit' ? entries.find((entry) => entry.id === editor.id) ?? null : null;

  const onSave = async (draft: EntryDraft) => {
    try {
      if (editor?.mode === 'edit') {
        const entry = entries.find((item) => item.id === editor.id);
        if (!entry) throw new Error('That entry is gone. It may have been deleted elsewhere.');
        await updateEntry(entry, draft);
        toast({ title: 'Saved', description: `“${draft.description}” updated.` });
        flash(entry.id);
      } else {
        const id = await createEntry(draft);
        toast({
          title: 'Added',
          description: `“${draft.description}”, ${timeLabel(draft.start.getHours() * 60 + draft.start.getMinutes())} – ${timeLabel(
            draft.end.getHours() * 60 + draft.end.getMinutes(),
          )}.`,
        });
        flash(id);
        if (!days.some((day) => sameDay(day, draft.start))) setAnchor(startOfDay(draft.start));
      }
      refresh();
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  };

  const onChangeTime = async (entry: Entry, start: Date, end: Date) => {
    const before = draftFromEntry(entry);
    setEntries((list) => list.map((item) => (item.id === entry.id ? { ...item, start, end } : item)));
    try {
      await updateEntry(entry, { ...before, start, end });
      const moved = start.getTime() !== entry.start.getTime();
      toast({
        title: moved ? `Moved “${entry.description}”` : `Now ${compactDuration((end.getTime() - start.getTime()) / 1000)}`,
        description: `${start.toLocaleDateString(undefined, { weekday: 'short' })} ${timeLabel(
          start.getHours() * 60 + start.getMinutes(),
        )} – ${timeLabel(end.getHours() * 60 + end.getMinutes())}`,
        duration: 8000,
        action: (
          <ToastAction
            altText="Undo the change"
            onClick={async () => {
              try {
                await updateEntry({ ...entry, start, end }, before);
                void load();
              } catch (error) {
                fail(error);
              }
            }}
          >
            Undo
          </ToastAction>
        ),
      });
      void load();
    } catch (error) {
      void load();
      fail(error);
    }
  };

  /** A copy that starts the moment the original ends, so it lands somewhere you can see it. */
  const onDuplicate = async (entry: Entry) => {
    setMenu(null);
    setEditor(null);
    if (!entry.end) return;
    const length = entry.end.getTime() - entry.start.getTime();
    const start = new Date(entry.end);
    const end = new Date(start.getTime() + length);
    try {
      const id = await createEntry({ ...draftFromEntry(entry), start, end }, entry.raw);
      flash(id);
      if (!days.some((day) => sameDay(day, start))) setAnchor(startOfDay(start));
      toast({
        title: `Duplicated “${entry.description}”`,
        description: `Placed right after it, ${timeLabel(start.getHours() * 60 + start.getMinutes())} – ${timeLabel(
          end.getHours() * 60 + end.getMinutes(),
        )}. Drag it wherever it belongs.`,
        duration: 8000,
        action: id ? (
          <ToastAction
            altText="Undo the duplicate"
            onClick={async () => {
              try {
                await deleteEntry(id);
                refresh();
              } catch (error) {
                fail(error);
              }
            }}
          >
            Undo
          </ToastAction>
        ) : undefined,
      });
      refresh();
    } catch (error) {
      fail(error);
    }
  };

  const onDelete = async (entry: Entry) => {
    setMenu(null);
    setEditor((state) => (state?.mode === 'edit' && state.id === entry.id ? null : state));
    setEntries((list) => list.filter((item) => item.id !== entry.id));
    try {
      await deleteEntry(entry.id);
      toast({
        title: `Deleted “${entry.description}”`,
        duration: 8000,
        action: (
          <ToastAction
            altText="Undo the delete"
            onClick={async () => {
              try {
                const id = await createEntry(draftFromEntry(entry), entry.raw);
                flash(id);
                refresh();
              } catch (error) {
                fail(error);
              }
            }}
          >
            Undo
          </ToastAction>
        ),
      });
      void loadHistory();
    } catch (error) {
      void load();
      fail(error);
    }
  };

  const onContinue = async (entry: Entry) => {
    setMenu(null);
    setEditor(null);
    const result = await switchTimer(entry.description, {
      projectId: entry.projectId,
      tagIds: entry.tagIds,
      billable: entry.billable,
    });
    if (!result.ok) {
      fail(new Error(result.message));
      return;
    }
    toast({
      title: `Now tracking “${entry.description}”`,
      description: result.switched ? `Stopped “${result.switched}”.` : 'The timer is running.',
    });
    if (!days.some((day) => sameDay(day, new Date()))) setAnchor(startOfDay(new Date()));
  };

  const onCreateTag = async (name: string) => {
    try {
      const tag = await createTag(name);
      setTags((list) => {
        const next = [...list, tag];
        localStorage.setItem('cached_tags', JSON.stringify(next));
        return next;
      });
      return tag;
    } catch (error) {
      fail(error);
      return null;
    }
  };

  const onCreateProject = async (name: string) => {
    try {
      const project = await createProject(name);
      setProjects((list) => {
        const next = [...list, project];
        localStorage.setItem('cached_projects', JSON.stringify(next));
        return next;
      });
      return project;
    } catch (error) {
      fail(error);
      return null;
    }
  };

  const openDay = (day: Date) => {
    setAnchor(startOfDay(day));
    setView('day');
  };

  // ---------- keys ----------

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      if (isTypingTarget(event.target) || editor || menu) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const key = event.key.toLowerCase();
      if (key === 'a') {
        event.preventDefault();
        openAdd();
      } else if (key === 't') {
        setAnchor(startOfDay(new Date()));
      } else if (event.key === 'ArrowLeft') {
        setAnchor((current) => shiftAnchor(effectiveView, current, -1));
      } else if (event.key === 'ArrowRight') {
        setAnchor((current) => shiftAnchor(effectiveView, current, 1));
      } else if (VIEW_KEYS[key]) {
        setView(VIEW_KEYS[key]);
      } else if (key === 's' && !event.shiftKey) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- menu ----------

  const menuItems: ContextMenuItem[] = menu
    ? menu.entry.running
      ? [{ label: 'Open the timer', icon: Timer, onClick: () => navigate('/timer') }]
      : [
          { label: 'Edit', icon: Pencil, onClick: () => openEntry(menu.entry) },
          { label: 'Track again', icon: Play, onClick: () => void onContinue(menu.entry) },
          { label: 'Duplicate', icon: Copy, onClick: () => void onDuplicate(menu.entry) },
          { label: 'Delete', icon: Trash2, destructive: true, onClick: () => void onDelete(menu.entry) },
        ]
    : [];

  const atToday = showsToday(effectiveView, anchor, now);
  const filtering = Boolean(filter || search.trim());
  const matching = filtering ? visibleEntries.filter((entry) => !dimmed(entry)).length : 0;

  const viewBody = () => {
    if (loading && entries.length === 0) {
      return (
        <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading the calendar">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="h-12 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      );
    }
    if (effectiveView === 'month') {
      return (
        <MonthGrid
          days={days}
          month={anchor.getMonth()}
          entries={visibleEntries}
          now={now}
          dailyGoalMinutes={dailyGoal}
          dimmed={dimmed}
          onOpenDay={openDay}
          onAdd={openAddOn}
          onOpen={openEntry}
        />
      );
    }
    if (effectiveView === 'list') {
      return (
        <AgendaList
          days={days}
          entries={visibleEntries}
          now={now}
          projects={projects}
          tags={tags}
          highlightId={highlightId}
          dimmed={dimmed}
          onAdd={openAddOn}
          onOpen={openEntry}
          onContinue={(entry) => void onContinue(entry)}
          onDuplicate={(entry) => void onDuplicate(entry)}
          onDelete={(entry) => void onDelete(entry)}
        />
      );
    }
    return (
      <TimeGrid
        days={days}
        entries={visibleEntries}
        now={now}
        hourHeight={effectiveView === 'day' ? 64 : 52}
        dailyGoalMinutes={dailyGoal}
        highlightId={highlightId}
        dimmed={dimmed}
        projects={projects}
        onCreate={(start, end) => setEditor({ mode: 'add', draft: blankDraft(start, end) })}
        onOpen={openEntry}
        onChangeTime={(entry, start, end) => void onChangeTime(entry, start, end)}
        onContextMenu={(entry, x, y) => setMenu({ entry, x, y })}
        onOpenDay={effectiveView === 'week' ? openDay : undefined}
      />
    );
  };

  return (
    // On wide screens the page is one window tall and the calendar scrolls by
    // itself, so it can open on the working hours without carrying the summary away.
    <div className="flex w-full flex-col gap-4 p-4 lg:h-dvh lg:min-h-[46rem]">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{greeting(now)}</h1>
          <p className="text-sm text-muted-foreground">
            {now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
            {todaySeconds > 0 && ` · ${compactDuration(todaySeconds)} tracked today`}
          </p>
          <div className="mt-1.5 empty:hidden">
            <BedtimeNudge />
          </div>
        </div>
        <p className="hidden text-xs text-muted-foreground lg:block">
          Drag on the calendar to add time · drag an entry to move it · <kbd className="font-mono">A</kbd> add ·{' '}
          <kbd className="font-mono">D W M L</kbd> views
        </p>
      </header>

      <div className="shrink-0">
        <TodayBand refreshOn={entries} />
      </div>

      <div className="grid gap-4 lg:min-h-0 lg:flex-1 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <section data-tour="calendar" className="flex h-[78dvh] min-h-[28rem] flex-col overflow-hidden rounded-2xl border border-border bg-card lg:h-auto lg:min-h-0">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5">
            <div className="flex items-center">
              <button
                type="button"
                aria-label="Previous"
                onClick={() => setAnchor((current) => shiftAnchor(effectiveView, current, -1))}
                className="rounded-l-lg border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAnchor(startOfDay(new Date()))}
                disabled={atToday && effectiveView !== 'month'}
                className="border-y border-border px-3 py-1 text-sm font-medium text-foreground hover:bg-accent disabled:text-muted-foreground disabled:hover:bg-transparent"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Next"
                onClick={() => setAnchor((current) => shiftAnchor(effectiveView, current, 1))}
                className="rounded-r-lg border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <h2 className="min-w-0 truncate text-base font-semibold text-foreground">{rangeLabel(effectiveView, anchor)}</h2>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      setSearch('');
                      event.currentTarget.blur();
                    }
                  }}
                  placeholder="Find entries"
                  aria-label="Find entries"
                  className="h-8 w-36 rounded-lg border border-border bg-background pl-8 pr-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:w-48 focus:ring-2 focus:ring-ring sm:w-40"
                />
              </div>
              <div className="flex rounded-lg bg-muted p-0.5" role="tablist" aria-label="Calendar view">
                {(Object.keys(VIEW_LABELS) as CalendarView[])
                  .filter((option) => !(option === 'week' && narrow))
                  .map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="tab"
                      aria-selected={effectiveView === option}
                      onClick={() => setView(option)}
                      title={`${VIEW_LABELS[option]} (${option[0].toUpperCase()})`}
                      className={cn(
                        'h-7 rounded-md px-2.5 text-sm font-medium transition-colors',
                        effectiveView === option ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {VIEW_LABELS[option]}
                    </button>
                  ))}
              </div>
              <button
                type="button"
                onClick={openAdd}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="h-4 w-4" />
                Add time
              </button>
            </div>

            {filtering && (
              <div className="flex w-full flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">
                  {matching} of {visibleEntries.length} {visibleEntries.length === 1 ? 'entry' : 'entries'} match
                </span>
                {filter && (
                  <button
                    type="button"
                    onClick={() => setFilter(null)}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary"
                  >
                    {filter.label}
                    <X className="h-3 w-3" />
                  </button>
                )}
                {search.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 font-medium text-foreground"
                  >
                    “{search.trim()}”
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {loadError && (
            <div className="flex items-center gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
              {loadError}
              <button type="button" onClick={() => void load()} className="ml-auto font-medium underline">
                Try again
              </button>
            </div>
          )}

          <div className="min-h-0 flex-1">{viewBody()}</div>
        </section>

        <aside className="min-h-0 lg:overflow-y-auto" aria-label="Summary">
          <PeriodSummary
            label={
              effectiveView === 'day'
                ? sameDay(anchor, now)
                  ? 'Today'
                  : anchor.toLocaleDateString(undefined, { weekday: 'long' })
                : effectiveView === 'month'
                  ? anchor.toLocaleDateString(undefined, { month: 'long' })
                  : atToday
                    ? 'This week'
                    : 'That week'
            }
            days={effectiveView === 'month' ? days.filter((day) => day.getMonth() === anchor.getMonth()) : days}
            entries={
              effectiveView === 'month' ? visibleEntries.filter((entry) => entry.start.getMonth() === anchor.getMonth()) : visibleEntries
            }
            now={now}
            dailyGoalMinutes={dailyGoal}
            projects={projects}
            tags={tags}
            goals={goals}
            filter={filter}
            onFilter={setFilter}
          />
        </aside>
      </div>

      <EntryDialog
        state={editor}
        projects={projects}
        tags={tags}
        goals={goals}
        history={history}
        minutesByGoal={minutesByGoal}
        lastEnd={lastEnd}
        allowFuture
        onCreateTag={onCreateTag}
        onCreateProject={onCreateProject}
        onClose={() => setEditor(null)}
        onSave={onSave}
        onDelete={editing ? () => void onDelete(editing) : undefined}
        onDuplicate={editing ? () => void onDuplicate(editing) : undefined}
        onContinue={editing ? () => void onContinue(editing) : undefined}
      />

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />}
    </div>
  );
};
