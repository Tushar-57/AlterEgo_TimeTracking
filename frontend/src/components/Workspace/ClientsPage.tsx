import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Briefcase, Clock3, DollarSign, FileText, FolderPlus, Pencil, Play, Plus, Search, Users } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button, EmptyState } from '../ui';
import { toast } from '../../hooks/use-toast';
import { switchTimer } from '../../store/activeTimer';
import { formatDuration, type Project } from '../TimeTracker/timerData';
import { solid } from '../Dashboard/calendarModel';
import { Dot, LoadError, LoadingBody, Monogram, PageShell, PageTitle, PeriodBar, Spark, StatCard } from './kit';
import { ProjectDialog, type ProjectDialogState } from './ProjectDialog';
import {
  clientOf,
  dailySeries,
  daysOf,
  isDefaultProject,
  lastTracked,
  percentChange,
  relativeDay,
  saveProject,
  secondsOf,
  spanRange,
  SWATCHES,
  usePeriod,
  useWorkspaceData,
} from './workspaceData';

const colorFor = (name: string, projects: Project[]) => {
  const own = projects.find((project) => project.color);
  if (own?.color) return solid(own.color);
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return SWATCHES[hash % SWATCHES.length];
};

export const ClientsPage = () => {
  const { span, setSpan, offset, setOffset } = usePeriod('alterego_clients_span', 'month');
  const range = useMemo(() => spanRange(span, offset), [span, offset]);
  const previous = useMemo(() => spanRange(span, offset - 1), [span, offset]);
  const { entries, previousEntries, projects, setProjects, state, reload } = useWorkspaceData(range, previous);
  const [dialog, setDialog] = useState<ProjectDialogState>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [search, setSearch] = useState('');
  const now = Date.now();
  const days = useMemo(() => daysOf(range), [range]);

  const clients = useMemo(() => {
    const roster = new Map<string, Project[]>();
    for (const project of projects) {
      const client = (project.client || '').trim();
      if (!client || isDefaultProject(project)) continue;
      roster.set(client, [...(roster.get(client) ?? []), project]);
    }
    return [...roster.entries()]
      .map(([name, list]) => {
        const own = entries.filter((entry) => clientOf(entry, projects) === name);
        const before = previousEntries.filter((entry) => clientOf(entry, projects) === name);
        const seconds = secondsOf(own, now);
        return {
          name,
          projects: list.map((project) => ({
            project,
            seconds: secondsOf(own.filter((entry) => entry.projectId === project.id), now),
          })).sort((a, b) => b.seconds - a.seconds),
          seconds,
          before: secondsOf(before, now),
          billable: secondsOf(own.filter((entry) => entry.billable), now),
          series: dailySeries(own, days, now),
          last: lastTracked(own),
          color: colorFor(name, list),
        };
      })
      .sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
  }, [projects, entries, previousEntries, days, now]);

  const shown = clients.filter((client) => {
    const text = search.trim().toLowerCase();
    return !text || client.name.toLowerCase().includes(text) || client.projects.some((item) => item.project.name.toLowerCase().includes(text));
  });

  const clientTotal = clients.reduce((sum, client) => sum + client.seconds, 0);
  const clientBefore = clients.reduce((sum, client) => sum + client.before, 0);
  const billable = clients.reduce((sum, client) => sum + client.billable, 0);
  const unassigned = secondsOf(entries.filter((entry) => !clientOf(entry, projects)), now);
  const clientNames = clients.map((client) => client.name);

  const startOn = async (project: Project) => {
    const result = await switchTimer(project.name, { projectId: project.id });
    if (!result.ok) toast({ variant: 'destructive', title: 'Couldn’t start the timer', description: result.message });
    else toast({ title: `Tracking ${project.name}`, description: result.switched ? `Stopped “${result.switched}”.` : 'Rename the entry on the timer page any time.' });
  };

  const rename = async () => {
    if (!renaming) return;
    const to = renaming.to.trim();
    if (!to || to === renaming.from) {
      setRenaming(null);
      return;
    }
    const affected = projects.filter((project) => (project.client || '').trim() === renaming.from);
    try {
      const updated = await Promise.all(
        affected.map((project) => saveProject({ name: project.name, color: project.color || '#6366f1', client: to }, project.id)),
      );
      setProjects((list) => list.map((project) => updated.find((item) => item.id === project.id) ?? project));
      toast({ title: 'Client renamed', description: `${renaming.from} is now ${to} on ${affected.length} project${affected.length === 1 ? '' : 's'}.` });
      setRenaming(null);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Couldn’t rename', description: error instanceof Error ? error.message : undefined });
    }
  };

  return (
    <PageShell wide>
      <PageTitle
        icon={Briefcase}
        title="Clients"
        description="Who your time goes to. A client is the client name on one or more projects."
        actions={
          <>
            <PeriodBar span={span} offset={offset} range={range} onSpan={setSpan} onOffset={setOffset} />
            <Button className="gap-1.5" onClick={() => setDialog({ mode: 'create', focus: 'client' })}>
              <Plus className="h-4 w-4" />
              New client
            </Button>
          </>
        }
      />

      {state === 'loading' ? (
        <LoadingBody />
      ) : state === 'error' ? (
        <LoadError onRetry={reload} />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No clients yet"
          description="Add a client with their first project. Time tracked on that project rolls up here, and billable hours show up on Invoices."
          action={
            <Button className="gap-1.5" onClick={() => setDialog({ mode: 'create', focus: 'client' })}>
              <Plus className="h-4 w-4" />
              Add your first client
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Client time" icon={Clock3} accent="#6366f1" value={formatDuration(clientTotal)} change={percentChange(clientTotal, clientBefore)} hint="against the period before" />
            <StatCard label="Billable" icon={DollarSign} accent="#10b981" value={formatDuration(billable)} hint={clientTotal ? `${Math.round((billable / clientTotal) * 100)}% of client time` : 'nothing yet'} />
            <StatCard label="Clients" icon={Users} accent="#0ea5e9" value={clients.length} hint={`${clients.filter((client) => client.seconds > 0).length} active this period`} />
            <StatCard label="Not on a client" icon={Briefcase} accent="#94a3b8" value={formatDuration(unassigned)} hint="personal or unassigned work" />
          </div>

          {clients.length > 3 && (
            <div className="relative max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find a client or project"
                aria-label="Find a client or project"
                className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
              />
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((client) => {
              const change = percentChange(client.seconds, client.before);
              const share = clientTotal ? Math.round((client.seconds / clientTotal) * 100) : 0;
              return (
                <article key={client.name} className="flex flex-col rounded-2xl border border-border bg-card p-4 transition-shadow hover:shadow-md">
                  <div className="flex items-start gap-3">
                    <Monogram name={client.name} color={client.color} />
                    <div className="min-w-0 flex-1">
                      {renaming?.from === client.name ? (
                        <input
                          autoFocus
                          value={renaming.to}
                          onChange={(event) => setRenaming({ ...renaming, to: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void rename();
                            if (event.key === 'Escape') setRenaming(null);
                          }}
                          onBlur={() => void rename()}
                          aria-label="Client name"
                          className="h-8 w-full rounded-md border border-border bg-background px-2 text-sm font-semibold text-foreground outline-none focus:ring-2 focus:ring-ring"
                        />
                      ) : (
                        <h2 className="truncate font-semibold text-foreground">{client.name}</h2>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {client.projects.length} project{client.projects.length === 1 ? '' : 's'} · last tracked {relativeDay(client.last).toLowerCase()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRenaming({ from: client.name, to: client.name })}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                      aria-label={`Rename ${client.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-2xl font-semibold tabular-nums text-foreground">{formatDuration(client.seconds)}</p>
                      <p className="text-xs text-muted-foreground">
                        {share}% of client time
                        {change != null && (
                          <span className={cn('ml-1.5 font-medium', change >= 0 ? 'text-success' : 'text-destructive')}>
                            {change > 0 ? '+' : ''}
                            {change}%
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="w-28 shrink-0">
                      <Spark values={client.series} color={client.color} label={`Daily time for ${client.name}`} />
                    </div>
                  </div>

                  {client.seconds > 0 && (
                    <div className="mt-3">
                      <div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-success" style={{ width: `${(client.billable / client.seconds) * 100}%` }} />
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">{formatDuration(client.billable)} billable</p>
                    </div>
                  )}

                  <ul className="mt-3 space-y-1 border-t border-border pt-3">
                    {client.projects.map(({ project, seconds }) => (
                      <li key={project.id} className="group flex items-center gap-2 text-sm">
                        <Dot color={solid(project.color)} />
                        <span className="min-w-0 flex-1 truncate text-foreground">{project.name}</span>
                        <span className="tabular-nums text-muted-foreground">{seconds ? formatDuration(seconds) : '—'}</span>
                        <button
                          type="button"
                          onClick={() => void startOn(project)}
                          className="rounded p-1 text-muted-foreground opacity-0 hover:bg-primary/15 hover:text-primary focus:opacity-100 group-hover:opacity-100"
                          aria-label={`Start a timer on ${project.name}`}
                          title="Start a timer on this project"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setDialog({ mode: 'create', client: client.name })}>
                      <FolderPlus className="h-3.5 w-3.5" />
                      Add project
                    </Button>
                    <Button size="sm" variant="ghost" asChild className="ml-auto gap-1.5">
                      <Link to={`/invoices?client=${encodeURIComponent(client.name)}`}>
                        <FileText className="h-3.5 w-3.5" />
                        Invoice
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>

          {unassigned > 0 && (
            <p className="text-sm text-muted-foreground">
              {formatDuration(unassigned)} this period was on projects with no client.{' '}
              <Link to="/projects" className="font-medium text-primary hover:underline">
                Give a project a client
              </Link>{' '}
              to see it here.
            </p>
          )}
        </>
      )}

      <ProjectDialog
        state={dialog}
        clients={clientNames}
        onClose={() => setDialog(null)}
        onSaved={(project, created) => {
          setProjects((list) => (created ? [...list, project] : list.map((item) => (item.id === project.id ? project : item))));
          reload();
        }}
      />
    </PageShell>
  );
};
