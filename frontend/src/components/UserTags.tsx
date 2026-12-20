import { useMemo, useRef, useState } from 'react';
import { Clock3, Hash, Loader2, Play, Plus, Search, Tag as TagIcon, Tags, Trash2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button, EmptyState } from './ui';
import { toast } from '../hooks/use-toast';
import { switchTimer } from '../store/activeTimer';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './Calendar_updated/components/ui/dialog';
import { addDays, formatDuration, startOfDay, type Tag } from './TimeTracker/timerData';
import { solid } from './Dashboard/calendarModel';
import { LoadError, LoadingBody, PageShell, PageTitle, Segmented, Spark, StatCard } from './Workspace/kit';
import {
  dailySeries,
  daysOf,
  lastTracked,
  randomSwatch,
  relativeDay,
  removeTag,
  saveTag,
  secondsOf,
  SWATCHES,
  useWorkspaceData,
} from './Workspace/workspaceData';

type Sort = 'time' | 'name';

const ColorDot = ({ color, onChange, label }: { color: string; onChange: (color: string) => void; label: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent"
        aria-label={`Change colour of ${label}`}
        aria-expanded={open}
      >
        <span className="h-3.5 w-3.5 rounded-full ring-2 ring-card" style={{ backgroundColor: color }} />
      </button>
      {open && (
        <>
          <button type="button" className="fixed inset-0 z-10 cursor-default" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-9 z-20 grid w-44 grid-cols-6 gap-1.5 rounded-xl border border-border bg-popover p-2 shadow-lg">
            {SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => {
                  onChange(swatch);
                  setOpen(false);
                }}
                className={cn('h-5 w-5 rounded-full transition-transform hover:scale-110', swatch === color.toLowerCase() && 'ring-2 ring-foreground ring-offset-1 ring-offset-popover')}
                style={{ backgroundColor: swatch }}
                aria-label={swatch}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

/**
 * Tags you can rename, recolour and start a timer with, right in the list.
 * Each one shows how much it has been used in the last 30 days.
 */
export const UserTagPage = () => {
  const range = useMemo(() => {
    const today = startOfDay(new Date());
    return { start: addDays(today, -29), end: addDays(today, 1) };
  }, []);
  const { entries, tags, setTags, state, reload } = useWorkspaceData(range);
  const [name, setName] = useState('');
  const [newColor, setNewColor] = useState(randomSwatch);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('time');
  const [renaming, setRenaming] = useState<{ id: number; value: string } | null>(null);
  const [confirm, setConfirm] = useState<Tag | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const now = Date.now();
  const days = useMemo(() => daysOf(range), [range]);

  const rows = useMemo(
    () =>
      tags.map((tag) => {
        const own = entries.filter((entry) => entry.tagIds.includes(tag.id));
        return { tag, seconds: secondsOf(own, now), count: own.length, last: lastTracked(own), series: dailySeries(own, days, now) };
      }),
    [tags, entries, days, now],
  );

  const total = secondsOf(entries, now);
  const untagged = secondsOf(entries.filter((entry) => !entry.tagIds.some((id) => tags.some((tag) => tag.id === id))), now);
  const top = [...rows].sort((a, b) => b.seconds - a.seconds)[0];
  const max = Math.max(1, ...rows.map((row) => row.seconds));
  const text = search.trim().toLowerCase();
  const shown = rows
    .filter((row) => !text || row.tag.name.toLowerCase().includes(text))
    .sort((a, b) => (sort === 'name' ? a.tag.name.localeCompare(b.tag.name) : b.seconds - a.seconds || a.tag.name.localeCompare(b.tag.name)));
  const exists = tags.some((tag) => tag.name.toLowerCase() === name.trim().replace(/^#/, '').toLowerCase());

  const cacheTags = (list: Tag[]) => localStorage.setItem('cached_tags', JSON.stringify(list));

  const create = async () => {
    const clean = name.trim().replace(/^#/, '');
    if (!clean || exists || creating) return;
    setCreating(true);
    try {
      const tag = await saveTag({ name: clean, color: newColor });
      setTags((list) => {
        const next = [...list, tag];
        cacheTags(next);
        return next;
      });
      setName('');
      setNewColor(randomSwatch());
      toast({ title: `#${clean} created`, description: 'Type #' + clean + ' while adding time to use it.' });
      inputRef.current?.focus();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Couldn’t create the tag', description: error instanceof Error ? error.message : undefined });
    } finally {
      setCreating(false);
    }
  };

  const update = async (tag: Tag, patch: Partial<Tag>) => {
    const next = { ...tag, ...patch };
    setTags((list) => list.map((item) => (item.id === tag.id ? next : item)));
    try {
      const saved = await saveTag({ name: next.name, color: next.color || SWATCHES[0] }, tag.id);
      setTags((list) => {
        const updated = list.map((item) => (item.id === tag.id ? { ...next, ...saved } : item));
        cacheTags(updated);
        return updated;
      });
    } catch (error) {
      setTags((list) => list.map((item) => (item.id === tag.id ? tag : item)));
      toast({ variant: 'destructive', title: 'Couldn’t save the tag', description: error instanceof Error ? error.message : undefined });
    }
  };

  const finishRename = (tag: Tag) => {
    if (!renaming) return;
    const value = renaming.value.trim().replace(/^#/, '');
    setRenaming(null);
    if (!value || value === tag.name) return;
    if (tags.some((item) => item.id !== tag.id && item.name.toLowerCase() === value.toLowerCase())) {
      toast({ variant: 'destructive', title: `#${value} already exists` });
      return;
    }
    void update(tag, { name: value });
  };

  const doDelete = async () => {
    if (!confirm) return;
    try {
      await removeTag(confirm.id);
      setTags((list) => {
        const next = list.filter((tag) => tag.id !== confirm.id);
        cacheTags(next);
        return next;
      });
      toast({ title: `Deleted #${confirm.name}` });
      setConfirm(null);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Couldn’t delete', description: error instanceof Error ? error.message : undefined });
    }
  };

  const startWith = async (tag: Tag) => {
    const result = await switchTimer(tag.name, { tagIds: [tag.id] });
    if (!result.ok) toast({ variant: 'destructive', title: 'Couldn’t start the timer', description: result.message });
    else toast({ title: `Tracking with #${tag.name}`, description: 'Rename the entry on the timer page any time.' });
  };

  return (
    <PageShell>
      <PageTitle icon={Tags} title="Tags" description="Labels that cut across projects: the kind of work, not who it is for." />

      {/* Quick create */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2 pl-3"
      >
        <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: newColor }} aria-hidden="true" />
        <Hash className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New tag, e.g. deep-work"
          aria-label="New tag name"
          maxLength={50}
          className="h-9 min-w-[10rem] flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-1" role="radiogroup" aria-label="New tag colour">
          {SWATCHES.slice(0, 7).map((swatch) => (
            <button
              key={swatch}
              type="button"
              role="radio"
              aria-checked={swatch === newColor}
              aria-label={swatch}
              onClick={() => setNewColor(swatch)}
              className={cn('h-5 w-5 rounded-full transition-transform hover:scale-110', swatch === newColor && 'ring-2 ring-foreground ring-offset-1 ring-offset-card')}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
        <Button type="submit" size="sm" className="gap-1.5" disabled={!name.trim() || exists || creating}>
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {exists ? 'Already exists' : 'Add tag'}
        </Button>
      </form>

      {state === 'loading' && tags.length === 0 ? (
        <LoadingBody />
      ) : state === 'error' ? (
        <LoadError onRetry={reload} />
      ) : tags.length === 0 ? (
        <EmptyState
          icon={TagIcon}
          title="No tags yet"
          description="Add one above, or type #name while adding time and it’s created on the spot."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Tags" icon={Tags} accent="#6366f1" value={tags.length} hint={`${rows.filter((row) => row.count).length} used in 30 days`} />
            <StatCard
              label="Tagged time"
              icon={Clock3}
              accent="#10b981"
              value={total ? `${Math.round(((total - untagged) / total) * 100)}%` : '—'}
              hint={`of ${formatDuration(total)} in 30 days`}
            />
            <StatCard
              label="Most used"
              icon={Hash}
              accent={solid(top?.tag.color)}
              value={<span className="block truncate text-xl">{top?.seconds ? `#${top.tag.name}` : '—'}</span>}
              hint={top?.seconds ? formatDuration(top.seconds) : 'nothing yet'}
            />
            <StatCard label="Untagged" icon={TagIcon} accent="#94a3b8" value={formatDuration(untagged)} hint="in the last 30 days" />
          </div>

          <section className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
              <div className="relative min-w-[10rem] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Find a tag"
                  aria-label="Find a tag"
                  className="h-8 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                />
              </div>
              <p className="hidden text-xs text-muted-foreground sm:block">Click a name to rename it.</p>
              <div className="ml-auto">
                <Segmented
                  size="sm"
                  label="Sort tags"
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: 'time', label: 'Most used' },
                    { value: 'name', label: 'A–Z' },
                  ]}
                />
              </div>
            </div>
            {shown.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No tag matches.</p>
            ) : (
              <ul className="divide-y divide-border">
                {shown.map((row) => {
                  const color = solid(row.tag.color);
                  return (
                    <li key={row.tag.id} className="group flex items-center gap-2 px-3 py-2 hover:bg-accent/30 sm:gap-3 sm:px-4">
                      <ColorDot color={color} label={row.tag.name} onChange={(next) => void update(row.tag, { color: next })} />
                      <div className="min-w-0 flex-1">
                        {renaming?.id === row.tag.id ? (
                          <input
                            autoFocus
                            value={renaming.value}
                            onChange={(event) => setRenaming({ id: row.tag.id, value: event.target.value })}
                            onBlur={() => finishRename(row.tag)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') finishRename(row.tag);
                              if (event.key === 'Escape') setRenaming(null);
                            }}
                            aria-label="Tag name"
                            className="h-8 w-full max-w-xs rounded-md border border-border bg-background px-2 text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-ring"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setRenaming({ id: row.tag.id, value: row.tag.name })}
                            className="inline-flex max-w-full items-center rounded-full px-2.5 py-0.5 text-sm font-medium"
                            style={{ backgroundColor: `${color}22`, color }}
                            title="Rename"
                          >
                            <span className="truncate">#{row.tag.name}</span>
                          </button>
                        )}
                        <p className="mt-0.5 px-2.5 text-xs text-muted-foreground">
                          {row.count ? `${row.count} entr${row.count === 1 ? 'y' : 'ies'} · last ${relativeDay(row.last).toLowerCase()}` : 'Not used in 30 days'}
                        </p>
                      </div>
                      <div className="hidden w-32 md:block">
                        <Spark values={row.series} color={color} height={22} label={`Last 30 days with #${row.tag.name}`} />
                      </div>
                      <div className="hidden w-28 sm:block">
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full" style={{ width: `${(row.seconds / max) * 100}%`, backgroundColor: color }} />
                        </div>
                      </div>
                      <span className="w-16 text-right text-sm font-medium tabular-nums text-foreground">{row.seconds ? formatDuration(row.seconds) : '—'}</span>
                      <button
                        type="button"
                        onClick={() => void startWith(row.tag)}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-primary/15 hover:text-primary sm:opacity-0 sm:focus:opacity-100 sm:group-hover:opacity-100"
                        aria-label={`Start a timer tagged ${row.tag.name}`}
                        title="Start a timer with this tag"
                      >
                        <Play className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirm(row.tag)}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive sm:opacity-0 sm:focus:opacity-100 sm:group-hover:opacity-100"
                        aria-label={`Delete ${row.tag.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <Dialog open={Boolean(confirm)} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete #{confirm?.name}?</DialogTitle>
            <DialogDescription>Entries that have it lose the label; the entries themselves stay. This can’t be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={() => void doDelete()}>
              Delete tag
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};
