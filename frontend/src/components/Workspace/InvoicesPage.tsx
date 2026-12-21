import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Copy, DollarSign, Download, Eye, FileText, Printer, Receipt, Settings2, Timer, Users } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../ui';
import { toast } from '../../hooks/use-toast';
import { useAuth } from '../../context/AuthContext';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../Calendar_updated/components/ui/dialog';
import { entrySeconds, formatDuration, type Entry } from '../TimeTracker/timerData';
import { solid } from '../Dashboard/calendarModel';
import { Dot, LoadError, LoadingBody, Monogram, NothingTracked, PageShell, PageTitle, Panel, PeriodBar, Segmented, StatCard } from './kit';
import { Field, inputClass } from './ProjectDialog';
import {
  clientOf,
  decimalHours,
  downloadCsv,
  entriesCsv,
  fileStamp,
  formatRange,
  NO_CLIENT,
  NO_PROJECT,
  slug,
  spanRange,
  SWATCHES,
  type Range,
  usePeriod,
  useWorkspaceData,
} from './workspaceData';

// ---------- settings ----------

type InvoiceSettings = {
  currency: string;
  /** Round each entry up to this many minutes. 0 = exact. */
  rounding: number;
  defaultRate: number;
  rates: Record<string, number>;
  from: string;
  notes: string;
};

const SETTINGS_KEY = 'alterego_invoice_settings';
const DEFAULT_SETTINGS: InvoiceSettings = { currency: 'USD', rounding: 0, defaultRate: 0, rates: {}, from: '', notes: 'Thank you for your business.' };
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'CHF', 'SGD'];

const loadSettings = (): InvoiceSettings => {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

const money = (value: number, currency: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
};

const billedSeconds = (entry: Entry, rounding: number, now: number) => {
  const seconds = entrySeconds(entry, now);
  if (!rounding) return seconds;
  const step = rounding * 60;
  return Math.ceil(seconds / step) * step;
};

type Line = { key: string; label: string; detail?: string; color: string; seconds: number; count: number };

type ClientGroup = {
  client: string;
  entries: Entry[];
  seconds: number;
  rate: number;
  amount: number;
  byProject: Line[];
  color: string;
};

// ---------- invoice preview ----------

const PRINT_CSS = `
.invoice-paper { background: #ffffff; color: #0f172a; border-color: #e2e8f0; }
.invoice-paper .inv-muted { color: #64748b; }
.invoice-paper .inv-faint { color: #94a3b8; }
.invoice-paper .inv-line { border-color: #e2e8f0; }
.invoice-paper .inv-strong { border-color: #0f172a; }
@media print {
  body * { visibility: hidden !important; }
  .invoice-paper, .invoice-paper * { visibility: visible !important; }
  .invoice-paper { position: fixed !important; inset: 0 !important; margin: 0 !important; padding: 40px !important; box-shadow: none !important; border: 0 !important; border-radius: 0 !important; }
}`;

const InvoicePreview = ({
  group,
  range,
  settings,
  onClose,
  now,
}: {
  group: ClientGroup | null;
  range: Range;
  settings: InvoiceSettings;
  onClose: () => void;
  now: number;
}) => {
  const { user } = useAuth();
  const [detail, setDetail] = useState<'project' | 'entry'>('project');
  if (!group) return <Dialog open={false} />;

  const from = settings.from.trim() || user?.name || user?.email || 'You';
  const initials = group.client.replace(/[^A-Za-z ]/g, '').split(/\s+/).map((word) => word[0] ?? '').join('').slice(0, 3).toUpperCase() || 'CL';
  const number = `INV-${range.start.getFullYear()}${String(range.start.getMonth() + 1).padStart(2, '0')}-${initials}`;
  const issued = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const lines: Line[] =
    detail === 'project'
      ? group.byProject
      : [...group.entries]
          .sort((a, b) => a.start.getTime() - b.start.getTime())
          .map((entry) => ({
            key: String(entry.id),
            label: entry.description || 'Untitled',
            detail: `${entry.start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${entry.projectName || NO_PROJECT}`,
            color: solid(entry.projectColor),
            seconds: billedSeconds(entry, settings.rounding, now),
            count: 1,
          }));

  const text = [
    `Invoice ${number}`,
    `From: ${from}`,
    `To: ${group.client}`,
    `Period: ${formatRange(range)}`,
    '',
    ...lines.map((line) => `${line.label}${line.detail ? ` (${line.detail})` : ''}: ${decimalHours(line.seconds)} h${group.rate ? ` × ${money(group.rate, settings.currency)} = ${money(decimalHours(line.seconds) * group.rate, settings.currency)}` : ''}`),
    '',
    `Total: ${decimalHours(group.seconds)} h${group.rate ? ` · ${money(group.amount, settings.currency)}` : ''}`,
    settings.notes ? `\n${settings.notes}` : '',
  ].join('\n');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto">
        <style>{PRINT_CSS}</style>
        <DialogHeader>
          <DialogTitle>Invoice preview</DialogTitle>
          <DialogDescription>Print it or save it as a PDF from the print dialog. Nothing is sent anywhere.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            label="Line items"
            value={detail}
            onChange={setDetail}
            options={[
              { value: 'project', label: 'One line per project' },
              { value: 'entry', label: 'One line per entry' },
            ]}
          />
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text);
                  toast({ title: 'Invoice copied as text' });
                } catch {
                  toast({ variant: 'destructive', title: 'Your browser blocked the clipboard' });
                }
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy text
            </Button>
            <Button size="sm" className="gap-1.5" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </Button>
          </div>
        </div>

        {/* Paper: always light, like the PDF it becomes. */}
        <div className="invoice-paper rounded-xl border inv-line p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest inv-muted">Invoice</p>
              <p className="mt-1 text-2xl font-bold">{number}</p>
            </div>
            <div className="text-right text-sm">
              <p className="inv-muted">Issued</p>
              <p className="font-medium">{issued}</p>
              <p className="mt-1 inv-muted">Period</p>
              <p className="font-medium">{formatRange(range)}</p>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide inv-muted">From</p>
              <p className="mt-1 font-medium">{from}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide inv-muted">Bill to</p>
              <p className="mt-1 font-medium">{group.client}</p>
            </div>
          </div>
          <table className="mt-6 w-full text-sm">
            <thead>
              <tr className="border-b-2 inv-strong text-left text-xs uppercase tracking-wide inv-muted">
                <th className="py-2 font-semibold">Description</th>
                <th className="py-2 text-right font-semibold">Hours</th>
                {group.rate > 0 && <th className="py-2 text-right font-semibold">Rate</th>}
                {group.rate > 0 && <th className="py-2 text-right font-semibold">Amount</th>}
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.key} className="border-b inv-line align-top">
                  <td className="py-2 pr-3">
                    <p className="font-medium">{line.label}</p>
                    {line.detail ? <p className="text-xs inv-muted">{line.detail}</p> : line.count > 1 ? <p className="text-xs inv-muted">{line.count} entries</p> : null}
                  </td>
                  <td className="py-2 text-right tabular-nums">{decimalHours(line.seconds).toFixed(2)}</td>
                  {group.rate > 0 && <td className="py-2 text-right tabular-nums">{money(group.rate, settings.currency)}</td>}
                  {group.rate > 0 && <td className="py-2 text-right tabular-nums">{money(decimalHours(line.seconds) * group.rate, settings.currency)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 flex justify-end">
            <div className="w-56 space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="inv-muted">Total hours</span>
                <span className="font-medium tabular-nums">{decimalHours(group.seconds).toFixed(2)}</span>
              </div>
              {group.rate > 0 && (
                <div className="flex justify-between border-t-2 inv-strong pt-1 text-base font-bold">
                  <span>Amount due</span>
                  <span className="tabular-nums">{money(group.amount, settings.currency)}</span>
                </div>
              )}
            </div>
          </div>
          {settings.notes && <p className="mt-8 whitespace-pre-line text-sm inv-muted">{settings.notes}</p>}
          {settings.rounding > 0 && <p className="mt-2 text-xs inv-faint">Each entry rounded up to {settings.rounding} minutes.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ---------- settings dialog ----------

const SettingsDialog = ({
  open,
  settings,
  onChange,
  onClose,
}: {
  open: boolean;
  settings: InvoiceSettings;
  onChange: (next: InvoiceSettings) => void;
  onClose: () => void;
}) => (
  <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Invoice settings</DialogTitle>
        <DialogDescription>Kept on this device.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <Field label="Your name or business" htmlFor="invoice-from">
          <input id="invoice-from" className={inputClass} value={settings.from} placeholder="Shown as “From” on invoices" onChange={(event) => onChange({ ...settings, from: event.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Currency" htmlFor="invoice-currency">
            <select id="invoice-currency" className={inputClass} value={settings.currency} onChange={(event) => onChange({ ...settings, currency: event.target.value })}>
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default hourly rate" htmlFor="invoice-rate">
            <input
              id="invoice-rate"
              type="number"
              min={0}
              step="0.5"
              className={inputClass}
              value={settings.defaultRate || ''}
              placeholder="0"
              onChange={(event) => onChange({ ...settings, defaultRate: Math.max(0, Number(event.target.value) || 0) })}
            />
          </Field>
        </div>
        <Field label="Round each entry up to">
          <Segmented
            label="Rounding"
            value={String(settings.rounding)}
            onChange={(value) => onChange({ ...settings, rounding: Number(value) })}
            options={[
              { value: '0', label: 'Exact' },
              { value: '6', label: '6 min' },
              { value: '15', label: '15 min' },
              { value: '30', label: '30 min' },
            ]}
          />
        </Field>
        <Field label="Note at the bottom" htmlFor="invoice-notes">
          <textarea
            id="invoice-notes"
            rows={3}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
            value={settings.notes}
            onChange={(event) => onChange({ ...settings, notes: event.target.value })}
            placeholder="Payment terms, bank details…"
          />
        </Field>
        <div className="flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
);

// ---------- page ----------

export const InvoicesPage = () => {
  const { span, setSpan, offset, setOffset } = usePeriod('alterego_invoices_span', 'month');
  const range = useMemo(() => spanRange(span, offset), [span, offset]);
  const { entries, projects, tags, state, reload } = useWorkspaceData(range);
  const [settings, setSettingsState] = useState<InvoiceSettings>(loadSettings);
  const [preview, setPreview] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [params] = useSearchParams();
  const focusClient = params.get('client');
  const focusRef = useRef<HTMLElement | null>(null);
  const now = Date.now();

  const setSettings = (next: InvoiceSettings) => {
    setSettingsState(next);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  };
  const rateFor = (client: string) => settings.rates[client] ?? settings.defaultRate;

  const billable = useMemo(() => entries.filter((entry) => entry.billable && entrySeconds(entry, now) > 0), [entries, now]);
  const unbilledOnClients = useMemo(
    () => entries.filter((entry) => !entry.billable && clientOf(entry, projects)).reduce((sum, entry) => sum + entrySeconds(entry, now), 0),
    [entries, projects, now],
  );

  const groups: ClientGroup[] = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of billable) {
      const client = clientOf(entry, projects) || NO_CLIENT;
      map.set(client, [...(map.get(client) ?? []), entry]);
    }
    return [...map.entries()]
      .map(([client, list]) => {
        const projectMap = new Map<string, Line>();
        for (const entry of list) {
          const key = String(entry.projectId ?? 0);
          const line = projectMap.get(key) ?? {
            key,
            label: entry.projectName && entry.projectName !== 'No Project' ? entry.projectName : NO_PROJECT,
            color: solid(entry.projectColor),
            seconds: 0,
            count: 0,
          };
          line.seconds += billedSeconds(entry, settings.rounding, now);
          line.count += 1;
          projectMap.set(key, line);
        }
        const byProject = [...projectMap.values()].sort((a, b) => b.seconds - a.seconds);
        const seconds = byProject.reduce((sum, line) => sum + line.seconds, 0);
        const rate = settings.rates[client] ?? settings.defaultRate;
        let hash = 0;
        for (const char of client) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
        return {
          client,
          entries: list,
          seconds,
          rate,
          amount: byProject.reduce((sum, line) => sum + decimalHours(line.seconds) * rate, 0),
          byProject,
          color: byProject[0]?.color ?? SWATCHES[hash % SWATCHES.length],
        };
      })
      .sort((a, b) => (a.client === focusClient ? -1 : b.client === focusClient ? 1 : b.seconds - a.seconds));
  }, [billable, projects, settings, now, focusClient]);
  // "No client" is a bucket for unassigned time, not someone you can bill.
  const namedClients = groups.filter((group) => group.client !== NO_CLIENT).length;
  const unassigned = groups.find((group) => group.client === NO_CLIENT)?.entries.length ?? 0;

  useEffect(() => {
    if (focusClient && state === 'ready') focusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusClient, state]);

  const totalSeconds = groups.reduce((sum, group) => sum + group.seconds, 0);
  const totalAmount = groups.reduce((sum, group) => sum + group.amount, 0);
  const previewGroup = groups.find((group) => group.client === preview) ?? null;

  return (
    <PageShell wide>
      <PageTitle
        icon={FileText}
        title="Invoices"
        description="Billable time by client, ready to turn into an invoice."
        actions={
          <>
            <PeriodBar span={span} offset={offset} range={range} onSpan={setSpan} onOffset={setOffset} />
            <Button variant="outline" className="gap-1.5" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="h-4 w-4" />
              Rates & settings
            </Button>
            <Button
              variant="outline"
              className="gap-1.5"
              disabled={billable.length === 0}
              onClick={() =>
                downloadCsv(
                  entriesCsv(billable, projects, tags, (entry) => rateFor(clientOf(entry, projects) || NO_CLIENT) || null),
                  `billable-${fileStamp(range)}.csv`,
                )
              }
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
      ) : billable.length === 0 ? (
        <>
          <NothingTracked
            title="No billable time in this period"
            description="Turn on Billable ($) when you track or add time, and those hours collect here by client."
          />
          {unbilledOnClients > 0 && (
            <p className="text-center text-sm text-muted-foreground">
              {formatDuration(unbilledOnClients)} on client projects isn’t marked billable. Open those entries on the{' '}
              <Link to="/dashboard" className="font-medium text-primary hover:underline">
                calendar
              </Link>{' '}
              and switch on $.
            </p>
          )}
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Billable hours" icon={Timer} accent="#6366f1" value={decimalHours(totalSeconds).toFixed(2)} hint={formatDuration(totalSeconds)} />
            <StatCard
              label="To invoice"
              icon={DollarSign}
              accent="#10b981"
              value={totalAmount ? money(totalAmount, settings.currency) : '—'}
              hint={totalAmount ? `${settings.rounding ? `rounded to ${settings.rounding} min` : 'exact time'}` : 'set a rate to see amounts'}
            />
            <StatCard
              label="Clients"
              icon={Users}
              accent="#0ea5e9"
              value={namedClients}
              hint={
                unassigned > 0
                  ? `${unassigned} billable ${unassigned === 1 ? 'entry has' : 'entries have'} no client`
                  : `${billable.length} billable ${billable.length === 1 ? 'entry' : 'entries'}`
              }
            />
            <StatCard
              label="Not marked billable"
              icon={Receipt}
              accent="#f59e0b"
              value={formatDuration(unbilledOnClients)}
              hint="on client projects"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {groups.map((group) => {
              const focused = group.client === focusClient;
              return (
                <Panel
                  key={group.client}
                  className={cn(focused && 'ring-2 ring-primary')}
                  title={
                    <span className="flex items-center gap-2.5" ref={focused ? (node) => (focusRef.current = node) : undefined}>
                      <Monogram name={group.client} color={group.color} size="sm" />
                      {group.client}
                    </span>
                  }
                  actions={
                    <div className="flex items-center gap-1.5">
                      <label className="flex items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
                        <span>{settings.currency}</span>
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          value={settings.rates[group.client] ?? ''}
                          placeholder={settings.defaultRate ? String(settings.defaultRate) : 'rate'}
                          onChange={(event) => {
                            const value = event.target.value;
                            const rates = { ...settings.rates };
                            if (value === '') delete rates[group.client];
                            else rates[group.client] = Math.max(0, Number(value) || 0);
                            setSettings({ ...settings, rates });
                          }}
                          aria-label={`Hourly rate for ${group.client}`}
                          className="h-7 w-16 bg-transparent text-right text-sm text-foreground outline-none"
                        />
                        <span>/h</span>
                      </label>
                    </div>
                  }
                >
                  <ul className="divide-y divide-border">
                    {group.byProject.map((line) => (
                      <li key={line.key} className="flex items-center gap-3 py-2 text-sm">
                        <Dot color={line.color} />
                        <span className="min-w-0 flex-1 truncate text-foreground">
                          {line.label}
                          <span className="ml-1.5 text-xs text-muted-foreground">{line.count}×</span>
                        </span>
                        <span className="tabular-nums text-muted-foreground">{decimalHours(line.seconds).toFixed(2)} h</span>
                        {group.rate > 0 && (
                          <span className="w-24 text-right font-medium tabular-nums text-foreground">
                            {money(decimalHours(line.seconds) * group.rate, settings.currency)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex items-baseline justify-between border-t border-border pt-3">
                    <span className="text-sm text-muted-foreground">{decimalHours(group.seconds).toFixed(2)} h total</span>
                    <span className="text-xl font-semibold tabular-nums text-foreground">{group.rate ? money(group.amount, settings.currency) : '—'}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" className="gap-1.5" onClick={() => setPreview(group.client)}>
                      <Eye className="h-3.5 w-3.5" />
                      Preview invoice
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() =>
                        downloadCsv(
                          entriesCsv(group.entries, projects, tags, () => group.rate || null),
                          `billable-${slug(group.client)}-${fileStamp(range)}.csv`,
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </Button>
                  </div>
                </Panel>
              );
            })}
          </div>
        </>
      )}

      <InvoicePreview group={previewGroup} range={range} settings={settings} onClose={() => setPreview(null)} now={now} />
      <SettingsDialog open={settingsOpen} settings={settings} onChange={setSettings} onClose={() => setSettingsOpen(false)} />
    </PageShell>
  );
};
