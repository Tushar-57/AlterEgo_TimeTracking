import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { DollarSign, Flag, Target } from 'lucide-react';
import { cn } from '../../lib/utils';
import { PRIORITY_STYLE, sameDay, startOfDay, type Entry, type Project } from '../TimeTracker/timerData';
import {
  MINUTE_MS,
  SNAP_MINUTES,
  clamp,
  compactDuration,
  dayTotalSeconds,
  daySegments,
  snap,
  solid,
  timeLabel,
  tint,
  type Segment,
} from './calendarModel';

type Drag =
  | { kind: 'create'; day: number; anchor: number; startMin: number; endMin: number; moved: boolean; y0: number }
  | {
      kind: 'move';
      entry: Entry;
      grab: number;
      day: number;
      startMin: number;
      lengthMin: number;
      moved: boolean;
      x0: number;
      y0: number;
    }
  | { kind: 'resize'; entry: Entry; day: number; startMin: number; endMin: number; moved: boolean };

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/**
 * A day or a week as a column of hours. Drag on empty space to add time for
 * that stretch; drag an entry to move it (to another day, in a week); drag its
 * bottom edge to change when it ended. A plain click opens it.
 */
export const TimeGrid = ({
  days,
  entries,
  now,
  hourHeight,
  dailyGoalMinutes,
  highlightId,
  dimmed,
  projects,
  onCreate,
  onOpen,
  onChangeTime,
  onContextMenu,
  onOpenDay,
}: {
  days: Date[];
  entries: Entry[];
  now: Date;
  hourHeight: number;
  dailyGoalMinutes: number;
  highlightId: number | null;
  /** Entries that do not match the active filter are drawn faded. */
  dimmed: (entry: Entry) => boolean;
  projects: Project[];
  onCreate: (start: Date, end: Date) => void;
  onOpen: (entry: Entry) => void;
  onChangeTime: (entry: Entry, start: Date, end: Date) => void;
  onContextMenu: (entry: Entry, x: number, y: number) => void;
  onOpenDay?: (day: Date) => void;
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const single = days.length === 1;

  const setDragState = (next: Drag | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  // Open on the working part of the day: an hour before the first entry, or
  // before now, rather than at midnight on a column of empty hours.
  const firstKey = days.map((day) => day.toDateString()).join('|');
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    // With today in view, the present matters most: keep the last few hours and now on screen.
    const showsNow = days.some((day) => sameDay(day, now));
    const starts = entries
      .filter((entry) => days.some((day) => sameDay(day, entry.start)))
      .map((entry) => entry.start.getHours() * 60 + entry.start.getMinutes());
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const visibleMinutes = (scroller.clientHeight / hourHeight) * 60;
    const focus = showsNow
      ? nowMinutes - visibleMinutes * 0.6
      : starts.length
        ? Math.min(...starts) - 60
        : 8 * 60;
    scroller.scrollTop = Math.max(0, (clamp(focus, 0, 24 * 60 - visibleMinutes) / 60) * hourHeight);
    // Only when the days change, not on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstKey, hourHeight]);

  const locate = (clientX: number, clientY: number) => {
    const rect = gridRef.current!.getBoundingClientRect();
    return {
      minutes: clamp(((clientY - rect.top) / hourHeight) * 60, 0, 24 * 60),
      day: clamp(Math.floor(((clientX - rect.left) / rect.width) * days.length), 0, days.length - 1),
    };
  };

  const at = (day: number, minutes: number) => new Date(startOfDay(days[day]).getTime() + minutes * MINUTE_MS);

  const onGridDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    const { minutes, day } = locate(event.clientX, event.clientY);
    const anchor = Math.floor(minutes / SNAP_MINUTES) * SNAP_MINUTES;
    gridRef.current?.setPointerCapture(event.pointerId);
    setDragState({ kind: 'create', day, anchor, startMin: anchor, endMin: anchor + 30, moved: false, y0: event.clientY });
  };

  const onEntryDown = (event: ReactPointerEvent, segment: Segment, resize = false) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const { minutes, day } = locate(event.clientX, event.clientY);
    gridRef.current?.setPointerCapture(event.pointerId);
    if (resize && !segment.entry.running) {
      setDragState({ kind: 'resize', entry: segment.entry, day, startMin: segment.startMin, endMin: segment.endMin, moved: false });
      return;
    }
    const lengthMin = Math.max(
      SNAP_MINUTES,
      ((segment.entry.end ?? now).getTime() - segment.entry.start.getTime()) / MINUTE_MS,
    );
    setDragState({
      kind: 'move',
      entry: segment.entry,
      grab: minutes - segment.startMin,
      day,
      startMin: segment.startMin,
      lengthMin,
      moved: false,
      x0: event.clientX,
      y0: event.clientY,
    });
  };

  const onGridMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = dragRef.current;
    if (!current) return;
    const { minutes, day } = locate(event.clientX, event.clientY);
    if (current.kind === 'create') {
      const point = snap(minutes);
      const startMin = Math.min(current.anchor, point);
      const endMin = Math.max(current.anchor + SNAP_MINUTES, point);
      setDragState({ ...current, startMin, endMin, moved: current.moved || Math.abs(event.clientY - current.y0) > 4 });
    } else if (current.kind === 'move') {
      const moved = current.moved || Math.hypot(event.clientX - current.x0, event.clientY - current.y0) > 4;
      if (!moved || current.entry.running) return;
      const startMin = clamp(snap(minutes - current.grab), 0, 24 * 60 - Math.min(current.lengthMin, 24 * 60));
      setDragState({ ...current, startMin, day, moved });
    } else {
      const endMin = clamp(Math.max(current.startMin + SNAP_MINUTES, snap(minutes)), 0, 24 * 60);
      setDragState({ ...current, endMin, moved: true });
    }
  };

  const onGridUp = () => {
    const current = dragRef.current;
    setDragState(null);
    if (!current) return;
    if (current.kind === 'create') {
      const start = at(current.day, current.startMin);
      onCreate(start, at(current.day, current.moved ? current.endMin : current.startMin + 30));
    } else if (current.kind === 'move') {
      if (!current.moved) {
        onOpen(current.entry);
        return;
      }
      const start = at(current.day, current.startMin);
      if (start.getTime() === current.entry.start.getTime()) return;
      onChangeTime(current.entry, start, new Date(start.getTime() + current.lengthMin * MINUTE_MS));
    } else if (current.moved) {
      const end = at(current.day, current.endMin);
      if (current.entry.end && end.getTime() !== current.entry.end.getTime()) onChangeTime(current.entry, current.entry.start, end);
    }
  };

  // A drag that leaves the window still ends.
  useEffect(() => {
    if (!drag) return;
    const cancel = (event: KeyboardEvent) => event.key === 'Escape' && setDragState(null);
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [drag]);

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const gridHeight = 24 * hourHeight;
  const projectName = (id: number | null) => projects.find((project) => project.id === id)?.name ?? null;

  return (
    <div ref={scrollRef} className="relative h-full overflow-y-auto overscroll-contain">
      {/* Day headers */}
      <div
        className="sticky top-0 z-30 grid border-b border-border bg-card/95 backdrop-blur"
        style={{ gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }}
      >
        <div className="border-r border-border" />
        {days.map((day) => {
          const isToday = sameDay(day, now);
          const total = dayTotalSeconds(entries, day, now);
          const ratio = dailyGoalMinutes > 0 ? Math.min(1, total / 60 / dailyGoalMinutes) : 0;
          const met = total / 60 >= dailyGoalMinutes && dailyGoalMinutes > 0;
          const future = startOfDay(day).getTime() > now.getTime();
          return (
            <button
              key={day.toDateString()}
              type="button"
              disabled={!onOpenDay}
              onClick={() => onOpenDay?.(day)}
              className={cn(
                'group flex min-w-0 flex-col items-start gap-1 border-r border-border px-2 py-2 text-left last:border-r-0 enabled:hover:bg-accent/50',
                single && 'px-4',
              )}
            >
              <span className="flex w-full min-w-0 items-center gap-1.5">
                <span className={cn('truncate text-[11px] font-semibold uppercase tracking-wide', isToday ? 'text-primary' : 'text-muted-foreground')}>
                  {day.toLocaleDateString(undefined, { weekday: single ? 'long' : 'short' })}
                </span>
                <span
                  className={cn(
                    'shrink-0 text-lg font-semibold leading-none',
                    isToday
                      ? 'flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-1.5 text-primary-foreground'
                      : future
                        ? 'text-muted-foreground'
                        : 'text-foreground',
                  )}
                >
                  {day.getDate()}
                </span>
              </span>
              {!future && (
                <span className="flex w-full items-center gap-1.5">
                  <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span
                      className={cn('block h-full rounded-full', met ? 'bg-success' : 'bg-primary/70')}
                      style={{ width: `${ratio * 100}%` }}
                    />
                  </span>
                  <span className={cn('shrink-0 whitespace-nowrap text-[11px] font-medium tabular-nums', met ? 'text-success' : 'text-muted-foreground')}>
                    {total > 0 ? compactDuration(total) : '0m'}
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Hours */}
      <div className="grid" style={{ gridTemplateColumns: `3.5rem minmax(0, 1fr)` }}>
        <div className="relative border-r border-border" style={{ height: gridHeight }} aria-hidden="true">
          {HOURS.map((hour) =>
            hour === 0 ? null : (
              <span
                key={hour}
                className="absolute right-2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground"
                style={{ top: hour * hourHeight }}
              >
                {timeLabel(hour * 60).replace(':00', '')}
              </span>
            ),
          )}
          {days.some((day) => sameDay(day, now)) && (
            <span
              className="absolute right-1 z-10 -translate-y-1/2 rounded bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground"
              style={{ top: (nowMin / 60) * hourHeight }}
            >
              {timeLabel(nowMin)}
            </span>
          )}
        </div>

        <div
          ref={gridRef}
          role="grid"
          aria-label={single ? 'Day calendar' : 'Week calendar'}
          onPointerDown={onGridDown}
          onPointerMove={onGridMove}
          onPointerUp={onGridUp}
          onPointerCancel={() => setDragState(null)}
          className={cn('relative grid touch-pan-y select-none', drag?.kind === 'create' ? 'cursor-ns-resize' : 'cursor-cell')}
          style={{
            height: gridHeight,
            gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
            backgroundImage: `linear-gradient(to bottom, hsl(var(--border) / 0.7) 1px, transparent 1px), linear-gradient(to bottom, transparent ${hourHeight / 2}px, hsl(var(--border) / 0.25) ${hourHeight / 2}px, hsl(var(--border) / 0.25) ${hourHeight / 2 + 1}px, transparent ${hourHeight / 2 + 1}px)`,
            backgroundSize: `100% ${hourHeight}px`,
          }}
        >
          {days.map((day, dayIndex) => {
            const isToday = sameDay(day, now);
            const weekend = day.getDay() === 0 || day.getDay() === 6;
            const segments = daySegments(entries, day, now, Math.ceil((18 / hourHeight) * 60));
            return (
              <div
                key={day.toDateString()}
                className={cn(
                  'pointer-events-none relative border-r border-border/70 last:border-r-0',
                  isToday && 'bg-primary/[0.04]',
                  !isToday && weekend && 'bg-muted/30',
                )}
              >
                {segments.map((segment) => {
                  const beingMoved = drag && drag.kind !== 'create' && drag.entry.id === segment.entry.id;
                  if (beingMoved && drag.kind === 'move' && drag.moved && !segment.entry.running) return null;
                  const endMin = beingMoved && drag.kind === 'resize' ? drag.endMin : segment.endMin;
                  return (
                    <EntryBlock
                      key={`${segment.entry.id}-${dayIndex}`}
                      segment={{ ...segment, endMin }}
                      hourHeight={hourHeight}
                      highlight={highlightId === segment.entry.id}
                      faded={dimmed(segment.entry)}
                      projectName={projectName(segment.entry.projectId)}
                      onPointerDown={onEntryDown}
                      onOpen={() => onOpen(segment.entry)}
                      onContextMenu={(x, y) => onContextMenu(segment.entry, x, y)}
                    />
                  );
                })}

                {/* Previews while dragging */}
                {drag?.kind === 'create' && drag.day === dayIndex && drag.moved && (
                  <Ghost top={drag.startMin} bottom={drag.endMin} hourHeight={hourHeight} label="New entry" />
                )}
                {drag?.kind === 'move' && drag.moved && drag.day === dayIndex && (
                  <Ghost
                    top={drag.startMin}
                    bottom={drag.startMin + drag.lengthMin}
                    hourHeight={hourHeight}
                    label={drag.entry.description}
                    color={drag.entry.projectColor}
                  />
                )}

                {isToday && (
                  <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: (nowMin / 60) * hourHeight }}>
                    <div className="relative h-0.5 bg-destructive">
                      <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-destructive" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

const Ghost = ({
  top,
  bottom,
  hourHeight,
  label,
  color,
}: {
  top: number;
  bottom: number;
  hourHeight: number;
  label: string;
  color?: string | null;
}) => (
  <div
    className="pointer-events-none absolute inset-x-1 z-30 rounded-md border-2 border-dashed px-2 py-1 text-xs shadow-lg"
    style={{
      top: (top / 60) * hourHeight,
      height: Math.max(18, ((bottom - top) / 60) * hourHeight),
      borderColor: color ? solid(color) : 'hsl(var(--primary))',
      backgroundColor: color ? tint(color, 0.3) : 'hsl(var(--primary) / 0.15)',
    }}
  >
    <p className="truncate font-semibold text-foreground">{label}</p>
    <p className="text-[11px] text-foreground/80">
      {timeLabel(top)} – {timeLabel(bottom)} · {compactDuration((bottom - top) * 60)}
    </p>
  </div>
);

const EntryBlock = ({
  segment,
  hourHeight,
  highlight,
  faded,
  projectName,
  onPointerDown,
  onOpen,
  onContextMenu,
}: {
  segment: Segment;
  hourHeight: number;
  highlight: boolean;
  faded: boolean;
  projectName: string | null;
  onPointerDown: (event: ReactPointerEvent, segment: Segment, resize?: boolean) => void;
  onOpen: () => void;
  onContextMenu: (x: number, y: number) => void;
}) => {
  const { entry, startMin, endMin, lane, lanes, indent } = segment;
  const inset = Math.min(indent, 3) * 14;
  const height = Math.max(16, ((endMin - startMin) / 60) * hourHeight - 2);
  const color = solid(entry.projectColor);
  const seconds = Math.round(((entry.end ?? new Date()).getTime() - entry.start.getTime()) / 1000);
  const roomy = height >= 44;
  const tall = height >= 70;
  const urgent = entry.priority === 'urgent' || entry.priority === 'high';
  const range = `${timeLabel(entry.start.getHours() * 60 + entry.start.getMinutes())} – ${
    entry.end ? timeLabel(entry.end.getHours() * 60 + entry.end.getMinutes()) : 'now'
  }`;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${entry.description}, ${range}, ${compactDuration(seconds)}${projectName ? `, ${projectName}` : ''}`}
      title={`${entry.description}\n${range} · ${compactDuration(seconds)}${projectName ? `\n${projectName}` : ''}${
        entry.linkedGoal ? `\nGoal: ${entry.linkedGoal}` : ''
      }${entry.running ? '\nRunning' : '\nDrag to move · drag the bottom edge to resize · right-click for more'}`}
      onPointerDown={(event) => onPointerDown(event, segment)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(event.clientX, event.clientY);
      }}
      className={cn(
        'group pointer-events-auto absolute z-[var(--z)] overflow-hidden rounded-md border border-l-[3px] text-left shadow-sm outline-none transition-[box-shadow,opacity] hover:z-40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring',
        entry.running ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing',
        highlight && 'animate-pulse ring-2 ring-primary',
        faded && 'opacity-25',
      )}
      style={{
        top: (startMin / 60) * hourHeight + 1,
        height,
        left: `calc(${inset}px + (100% - ${inset}px) * ${lane / lanes} + 2px)`,
        width: `calc((100% - ${inset}px) / ${lanes} - 4px)`,
        ['--z' as string]: 10 + Math.min(indent, 9),
        backgroundColor: tint(color, entry.running ? 0.3 : 0.2),
        borderColor: tint(color, 0.45),
        borderLeftColor: color,
      }}
    >
      <div className={cn('flex h-full flex-col px-1.5', roomy ? 'py-1' : 'justify-center')}>
        <div className="flex min-w-0 items-center gap-1">
          {entry.running && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-destructive" />}
          <span className={cn('min-w-0 flex-1 truncate font-semibold text-foreground', roomy ? 'text-xs' : 'text-[11px] leading-tight')}>
            {entry.description}
            {!roomy && <span className="ml-1 font-normal text-foreground/70">{compactDuration(seconds)}</span>}
          </span>
          {urgent && entry.priority && <Flag className={cn('h-3 w-3 shrink-0', PRIORITY_STYLE[entry.priority].text)} />}
        </div>
        {roomy && (
          <p className="truncate text-[11px] text-foreground/75">
            {range} · {compactDuration(seconds)}
          </p>
        )}
        {tall && (
          <div className="mt-auto flex min-w-0 items-center gap-1.5 pb-0.5 text-[10px] text-foreground/70">
            {projectName && <span className="truncate">{projectName}</span>}
            {entry.linkedGoal && <Target className="h-3 w-3 shrink-0 text-success" aria-label="Linked to a goal" />}
            {entry.billable && <DollarSign className="h-3 w-3 shrink-0 text-success" aria-label="Billable" />}
          </div>
        )}
      </div>
      {!entry.running && (
        <div
          aria-hidden="true"
          onPointerDown={(event) => onPointerDown(event, segment, true)}
          className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100"
        >
          <span className="mx-auto mt-0.5 block h-1 w-6 rounded-full bg-foreground/40" />
        </div>
      )}
    </div>
  );
};

