import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarClock, Loader2, Plus, Target, Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../ui';
import { PriorityBadge } from '../TimeTracker/Pickers';
import { addDays, entrySeconds, fetchEntries, formatDuration, startOfDay, startOfWeek, toPriority, type Entry } from '../TimeTracker/timerData';

export type ProfileGoal = {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: string;
  milestones: string[];
  endDate: string;
  estimatedEffortHours: number;
  whyItMatters: string;
  /** Kept whole and passed back untouched. */
  smartCriteria?: unknown;
};

const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];

const daysLeft = (endDate: string) => {
  if (!endDate) return null;
  const end = new Date(endDate);
  if (Number.isNaN(end.getTime())) return null;
  return Math.round((startOfDay(end).getTime() - startOfDay(new Date()).getTime()) / 86_400_000);
};

/**
 * The goals from onboarding, editable in place, with how much tracked time
 * each one actually got. Time counts when an entry is linked to the goal
 * (the +goal shortcut or the Goal chip while adding time).
 */
export const ProfileGoals = <G extends ProfileGoal>({
  goals,
  saving,
  onSave,
}: {
  goals: G[];
  saving: boolean;
  onSave: (next: G[]) => Promise<boolean | undefined>;
}) => {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState({ title: '', priority: 'High', category: '' });
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const today = startOfDay(new Date());
    fetchEntries(addDays(today, -29), addDays(today, 1))
      .then(setEntries)
      .catch(() => undefined);
  }, []);

  const time = useMemo(() => {
    const weekStart = startOfWeek(new Date()).getTime();
    const now = Date.now();
    const map = new Map<string, { week: number; month: number }>();
    for (const entry of entries) {
      if (!entry.linkedGoal) continue;
      const key = entry.linkedGoal.toLowerCase();
      const row = map.get(key) ?? { week: 0, month: 0 };
      const seconds = entrySeconds(entry, now);
      row.month += seconds;
      if (entry.start.getTime() >= weekStart) row.week += seconds;
      map.set(key, row);
    }
    return map;
  }, [entries]);

  const max = Math.max(1, ...goals.map((goal) => time.get(goal.title.toLowerCase())?.month ?? 0));
  const categories = [...new Set(goals.map((goal) => goal.category).filter(Boolean))];

  const update = (index: number, patch: Partial<ProfileGoal>) => void onSave(goals.map((goal, i) => (i === index ? { ...goal, ...patch } : goal)));

  const add = async () => {
    const title = draft.title.trim();
    if (!title) return;
    const goal = {
      id: `goal-${Date.now()}`,
      title,
      description: '',
      category: draft.category.trim() || categories[0] || 'General',
      priority: draft.priority,
      milestones: [],
      endDate: '',
      estimatedEffortHours: 0,
      whyItMatters: '',
    } as unknown as G;
    const ok = await onSave([...goals, goal]);
    if (ok) {
      setDraft({ title: '', priority: 'High', category: '' });
      setAdding(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
            <Target className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-foreground">Your goals</h2>
            <p className="text-sm text-muted-foreground">
              Link time to a goal with <kbd className="rounded bg-muted px-1 font-mono text-xs">+goal</kbd> while adding it. The bar shows the last 30 days.
            </p>
          </div>
        </div>
        {!adding && (
          <Button size="sm" className="gap-1.5" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" />
            Add goal
          </Button>
        )}
      </div>

      {adding && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
          className="mb-4 grid gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3 sm:grid-cols-[minmax(0,1fr)_9rem_10rem_auto]"
        >
          <input
            autoFocus
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            placeholder="What do you want to get done?"
            aria-label="Goal"
            maxLength={120}
            className="h-9 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <select
            value={draft.priority}
            onChange={(event) => setDraft({ ...draft, priority: event.target.value })}
            aria-label="Priority"
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
          >
            {PRIORITIES.map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>
          <input
            value={draft.category}
            onChange={(event) => setDraft({ ...draft, category: event.target.value })}
            placeholder={categories[0] || 'Category'}
            list="goal-categories"
            aria-label="Category"
            className="h-9 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <datalist id="goal-categories">
            {categories.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!draft.title.trim() || saving} className="h-9 gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Add
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {goals.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
          No goals yet. Add one, then link time to it as you work.
        </p>
      ) : (
        <ul className="space-y-2">
          {goals.map((goal, index) => {
            const spent = time.get(goal.title.toLowerCase()) ?? { week: 0, month: 0 };
            const left = daysLeft(goal.endDate);
            const priority = toPriority(goal.priority);
            const neglected = (priority === 'urgent' || priority === 'high') && spent.week === 0;
            return (
              <li key={goal.id || index} className="group rounded-xl border border-border p-3 transition-colors hover:bg-accent/30">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-foreground">{goal.title}</p>
                      <PriorityBadge value={priority} />
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{goal.category}</span>
                    </div>
                    {goal.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{goal.description}</p>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={PRIORITIES.find((level) => level.toLowerCase() === goal.priority.toLowerCase()) ?? 'Medium'}
                      onChange={(event) => update(index, { priority: event.target.value })}
                      disabled={saving}
                      aria-label={`Priority of ${goal.title}`}
                      className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                    >
                      {PRIORITIES.map((level) => (
                        <option key={level}>{level}</option>
                      ))}
                    </select>
                    <label
                      className="flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs text-muted-foreground focus-within:ring-2 focus-within:ring-ring"
                      title="Due date"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      <input
                        type="date"
                        value={goal.endDate ? goal.endDate.slice(0, 10) : ''}
                        onChange={(event) => update(index, { endDate: event.target.value })}
                        disabled={saving}
                        aria-label={`Due date of ${goal.title}`}
                        className="bg-transparent text-foreground outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        if (window.confirm(`Remove “${goal.title}” from your goals? Time already linked to it stays.`)) {
                          void onSave(goals.filter((_, i) => i !== index));
                        }
                      }}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                      aria-label={`Remove ${goal.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <div className="h-1.5 min-w-[8rem] flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(spent.month / max) * 100}%` }} />
                  </div>
                  <span className="tabular-nums text-muted-foreground">
                    <span className="font-medium text-foreground">{formatDuration(spent.week)}</span> this week ·{' '}
                    {formatDuration(spent.month)} in 30 days
                  </span>
                  {left != null && (
                    <span className={cn('font-medium', left < 0 ? 'text-destructive' : left <= 7 ? 'text-warning' : 'text-muted-foreground')}>
                      {left < 0 ? `${-left} days overdue` : left === 0 ? 'Due today' : `${left} days left`}
                    </span>
                  )}
                  {neglected && (
                    <span className="inline-flex items-center gap-1 font-medium text-warning">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Nothing this week
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        See how goals compare with everything else on{' '}
        <Link to="/reports" className="font-medium text-primary hover:underline">
          Reports
        </Link>{' '}
        (group by Goal).
      </p>
    </section>
  );
};
