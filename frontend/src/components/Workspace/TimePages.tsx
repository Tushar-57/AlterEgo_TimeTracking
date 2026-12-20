import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Briefcase, Copy, Download, FileText, RefreshCcw, Timer } from 'lucide-react';
import { Button, EmptyState, PageHeader, Skeleton } from '../ui';
import { toast } from '../../hooks/use-toast';
import {
  NO_CLIENT,
  PERIODS,
  decimalHours,
  downloadEntriesCsv,
  fileStamp,
  formatHours,
  formatRange,
  groupBy,
  sumSeconds,
  useTrackedTime,
  type PeriodKey,
  type TrackedEntry,
} from './trackedTime';

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

const PeriodSwitch = ({ value, onChange }: { value: PeriodKey; onChange: (next: PeriodKey) => void }) => (
  <div role="tablist" aria-label="Period" className="grid w-full grid-cols-4 rounded-lg border border-border bg-muted p-1 sm:inline-flex sm:w-auto">
    {PERIODS.map((period) => {
      const selected = period.key === value;
      return (
        <button
          key={period.key}
          type="button"
          role="tab"
          aria-selected={selected}
          onClick={() => onChange(period.key)}
          className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            selected ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {period.label}
        </button>
      );
    })}
  </div>
);

const Stat = ({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) => (
  <div className="min-w-0 rounded-xl border border-border bg-card p-3 shadow-sm sm:p-4">
    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
    <p className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums text-foreground sm:text-2xl">{value}</p>
    {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
  </div>
);

const Panel = ({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) => (
  <section className="rounded-xl border border-border bg-card shadow-sm">
    <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {actions}
    </div>
    <div className="p-4 sm:p-5">{children}</div>
  </section>
);

const LoadingBody = () => (
  <div className="space-y-4" aria-busy="true" aria-label="Loading">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-24 rounded-xl" />
      ))}
    </div>
    <Skeleton className="h-64 rounded-xl" />
  </div>
);

const LoadError = ({ onRetry }: { onRetry: () => void }) => (
  <EmptyState
    icon={RefreshCcw}
    title="Couldn’t load your tracked time"
    description="Check your connection, then try again."
    action={
      <Button variant="outline" onClick={onRetry} className="gap-2">
        <RefreshCcw className="h-4 w-4" />
        Try again
      </Button>
    }
  />
);

const ProjectDot = ({ color }: { color: string }) => (
  <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
);

/** Horizontal share bars; widths are relative to the largest row. */
const ShareBars = ({ rows }: { rows: { key: string; label: string; color: string; seconds: number; extra?: string }[] }) => {
  const max = Math.max(1, ...rows.map((row) => row.seconds));
  const total = Math.max(1, rows.reduce((sum, row) => sum + row.seconds, 0));
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="mb-1 flex items-center justify-between gap-3 text-sm">
            <span className="inline-flex min-w-0 items-center gap-2 text-foreground">
              <ProjectDot color={row.color} />
              <span className="truncate">{row.label}</span>
              {row.extra ? <span className="truncate text-xs text-muted-foreground">{row.extra}</span> : null}
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {formatHours(row.seconds)} · {Math.round((row.seconds / total) * 100)}%
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${(row.seconds / max) * 100}%`, backgroundColor: row.color }} />
          </div>
        </li>
      ))}
    </ul>
  );
};

const PageShell = ({ children }: { children: ReactNode }) => (
  <div className="min-h-full bg-background px-4 py-6 sm:px-6 md:px-8">
    <div className="mx-auto max-w-6xl space-y-6">{children}</div>
  </div>
);

const NothingTracked = ({ title, description }: { title: string; description: string }) => (
  <EmptyState
    icon={Timer}
    title={title}
    description={description}
    action={
      <Button asChild>
        <Link to="/timer">Open the timer</Link>
      </Button>
    }
  />
);

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

const DailyBars = ({ entries, range }: { entries: TrackedEntry[]; range: { start: Date; end: Date } }) => {
  const days = useMemo(() => {
    const list: { key: string; date: Date; seconds: number }[] = [];
    for (let day = new Date(range.start); day < range.end; day.setDate(day.getDate() + 1)) {
      list.push({ key: day.toDateString(), date: new Date(day), seconds: 0 });
    }
    const index = new Map(list.map((day) => [day.key, day]));
    for (const entry of entries) {
      const bucket = index.get(entry.start.toDateString());
      if (bucket) bucket.seconds += entry.seconds;
    }
    return list;
  }, [entries, range]);

  const max = Math.max(1, ...days.map((day) => day.seconds));
  const isWeek = days.length <= 7;
  const today = new Date().toDateString();

  return (
    <div className="flex h-44 items-end gap-1 sm:gap-1.5">
      {days.map((day) => {
        const height = day.seconds === 0 ? 0 : Math.max(4, (day.seconds / max) * 100);
        const label = day.date.toLocaleDateString(undefined, isWeek ? { weekday: 'short' } : { day: 'numeric' });
        return (
          <div key={day.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <div className="relative flex w-full flex-1 flex-col items-center justify-end">
              {isWeek && day.seconds > 0 ? (
                <span className="mb-1 text-[10px] tabular-nums text-muted-foreground sm:text-xs">{formatHours(day.seconds)}</span>
              ) : null}
              <div
                className={`w-full rounded-t-md ${day.seconds ? 'bg-primary' : ''}`}
                style={{ height: `${height}%` }}
                title={`${day.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}: ${formatHours(day.seconds)}`}
              />
            </div>
            <span
              className={`truncate text-[10px] sm:text-xs ${day.key === today ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}
            >
              {isWeek || day.date.getDate() % 5 === 1 ? label : ' '}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export const ReportsPage = () => {
  const [period, setPeriod] = useState<PeriodKey>('this-week');
  const { entries, range, state, reload } = useTrackedTime(period);

  const total = sumSeconds(entries);
  const billable = sumSeconds(entries.filter((entry) => entry.billable));
  const trackedDays = new Set(entries.filter((entry) => entry.seconds > 0).map((entry) => entry.start.toDateString())).size;

  const byProject = useMemo(
    () =>
      [...groupBy(entries, (entry) => entry.projectName).entries()]
        .map(([name, list]) => ({
          key: name,
          label: name,
          color: list[0].projectColor,
          seconds: sumSeconds(list),
          extra: list[0].client !== NO_CLIENT ? list[0].client : undefined,
        }))
        .filter((row) => row.seconds > 0)
        .sort((a, b) => b.seconds - a.seconds),
    [entries],
  );

  return (
    <PageShell>
      <PageHeader
        icon={BarChart3}
        title="Reports"
        description={`Where your time went · ${formatRange(range)}`}
        actions={
          <>
            <PeriodSwitch value={period} onChange={setPeriod} />
            <Button
              variant="outline"
              className="gap-2"
              disabled={entries.length === 0}
              onClick={() => downloadEntriesCsv(entries, `time-report-${fileStamp(range)}.csv`)}
            >
              <Download className="h-4 w-4" />
              CSV
            </Button>
          </>
        }
      />

      {state === 'loading' ? (
        <LoadingBody />
      ) : state === 'error' ? (
        <LoadError onRetry={reload} />
      ) : entries.length === 0 ? (
        <NothingTracked title="Nothing tracked in this period" description="Start the timer and your report fills in here." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Tracked" value={formatHours(total)} hint={`${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`} />
            <Stat
              label="Billable"
              value={total ? `${Math.round((billable / total) * 100)}%` : '0%'}
              hint={formatHours(billable)}
            />
            <Stat label="Days tracked" value={trackedDays} />
            <Stat label="Per tracked day" value={formatHours(trackedDays ? total / trackedDays : 0)} hint="on average" />
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <Panel title="By day">
                <DailyBars entries={entries} range={range} />
              </Panel>
            </div>
            <div className="lg:col-span-2">
              <Panel title="By project">
                <ShareBars rows={byProject} />
              </Panel>
            </div>
          </div>
        </>
      )}
    </PageShell>
  );
};

/* ------------------------------------------------------------------ */
/* Clients                                                             */
/* ------------------------------------------------------------------ */

export const ClientsPage = () => {
  const [period, setPeriod] = useState<PeriodKey>('this-month');
  const { entries, projects, range, state, reload } = useTrackedTime(period);

  const clients = useMemo(() => {
    // The roster comes from projects, so a client shows up even before any time is logged.
    const roster = new Map<string, { projects: { name: string; color: string }[]; seconds: number; billable: number }>();
    for (const project of projects) {
      const client = (project.client || '').trim();
      if (!client || project.default) continue;
      const row = roster.get(client) ?? { projects: [], seconds: 0, billable: 0 };
      row.projects.push({ name: project.name, color: project.color || '#94a3b8' });
      roster.set(client, row);
    }
    for (const entry of entries) {
      if (entry.client === NO_CLIENT) continue;
      const row = roster.get(entry.client);
      if (!row) continue;
      row.seconds += entry.seconds;
      if (entry.billable) row.billable += entry.seconds;
    }
    return [...roster.entries()]
      .map(([name, row]) => ({ name, ...row }))
      .sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
  }, [entries, projects]);

  const unassigned = sumSeconds(entries.filter((entry) => entry.client === NO_CLIENT));

  return (
    <PageShell>
      <PageHeader
        icon={Briefcase}
        title="Clients"
        description={
          state === 'ready' && clients.length > 0
            ? `${clients.length} client${clients.length === 1 ? '' : 's'} · time for ${formatRange(range)}`
            : 'Everyone you track time for, from the client on each project.'
        }
        actions={<PeriodSwitch value={period} onChange={setPeriod} />}
      />

      {state === 'loading' ? (
        <LoadingBody />
      ) : state === 'error' ? (
        <LoadError onRetry={reload} />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title="No clients yet"
          description="Give a project a client name and it shows up here with its hours."
          action={
            <Button asChild>
              <Link to="/projects">Go to projects</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Client</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Projects</th>
                  <th className="px-4 py-3 text-right font-medium">Tracked</th>
                  <th className="px-4 py-3 text-right font-medium">Billable</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((client) => (
                  <tr key={client.name} className="border-t border-border">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{client.name}</p>
                      <p className="text-xs text-muted-foreground md:hidden">
                        {client.projects.length} project{client.projects.length === 1 ? '' : 's'}
                      </p>
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      <div className="flex flex-wrap gap-1.5">
                        {client.projects.map((project) => (
                          <span
                            key={project.name}
                            className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs text-foreground"
                          >
                            <ProjectDot color={project.color} />
                            {project.name}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      {client.seconds ? formatHours(client.seconds) : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                      {client.billable ? formatHours(client.billable) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {unassigned > 0 ? (
            <p className="text-sm text-muted-foreground">
              {formatHours(unassigned)} in this period isn’t on a client’s project.
            </p>
          ) : null}
        </>
      )}
    </PageShell>
  );
};

/* ------------------------------------------------------------------ */
/* Invoices                                                            */
/* ------------------------------------------------------------------ */

const invoiceText = (client: string, rangeLabel: string, projects: { name: string; seconds: number }[]) => {
  const lines = projects.map((project) => `${project.name}: ${decimalHours(project.seconds)} h`);
  const total = decimalHours(projects.reduce((sum, project) => sum + project.seconds, 0));
  return [`${client} · ${rangeLabel}`, ...lines, `Total: ${total} h`].join('\n');
};

export const InvoicesPage = () => {
  const [period, setPeriod] = useState<PeriodKey>('last-month');
  const { entries, range, state, reload } = useTrackedTime(period);

  const billableEntries = useMemo(() => entries.filter((entry) => entry.billable && entry.seconds > 0), [entries]);
  const rangeLabel = formatRange(range);

  const byClient = useMemo(
    () =>
      [...groupBy(billableEntries, (entry) => entry.client).entries()]
        .map(([client, list]) => ({
          client,
          seconds: sumSeconds(list),
          entries: list,
          projects: [...groupBy(list, (entry) => entry.projectName).entries()]
            .map(([name, projectEntries]) => ({
              name,
              color: projectEntries[0].projectColor,
              seconds: sumSeconds(projectEntries),
              count: projectEntries.length,
            }))
            .sort((a, b) => b.seconds - a.seconds),
        }))
        .sort((a, b) => b.seconds - a.seconds),
    [billableEntries],
  );

  const copySummary = async (client: string, projects: { name: string; seconds: number }[]) => {
    try {
      await navigator.clipboard.writeText(invoiceText(client, rangeLabel, projects));
      toast({ title: 'Summary copied', description: `Paste it into your invoice for ${client}.` });
    } catch {
      toast({ variant: 'destructive', title: 'Couldn’t copy', description: 'Your browser blocked the clipboard.' });
    }
  };

  return (
    <PageShell>
      <PageHeader
        icon={FileText}
        title="Invoices"
        description={`Billable hours by client · ${rangeLabel}`}
        actions={
          <>
            <PeriodSwitch value={period} onChange={setPeriod} />
            <Button
              variant="outline"
              className="gap-2"
              disabled={billableEntries.length === 0}
              onClick={() => downloadEntriesCsv(billableEntries, `billable-${fileStamp(range)}.csv`)}
            >
              <Download className="h-4 w-4" />
              CSV
            </Button>
          </>
        }
      />

      {state === 'loading' ? (
        <LoadingBody />
      ) : state === 'error' ? (
        <LoadError onRetry={reload} />
      ) : billableEntries.length === 0 ? (
        <NothingTracked
          title="No billable time in this period"
          description="Switch on Billable when you start the timer, and those hours collect here."
        />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Billable" value={formatHours(sumSeconds(billableEntries))} hint={`${decimalHours(sumSeconds(billableEntries))} h`} />
            <Stat label="Clients" value={byClient.length} />
            <Stat label="Entries" value={billableEntries.length} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {byClient.map((group) => (
              <Panel
                key={group.client}
                title={group.client}
                description={`${formatHours(group.seconds)} · ${decimalHours(group.seconds)} h`}
                actions={
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => void copySummary(group.client, group.projects)}>
                      <Copy className="h-3.5 w-3.5" />
                      Copy summary
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="gap-1.5"
                      aria-label={`Download CSV for ${group.client}`}
                      onClick={() =>
                        downloadEntriesCsv(group.entries, `billable-${group.client.replace(/\W+/g, '-').toLowerCase()}-${fileStamp(range)}.csv`)
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                }
              >
                <ul className="divide-y divide-border">
                  {group.projects.map((project) => (
                    <li key={project.name} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                      <span className="inline-flex min-w-0 items-center gap-2 text-foreground">
                        <ProjectDot color={project.color} />
                        <span className="truncate">{project.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {project.count} entr{project.count === 1 ? 'y' : 'ies'}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums text-foreground">{decimalHours(project.seconds)} h</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            Hours only. Rates, invoice numbers and sending aren’t part of Alter Ego yet, so copy or export these into your
            invoicing tool.
          </p>
        </>
      )}
    </PageShell>
  );
};
