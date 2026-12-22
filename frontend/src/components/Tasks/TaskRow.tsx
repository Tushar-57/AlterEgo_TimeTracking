import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  CalendarDays,
  Check,
  CircleDot,
  Clock3,
  FolderOpen,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Repeat,
  RotateCcw,
  Sparkles,
  Sun,
  SunDim,
  Trash2,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { dayKeyFromToday, todayKey, togglePlannedToday, useTaskStore, type Task, type TaskStatus } from '../../store/taskStore';
import { openFocus } from '../Focus/focusStore';
import { useActiveTimer } from '../../store/activeTimer';
import { TaskSteps, TaskTimerButtons } from './TaskExtras';

const RING: Record<Task['priority'], string> = {
  high: 'border-destructive/80 hover:bg-destructive/10',
  medium: 'border-warning/80 hover:bg-warning/10',
  low: 'border-muted-foreground/50 hover:bg-muted',
};

const PRIORITY_TEXT: Record<Task['priority'], string> = {
  high: 'text-destructive',
  medium: 'text-warning',
  low: 'text-muted-foreground',
};

const shortDuration = (minutes: number) => {
  const safe = Math.max(0, Math.round(minutes || 0));
  if (safe < 60) return `${safe}m`;
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};

/** "Today", "Tomorrow", "Fri", or "25 Dec": whatever reads fastest. */
const dueLabel = (key: string) => {
  if (key === todayKey()) return 'Today';
  if (key === dayKeyFromToday(1)) return 'Tomorrow';
  if (key === dayKeyFromToday(-1)) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const [ty, tm, td] = todayKey().split('-').map(Number);
  const days = Math.round((date.getTime() - new Date(ty, tm - 1, td).getTime()) / 86_400_000);
  if (days > 0 && days < 7) return date.toLocaleDateString(undefined, { weekday: 'short' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: y === ty ? undefined : 'numeric' });
};

type Props = {
  task: Task;
  projectName?: string;
  completedToday?: boolean;
  onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
  onStatus: (status: TaskStatus) => void;
  onEdit: () => void;
  onRemove: () => void;
};

/**
 * One task or habit as a single calm line: tick it, read it, act on it. The
 * ring's colour is the priority; everything else waits behind hover or ⋯.
 */
export const TaskRow = ({ task, projectName, completedToday = false, onToggle, onStatus, onEdit, onRemove }: Props) => {
  const isHabit = task.type === 'habit';
  const done = isHabit ? completedToday : task.status === 'completed';
  const steps = task.steps ?? [];
  const stepsDone = steps.filter((step) => step.done).length;
  const [stepsOpen, setStepsOpen] = useState(steps.length > 0 && !done);
  const [addingStep, setAddingStep] = useState(false);
  const [stepsKey, setStepsKey] = useState(0);
  const due = task.deadline ? task.deadline.slice(0, 10) : '';
  const today = todayKey();
  const overdue = !isHabit && !done && Boolean(due) && due < today;
  const dueToday = !isHabit && !done && due === today;
  const isSample = isHabit && task.tags.some((tag) => tag.toLowerCase() === 'sample');
  const tracking = useActiveTimer((state) => state.timer?.taskId === task.id);

  // The menu hands focus back to ⋯ as it closes; skip that when the step field should have it.
  const keepFocus = useRef(false);
  const openSteps = () => {
    keepFocus.current = true;
    setAddingStep(true);
    setStepsKey((key) => key + 1);
    setStepsOpen(true);
  };

  return (
    <li
      className={cn(
        'group relative rounded-xl border border-transparent px-2 py-2 transition-colors hover:border-border hover:bg-card sm:px-3',
        task.status === 'in-progress' && !isHabit && 'border-primary/30 bg-primary/[0.04]'
      )}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={done ? `Mark ${task.title} not done` : `Mark ${task.title} done`}
          onClick={onToggle}
          className={cn(
            'mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            done ? 'border-success bg-success text-success-foreground' : RING[task.priority]
          )}
        >
          <Check className={cn('h-3.5 w-3.5 transition-opacity', done ? 'opacity-100' : 'opacity-0 group-hover:opacity-40')} strokeWidth={3} />
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onEdit}
            className={cn(
              'block max-w-full text-left text-[15px] font-medium leading-snug focus-visible:outline-none focus-visible:underline',
              done ? 'text-muted-foreground line-through decoration-muted-foreground/50' : 'text-foreground'
            )}
          >
            <span className="break-words">{task.title}</span>
          </button>
          {task.description && !done && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{task.description}</p>}

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {isHabit ? (
              <>
                <span className="inline-flex items-center gap-1 font-medium text-primary">
                  <Repeat className="h-3 w-3" />
                  {task.currentStreak > 0 ? `${task.currentStreak}-day streak` : 'No streak yet'}
                  <span className="font-normal text-muted-foreground">· aim {task.streakTarget || 1}</span>
                </span>
                <HabitWeek task={task} />
              </>
            ) : (
              due && (
                <span className={cn('inline-flex items-center gap-1', overdue ? 'font-medium text-destructive' : dueToday ? 'font-medium text-warning' : '')}>
                  <CalendarDays className="h-3 w-3" />
                  {overdue ? `Overdue · ${dueLabel(due)}` : dueLabel(due)}
                </span>
              )
            )}
            {!isHabit && !done && task.plannedFor === todayKey() && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-1.5 py-px font-medium text-warning" title="On today's plan">
                <Sun className="h-3 w-3" />
                Today’s plan
              </span>
            )}
            {task.status === 'in-progress' && !isHabit && (
              <button
                type="button"
                onClick={() => onStatus('todo')}
                title="Mark as not started"
                className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-1.5 py-px font-medium text-primary hover:bg-primary/25"
              >
                <CircleDot className="h-3 w-3" />
                Doing
              </button>
            )}
            <span className={cn('inline-flex items-center gap-1', PRIORITY_TEXT[task.priority])} title={`${task.priority} priority`}>
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              <span className="capitalize">{task.priority}</span>
            </span>
            <span className="inline-flex items-center gap-1" title="Time spent / estimate">
              <Clock3 className="h-3 w-3" />
              {task.timeSpent > 0 ? `${shortDuration(task.timeSpent)} / ${shortDuration(task.estimatedDuration)}` : `~${shortDuration(task.estimatedDuration)}`}
            </span>
            {projectName && (
              <span className="inline-flex items-center gap-1">
                <FolderOpen className="h-3 w-3" />
                {projectName}
              </span>
            )}
            {steps.length > 0 && (
              <button
                type="button"
                onClick={() => setStepsOpen((open) => !open)}
                aria-expanded={stepsOpen}
                className={cn('inline-flex items-center gap-1 rounded hover:text-foreground', stepsDone === steps.length && 'text-success')}
              >
                <ListPlus className="h-3 w-3" />
                {stepsDone}/{steps.length} steps
              </button>
            )}
            {task.tags
              .filter((tag) => tag.toLowerCase() !== 'sample')
              .map((tag) => (
                <span key={tag} className="text-primary/80">
                  #{tag}
                </span>
              ))}
            {isSample && <span className="rounded-full bg-primary/10 px-1.5 py-px font-medium text-primary">Sample</span>}
            {task.noteToAI && (
              <span className="inline-flex items-center gap-1" title={`Note for your alter ego: ${task.noteToAI}`}>
                <Sparkles className="h-3 w-3 text-primary" />
                Note
              </span>
            )}
          </div>

          {stepsOpen && !isHabit && (steps.length > 0 || addingStep) && (
            <TaskSteps
              key={stepsKey}
              task={task}
              startAdding={addingStep}
              onEmpty={() => {
                setAddingStep(false);
                setStepsOpen(false);
              }}
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {tracking ? (
            <TaskTimerButtons task={task} />
          ) : (
            !isHabit &&
            !done && (
              // Track (and, on wider screens, Focus) as quiet icons that show on hover.
              <div className="flex items-center gap-1 [&>button:nth-child(2)]:hidden [&>button]:h-8 [&>button]:w-8 [&>button]:border-transparent [&>button]:bg-transparent sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 sm:[&>button:nth-child(2)]:inline-flex">
                <TaskTimerButtons task={task} />
              </div>
            )
          )}
          <Menu.Root>
            <Menu.Trigger
              aria-label={`More for ${task.title}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 sm:data-[state=open]:opacity-100"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content
                align="end"
                sideOffset={4}
                onCloseAutoFocus={(event) => {
                  if (keepFocus.current) event.preventDefault();
                  keepFocus.current = false;
                }}
                className="z-50 min-w-[11rem] rounded-xl border border-border bg-popover p-1 text-sm text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
              >
                <Item icon={Pencil} onSelect={onEdit}>
                  Edit
                </Item>
                {!isHabit && !done && (
                  <>
                    <Item icon={Sparkles} onSelect={() => openFocus({ taskId: task.id })}>
                      Focus on it
                    </Item>
                    {task.plannedFor === todayKey() ? (
                      <Item icon={SunDim} onSelect={() => togglePlannedToday(task.id)}>
                        Take off today’s plan
                      </Item>
                    ) : (
                      <Item icon={Sun} onSelect={() => togglePlannedToday(task.id)}>
                        Add to today’s plan
                      </Item>
                    )}
                    <Item icon={ListPlus} onSelect={openSteps}>
                      {steps.length > 0 ? 'Add a step' : 'Break into steps'}
                    </Item>
                    {task.status === 'todo' ? (
                      <Item icon={CircleDot} onSelect={() => onStatus('in-progress')}>
                        Mark as doing
                      </Item>
                    ) : (
                      <Item icon={RotateCcw} onSelect={() => onStatus('todo')}>
                        Mark as not started
                      </Item>
                    )}
                  </>
                )}
                <Menu.Separator className="my-1 h-px bg-border" />
                <Item icon={Trash2} onSelect={onRemove} danger>
                  Remove
                </Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </div>
    </li>
  );
};

const Item = ({
  icon: Icon,
  onSelect,
  danger = false,
  children,
}: {
  icon: typeof Pencil;
  onSelect: () => void;
  danger?: boolean;
  children: ReactNode;
}) => (
  <Menu.Item
    onSelect={onSelect}
    className={cn(
      'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-accent',
      danger ? 'text-destructive data-[highlighted]:bg-destructive/10' : 'text-foreground'
    )}
  >
    <Icon className="h-4 w-4 opacity-70" />
    {children}
  </Menu.Item>
);

const dayFromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * The last seven days of a habit as small rings, today on the right. Tapping
 * one ticks or unticks that day, for the evening you forgot or the night that
 * ran past midnight.
 */
const HabitWeek = ({ task }: { task: Task }) => {
  const done = new Set(task.completedDates);
  const days = Array.from({ length: 7 }, (_, index) => dayKeyFromToday(index - 6));
  return (
    <span className="inline-flex items-center gap-0.5" role="group" aria-label={`${task.title}, last 7 days`}>
      {days.map((key, index) => {
        const isToday = index === 6;
        const ticked = done.has(key);
        const date = dayFromKey(key);
        const name = isToday ? 'today' : index === 5 ? 'yesterday' : date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
        return (
          <button
            key={key}
            type="button"
            aria-pressed={ticked}
            aria-label={ticked ? `Done ${name}. Tap to undo.` : `Mark done for ${name}`}
            title={ticked ? `Done ${name}` : `Mark done for ${name}`}
            onClick={() => useTaskStore.getState().toggleTaskCompletion(task.id, key)}
            className={cn(
              'grid h-5 w-5 place-items-center rounded-full text-[9px] font-semibold uppercase leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              ticked ? 'bg-success text-success-foreground' : 'bg-muted text-muted-foreground hover:bg-success/20 hover:text-foreground',
              isToday && !ticked && 'ring-1 ring-inset ring-primary/60',
            )}
          >
            {date.toLocaleDateString(undefined, { weekday: 'narrow' })}
          </button>
        );
      })}
    </span>
  );
};
