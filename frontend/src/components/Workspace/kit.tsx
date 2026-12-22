import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Check, ChevronLeft, ChevronRight, RefreshCcw, Timer } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button, EmptyState, Skeleton } from '../ui';
import { formatDuration } from '../TimeTracker/timerData';
import { tint } from '../Dashboard/calendarModel';
import { SWATCHES, spanTitle, formatRange, type Range, type Span } from './workspaceData';

/** Shared building blocks for the look-back pages, so they read as one product. */

export const PageShell = ({ children, wide = false }: { children: ReactNode; wide?: boolean }) => (
  <div className="min-h-full bg-background px-4 py-4 sm:px-6 sm:py-6 md:px-8">
    <div className={cn('mx-auto space-y-4 sm:space-y-6', wide ? 'max-w-7xl' : 'max-w-6xl')}>{children}</div>
  </div>
);

export const PageTitle = ({
  icon: Icon,
  title,
  description,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) => (
  // The controls keep their natural width and sit on the right; when they and the title do not fit
  // side by side, the controls move to their own line instead of folding into a narrow stack.
  <header data-tour="page-title" className="flex flex-col gap-3 sm:gap-4 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between">
    <div className="flex min-w-0 items-start gap-3 lg:min-w-[16rem] lg:flex-1">
      <span className="mt-0.5 hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary sm:inline-flex">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h1>
        {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      </div>
    </div>
    {actions ? <div className="flex flex-wrap items-center gap-2 lg:ml-auto lg:shrink-0 lg:justify-end">{actions}</div> : null}
  </header>
);

// ---------- period ----------

export const PeriodBar = ({
  span,
  offset,
  range,
  onSpan,
  onOffset,
}: {
  span: Span;
  offset: number;
  range: Range;
  onSpan: (span: Span) => void;
  onOffset: (offset: number) => void;
}) => (
  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
    <Segmented
      label="Period length"
      value={span}
      onChange={onSpan}
      options={[
        { value: 'week', label: 'Week' },
        { value: 'month', label: 'Month' },
      ]}
    />
    <div className="flex min-w-0 flex-1 items-center justify-between rounded-lg border border-border bg-card sm:flex-none">
      <button
        type="button"
        aria-label={`Previous ${span}`}
        onClick={() => onOffset(offset - 1)}
        className="rounded-l-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <div className="min-w-[7.5rem] px-1 text-center sm:min-w-[9.5rem] sm:px-2" title={formatRange(range)}>
        <p className="text-sm font-semibold leading-tight text-foreground">{spanTitle(span, offset, range)}</p>
        {offset > -2 && <p className="text-[11px] leading-tight text-muted-foreground">{formatRange(range)}</p>}
      </div>
      <button
        type="button"
        aria-label={`Next ${span}`}
        disabled={offset >= 0}
        onClick={() => onOffset(offset + 1)}
        className="rounded-r-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
    {offset !== 0 && (
      <button type="button" onClick={() => onOffset(0)} className="text-xs font-medium text-primary hover:underline">
        Back to now
      </button>
    )}
  </div>
);

// ---------- controls ----------

export const Segmented = <T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  label: string;
  size?: 'sm' | 'md';
}) => (
  <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-muted p-0.5">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        role="tab"
        aria-selected={value === option.value}
        title={option.title}
        onClick={() => onChange(option.value)}
        className={cn(
          'whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          size === 'sm' ? 'h-6 px-2 text-xs' : 'h-8 px-3 text-sm',
          value === option.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {option.label}
      </button>
    ))}
  </div>
);

// ---------- cards ----------

export const StatCard = ({
  label,
  value,
  hint,
  change,
  upIsGood = true,
  icon: Icon,
  accent,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Percentage change against the period before. */
  change?: number | null;
  upIsGood?: boolean;
  icon?: LucideIcon;
  accent?: string;
  children?: ReactNode;
}) => {
  const good = change != null && (change === 0 ? null : change > 0 === upIsGood);
  return (
    <div className="relative min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground sm:text-xs">{label}</p>
        {Icon ? (
          <span
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground sm:inline-flex"
            style={accent ? { backgroundColor: tint(accent, 0.15), color: accent } : undefined}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </div>
      <p className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums tracking-tight text-foreground sm:mt-1.5 sm:text-2xl">{value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {change != null && (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium tabular-nums',
              good === null ? 'bg-muted text-muted-foreground' : good ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive',
            )}
            title="Against the period before"
          >
            {change > 0 ? <ArrowUpRight className="h-3 w-3" /> : change < 0 ? <ArrowDownRight className="h-3 w-3" /> : null}
            {change > 0 ? '+' : ''}
            {change}%
          </span>
        )}
        {hint ? <span className="min-w-0">{hint}</span> : null}
      </div>
      {children}
    </div>
  );
};

export const Panel = ({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  icon: Icon,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  icon?: LucideIcon;
}) => (
  <section className={cn('min-w-0 rounded-2xl border border-border bg-card', className)}>
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        {Icon ? <Icon className="h-4 w-4 shrink-0 text-muted-foreground" /> : null}
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      {actions}
    </div>
    <div className={cn('px-4 pb-4 sm:px-5', bodyClassName)}>{children}</div>
  </section>
);

// ---------- bits ----------

export const Dot = ({ color, className }: { color: string; className?: string }) => (
  <span className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full', className)} style={{ backgroundColor: color }} aria-hidden="true" />
);

export const Monogram = ({ name, color, size = 'md' }: { name: string; color: string; size?: 'sm' | 'md' | 'lg' }) => {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl font-semibold',
        size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-12 w-12 text-base' : 'h-10 w-10 text-sm',
      )}
      style={{ backgroundColor: tint(color, 0.18), color }}
      aria-hidden="true"
    >
      {letters || '?'}
    </span>
  );
};

/** A tiny bar sparkline, one bar per value. */
export const Spark = ({ values, color, height = 28, label }: { values: number[]; color: string; height?: number; label?: string }) => {
  const max = Math.max(1, ...values);
  return (
    <div className={cn('flex w-full items-end overflow-hidden', values.length > 20 ? 'gap-px' : 'gap-[2px]')} style={{ height }} role="img" aria-label={label}>
      {values.map((value, index) => (
        <span
          key={index}
          className="min-w-0 flex-1 rounded-sm"
          style={{
            height: value > 0 ? `${Math.max(10, (value / max) * 100)}%` : '3px',
            backgroundColor: value > 0 ? color : 'hsl(var(--muted))',
          }}
        />
      ))}
    </div>
  );
};

/** Horizontal share bars. Clicking a row (when allowed) usually filters by it. */
export const ShareBars = ({
  rows,
  total,
  onSelect,
  selected,
  empty = 'Nothing here yet.',
  limit,
}: {
  rows: { key: string; label: ReactNode; color: string; seconds: number; extra?: ReactNode }[];
  total?: number;
  onSelect?: (key: string) => void;
  selected?: string | null;
  empty?: string;
  limit?: number;
}) => {
  const [expanded, setExpanded] = useState(false);
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  const max = Math.max(1, ...rows.map((row) => row.seconds));
  const sum = total ?? Math.max(1, rows.reduce((acc, row) => acc + row.seconds, 0));
  const shown = limit && !expanded ? rows.slice(0, limit) : rows;
  return (
    <div>
      <ul className="space-y-1">
        {shown.map((row) => {
          const active = selected === row.key;
          const body = (
            <>
              <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                <span className="inline-flex min-w-0 items-center gap-2 text-foreground">
                  <Dot color={row.color} />
                  <span className="truncate">{row.label}</span>
                  {row.extra ? <span className="truncate text-xs text-muted-foreground">{row.extra}</span> : null}
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                  <span className="font-medium text-foreground">{formatDuration(row.seconds)}</span> ·{' '}
                  {Math.round((row.seconds / sum) * 100)}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${(row.seconds / max) * 100}%`, backgroundColor: row.color }} />
              </div>
            </>
          );
          return (
            <li key={row.key}>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(row.key)}
                  aria-pressed={active}
                  className={cn(
                    'w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/60',
                    active && 'bg-primary/10 ring-1 ring-primary/40',
                  )}
                >
                  {body}
                </button>
              ) : (
                <div className="px-2 py-1.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {limit && rows.length > limit && (
        <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-2 px-2 text-xs font-medium text-primary hover:underline">
          {expanded ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
};

export const LoadingBody = () => (
  <div className="space-y-4" aria-busy="true" aria-label="Loading">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-28 rounded-2xl" />
      ))}
    </div>
    <div className="grid gap-4 lg:grid-cols-3">
      <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  </div>
);

export const LoadError = ({ onRetry }: { onRetry: () => void }) => (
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

export const NothingTracked = ({ title, description }: { title: string; description: string }) => (
  <EmptyState
    icon={Timer}
    title={title}
    description={description}
    action={
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link to="/timer">Open the timer</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/dashboard">Add past time on the calendar</Link>
        </Button>
      </div>
    }
  />
);

// ---------- colours ----------

export const ColorPicker = ({ value, onChange, label = 'Colour' }: { value: string; onChange: (color: string) => void; label?: string }) => (
  <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
    {SWATCHES.map((color) => {
      const selected = value.toLowerCase() === color;
      return (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={selected}
          aria-label={color}
          onClick={() => onChange(color)}
          className={cn(
            'flex h-7 w-7 items-center justify-center rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-110',
            selected && 'ring-2 ring-foreground',
          )}
          style={{ backgroundColor: color }}
        >
          {selected && <Check className="h-3.5 w-3.5 text-white" />}
        </button>
      );
    })}
    <label
      className="relative flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-border text-[10px] text-muted-foreground hover:border-foreground"
      title="Any colour"
    >
      +
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Pick any colour" />
    </label>
  </div>
);

