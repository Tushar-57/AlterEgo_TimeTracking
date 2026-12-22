import { useMemo } from 'react';
import { addDays } from '../TimeTracker/timerData';
import { hm, type Night } from './sleepModel';

const W = 720;
const BASE = 236;
const TOP = 26;
const COL = 68;
/** Pixels per hour of sleep; ten hours fills the frame. */
const PX = (BASE - TOP) / 10;

const SKY_TOP = '#0b0e26';
const MOON = '#f3e3bd';
const GOLD = '#e9c98a';

/** Small, fast, seeded: the same night always gets the same stars. */
const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** An arched window: straight sides, round top. */
const arch = (x: number, top: number, width: number, bottom: number) => {
  const r = width / 2;
  const shoulder = Math.min(bottom, top + r);
  return `M ${x} ${bottom} L ${x} ${shoulder} A ${r} ${r} 0 0 1 ${x + width} ${shoulder} L ${x + width} ${bottom} Z`;
};

type Column = {
  evening: Date;
  label: string;
  night: Night | null;
  /** Minutes drawn: what you slept, or what tonight is on course for. */
  minutes: number | null;
  pending: boolean;
};

/**
 * The week drawn as seven windows onto the night. A taller window is a longer
 * night; the moon in it fills as the night gets closer to your goal; the
 * dashed horizon is the goal itself.
 */
/** The native tooltip for one window: the night's times and how it did. */
const tip = (column: Column, target: number) => {
  const day = column.evening.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const { night, minutes } = column;
  if (minutes == null)
    return `${day}: no sign-off logged${night?.wake ? `, up at ${clockShort(night.wake.start)}` : ''}${night?.napMinutes ? `, ${hm(night.napMinutes)} napped` : ''}`;
  if (column.pending) return `Tonight: about ${hm(minutes)} if you're asleep soon`;
  const span = night?.signOff && night.wake ? `${clockShort(night.signOff.start)} → ${clockShort(night.wake.start)}, ` : '';
  const gap = minutes >= target ? 'at your goal' : `${hm(target - minutes)} short`;
  const naps = night?.napMinutes ? ` (${hm(night.napMinutes)} of it napping)` : '';
  return `${day}: ${span}${hm(minutes)} asleep${naps}, ${gap}`;
};

export const WeekOfNights = ({
  nights,
  lastEvening,
  target,
  latency,
  projected,
}: {
  nights: Night[];
  /** The evening of the right-most window. */
  lastEvening: Date;
  target: number;
  latency: number;
  /** Tonight's projected minutes, once you've signed off. */
  projected: number | null;
}) => {
  const columns = useMemo<Column[]>(() => {
    const byEvening = new Map(nights.map((night) => [night.evening.getTime(), night]));
    return Array.from({ length: 7 }, (_, index) => {
      const evening = addDays(lastEvening, index - 6);
      const night = byEvening.get(evening.getTime()) ?? null;
      const isLast = index === 6;
      const pending = isLast && night?.slept == null && projected != null;
      return {
        evening,
        label: evening.toLocaleDateString(undefined, { weekday: 'short' }),
        night,
        minutes: night?.slept ?? (pending ? projected : null),
        pending,
      };
    });
  }, [nights, lastEvening, projected]);

  const gap = (W - columns.length * COL) / (columns.length + 1);
  const goalY = BASE - (target / 60) * PX;

  return (
    <svg viewBox={`0 0 ${W} 292`} className="block h-auto w-full" role="img" aria-label={summary(columns, target)}>
      <defs>
        <linearGradient id="won-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={SKY_TOP} />
          <stop offset="0.55" stopColor="#1b2152" />
          <stop offset="0.9" stopColor="#3a3168" />
          <stop offset="1" stopColor="#8a5a4a" />
        </linearGradient>
        <linearGradient id="won-sky-short" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={SKY_TOP} />
          <stop offset="0.7" stopColor="#1a1d3f" />
          <stop offset="1" stopColor="#3b2a45" />
        </linearGradient>
        <radialGradient id="won-glow">
          <stop offset="0" stopColor={MOON} stopOpacity="0.35" />
          <stop offset="1" stopColor={MOON} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* faint hour rules, like ruled paper behind the windows */}
      {[2, 4, 6, 8, 10].map((hours) => (
        <g key={hours}>
          <line x1={8} x2={W - 8} y1={BASE - hours * PX} y2={BASE - hours * PX} stroke="#ffffff" strokeOpacity="0.04" />
          <text x={10} y={BASE - hours * PX - 4} fontSize="9" fill="#ffffff" fillOpacity="0.22">
            {hours}h
          </text>
        </g>
      ))}

      {columns.map((column, index) => {
        const x = gap + index * (COL + gap);
        const cx = x + COL / 2;
        if (column.minutes == null) {
          const ghostTop = goalY;
          return (
            <g key={column.evening.getTime()}>
              <title>{tip(column, target)}</title>
              <path d={arch(x, ghostTop, COL, BASE)} fill="none" stroke="#ffffff" strokeOpacity="0.12" strokeDasharray="3 5" />
              <text x={cx} y={BASE - 14} textAnchor="middle" fontSize="11" fill="#ffffff" fillOpacity="0.28">
                {column.night?.napMinutes
                  ? `${hm(column.night.napMinutes)} nap`
                  : column.night?.wake
                    ? 'woke ' + clockShort(column.night.wake.start)
                    : 'no log'}
              </text>
              <Caption cx={cx} label={column.label} value="—" met={false} />
            </g>
          );
        }
        const minutes = column.minutes;
        const top = Math.max(TOP, BASE - (minutes / 60) * PX);
        const met = minutes >= target;
        const ratio = Math.min(1, minutes / target);
        const random = rng(column.evening.getTime() / 86_400_000);
        const stars = Array.from({ length: Math.round(6 + (minutes / 60) * 2.2) }, () => ({
          x: x + 6 + random() * (COL - 12),
          y: top + COL * 0.42 + random() * Math.max(4, BASE - top - COL * 0.42 - 14),
          r: 0.5 + random() * 1.1,
          o: 0.25 + random() * 0.6,
        }));
        const moonY = top + Math.min(26, (BASE - top) / 2);
        const clip = `won-moon-${index}`;
        const windowClip = `won-window-${index}`;
        return (
          <g key={column.evening.getTime()} opacity={column.pending ? 0.6 : 1}>
            <title>{tip(column, target)}</title>
            <clipPath id={windowClip}>
              <path d={arch(x, top, COL, BASE)} />
            </clipPath>
            <path d={arch(x, top, COL, BASE)} fill={`url(#${met ? 'won-sky' : 'won-sky-short'})`} />
            <g clipPath={`url(#${windowClip})`}>
              {stars.map((star, i) => (
                <circle key={i} cx={star.x} cy={star.y} r={star.r} fill="#ffffff" opacity={star.o} />
              ))}
              {met && <circle cx={cx} cy={moonY} r={24} fill="url(#won-glow)" />}
            </g>
            <path
              d={arch(x, top, COL, BASE)}
              fill="none"
              stroke={met ? GOLD : '#ffffff'}
              strokeOpacity={met ? 0.55 : 0.14}
              strokeDasharray={column.pending ? '4 4' : undefined}
            />
            {/* the moon: dark until the goal is met, then full */}
            <clipPath id={clip}>
              <circle cx={cx} cy={moonY} r={9} />
            </clipPath>
            <circle cx={cx} cy={moonY} r={9} fill={MOON} opacity={0.95} />
            <circle cx={cx + 18 * ratio} cy={moonY} r={9} fill="#121638" clipPath={`url(#${clip})`} />
            <circle cx={cx} cy={moonY} r={9} fill="none" stroke={MOON} strokeOpacity="0.35" strokeWidth="0.75" />
            {column.night?.napMinutes ? (
              <text x={cx} y={BASE - (column.night.signOff ? 22 : 8)} textAnchor="middle" fontSize="9.5" fill={GOLD} fillOpacity="0.75" className="tabular-nums">
                +{hm(column.night.napMinutes)} nap
              </text>
            ) : null}
            {column.night?.signOff && (
              <text x={cx} y={BASE - 8} textAnchor="middle" fontSize="9.5" fill="#ffffff" fillOpacity="0.5" className="tabular-nums">
                {clockShort(column.night.signOff.start)}
              </text>
            )}
            <Caption cx={cx} label={column.pending ? 'Tonight' : column.label} value={hm(minutes)} met={met} />
          </g>
        );
      })}

      {/* the goal as a horizon */}
      <line x1={8} x2={W - 8} y1={goalY} y2={goalY} stroke={GOLD} strokeOpacity="0.55" strokeDasharray="2 6" strokeLinecap="round" />
      <text x={W - 10} y={goalY - 6} textAnchor="end" fontSize="10" fill={GOLD} fillOpacity="0.8">
        goal {hm(target)}
      </text>

      <line x1={8} x2={W - 8} y1={BASE} y2={BASE} stroke="#ffffff" strokeOpacity="0.18" />
      <title>{`Sleep counts ${latency} min to fall asleep after sign-off.`}</title>
    </svg>
  );
};

const Caption = ({ cx, label, value, met }: { cx: number; label: string; value: string; met: boolean }) => (
  <g>
    <text x={cx} y={BASE + 20} textAnchor="middle" fontSize="11" fill="#ffffff" fillOpacity="0.55" style={{ letterSpacing: '0.06em' }}>
      {label.toUpperCase()}
    </text>
    <text x={cx} y={BASE + 40} textAnchor="middle" fontSize="15" fontWeight={600} fill={met ? GOLD : '#ffffff'} fillOpacity={met ? 1 : 0.85} className="tabular-nums">
      {value}
    </text>
  </g>
);

const clockShort = (date: Date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?(AM|PM)$/i, (m) => m.trim().toLowerCase()[0]);

const summary = (columns: Column[], target: number) => {
  const known = columns.filter((column) => column.minutes != null && !column.pending);
  if (!known.length) return 'No nights logged this week.';
  const average = known.reduce((sum, column) => sum + (column.minutes ?? 0), 0) / known.length;
  const met = known.filter((column) => (column.minutes ?? 0) >= target).length;
  return `Week of nights: ${known.length} logged, average ${hm(average)}, ${met} at your ${hm(target)} goal.`;
};
