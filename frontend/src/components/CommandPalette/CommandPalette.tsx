import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Command } from 'cmdk';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRightLeft,
  Check,
  CircleCheck,
  Compass,
  CornerDownLeft,
  History,
  Keyboard,
  ListPlus,
  Moon,
  Play,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Square,
  Sun,
  Sunrise,
  Sunset,
  Timer,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../hooks/use-toast';
import { useNow } from '../../hooks/useNow';
import { describeDue, parseQuickTask } from '../../lib/quickAdd';
import {
  fetchRecentTimers,
  formatElapsed,
  projectIdForTimer,
  stopTimer,
  switchTimer,
  useActiveTimer,
  type RecentTimer,
} from '../../store/activeTimer';
import { QuickTaskChips } from '../QuickTaskChips';
import { startTour } from '../Tour/tourStore';
import { openFocus } from '../Focus/focusStore';
import { at as clockTime, logMarkerNow, saveSnooze, snoozeFor } from '../Sleep/sleepModel';
import { celebrate } from '../../lib/celebrate';
import { loadTaskBoard } from '../../store/taskBoardSync';
import { buildTask, todayKey, useTaskStore, type TaskType } from '../../store/taskStore';
import { DESTINATIONS } from './navigation';
import { closePalette, openShortcuts, usePalette } from './paletteStore';

const PLACEHOLDERS = {
  all: 'Type a command, search, or add something…',
  task: 'Add a task, like “Send invoice fri !high #acme”',
  timer: 'What are you working on?',
};

export const Shortcut = ({ keys, className = 'ml-auto hidden sm:flex' }: { keys: string[]; className?: string }) => (
  <span className={`items-center gap-1 ${className}`}>
    {keys.map((key) => (
      <kbd
        key={key}
        className="min-w-[1.25rem] rounded border border-border bg-muted px-1 py-0.5 text-center font-sans text-[10px] font-medium text-muted-foreground"
      >
        {key}
      </kbd>
    ))}
  </span>
);

type ItemProps = {
  value: string;
  icon: LucideIcon;
  children: ReactNode;
  hint?: ReactNode;
  onSelect: () => void;
  forceMount?: boolean;
  keywords?: string[];
  iconClassName?: string;
};

const Item = ({ value, icon: Icon, children, hint, onSelect, forceMount, keywords, iconClassName }: ItemProps) => (
  <Command.Item
    value={value}
    keywords={keywords}
    forceMount={forceMount}
    onSelect={onSelect}
    className="group flex cursor-pointer select-none items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-foreground outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
  >
    <Icon
      className={`h-4 w-4 shrink-0 ${iconClassName || 'text-muted-foreground group-data-[selected=true]:text-primary'}`}
    />
    <span className="min-w-0 flex-1 truncate">{children}</span>
    {hint}
  </Command.Item>
);

/** Command names that win over "Add task" when what you typed is the start of one. */
const COMMAND_NAMES = ['plan today', 'wrap up the day', 'focus on one thing', 'new task', 'sign off for the night', 'shortcuts'];

const groupClass =
  'px-2 pb-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.12em] [&_[cmdk-group-heading]]:text-muted-foreground/70';

const enterHint = <CornerDownLeft className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" />;

/**
 * One box for everything you do often: jump anywhere, start or stop the timer,
 * add a task in plain words, tick off today's habits. Opened with ⌘K / Ctrl+K,
 * "/", or "N" for a new task.
 */
export const CommandPalette = () => {
  const { open, mode } = usePalette();
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { toast } = useToast();
  const timer = useActiveTimer((state) => state.timer);
  const tasks = useTaskStore((state) => state.tasks);
  const now = useNow(open && Boolean(timer));
  const [recent, setRecent] = useState<RecentTimer[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    // So "tick off" lists today's habits even if Tasks was never opened.
    void loadTaskBoard(user?.email);
    let current = true;
    void fetchRecentTimers().then((rows) => current && setRecent(rows));
    return () => {
      current = false;
    };
  }, [open, user?.email]);

  // Switching mode from inside the menu keeps what was typed.
  const text = query.trim();
  // Sleep commands crowd the list by day: show them at night, in the morning, or when searched.
  const hour = new Date().getHours();
  const showSignOff = Boolean(text) || hour >= 19 || hour < 5;
  const showWake = Boolean(text) || (hour >= 5 && hour < 12);
  const parsed = useMemo(() => parseQuickTask(text), [text]);
  const today = todayKey();

  const habitsLeft = tasks.filter((task) => task.type === 'habit' && !task.completedDates.includes(today));
  const dueTasks = tasks
    .filter((task) => task.type === 'todo' && task.status !== 'completed' && task.deadline && task.deadline <= today)
    .sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''))
    .slice(0, 5);
  const openTasks = tasks.filter((task) => task.type === 'todo' && task.status !== 'completed');
  const recentToShow = recent.filter(
    (row) => !timer || row.description !== timer.description || row.projectId !== timer.projectId,
  );

  const run = (action: () => void | Promise<void>) => {
    closePalette();
    void action();
  };

  const go = (to: string) => run(() => navigate(to));

  const signOff = (minutes: number) =>
    run(async () => {
      if (minutes > 0) {
        snoozeFor(minutes);
        toast({
          title: `Signing off at ${clockTime(new Date(Date.now() + minutes * 60_000))}`,
          description: 'Logged for you when the time comes.',
        });
        return;
      }
      try {
        saveSnooze(null);
        await logMarkerNow('Sign-off');
        toast({ title: `Signed off at ${clockTime(new Date())}`, description: 'Sleep well.' });
      } catch {
        toast({ title: 'Couldn’t log the sign-off', variant: 'destructive' });
      }
    });

  const wokeUp = () =>
    run(async () => {
      try {
        await logMarkerNow('Wake-up');
        toast({ title: `Up at ${clockTime(new Date())}`, description: 'Good morning.' });
      } catch {
        toast({ title: 'Couldn’t log the wake-up', variant: 'destructive' });
      }
    });

  const addTask = (type: TaskType) =>
    run(() => {
      const title = type === 'todo' ? parsed.title || text : text;
      if (!title) return;
      useTaskStore
        .getState()
        .addTask(
          buildTask(
            type,
            title,
            type === 'todo' ? { deadline: parsed.deadline, priority: parsed.priority ?? 'medium', tags: parsed.tags } : {},
          ),
        );
      toast({
        title: type === 'todo' ? 'Task added' : 'Habit added',
        description:
          type === 'todo' && parsed.deadline ? `${title} · due ${describeDue(parsed.deadline).toLowerCase()}` : title,
      });
    });

  /** Starts a timer, stopping and saving whatever was running first. */
  const start = (description: string, options: { projectId?: number | null; taskId?: string | null } = {}) =>
    run(async () => {
      const result = await switchTimer(description, options);
      if (!result.ok) {
        toast({ title: 'Couldn’t start the timer', description: result.message, variant: 'destructive' });
        return;
      }
      if (options.taskId) {
        const task = useTaskStore.getState().tasks.find((candidate) => candidate.id === options.taskId);
        if (task?.status === 'todo') useTaskStore.getState().updateTaskStatus(task.id, 'in-progress');
      }
      toast({
        title: result.switched ? 'Switched timer' : 'Timer started',
        description: result.switched ? `Saved “${result.switched}”. Now: ${description}` : description,
      });
    });

  const stop = () =>
    run(async () => {
      if (!timer) return;
      const elapsed = formatElapsed((Date.now() - timer.start.getTime()) / 1000);
      const result = await stopTimer();
      if (result.ok) toast({ title: 'Saved', description: `${timer.description} · ${elapsed}` });
      else toast({ title: 'Couldn’t stop the timer', description: result.message, variant: 'destructive' });
    });

  /**
   * Typed text is usually a new task or timer, so Create comes first. But when it is the start of a
   * command's name ("wrap", "plan", "sett"), the command is what was meant: Create moves below it.
   */
  const commandFirst =
    text.length >= 3 &&
    [...COMMAND_NAMES, ...DESTINATIONS.map((destination) => destination.label.toLowerCase())].some((name) =>
      name.startsWith(text.toLowerCase()),
    );
  const quickChips = (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <QuickTaskChips parsed={parsed} showTags={false} />
      {parsed.tags.length > 0 && (
        <span className="hidden rounded-full bg-muted px-2 py-0.5 sm:inline">#{parsed.tags.join(' #')}</span>
      )}
      {!commandFirst && <CornerDownLeft className="ml-1 hidden h-3.5 w-3.5 sm:block" />}
    </span>
  );

  const hasText = text.length > 0;

  const createGroup = (
      <Command.Group heading="Create" forceMount className={groupClass}>
        <Item value={`add task ${text}`} forceMount icon={Plus} onSelect={() => addTask('todo')} hint={quickChips}>
          Add task “{parsed.title || text}”
        </Item>
        <Item
          value={`start timer ${text}`}
          forceMount
          icon={timer ? ArrowRightLeft : Play}
          onSelect={() => start(text)}
        >
          {timer ? 'Switch timer to' : 'Start timer for'} “{text}”
        </Item>
      </Command.Group>
  );
  const switchMode = (next: 'all' | 'task' | 'timer') => usePalette.setState({ mode: next });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !next && closePalette()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[10dvh] z-[60] w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:top-[14dvh]"
        >
          <DialogPrimitive.Title className="sr-only">Command menu</DialogPrimitive.Title>
          <Command
            loop
            label="Command menu"
            shouldFilter={mode === 'all'}
            // Every typed word has to appear somewhere in the item's text.
            filter={(value, search, keywords) => {
              const haystack = `${value} ${(keywords ?? []).join(' ')}`.toLowerCase();
              const words = search.toLowerCase().split(/\s+/).filter(Boolean);
              return words.every((word) => haystack.includes(word)) ? 1 : 0;
            }}
          >
            <div className="flex items-center gap-3 border-b border-border px-4">
              {mode === 'timer' ? (
                <Timer className="h-4 w-4 shrink-0 text-primary" />
              ) : mode === 'task' ? (
                <ListPlus className="h-4 w-4 shrink-0 text-primary" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder={PLACEHOLDERS[mode]}
                className="h-14 w-full min-w-0 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-[15px]"
              />
              <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:block">
                Esc
              </kbd>
            </div>

            <Command.List className="max-h-[min(26rem,60dvh)] overflow-y-auto overscroll-contain py-1">
              {/* With text typed, "all" always offers to create it, so never say nothing matches. */}
              {!(mode === 'all' && hasText) && (
                <Command.Empty className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {mode === 'all'
                    ? 'Nothing matches.'
                    : mode === 'task'
                      ? 'Type the task and press Enter.'
                      : 'Type what you are working on and press Enter.'}
                </Command.Empty>
              )}

              {mode === 'task' && hasText && (
                <Command.Group heading="New task" className={groupClass}>
                  <Item value="create-task" icon={Plus} onSelect={() => addTask('todo')} hint={quickChips}>
                    {parsed.title || text}
                  </Item>
                  <Item value="create-habit" icon={Repeat} onSelect={() => addTask('habit')}>
                    Make “{text}” a daily habit instead
                  </Item>
                </Command.Group>
              )}

              {mode === 'timer' && hasText && (
                <Command.Group heading="Timer" className={groupClass}>
                  {timer ? (
                    <>
                      <Item value="timer-switch" icon={ArrowRightLeft} onSelect={() => start(text)} hint={enterHint}>
                        Switch to “{text}”
                      </Item>
                      <Item value="timer-stop" icon={Square} iconClassName="text-destructive" onSelect={stop}>
                        Just stop “{timer.description}”
                      </Item>
                    </>
                  ) : (
                    <Item value="timer-start" icon={Play} onSelect={() => start(text)} hint={enterHint}>
                      Start tracking “{text}”
                    </Item>
                  )}
                </Command.Group>
              )}

              {mode === 'all' && (
                <>
                  {hasText && !commandFirst && createGroup}

                  {/* Typing a task's name finds it; Enter starts tracking it. */}
                  {hasText && openTasks.length > 0 && (
                    <Command.Group heading="Tasks" className={groupClass}>
                      {openTasks.map((task) => (
                        <Item
                          key={task.id}
                          value={`task ${task.title} ${task.id}`}
                          keywords={task.tags}
                          icon={Play}
                          onSelect={() => start(task.title, { projectId: projectIdForTimer(task.projectId), taskId: task.id })}
                          hint={
                            task.deadline ? (
                              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{describeDue(task.deadline)}</span>
                            ) : undefined
                          }
                        >
                          Work on “{task.title}”
                        </Item>
                      ))}
                    </Command.Group>
                  )}

                  <Command.Group heading="Timer" className={groupClass}>
                    {timer ? (
                      <Item
                        value="stop timer"
                        keywords={[timer.description]}
                        icon={Square}
                        iconClassName="text-destructive"
                        onSelect={stop}
                        hint={
                          <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">
                            {formatElapsed((now - timer.start.getTime()) / 1000)}
                          </span>
                        }
                      >
                        Stop and save “{timer.description}”
                      </Item>
                    ) : (
                      <Item value="start timer" keywords={['track']} icon={Play} onSelect={() => switchMode('timer')}>
                        Start a timer…
                      </Item>
                    )}
                    <Item
                      value="focus mode"
                      keywords={['pomodoro deep work concentrate countdown']}
                      icon={Sparkles}
                      onSelect={() => run(() => openFocus())}
                      hint={<Shortcut keys={['F']} />}
                    >
                      Focus on one thing…
                    </Item>
                    <Item
                      value="show me around"
                      keywords={['tour help guide how it works']}
                      icon={Compass}
                      onSelect={() => run(startTour)}
                    >
                      Show me around
                    </Item>
                    <Item
                      value="new task"
                      keywords={['add todo']}
                      icon={ListPlus}
                      onSelect={() => switchMode('task')}
                      hint={<Shortcut keys={['N']} />}
                    >
                      New task…
                    </Item>
                    <Item value="plan today" keywords={['plan day morning pick three priorities']} icon={Sun} onSelect={() => go('/tasks?plan=1')}>
                      Plan today…
                    </Item>
                    <Item
                      value="wrap up the day"
                      keywords={['shutdown evening review close day carry over tomorrow']}
                      icon={Sunset}
                      onSelect={() => go('/tasks?wrap=1')}
                    >
                      Wrap up the day…
                    </Item>
                  </Command.Group>

                  {(showSignOff || showWake) && (
                    <Command.Group heading="Sleep" className={groupClass}>
                      {showSignOff && (
                        <>
                          <Item value="sign off now" keywords={['bed sleep night done log off']} icon={Moon} onSelect={() => signOff(0)}>
                            Sign off for the night
                          </Item>
                          {[15, 30].map((minutes) => (
                            <Item
                              key={minutes}
                              value={`sign off in ${minutes} minutes`}
                              keywords={['snooze bed sleep later']}
                              icon={Moon}
                              onSelect={() => signOff(minutes)}
                            >
                              Sign off in {minutes} minutes
                            </Item>
                          ))}
                        </>
                      )}
                      {showWake && (
                        <Item value="i'm up wake up" keywords={['morning awake woke']} icon={Sunrise} onSelect={wokeUp}>
                          I’m up
                        </Item>
                      )}
                    </Command.Group>
                  )}

                  {recentToShow.length > 0 && (
                    <Command.Group heading="Pick up again" className={groupClass}>
                      {recentToShow.map((row) => (
                        <Item
                          key={`${row.description}|${row.projectId ?? ''}`}
                          value={`resume ${row.description} ${row.projectId ?? ''}`}
                          keywords={['recent', 'again', ...(row.projectName ? [row.projectName] : [])]}
                          icon={History}
                          onSelect={() => start(row.description, { projectId: row.projectId })}
                          hint={
                            row.projectName ? (
                              <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: row.projectColor || undefined }} />
                                {row.projectName}
                              </span>
                            ) : undefined
                          }
                        >
                          {row.description}
                        </Item>
                      ))}
                    </Command.Group>
                  )}

                  {(habitsLeft.length > 0 || dueTasks.length > 0) && (
                    <Command.Group heading="Today" className={groupClass}>
                      {habitsLeft.map((habit) => (
                        <Item
                          key={habit.id}
                          value={`tick ${habit.title} ${habit.id}`}
                          keywords={['habit', 'done']}
                          icon={Check}
                          onSelect={() =>
                            run(() => {
                              useTaskStore.getState().toggleTaskCompletion(habit.id);
                              celebrate();
                              toast({ title: 'Ticked off', description: habit.title });
                            })
                          }
                        >
                          Tick off “{habit.title}”
                        </Item>
                      ))}
                      {dueTasks.map((task) => {
                        const late = task.deadline! < today;
                        return (
                          <Item
                            key={task.id}
                            value={`complete ${task.title} ${task.id}`}
                            keywords={['done', 'due']}
                            icon={CircleCheck}
                            iconClassName={late ? 'text-destructive' : undefined}
                            onSelect={() =>
                              run(() => {
                                useTaskStore.getState().toggleTaskCompletion(task.id);
                                celebrate();
                                toast({ title: 'Done', description: task.title });
                              })
                            }
                            hint={
                              <span className={`ml-auto shrink-0 text-xs ${late ? 'text-destructive' : 'text-muted-foreground'}`}>
                                {late ? 'Overdue' : 'Due today'}
                              </span>
                            }
                          >
                            Complete “{task.title}”
                          </Item>
                        );
                      })}
                    </Command.Group>
                  )}

                  <Command.Group heading="Go to" className={groupClass}>
                    {DESTINATIONS.map((destination) => (
                      <Item
                        key={destination.to}
                        value={`go ${destination.label}`}
                        keywords={destination.keywords ? [destination.keywords] : undefined}
                        icon={destination.icon}
                        onSelect={() => go(destination.to)}
                        hint={destination.key ? <Shortcut keys={['G', destination.key.toUpperCase()]} /> : undefined}
                      >
                        {destination.label}
                      </Item>
                    ))}
                  </Command.Group>

                  <Command.Group heading="General" className={groupClass}>
                    <Item
                      value="theme"
                      keywords={['dark light night day mode']}
                      icon={isDark ? Sun : Moon}
                      onSelect={() => run(toggleTheme)}
                    >
                      Switch to {isDark ? 'day' : 'night'} mode
                    </Item>
                    <Item
                      value="keyboard shortcuts"
                      keywords={['help keys']}
                      icon={Keyboard}
                      onSelect={openShortcuts}
                      hint={<Shortcut keys={['?']} />}
                    >
                      Keyboard shortcuts
                    </Item>
                  </Command.Group>

                  {hasText && commandFirst && createGroup}
                </>
              )}
            </Command.List>

            <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground">
              <span className="min-w-0 truncate">
                {mode === 'task'
                  ? 'Add “today”, “fri” or “next week” for a due date, !high for priority, #tag for a tag'
                  : '↑↓ to move · Enter to run · Esc to close'}
              </span>
              {mode !== 'all' && (
                <button
                  type="button"
                  onClick={() => switchMode('all')}
                  className="shrink-0 rounded px-1.5 py-0.5 font-medium text-foreground hover:bg-accent"
                >
                  All commands
                </button>
              )}
            </div>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default CommandPalette;
