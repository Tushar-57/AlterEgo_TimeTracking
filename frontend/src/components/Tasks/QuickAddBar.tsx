import { useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Plus } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { describeDue, parseQuickTask } from '../../lib/quickAdd';
import { buildTask, useTaskStore, type TaskType } from '../../store/taskStore';
import { QuickTaskChips } from '../QuickTaskChips';

const addFromText = (type: TaskType, text: string) => {
  if (type === 'habit') {
    useTaskStore.getState().addTask(buildTask('habit', text));
    return { title: text, deadline: undefined };
  }
  const parsed = parseQuickTask(text);
  const title = parsed.title || text;
  useTaskStore
    .getState()
    .addTask(buildTask('todo', title, { deadline: parsed.deadline, priority: parsed.priority ?? 'medium', tags: parsed.tags }));
  return { title, deadline: parsed.deadline };
};

/**
 * Get it out of your head first, sort it later. One line is one task, with
 * "fri", "!high" and "#tag" understood. Pasting several lines adds them all.
 */
export const QuickAddBar = ({ type }: { type: TaskType }) => {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const text = value.trim();
  const parsed = useMemo(() => parseQuickTask(text), [text]);
  const hasMeta = type === 'todo' && Boolean(parsed.deadline || (parsed.priority && parsed.priority !== 'medium') || parsed.tags.length);

  const submit = () => {
    if (!text) return;
    const added = addFromText(type, text);
    setValue('');
    toast({
      title: type === 'todo' ? 'Added' : 'Habit added',
      description: added.deadline ? `${added.title} · due ${describeDue(added.deadline).toLowerCase()}` : added.title,
    });
  };

  return (
    <form
      data-tour="tasks"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="mb-4 rounded-2xl border border-dashed border-border bg-card/60 p-1.5 shadow-sm transition-colors focus-within:border-primary/50 focus-within:bg-card"
    >
      <div className="flex items-center gap-2">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Plus className="h-4 w-4" />
        </span>
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onPaste={(event) => {
            const lines = event.clipboardData
              .getData('text')
              .split(/\r?\n/)
              .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ x]\])\s*/i, '').trim())
              .filter(Boolean);
            if (lines.length < 2) return;
            event.preventDefault();
            lines.forEach((line) => addFromText(type, line));
            toast({ title: `Added ${lines.length} ${type === 'todo' ? 'tasks' : 'habits'}`, description: 'One per line.' });
          }}
          placeholder={
            type === 'todo'
              ? 'Brain dump: “call dentist tomorrow”, “pay rent fri !high”…'
              : 'A small daily habit, like “10 minute walk”'
          }
          aria-label={type === 'todo' ? 'Add a task' : 'Add a habit'}
          className="h-9 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        {text && (
          <button
            type="submit"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Add
            <CornerDownLeft className="hidden h-3.5 w-3.5 sm:block" />
          </button>
        )}
      </div>
      {hasMeta && (
        <div className="flex flex-wrap items-center gap-1.5 px-2 pb-1 pt-2 text-xs text-muted-foreground">
          <span className="mr-1">Adds “{parsed.title}”</span>
          <QuickTaskChips parsed={parsed} />
        </div>
      )}
    </form>
  );
};

export default QuickAddBar;
