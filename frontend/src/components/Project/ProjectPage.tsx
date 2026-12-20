import { useMemo, useState } from 'react';
import { Clock3, FolderKanban, FolderOpen, Moon, Pencil, Play, Plus, Search } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button, EmptyState } from '../ui';
import { toast } from '../../hooks/use-toast';
import { switchTimer, useActiveTimer } from '../../store/activeTimer';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../Calendar_updated/components/ui/dialog';
import { addDays, formatDuration, startOfDay, startOfWeek, type Project } from '../TimeTracker/timerData';
import { solid } from '../Dashboard/calendarModel';
import { LoadError, LoadingBody, Monogram, PageShell, PageTitle, Segmented, Spark, StatCard } from '../Workspace/kit';
import { ProjectDialog, type ProjectDialogState } from '../Workspace/ProjectDialog';
import {
  dailySeries,
  daysOf,
  isDefaultProject,
  lastTracked,
  relativeDay,
  removeProject,
  secondsOf,
  useWorkspaceData,
} from '../Workspace/workspaceData';

type Sort = 'time' | 'recent' | 'name';

/**
 * Projects as cards: what each one has had lately, when it was last touched,
 * and a one-click timer. Create and edit happen in a small dialog.
 */
export const ProjectPage = () => {
  const range = useMemo(() => {
    const today = startOfDay(new Date());
    return { start: addDays(today, -29), end: addDays(today, 1) };
  }, []);
  const { entries, projects, setProjects, state, reload } = useWorkspaceData(range);
  const running = useActiveTimer((store) => store.timer);
  const [dialog, setDialog] = useState<ProjectDialogState>(null);
  const [confirm, setConfirm] = useState<Project | null>(null);
  const [search, setSearch] = useState('');
  const [client, setClient] = useState('all');
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem('alterego_projects_sort') as Sort) || 'time');
  const now = Date.now();
  const days = useMemo(() => daysOf(range), [range]);
  const weekStart = startOfWeek(new Date()).getTime();

  const cards = useMemo(
    () =>
      projects
        .filter((project) => !isDefaultProject(project))
        .map((project) => {
          const own = entries.filter((entry) => entry.projectId === project.id);
          return {
            project,
            seconds: secondsOf(own, now),
            week: secondsOf(own.filter((entry) => entry.start.getTime() >= weekStart), now),
            count: own.length,
            last: lastTracked(own),
            series: dailySeries(own, days, now),
          };
        }),
    [projects, entries, days, now, weekStart],
  );

  const clients = [...new Set(projects.map((project) => (project.client || '').trim()).filter(Boolean))].sort();
  const total = secondsOf(entries, now);
  const unassigned = secondsOf(entries.filter((entry) => !entry.projectId || entry.projectName === 'No Project'), now);

  const filtered = cards
    .filter((card) => {
      const text = search.trim().toLowerCase();
      if (client === 'none' && card.project.client?.trim()) return false;
      if (client !== 'all' && client !== 'none' && (card.project.client || '').trim() !== client) return false;
      return !text || card.project.name.toLowerCase().includes(text) || (card.project.client || '').toLowerCase().includes(text);
    })
    .sort((a, b) =>
      sort === 'name'
        ? a.project.name.localeCompare(b.project.name)
        : sort === 'recent'
          ? (b.last?.getTime() ?? 0) - (a.last?.getTime() ?? 0)
          : b.seconds - a.seconds || a.project.name.localeCompare(b.project.name),
    );
  const active = filtered.filter((card) => card.seconds > 0);
  const quiet = filtered.filter((card) => card.seconds === 0);
  const top = [...cards].sort((a, b) => b.seconds - a.seconds)[0];

  const changeSort = (next: Sort) => {
    setSort(next);
    localStorage.setItem('alterego_projects_sort', next);
  };

  const startOn = async (project: Project) => {
    const result = await switchTimer(project.name, { projectId: project.id });
    if (!result.ok) toast({ variant: 'destructive', title: 'Couldn’t start the timer', description: result.message });
    else toast({ title: `Tracking ${project.name}`, description: result.switched ? `Stopped “${result.switched}”.` : 'Rename the entry on the timer page any time.' });
  };

  const doDelete = async () => {
    if (!confirm) return;
    try {
      await removeProject(confirm.id);
      setProjects((list) => list.filter((project) => project.id !== confirm.id));
      toast({ title: `Deleted ${confirm.name}`, description: 'Its entries are kept, now with no project.' });
      setConfirm(null);
      setDialog(null);
      reload();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Couldn’t delete', description: error instanceof Error ? error.message : undefined });
    }
  };

  const Card = ({ card }: { card: (typeof cards)[number] }) => {
    const color = solid(card.project.color);
    const isRunning = running?.projectId === card.project.id;
    return (
      <article
        className={cn(
          'group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card p-4 transition-shadow hover:shadow-md',
          card.seconds === 0 && 'opacity-80',
        )}
      >
        <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: color }} aria-hidden="true" />
        <div className="flex items-start gap-3">
          <Monogram name={card.project.name} color={color} />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold text-foreground">{card.project.name}</h3>
            <p className="truncate text-xs text-muted-foreground">{card.project.client?.trim() || 'No client'}</p>
          </div>
          <button
            type="button"
            onClick={() => setDialog({ mode: 'edit', project: card.project })}
            className="rounded-md p-1.5 text-muted-foreground opacity-60 hover:bg-accent hover:text-foreground group-hover:opacity-100"
            aria-label={`Edit ${card.project.name}`}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[
            { label: 'This week', value: card.week ? formatDuration(card.week) : '—' },
            { label: '30 days', value: card.seconds ? formatDuration(card.seconds) : '—' },
            { label: 'Last', value: relativeDay(card.last) },
          ].map((item) => (
            <div key={item.label} className="rounded-lg bg-muted/50 px-1 py-1.5">
              <p className="truncate text-sm font-semibold tabular-nums text-foreground">{item.value}</p>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{item.label}</p>
            </div>
          ))}
        </div>
        <div className="mt-3">
          <Spark values={card.series} color={color} height={24} label={`Last 30 days on ${card.project.name}`} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button
            size="sm"
            variant={isRunning ? 'secondary' : 'outline'}
            className="gap-1.5"
            disabled={isRunning}
            onClick={() => void startOn(card.project)}
          >
            {isRunning ? <span className="h-2 w-2 animate-pulse rounded-full bg-success" /> : <Play className="h-3.5 w-3.5" />}
            {isRunning ? 'Running now' : 'Start timer'}
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            {card.count} entr{card.count === 1 ? 'y' : 'ies'}
          </span>
        </div>
      </article>
    );
  };

  return (
    <PageShell wide>
      <PageTitle
        icon={FolderKanban}
        title="Projects"
        description="Everything you track against, with the last 30 days at a glance."
        actions={
          <Button className="gap-1.5" onClick={() => setDialog({ mode: 'create' })}>
            <Plus className="h-4 w-4" />
            New project
          </Button>
        }
      />

      {state === 'loading' && projects.length === 0 ? (
        <LoadingBody />
      ) : state === 'error' ? (
        <LoadError onRetry={reload} />
      ) : cards.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No projects yet"
          description="Projects colour your calendar and group your reports. Create one, or type @name while adding time to make one on the spot."
          action={
            <Button className="gap-1.5" onClick={() => setDialog({ mode: 'create' })}>
              <Plus className="h-4 w-4" />
              Create a project
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Projects" icon={FolderKanban} accent="#6366f1" value={cards.length} hint={`${cards.filter((card) => card.seconds > 0).length} active in 30 days`} />
            <StatCard label="Tracked, 30 days" icon={Clock3} accent="#0ea5e9" value={formatDuration(total)} hint={`${formatDuration(unassigned)} with no project`} />
            <StatCard
              label="Most time"
              accent={solid(top?.project.color)}
              icon={FolderOpen}
              value={<span className="block truncate text-xl">{top && top.seconds ? top.project.name : '—'}</span>}
              hint={top && top.seconds ? formatDuration(top.seconds) : 'nothing yet'}
            />
            <StatCard label="Clients" icon={FolderKanban} accent="#10b981" value={clients.length} hint="from project client names" />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find a project"
                aria-label="Find a project"
                className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
              />
            </div>
            {clients.length > 0 && (
              <select
                value={client}
                onChange={(event) => setClient(event.target.value)}
                aria-label="Filter by client"
                className="h-9 rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="all">All clients</option>
                <option value="none">No client</option>
                {clients.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <div className="ml-auto">
              <Segmented
                label="Sort projects"
                value={sort}
                onChange={changeSort}
                options={[
                  { value: 'time', label: 'Most time' },
                  { value: 'recent', label: 'Recent' },
                  { value: 'name', label: 'A–Z' },
                ]}
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No project matches.</p>
          ) : (
            <>
              {active.length > 0 && (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {active.map((card) => (
                    <Card key={card.project.id} card={card} />
                  ))}
                </div>
              )}
              {quiet.length > 0 && (
                <section className="space-y-3">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                    <Moon className="h-4 w-4" />
                    No time in the last 30 days
                    <span className="font-normal">· {quiet.length}</span>
                  </h2>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {quiet.map((card) => (
                      <Card key={card.project.id} card={card} />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}

      <ProjectDialog
        state={dialog}
        clients={clients}
        onClose={() => setDialog(null)}
        onSaved={(project, created) => {
          setProjects((list) => (created ? [...list, project] : list.map((item) => (item.id === project.id ? project : item))));
          localStorage.removeItem('cached_projects');
        }}
        onDelete={(project) => setConfirm(project)}
      />

      <Dialog open={Boolean(confirm)} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete {confirm?.name}?</DialogTitle>
            <DialogDescription>
              The project goes away for good. Time already logged to it stays, with no project. This can’t be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={() => void doDelete()}>
              Delete project
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};

export default ProjectPage;
