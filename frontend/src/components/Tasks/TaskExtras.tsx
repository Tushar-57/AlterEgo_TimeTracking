import { useEffect, useRef, useState } from 'react';
import { Check, ListPlus, Loader2, Play, Plus, Sparkles, Square, X } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { useNow } from '../../hooks/useNow';
import { celebrate } from '../../lib/celebrate';
import { formatElapsed, projectIdForTimer, stopTimer, switchTimer, useActiveTimer } from '../../store/activeTimer';
import { addTaskStep, removeTaskStep, toggleTaskStep, useTaskStore, type Task } from '../../store/taskStore';
import { openFocus } from '../Focus/focusStore';

const iconButton =
  'inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

/** Track time on a task, or see that you already are. Time lands on the task when the timer stops. */
export const TaskTimerButtons = ({ task }: { task: Task }) => {
  const timer = useActiveTimer((state) => state.timer);
  const busy = useActiveTimer((state) => state.busy);
  const tracking = timer?.taskId === task.id;
  const now = useNow(tracking);
  const { toast } = useToast();

  if (tracking && timer) {
    return (
      <button
        type="button"
        onClick={async () => {
          const result = await stopTimer();
          if (!result.ok) toast({ title: 'Couldn’t stop the timer', description: result.message, variant: 'destructive' });
        }}
        disabled={busy}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-3 text-sm font-medium text-success transition hover:bg-success/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Stop tracking ${task.title}`}
      >
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
        </span>
        <span className="font-mono tabular-nums">{formatElapsed((now - timer.start.getTime()) / 1000)}</span>
        <Square className="h-3 w-3 fill-current" />
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={async () => {
          const result = await switchTimer(task.title, { taskId: task.id, projectId: projectIdForTimer(task.projectId) });
          if (!result.ok) {
            toast({ title: 'Couldn’t start the timer', description: result.message, variant: 'destructive' });
            return;
          }
          if (task.status === 'todo') useTaskStore.getState().updateTaskStatus(task.id, 'in-progress');
          toast({
            title: result.switched ? 'Switched timer' : 'Tracking',
            description: result.switched ? `Saved “${result.switched}”. Now: ${task.title}` : task.title,
          });
        }}
        disabled={busy}
        aria-label={`Track time on ${task.title}`}
        title="Track time on this"
        className={iconButton}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={() => openFocus({ taskId: task.id })}
        aria-label={`Focus on ${task.title}`}
        title="Focus mode"
        className={iconButton}
      >
        <Sparkles className="h-4 w-4" />
      </button>
    </>
  );
};

/**
 * Break a task into steps small enough to start without thinking. Each tick is
 * a visible win; the bar shows how far along it is.
 */
export const TaskSteps = ({
  task,
  startAdding = false,
  onEmpty,
}: {
  task: Task;
  /** Open straight on the add-a-step field. */
  startAdding?: boolean;
  /** Called when the field closes and there are still no steps. */
  onEmpty?: () => void;
}) => {
  const steps = task.steps ?? [];
  const [adding, setAddingState] = useState(startAdding);
  const inputRef = useRef<HTMLInputElement>(null);
  // Deferred: a menu that opened this panel hands focus back as it closes.
  useEffect(() => {
    if (!startAdding) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [startAdding]);
  const setAdding = (next: boolean) => {
    setAddingState(next);
    if (!next && steps.length === 0) onEmpty?.();
  };
  const [value, setValue] = useState('');
  const done = steps.filter((step) => step.done).length;

  if (steps.length === 0 && !adding) {
    if (task.status === 'completed') return null;
    return (
      <button
        type="button"
        onClick={() => setAdding(true)}
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <ListPlus className="h-3.5 w-3.5" />
        Break it into tiny steps
      </button>
    );
  }

  const submit = () => {
    addTaskStep(task.id, value);
    setValue('');
  };

  return (
    <div className="mt-2 rounded-xl border border-border bg-muted/30 p-2.5">
      {steps.length > 0 && (
        <div className="mb-2 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div
              className="h-full rounded-full bg-success transition-[width] duration-500"
              style={{ width: `${(done / steps.length) * 100}%` }}
            />
          </div>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {done} of {steps.length} steps
          </span>
        </div>
      )}

      <ul className="space-y-0.5">
        {steps.map((step) => (
          <li key={step.id} className="group flex items-center gap-2">
            <button
              type="button"
              role="checkbox"
              aria-checked={step.done}
              onClick={(event) => {
                if (!step.done) celebrate(event.currentTarget);
                toggleTaskStep(task.id, step.id);
              }}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-1 py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                  step.done ? 'border-success bg-success text-success-foreground' : 'border-muted-foreground/40 hover:border-primary'
                }`}
              >
                {step.done && <Check className="h-3 w-3" />}
              </span>
              <span className={`min-w-0 break-words ${step.done ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                {step.text}
              </span>
            </button>
            <button
              type="button"
              onClick={() => removeTaskStep(task.id, step.id)}
              aria-label={`Remove step ${step.text}`}
              className="rounded p-1 text-muted-foreground opacity-60 transition hover:bg-accent hover:text-destructive group-hover:opacity-100 sm:opacity-0 sm:focus-visible:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>

      <form
        className="mt-1 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Plus className="ml-1.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          autoFocus={adding && !startAdding}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => steps.length === 0 && !value.trim() && setAdding(false)}
          onKeyDown={(event) => event.key === 'Escape' && (setValue(''), steps.length === 0 && setAdding(false))}
          placeholder={steps.length === 0 ? 'First tiny step, like “open the doc”' : 'Add a step'}
          aria-label={`Add a step to ${task.title}`}
          className="h-8 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </form>
    </div>
  );
};
