import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlarmClock, ArrowRight, Loader2, Moon, Sunrise, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useToast } from '../../hooks/use-toast';
import { MINUTE, at, hm, logMarker, saveSnooze, snoozeFor, type Tonight } from './sleepModel';
import { useSleep, type SleepState } from './useSleep';

const SNOOZES = [15, 30, 45];

/** What to say, depending on where in the night you are. */
const words = (plan: Tonight, now: Date) => {
  const goal = hm(plan.target);
  const wake = at(plan.wake);
  switch (plan.phase) {
    case 'asleep':
      return {
        kicker: `Signed off at ${at(plan.signOff!.start)}`,
        line: (
          <>
            About <b>{hm(plan.projected ?? 0)}</b> before {wake}. Sleep well.
          </>
        ),
        note: null,
      };
    case 'morning':
      return plan.lastNight?.slept != null
        ? {
            kicker: 'Good morning',
            line: (
              <>
                Last night you slept <b>{hm(plan.lastNight.slept)}</b>
                {plan.lastNight.slept >= plan.target ? ', the whole goal.' : `, ${hm(plan.target - plan.lastNight.slept)} under ${goal}.`}
              </>
            ),
            note: [
              plan.lastNight.signOff && plan.lastNight.wake ? `${at(plan.lastNight.signOff.start)} → ${at(plan.lastNight.wake.start)}` : '',
              plan.lastNight.napMinutes ? `${hm(plan.lastNight.napMinutes)} of naps included` : '',
              `tonight, lights out by ${at(plan.lightsOut)}`,
            ]
              .filter(Boolean)
              .join(' · '),
          }
        : {
            // Morning only starts from a logged wake-up, so here it's the bedtime that's missing.
            kicker: 'Good morning',
            line: (
              <>
                Tonight, lights out by <b>{at(plan.lightsOut)}</b> for {hm(plan.target)}.
              </>
            ),
            note: 'Last night has no sign-off, so it isn’t counted. Add your bedtime under Nights on the Sleep page.',
          };
    case 'late': {
      const cycle = plan.cycleTimes[0];
      return {
        kicker: 'Working late',
        line: (
          <>
            Sleep now and, with about {plan.latency} min to drift off, you’d get <b>{hm(plan.ifNow)}</b> before {wake}
            {plan.napped > 0 && <>, {hm(plan.ifNow + plan.napped)} with today’s nap</>}
            {plan.shortBy > 0 ? <>, {hm(plan.shortBy)} under your {goal}.</> : '.'}
          </>
        ),
        note:
          plan.ifNow <= 0
            ? 'Your usual wake-up has passed. Change it below if today is different.'
            : cycle && cycle.at.getTime() - now.getTime() < 30 * MINUTE
              ? `Or lights out at ${at(cycle.at)} to wake at the end of a sleep cycle (${cycle.cycles} cycles).`
              : 'Every 15 minutes you stay up now comes straight off that.',
      };
    }
    case 'evening': {
      const left = Math.round((plan.lightsOut.getTime() - now.getTime()) / MINUTE);
      return {
        kicker: 'Wind down',
        line: (
          <>
            Lights out in <b>{hm(left)}</b>, at {at(plan.lightsOut)}, for your full {goal} before {wake}.
          </>
        ),
        note: plan.napped
          ? `You napped ${hm(plan.napped)} today, already counted toward tonight's ${goal}.`
          : 'Good moment to park what is open and write down the first thing for tomorrow.',
      };
    }
    default:
      return {
        kicker: 'Tonight',
        line: (
          <>
            Lights out by <b>{at(plan.lightsOut)}</b> for {goal} before {wake}.
          </>
        ),
        note:
          [
            plan.lastNight?.slept != null ? `Last night: ${hm(plan.lastNight.slept)}.` : '',
            plan.napped ? `Napped ${hm(plan.napped)} today; it counts toward tonight.` : '',
          ]
            .filter(Boolean)
            .join(' ') || null,
      };
  }
};

/**
 * Tonight at a glance: when to sleep for the goal, what staying up costs, and
 * the sign-off / wake-up buttons, with a snooze on sign-off.
 */
export const SleepCard = ({ sleep, compact = false }: { sleep?: SleepState; compact?: boolean }) =>
  sleep ? <SleepCardBody sleep={sleep} compact={compact} /> : <OwnSleepCard compact={compact} />;

const OwnSleepCard = ({ compact }: { compact: boolean }) => <SleepCardBody sleep={useSleep()} compact={compact} />;

const SleepCardBody = ({ sleep, compact }: { sleep: SleepState; compact: boolean }) => {
  const { tonight: plan, snooze, markers, now } = sleep;
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const text = words(plan, now);
  const snoozeAt = snooze ? new Date(snooze.at) : null;
  const snoozeLeft = snoozeAt ? Math.max(0, Math.round((snoozeAt.getTime() - now.getTime()) / MINUTE)) : 0;

  const run = async (key: string, task: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await task();
      toast({ title: done });
    } catch (error) {
      toast({ title: 'Couldn’t save that', description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const signOffNow = () =>
    run(
      'off',
      async () => {
        saveSnooze(null);
        await logMarker('Sign-off', new Date(), markers);
      },
      'Signed off. Sleep well.',
    );

  const wakeNow = () => run('wake', () => logMarker('Wake-up', new Date(), markers), 'Good morning. Wake-up logged.');

  const loggedWakeToday = markers.some(
    (entry) => entry.description === 'Wake-up' && entry.start.toDateString() === now.toDateString(),
  );
  const showWake = plan.phase === 'asleep' || ((plan.phase === 'morning' || plan.phase === 'day') && !loggedWakeToday);
  const showSignOff = plan.phase !== 'asleep' && plan.phase !== 'morning';

  return (
    <section
      className={cn(
        'relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card',
        compact ? 'p-4' : 'p-5 sm:p-6',
      )}
      aria-label="Sleep"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {plan.phase === 'morning' ? <Sunrise className="h-3.5 w-3.5 text-[#e9b872]" /> : <Moon className="h-3.5 w-3.5 text-[#e9c98a]" />}
          {text.kicker}
        </p>
        {compact && (
          <Link to="/sleep" className="inline-flex items-center gap-0.5 text-xs font-medium text-muted-foreground hover:text-foreground">
            Week <ArrowRight className="h-3 w-3" />
          </Link>
        )}
      </div>

      <p className={cn('mt-2 leading-snug text-foreground [&_b]:font-semibold [&_b]:tabular-nums', compact ? 'text-sm' : 'text-base sm:text-lg')}>
        {text.line}
      </p>
      {text.note && <p className="mt-1 text-xs text-muted-foreground">{text.note}</p>}

      {!compact && (plan.phase === 'day' || plan.phase === 'evening') && plan.cycleTimes.length > 0 && (
        <div className="mt-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Or end on a full sleep cycle</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {plan.cycleTimes.map((option) => (
              <li
                key={option.cycles}
                className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground"
                title={`${option.cycles} cycles of 90 minutes, plus ${plan.latency} min to fall asleep`}
              >
                <span className="font-semibold tabular-nums text-foreground">{at(option.at)}</span> · {option.cycles} cycles, {hm(option.cycles * 90)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <NightBar plan={plan} now={now} snoozeAt={snoozeAt} />

      {snoozeAt ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#e9c98a]/30 bg-[#e9c98a]/[0.07] px-3 py-2">
          <AlarmClock className="h-4 w-4 shrink-0 text-[#e9c98a]" />
          <p className="min-w-0 flex-1 text-sm text-foreground">
            Signing off at <b className="tabular-nums">{at(snoozeAt)}</b>
            <span className="text-muted-foreground"> · {snoozeLeft > 0 ? `in ${hm(snoozeLeft)}` : 'in under a minute'}</span>
          </p>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => snoozeFor(15, snoozeAt)} className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
              +15m
            </button>
            <button type="button" onClick={() => void signOffNow()} className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90">
              Now
            </button>
            <button type="button" onClick={() => saveSnooze(null)} aria-label="Cancel the snooze" className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {showSignOff && (
            <div className="flex items-stretch overflow-hidden rounded-xl border border-border">
              <button
                type="button"
                onClick={() => void signOffNow()}
                disabled={busy !== null}
                className="inline-flex items-center gap-1.5 bg-[#1d2147] px-3 py-2 text-sm font-medium text-[#f3e3bd] transition-colors hover:bg-[#262b5c] disabled:opacity-60"
              >
                {busy === 'off' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Moon className="h-4 w-4" />}
                Sign off
              </button>
              <span className="flex items-center border-l border-border bg-card pl-2 text-[11px] text-muted-foreground">in</span>
              {SNOOZES.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => {
                    snoozeFor(minutes);
                    toast({ title: `Signing off at ${at(new Date(Date.now() + minutes * MINUTE))}`, description: 'It logs itself then. If you’re still up, you’ll be asked.' });
                  }}
                  className="bg-card px-2 text-xs font-medium tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  title={`Sign off automatically in ${minutes} minutes`}
                >
                  {minutes}m
                </button>
              ))}
            </div>
          )}
          {plan.phase === 'asleep' && (
            <button
              type="button"
              onClick={() => void signOffNow()}
              disabled={busy !== null}
              className="rounded-xl border border-border px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              Still up · move to now
            </button>
          )}
          {showWake && (
            <button
              type="button"
              onClick={() => void wakeNow()}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-60"
            >
              {busy === 'wake' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sunrise className="h-4 w-4 text-[#e9b872]" />}
              I’m up
            </button>
          )}
        </div>
      )}
    </section>
  );
};

/**
 * The night drawn as one strip: the window that gets you the whole goal, the
 * alarm, where you are now, and the stretch you'll actually get.
 */
const NightBar = ({ plan, now, snoozeAt }: { plan: Tonight; now: Date; snoozeAt: Date | null }) => {
  const planning = plan.phase === 'day';
  const from = planning
    ? plan.lightsOut.getTime() - 3 * 60 * MINUTE
    : Math.min(plan.lightsOut.getTime() - 3 * 60 * MINUTE, now.getTime() - 30 * MINUTE);
  const to = plan.wake.getTime() + 60 * MINUTE;
  if (plan.phase === 'morning' || now.getTime() > to) return null;
  const pos = (time: number) => `${Math.min(100, Math.max(0, ((time - from) / (to - from)) * 100))}%`;
  const bedtime = plan.signOff?.start.getTime() ?? snoozeAt?.getTime() ?? null;
  const asleepFrom = bedtime ?? now.getTime();
  const ticks: number[] = [];
  for (let t = Math.ceil(from / (60 * MINUTE)) * 60 * MINUTE; t <= to; t += 60 * MINUTE) ticks.push(t);

  return (
    <div className="mt-4" aria-hidden="true">
      <div className="relative h-8 overflow-hidden rounded-lg bg-gradient-to-r from-muted/40 via-[#1d2147]/50 to-[#e9b872]/10">
        {/* the whole-goal window */}
        <div
          className="absolute inset-y-0 border-x border-dashed border-[#e9c98a]/40 bg-[#e9c98a]/[0.06]"
          style={{ left: pos(plan.lightsOut.getTime()), right: `calc(100% - ${pos(plan.wake.getTime())})` }}
        />
        {/* what you'd get (by day, the plan itself) */}
        <div
          className={cn('absolute inset-y-2 rounded-full', bedtime ? 'bg-[#e9c98a]/70' : 'bg-[#e9c98a]/30')}
          style={{
            left: pos(planning ? plan.lightsOut.getTime() + plan.latency * MINUTE : asleepFrom + plan.latency * MINUTE),
            right: `calc(100% - ${pos(plan.wake.getTime())})`,
          }}
        />
        {ticks.map((t) => (
          <span key={t} className="absolute bottom-0 h-1.5 w-px bg-foreground/15" style={{ left: pos(t) }} />
        ))}
        {!planning && now.getTime() >= from && now.getTime() <= to && (
          <span className="absolute inset-y-0 w-0.5 bg-foreground/80" style={{ left: pos(now.getTime()) }} />
        )}
      </div>
      <div className="relative mt-1 h-4 text-[10px] tabular-nums text-muted-foreground">
        <span className="absolute -translate-x-1/2" style={{ left: pos(plan.lightsOut.getTime()) }}>
          {at(plan.lightsOut)}
        </span>
        <span className="absolute -translate-x-1/2 text-[#e9b872]" style={{ left: pos(plan.wake.getTime()) }}>
          {at(plan.wake)}
        </span>
      </div>
    </div>
  );
};
