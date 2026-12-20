import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Check, DollarSign, Flag, Folder, Plus, Search, Tag as TagIcon, Target, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { NO_PROJECT_COLOR, PRIORITY_LEVELS, PRIORITY_STYLE, type Goal, type Priority, type Project, type Tag } from './timerData';

/** The entry dialog asks open pickers to close on Escape, since it has to swallow the key itself. */
export const CLOSE_PICKERS_EVENT = 'alterego:close-pickers';
const useCloseSignal = (open: boolean, close: () => void) => {
  useEffect(() => {
    if (!open) return;
    window.addEventListener(CLOSE_PICKERS_EVENT, close);
    return () => window.removeEventListener(CLOSE_PICKERS_EVENT, close);
  }, [open, close]);
};

/** A popover that sits above dialogs, so pickers also work inside the entry editor. */
export const Popover = ({
  trigger,
  children,
  open,
  onOpenChange,
  align = 'start',
  className,
  container,
}: {
  trigger: ReactNode;
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align?: 'start' | 'center' | 'end';
  className?: string;
  /** Inside a dialog, portal into it, or the dialog's focus trap takes focus back. */
  container?: HTMLElement | null;
}) => (
  <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
    <PopoverPrimitive.Portal container={container ?? undefined}>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={6}
        collisionPadding={12}
        className={cn(
          'z-[80] w-72 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-xl outline-none',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  </PopoverPrimitive.Root>
);

const SearchField = ({
  value,
  onChange,
  placeholder,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  onEnter?: () => void;
}) => (
  <div className="relative mb-1.5">
    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
    <input
      autoFocus
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && onEnter) {
          event.preventDefault();
          onEnter();
        }
      }}
      placeholder={placeholder}
      className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
    />
  </div>
);

export const ProjectDot = ({ color, className }: { color?: string | null; className?: string }) => (
  <span
    aria-hidden="true"
    className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full', className)}
    style={{ backgroundColor: color || NO_PROJECT_COLOR }}
  />
);

const chipBase =
  'inline-flex h-9 max-w-full items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export const ProjectPicker = ({
  projects,
  value,
  onChange,
  compact = false,
  disabled,
  className,
  container,
  onCreate,
}: {
  container?: HTMLElement | null;
  projects: Project[];
  value: number | null;
  onChange: (projectId: number | null) => void;
  /** When given, a name that matches nothing can be made into a project on the spot. */
  onCreate?: (name: string) => Promise<Project | null>;
  /** Icon only until a project is chosen. */
  compact?: boolean;
  disabled?: boolean;
  className?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  useCloseSignal(open, () => setOpen(false));
  const selected = projects.find((project) => project.id === value) ?? null;
  const typed = query.trim();
  const exact = projects.some((project) => project.name.toLowerCase() === typed.toLowerCase());
  const create = async () => {
    if (!onCreate || !typed || exact || creating) return;
    setCreating(true);
    const project = await onCreate(typed);
    setCreating(false);
    if (project) pick(project.id);
  };
  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    return text
      ? projects.filter((project) => `${project.name} ${project.client ?? ''}`.toLowerCase().includes(text))
      : projects;
  }, [projects, query]);

  const pick = (id: number | null) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <Popover
      container={container}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={selected ? `Project: ${selected.name}. Change project` : 'Choose a project'}
          className={cn(
            chipBase,
            selected
              ? 'border-border bg-background text-foreground hover:bg-accent'
              : 'border-dashed border-border text-muted-foreground hover:border-solid hover:bg-accent hover:text-foreground',
            className,
          )}
        >
          {selected ? <ProjectDot color={selected.color} /> : <Folder className="h-4 w-4 shrink-0" />}
          {(selected || !compact) && <span className="truncate">{selected ? selected.name : 'Project'}</span>}
        </button>
      }
    >
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder={onCreate ? 'Find or create a project' : 'Find a project'}
        onEnter={() => (matches[0] ? pick(matches[0].id) : void create())}
      />
      <div className="max-h-64 overflow-y-auto" role="listbox" aria-label="Projects">
        <button
          type="button"
          role="option"
          aria-selected={value === null}
          onClick={() => pick(null)}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
          No project
          {value === null && <Check className="ml-auto h-4 w-4 text-primary" />}
        </button>
        {matches.map((project) => (
          <button
            key={project.id}
            type="button"
            role="option"
            aria-selected={value === project.id}
            onClick={() => pick(project.id)}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent"
          >
            <ProjectDot color={project.color} />
            <span className="min-w-0 flex-1 truncate">{project.name}</span>
            {project.client && <span className="truncate text-xs text-muted-foreground">{project.client}</span>}
            {value === project.id && <Check className="h-4 w-4 shrink-0 text-primary" />}
          </button>
        ))}
        {onCreate && typed && !exact && (
          <button
            type="button"
            onClick={() => void create()}
            disabled={creating}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-primary hover:bg-accent disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Creating…' : `Create project “${typed}”`}
          </button>
        )}
        {!typed && projects.length === 0 && (
          <p className="px-2 py-3 text-center text-xs text-muted-foreground">
            {onCreate ? 'Type a name to make your first project.' : 'No projects yet. Create one on the Projects page.'}
          </p>
        )}
        {!onCreate && projects.length > 0 && matches.length === 0 && (
          <p className="px-2 py-3 text-center text-xs text-muted-foreground">Nothing called “{query}”.</p>
        )}
      </div>
    </Popover>
  );
};

export const TagPicker = ({
  tags,
  value,
  onChange,
  onCreate,
  compact = false,
  disabled,
  className,
  container,
}: {
  container?: HTMLElement | null;
  tags: Tag[];
  value: number[];
  onChange: (tagIds: number[]) => void;
  onCreate: (name: string) => Promise<Tag | null>;
  compact?: boolean;
  disabled?: boolean;
  className?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  useCloseSignal(open, () => setOpen(false));
  const chosen = tags.filter((tag) => value.includes(tag.id));
  const text = query.trim();
  const matches = useMemo(
    () => (text ? tags.filter((tag) => tag.name.toLowerCase().includes(text.toLowerCase())) : tags),
    [tags, text],
  );
  const exact = tags.some((tag) => tag.name.toLowerCase() === text.toLowerCase());

  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((tagId) => tagId !== id) : [...value, id]);

  const create = async () => {
    if (!text || exact || creating) return;
    setCreating(true);
    const tag = await onCreate(text);
    setCreating(false);
    if (tag) {
      onChange([...value, tag.id]);
      setQuery('');
    }
  };

  const label =
    chosen.length === 0 ? 'Tags' : chosen.length === 1 ? chosen[0].name : `${chosen[0].name} +${chosen.length - 1}`;

  return (
    <Popover
      container={container}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={chosen.length ? `Tags: ${chosen.map((tag) => tag.name).join(', ')}. Change tags` : 'Add tags'}
          className={cn(
            chipBase,
            chosen.length
              ? 'border-border bg-background text-foreground hover:bg-accent'
              : 'border-dashed border-border text-muted-foreground hover:border-solid hover:bg-accent hover:text-foreground',
            className,
          )}
        >
          <TagIcon className="h-4 w-4 shrink-0" />
          {(chosen.length > 0 || !compact) && <span className="truncate">{label}</span>}
        </button>
      }
    >
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Find or create a tag"
        onEnter={() => {
          if (matches.length === 1) toggle(matches[0].id);
          else if (!exact) void create();
        }}
      />
      <div className="max-h-64 overflow-y-auto">
        {matches.map((tag) => {
          const on = value.includes(tag.id);
          return (
            <button
              key={tag.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(tag.id)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent"
            >
              <span
                className={cn(
                  'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                  on ? 'border-primary bg-primary text-primary-foreground' : 'border-border',
                )}
              >
                {on && <Check className="h-3 w-3" />}
              </span>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color || NO_PROJECT_COLOR }} />
              <span className="truncate">{tag.name}</span>
            </button>
          );
        })}
        {text && !exact && (
          <button
            type="button"
            onClick={() => void create()}
            disabled={creating}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-primary hover:bg-accent disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Creating…' : `Create “${text}”`}
          </button>
        )}
        {!text && tags.length === 0 && (
          <p className="px-2 py-3 text-center text-xs text-muted-foreground">Type a name to make your first tag.</p>
        )}
      </div>
    </Popover>
  );
};

export const BillableToggle = ({
  value,
  onChange,
  disabled,
  className,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  className?: string;
}) => (
  <button
    type="button"
    disabled={disabled}
    aria-pressed={value}
    aria-label={value ? 'Billable. Mark as not billable' : 'Not billable. Mark as billable'}
    title={value ? 'Billable' : 'Not billable'}
    onClick={() => onChange(!value)}
    className={cn(
      chipBase,
      'w-9 justify-center px-0',
      value
        ? 'border-success/40 bg-success/15 text-success hover:bg-success/25'
        : 'border-dashed border-border text-muted-foreground hover:border-solid hover:bg-accent hover:text-foreground',
      className,
    )}
  >
    <DollarSign className="h-4 w-4" />
  </button>
);

// ---------- priority ----------


export const PriorityBadge = ({ value, className }: { value: Priority | null | undefined; className?: string }) =>
  value ? (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide',
        PRIORITY_STYLE[value].bg,
        PRIORITY_STYLE[value].text,
        className,
      )}
    >
      <Flag className="h-2.5 w-2.5" />
      {PRIORITY_STYLE[value].label}
    </span>
  ) : null;

export const PriorityPicker = ({
  value,
  onChange,
  container,
  compact = false,
  className,
}: {
  value: Priority | null;
  onChange: (value: Priority | null) => void;
  container?: HTMLElement | null;
  compact?: boolean;
  className?: string;
}) => {
  const [open, setOpen] = useState(false);
  useCloseSignal(open, () => setOpen(false));
  const style = value ? PRIORITY_STYLE[value] : null;
  return (
    <Popover
      container={container}
      open={open}
      onOpenChange={setOpen}
      className="w-48 p-1"
      trigger={
        <button
          type="button"
          aria-label={value ? `Priority: ${style!.label}. Change priority` : 'Set a priority'}
          className={cn(
            chipBase,
            style
              ? cn(style.bg, style.text, 'hover:brightness-110')
              : 'border-dashed border-border text-muted-foreground hover:border-solid hover:bg-accent hover:text-foreground',
            className,
          )}
        >
          <Flag className="h-4 w-4 shrink-0" />
          {(value || !compact) && <span className="truncate">{style ? style.label : 'Priority'}</span>}
        </button>
      }
    >
      <div role="listbox" aria-label="Priority">
        {PRIORITY_LEVELS.map((level, index) => (
          <button
            key={level}
            type="button"
            role="option"
            aria-selected={value === level}
            onClick={() => {
              onChange(level);
              setOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent"
          >
            <span className={cn('h-2 w-2 rounded-full', PRIORITY_STYLE[level].dot)} />
            <span className={cn('flex-1', PRIORITY_STYLE[level].text)}>{PRIORITY_STYLE[level].label}</span>
            <kbd className="text-[10px] text-muted-foreground">!{index + 1}</kbd>
            {value === level && <Check className="h-4 w-4 text-primary" />}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setOpen(false);
          }}
          className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
          No priority
        </button>
      </div>
    </Popover>
  );
};

// ---------- goals ----------

export const GoalPicker = ({
  goals,
  value,
  onChange,
  container,
  compact = false,
  className,
  minutesByGoal,
}: {
  goals: Goal[];
  value: string | null;
  onChange: (goal: string | null, priority?: Priority | null) => void;
  container?: HTMLElement | null;
  compact?: boolean;
  className?: string;
  /** Time already given to each goal this week, shown beside it. */
  minutesByGoal?: Map<string, number>;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  useCloseSignal(open, () => setOpen(false));
  const typed = query.trim();
  const matches = useMemo(
    () => (typed ? goals.filter((goal) => `${goal.title} ${goal.category}`.toLowerCase().includes(typed.toLowerCase())) : goals),
    [goals, typed],
  );
  const exact = goals.some((goal) => goal.title.toLowerCase() === typed.toLowerCase());
  const pickGoal = (goal: string | null, priority?: Priority | null) => {
    onChange(goal, priority);
    setOpen(false);
    setQuery('');
  };

  return (
    <Popover
      container={container}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
      className="w-80"
      trigger={
        <button
          type="button"
          aria-label={value ? `Goal: ${value}. Change goal` : 'Link to a goal'}
          className={cn(
            chipBase,
            value
              ? 'border-success/40 bg-success/10 text-foreground hover:bg-success/20'
              : 'border-dashed border-border text-muted-foreground hover:border-solid hover:bg-accent hover:text-foreground',
            className,
          )}
        >
          <Target className={cn('h-4 w-4 shrink-0', value && 'text-success')} />
          {(value || !compact) && <span className="max-w-[12rem] truncate">{value ?? 'Goal'}</span>}
        </button>
      }
    >
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Find a goal"
        onEnter={() => (matches[0] ? pickGoal(matches[0].title, matches[0].priority) : typed && pickGoal(typed))}
      />
      <div className="max-h-72 overflow-y-auto" role="listbox" aria-label="Goals">
        {value && (
          <button
            type="button"
            onClick={() => pickGoal(null)}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
            Unlink goal
          </button>
        )}
        {matches.map((goal) => {
          const minutes = minutesByGoal?.get(goal.title) ?? 0;
          return (
            <button
              key={goal.title}
              type="button"
              role="option"
              aria-selected={value === goal.title}
              onClick={() => pickGoal(goal.title, goal.priority)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent"
            >
              <Target className={cn('h-3.5 w-3.5 shrink-0', minutes > 0 ? 'text-success' : 'text-muted-foreground')} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{goal.title}</span>
                {(goal.category || minutesByGoal) && (
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {[goal.category, minutesByGoal ? (minutes ? `${Math.round(minutes / 6) / 10}h this week` : 'no time this week') : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </span>
              <PriorityBadge value={goal.priority} />
              {value === goal.title && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </button>
          );
        })}
        {typed && !exact && (
          <button
            type="button"
            onClick={() => pickGoal(typed)}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-primary hover:bg-accent"
          >
            <Plus className="h-4 w-4" />
            Link to “{typed}”
          </button>
        )}
        {!typed && goals.length === 0 && (
          <p className="px-2 py-3 text-center text-xs text-muted-foreground">
            No goals yet. Add them in your profile, or type one here.
          </p>
        )}
      </div>
    </Popover>
  );
};
