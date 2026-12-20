import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bell, Keyboard, Plus, Settings2, Sparkles, Volume2 } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { useNow } from '../../hooks/useNow';
import { ToastAction } from '../ui/toast';
import { Switch } from '../Calendar_updated/components/ui/switch';
import { usePalette } from '../CommandPalette/paletteStore';
import { openFocus } from '../Focus/focusStore';
import { chime } from '../../lib/celebrate';
import { refreshActiveTimer, switchTimer, useActiveTimer } from '../../store/activeTimer';
import { DayTimeline, WeekStrip } from './DayTimeline';
import { EntryDialog, type EditorState } from './EntryDialog';
import { EntryList } from './EntryList';
import { Popover } from './Pickers';
import { SyncStatusBanner } from './SyncStatusBanner';
import { DayMarkers, DaySummary, PickUpAgain, ProjectSplit } from './TimerInsights';
import { TrackerBar, type Suggestion, type TrackerBarHandle } from './TrackerBar';
import {
  addDays,
  clearLegacyStorage,
  createEntry,
  createProject,
  createTag,
  dayKey,
  deleteEntry,
  draftFromEntry,
  fetchEntries,
  fetchGoals,
  fetchProjects,
  fetchTags,
  isMarker,
  loadPrefs,
  sameDay,
  savePrefs,
  startOfDay,
  startOfWeek,
  updateEntry,
  type Entry,
  type EntryDraft,
  type Gap,
  type Goal,
  type Project,
  type Tag,
  type TimerPrefs,
} from './timerData';

const readCache = <T,>(key: string): T[] => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'));

/** One row per thing you do, newest first, from the last few weeks. */
const toSuggestions = (entries: Entry[]): Suggestion[] => {
  const seen = new Set<string>();
  const list: Suggestion[] = [];
  for (const entry of entries) {
    if (isMarker(entry) || entry.description === 'Untitled') continue;
    const key = `${entry.description.toLowerCase()}|${entry.projectId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ description: entry.description, projectId: entry.projectId, tagIds: entry.tagIds, billable: entry.billable });
  }
  return list;
};

export default function TimeTracker() {
  const { toast } = useToast();
  const timer = useActiveTimer((state) => state.timer);
  const externalVersion = useActiveTimer((state) => state.externalVersion);
  const timerLoaded = useActiveTimer((state) => state.loaded);
  const nowMs = useNow(true, timer ? 1000 : 30_000);
  const now = useMemo(() => new Date(nowMs), [nowMs]);

  const [prefs, setPrefsState] = useState<TimerPrefs>(loadPrefs);
  const setPrefs = (next: Partial<TimerPrefs>) =>
    setPrefsState((previous) => {
      const merged = { ...previous, ...next };
      savePrefs(merged);
      return merged;
    });

  const [selectedDay, setSelectedDay] = useState(() => startOfDay(new Date()));
  const weekStart = useMemo(() => startOfWeek(selectedDay), [selectedDay]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recent, setRecent] = useState<Entry[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projects, setProjects] = useState<Project[]>(() => readCache<Project>('cached_projects'));
  const [tags, setTags] = useState<Tag[]>(() => readCache<Tag>('cached_tags'));
  const [editor, setEditor] = useState<EditorState>(null);
  const [markerBusy, setMarkerBusy] = useState<'Wake-up' | 'Sign-off' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const trackerRef = useRef<TrackerBarHandle>(null);
  const loadId = useRef(0);

  const fail = useCallback(
    (error: unknown, fallback = 'Something went wrong.') =>
      toast({
        title: 'That didn’t work',
        description: error instanceof Error ? error.message : fallback,
        variant: 'destructive',
      }),
    [toast],
  );

  useEffect(() => {
    clearLegacyStorage();
    void refreshActiveTimer();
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
  }, []);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    setLoading(true);
    try {
      const list = await fetchEntries(weekStart, new Date(addDays(weekStart, 7).getTime() - 1000));
      if (id !== loadId.current) return;
      setEntries(list);
      setLoadError(null);
    } catch (error) {
      if (id !== loadId.current) return;
      setLoadError(error instanceof Error ? error.message : 'Your entries could not be loaded.');
    } finally {
      if (id === loadId.current) setLoading(false);
    }
  }, [weekStart]);

  const loadRecent = useCallback(async () => {
    try {
      const today = startOfDay(new Date());
      setRecent(await fetchEntries(addDays(today, -21), new Date(Date.now() + 60_000)));
    } catch {
      // Suggestions are a nicety.
    }
  }, []);

  // Reload on a new week, and whenever a timer starts, stops or changes anywhere in the app.
  useEffect(() => {
    void load();
  }, [load, externalVersion]);
  useEffect(() => {
    void loadRecent();
  }, [loadRecent, externalVersion]);

  // Back from another tab or device: catch up.
  useEffect(() => {
    const onFocus = () => {
      void refreshActiveTimer();
      void load();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  // The running timer as the store knows it, so a rename shows at once.
  const liveEntries = useMemo(
    () =>
      entries
        .filter((entry) => !timerLoaded || !entry.running || entry.id === timer?.id)
        .map((entry) =>
          timer && entry.id === timer.id
            ? {
                ...entry,
                description: timer.description,
                start: timer.start,
                projectId: timer.projectId,
                projectName: timer.projectName ?? entry.projectName,
                projectColor: timer.projectColor ?? (timer.projectId === entry.projectId ? entry.projectColor : null),
                tagIds: timer.tagIds,
                billable: timer.billable,
              }
            : entry,
        ),
    [entries, timer, timerLoaded],
  );

  const dayEntries = useMemo(
    () => liveEntries.filter((entry) => sameDay(entry.start, selectedDay)),
    [liveEntries, selectedDay],
  );
  const todayEntries = useMemo(() => liveEntries.filter((entry) => sameDay(entry.start, now)), [liveEntries, now]);
  const suggestions = useMemo(() => toSuggestions(recent.length ? recent : liveEntries), [recent, liveEntries]);
  const lastEndedAt = useMemo(() => {
    const ends = recent
      .filter((entry) => entry.end && !isMarker(entry))
      .map((entry) => entry.end!.getTime());
    return ends.length ? new Date(Math.max(...ends)) : null;
  }, [recent]);

  // ---------- edits ----------

  const patchLocal = (id: number, change: Partial<Entry>) =>
    setEntries((list) => list.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));

  const saveEntry = async (entry: Entry, draft: EntryDraft, optimistic: Partial<Entry>) => {
    patchLocal(entry.id, optimistic);
    try {
      await updateEntry(entry, draft);
      void load();
      void loadRecent();
    } catch (error) {
      patchLocal(entry.id, entry);
      fail(error);
    }
  };

  const onRename = (entry: Entry, text: string) =>
    void saveEntry(entry, { ...draftFromEntry(entry), description: text }, { description: text });

  const onProject = (entry: Entry, projectId: number | null) => {
    const project = projects.find((item) => item.id === projectId);
    void saveEntry(
      entry,
      { ...draftFromEntry(entry), projectId },
      { projectId, projectName: project?.name ?? null, projectColor: project?.color ?? null },
    );
  };

  const onDelete = async (entry: Entry) => {
    setEditor((state) => (state?.mode === 'edit' && state.id === entry.id ? null : state));
    setEntries((list) => list.filter((item) => item.id !== entry.id));
    try {
      await deleteEntry(entry.id);
      toast({
        title: isMarker(entry) ? 'Marker removed' : `Deleted “${entry.description}”`,
        description: entry.end ? `${Math.round((entry.end.getTime() - entry.start.getTime()) / 60_000)} min` : undefined,
        duration: 8000,
        action: (
          <ToastAction
            altText="Undo the delete"
            onClick={async () => {
              try {
                await createEntry(draftFromEntry(entry), entry.raw);
                void load();
                void loadRecent();
              } catch (error) {
                fail(error);
              }
            }}
          >
            Undo
          </ToastAction>
        ),
      });
      void loadRecent();
    } catch (error) {
      void load();
      fail(error);
    }
  };

  const startFrom = async (item: Suggestion) => {
    const result = await switchTimer(item.description, {
      projectId: item.projectId,
      tagIds: item.tagIds,
      billable: item.billable,
    });
    if (!result.ok) fail(new Error(result.message));
    else if (result.switched) toast({ title: `Now tracking “${item.description}”`, description: `Stopped “${result.switched}”.` });
    if (result.ok && !sameDay(selectedDay, new Date())) setSelectedDay(startOfDay(new Date()));
  };

  const onContinue = (entry: Entry) =>
    void startFrom({ description: entry.description, projectId: entry.projectId, tagIds: entry.tagIds, billable: entry.billable });

  const blankDraft = (start: Date, end: Date): EntryDraft => ({
    description: '',
    start,
    end,
    projectId: null,
    tagIds: [],
    billable: false,
    notes: '',
  });

  const openAdd = () => {
    const isToday = sameDay(selectedDay, new Date());
    const work = dayEntries.filter((entry) => !isMarker(entry) && entry.end);
    const lastEnd = work.reduce<Date | null>((max, entry) => (!max || entry.end! > max ? entry.end! : max), null);
    let start: Date;
    if (lastEnd) start = lastEnd;
    else if (isToday) start = new Date(Date.now() - 30 * 60_000);
    else start = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate(), 9, 0);
    let end = new Date(start.getTime() + 30 * 60_000);
    if (end.getTime() > Date.now()) end = new Date();
    if (end.getTime() - start.getTime() < 60_000) start = new Date(end.getTime() - 30 * 60_000);
    setEditor({ mode: 'add', draft: blankDraft(start, end) });
  };

  const onFillGap = (gap: Gap) => setEditor({ mode: 'add', draft: blankDraft(gap.start, gap.end) });
  const onEdit = (entry: Entry) => {
    if (entry.running) {
      trackerRef.current?.focus();
      return;
    }
    setEditor({ mode: 'edit', id: entry.id, draft: draftFromEntry(entry) });
  };

  const onSaveDialog = async (draft: EntryDraft) => {
    try {
      if (editor?.mode === 'edit') {
        const entry = entries.find((item) => item.id === editor.id);
        if (!entry) throw new Error('That entry is gone. It may have been deleted elsewhere.');
        await updateEntry(entry, draft);
        toast({ title: 'Saved', description: `“${draft.description}” updated.` });
      } else {
        await createEntry(draft);
        toast({ title: 'Added', description: `“${draft.description}” is on ${sameDay(draft.start, new Date()) ? 'today' : draft.start.toLocaleDateString(undefined, { weekday: 'long' })}.` });
        if (!sameDay(draft.start, selectedDay)) setSelectedDay(startOfDay(draft.start));
      }
      void load();
      void loadRecent();
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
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

  const recordMarker = async (kind: 'Wake-up' | 'Sign-off') => {
    setMarkerBusy(kind);
    const at = new Date();
    const draft: EntryDraft = {
      ...blankDraft(at, new Date(at.getTime() + 1000)),
      description: kind,
      notes: kind === 'Wake-up' ? 'Wake-up logged from the Timer page.' : 'Sign-off logged from the Timer page.',
    };
    try {
      const existing = todayEntries.find((entry) => entry.description === kind);
      if (existing) await updateEntry(existing, draft);
      else await createEntry(draft);
      toast({
        title: kind === 'Wake-up' ? 'Good morning' : 'Signed off. Well done today',
        description: `${kind} logged at ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`,
      });
      void load();
    } catch (error) {
      fail(error);
    } finally {
      setMarkerBusy(null);
    }
  };

  const shiftDay = useCallback((days: number) => {
    setSelectedDay((day) => {
      const next = addDays(day, days);
      return next.getTime() > Date.now() ? day : next;
    });
  }, []);

  // ---------- keys ----------
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target) || editor) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;

      if (event.code === 'Space') {
        // Space on a focused control is for that control.
        if (target?.closest('button, a, [role="button"], [role="tab"], [role="checkbox"], [role="switch"]')) return;
        event.preventDefault();
        trackerRef.current?.toggle();
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 's' && useActiveTimer.getState().timer) {
        event.preventDefault();
        trackerRef.current?.toggle();
      } else if (key === 'a') {
        event.preventDefault();
        openAdd();
      } else if (key === 'e') {
        event.preventDefault();
        trackerRef.current?.focus();
      } else if (key === 't') {
        event.preventDefault();
        setSelectedDay(startOfDay(new Date()));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        shiftDay(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        shiftDay(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const notificationsBlocked = typeof Notification !== 'undefined' && Notification.permission === 'denied';
  const isToday = sameDay(selectedDay, now);

  return (
    <div className="min-h-full bg-background">
      <main className="mx-auto w-full max-w-6xl space-y-4 px-3 pb-12 pt-4 sm:px-6 sm:pt-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">Timer</h1>
            <p className="text-sm text-muted-foreground">
              {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openFocus(timer ? { title: timer.description } : {})}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-accent"
              title="Focus mode · F"
            >
              <Sparkles className="h-4 w-4 text-primary" />
              <span className="hidden sm:inline">Focus</span>
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-accent"
              title="Add time you forgot · A"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add time</span>
            </button>
            <Popover
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              align="end"
              className="w-72 p-3"
              trigger={
                <button
                  type="button"
                  aria-label="Timer settings"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              }
            >
              <p className="mb-2 text-sm font-semibold text-foreground">When a timebox ends</p>
              <label className="flex items-center justify-between gap-3 rounded-lg px-1 py-2">
                <span className="flex items-center gap-2 text-sm text-foreground">
                  <Volume2 className="h-4 w-4 text-muted-foreground" />
                  Play a chime
                </span>
                <span className="flex items-center gap-2">
                  <button type="button" onClick={() => chime()} className="text-xs text-primary hover:underline">
                    Test
                  </button>
                  <Switch checked={prefs.chime} onCheckedChange={(chimeOn) => setPrefs({ chime: chimeOn })} aria-label="Play a chime" />
                </span>
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg px-1 py-2">
                <span className="flex items-center gap-2 text-sm text-foreground">
                  <Bell className="h-4 w-4 text-muted-foreground" />
                  Desktop notification
                </span>
                <Switch
                  checked={prefs.notify && !notificationsBlocked}
                  disabled={notificationsBlocked || typeof Notification === 'undefined'}
                  aria-label="Desktop notification"
                  onCheckedChange={async (on) => {
                    if (on && typeof Notification !== 'undefined' && Notification.permission === 'default') {
                      const answer = await Notification.requestPermission();
                      setPrefs({ notify: answer === 'granted' });
                    } else setPrefs({ notify: on });
                  }}
                />
              </label>
              {notificationsBlocked && (
                <p className="px-1 text-[11px] text-muted-foreground">Notifications are blocked for this site in your browser settings.</p>
              )}
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  usePalette.setState({ shortcutsOpen: true });
                }}
                className="mt-2 flex w-full items-center gap-2 rounded-lg border-t border-border px-1 pt-3 text-sm text-muted-foreground hover:text-foreground"
              >
                <Keyboard className="h-4 w-4" />
                Keyboard shortcuts
                <kbd className="ml-auto rounded border border-border px-1.5 text-[10px]">?</kbd>
              </button>
            </Popover>
          </div>
        </div>

        <SyncStatusBanner />

        <TrackerBar
          ref={trackerRef}
          projects={projects}
          tags={tags}
          onCreateTag={onCreateTag}
          suggestions={suggestions}
          lastEndedAt={lastEndedAt}
        />

        {loadError && (
          <div role="alert" className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
            <span className="flex-1 text-foreground">{loadError}</span>
            <button type="button" onClick={() => void load()} className="font-semibold text-primary hover:underline">
              Try again
            </button>
          </div>
        )}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-4">
            <WeekStrip
              weekStart={weekStart}
              selected={selectedDay}
              onSelect={setSelectedDay}
              onShiftWeek={(weeks) => {
                const next = addDays(selectedDay, weeks * 7);
                setSelectedDay(next.getTime() > Date.now() ? startOfDay(new Date()) : next);
              }}
              entries={liveEntries}
              goalMinutes={prefs.dailyGoal}
              now={now}
            />
            <DayTimeline day={selectedDay} entries={dayEntries} now={now} onEdit={onEdit} onFillGap={onFillGap} />
            <EntryList
              key={dayKey(selectedDay)}
              day={selectedDay}
              entries={dayEntries}
              projects={projects}
              tags={tags}
              now={now}
              loading={loading}
              onAdd={openAdd}
              onEdit={onEdit}
              onContinue={onContinue}
              onDelete={(entry) => void onDelete(entry)}
              onRename={onRename}
              onProject={onProject}
              onFillGap={onFillGap}
            />
          </div>

          <aside className="grid min-w-0 content-start gap-4 md:grid-cols-2 xl:grid-cols-1">
            <DaySummary
              day={selectedDay}
              entries={dayEntries}
              now={now}
              goalMinutes={prefs.dailyGoal}
              onGoalChange={(minutes) => setPrefs({ dailyGoal: minutes })}
            />
            <PickUpAgain suggestions={suggestions} projects={projects} onStart={(item) => void startFrom(item)} />
            <ProjectSplit entries={dayEntries} now={now} />
            {isToday && <DayMarkers todayEntries={todayEntries} busy={markerBusy} onRecord={(kind) => void recordMarker(kind)} />}
          </aside>
        </div>
      </main>

      <EntryDialog
        state={editor}
        projects={projects}
        tags={tags}
        goals={goals}
        history={recent}
        lastEnd={lastEndedAt}
        onCreateTag={onCreateTag}
        onCreateProject={onCreateProject}
        onClose={() => setEditor(null)}
        onSave={onSaveDialog}
        onDelete={() => {
          const entry = editor?.mode === 'edit' ? entries.find((item) => item.id === editor.id) : null;
          if (entry) void onDelete(entry);
        }}
        onContinue={() => {
          const entry = editor?.mode === 'edit' ? entries.find((item) => item.id === editor.id) : null;
          if (entry) {
            setEditor(null);
            onContinue(entry);
          }
        }}
      />
    </div>
  );
}
