import { useMemo, useState, type ReactNode } from 'react';
import {
  Bell,
  BookOpen,
  Brain,
  CalendarDays,
  Globe2,
  HeartPulse,
  ListChecks,
  Loader2,
  Minus,
  Moon,
  Plus,
  Save,
  Sun,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../../lib/utils';

/** The editable part of the profile. Mirrors ProfilePage's FormState. */
export type SetupForm = {
  role: string;
  preferredTone: string;
  mentorStyle: string;
  coachCommunicationStyle: string;
  coachChallengeLevel: number;
  coachAccountabilityMode: string;
  coachDecisionStyle: string;
  productivityFocusStyle: string;
  productivityDeepWorkTargetMinutes: number;
  productivityPlanningCadence: string;
  productivityPrioritySystem: string;
  healthSleepTargetHours: number;
  healthMovementGoalMinutes: number;
  healthStressApproach: string;
  healthNutritionStyle: string;
  financeBudgetCadence: string;
  financeSavingsPriority: string;
  financeRiskProfile: string;
  financeSpendingGuardrailPercent: number;
  journalReflectionFrequency: string;
  journalReflectionDepth: string;
  journalGratitudeMode: string;
  timezone: string;
  workStart: string;
  workEnd: string;
  dndStart: string;
  dndEnd: string;
  checkInTime: string;
  checkInFrequency: 'daily' | 'weekly' | 'biweekly';
  remindersEnabled: boolean;
  calendarSync: boolean;
  taskManagementSync: boolean;
};

type Option = readonly [value: string, label: string];

// The server keeps these as free text. These are the common answers; anything
// else someone typed is kept and shown as its own chip.
const OPTIONS = {
  role: ['Student', 'Developer', 'Designer', 'Founder', 'Manager', 'Freelancer', 'Researcher', 'Writer'],
  tone: [['Encouraging', 'Encouraging'], ['Friendly', 'Friendly'], ['Direct', 'Direct'], ['Calm', 'Calm'], ['Playful', 'Playful']],
  mentor: [['Friendly', 'Friendly'], ['Wise', 'Wise mentor'], ['Coach', 'Sports coach'], ['Analytical', 'Analyst'], ['Cheerleader', 'Cheerleader']],
  message: [['adaptive', 'Adapts to me'], ['concise', 'Short and to the point'], ['detailed', 'Explains things'], ['socratic', 'Asks me questions']],
  accountability: [['gentle', 'Gentle nudges'], ['balanced', 'Balanced'], ['strict', 'Holds me to it']],
  decision: [['data-driven', 'Show me the numbers'], ['intuitive', 'Trust my gut'], ['values-led', 'What matters most'], ['balanced', 'A bit of each']],
  focus: [['deep-work', 'Long deep-work blocks'], ['pomodoro', 'Short sprints'], ['time-blocking', 'Time-blocked day'], ['flexible', 'Go with the flow']],
  cadence: [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']],
  priority: [['impact-first', 'Biggest impact first'], ['deadline-first', 'Nearest deadline first'], ['eisenhower', 'Urgent vs important'], ['energy-based', 'Match my energy']],
  stress: [['mindfulness', 'Breathing / mindfulness'], ['movement', 'Move my body'], ['journaling', 'Write it out'], ['talking', 'Talk it through'], ['breaks', 'Step away']],
  nutrition: [['balanced', 'Balanced'], ['high-protein', 'High protein'], ['plant-based', 'Plant-based'], ['flexible', 'No rules']],
  budget: [['weekly', 'Weekly'], ['biweekly', 'Every two weeks'], ['monthly', 'Monthly']],
  savings: [['steady', 'Steady saving'], ['emergency-first', 'Safety net first'], ['aggressive', 'Save hard'], ['flexible', 'When I can']],
  risk: [['conservative', 'Careful'], ['moderate', 'Moderate'], ['aggressive', 'Bold']],
  reflect: [['daily', 'Daily'], ['few-times-weekly', 'A few times a week'], ['weekly', 'Weekly']],
  depth: [['light', 'A line or two'], ['balanced', 'A short entry'], ['deep', 'Go deep']],
  gratitude: [['3-things', 'Three good things'], ['1-thing', 'One good thing'], ['free-form', 'Free writing'], ['off', 'Skip it']],
} as const;

const pretty = (value: string) => value.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

const minutesLabel = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
};

type Props = {
  form: SetupForm;
  dirty: boolean;
  saving: boolean;
  onChange: (patch: Partial<SetupForm>) => void;
  onSave: () => void;
  onDiscard: () => void;
};

/**
 * Profile setup as choices instead of blank boxes: every answer is a tap, a
 * slider or a stepper, and a save bar appears only once something changed.
 */
export const ProfileSetup = ({ form, dirty, saving, onChange, onSave, onDiscard }: Props) => {
  const timezones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
    } catch {
      return [];
    }
  }, []);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
      className="space-y-4"
    >
      <Section icon={UserRound} title="About you" hint="Shapes the examples and the advice you get.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Labelled label="What you do">
            <input
              value={form.role}
              onChange={(event) => onChange({ role: event.target.value })}
              list="profile-roles"
              required
              placeholder="Developer"
              className={inputClass}
            />
            <datalist id="profile-roles">
              {OPTIONS.role.map((role) => (
                <option key={role} value={role} />
              ))}
            </datalist>
          </Labelled>
          <Labelled label="Timezone" icon={Globe2}>
            <input
              value={form.timezone}
              onChange={(event) => onChange({ timezone: event.target.value })}
              list="profile-timezones"
              placeholder="America/Toronto"
              className={inputClass}
            />
            <datalist id="profile-timezones">
              {timezones.map((zone) => (
                <option key={zone} value={zone} />
              ))}
            </datalist>
          </Labelled>
        </div>
      </Section>

      <Section icon={Sun} title="Your day" hint="When you work, when to leave you alone, and when to check in.">
        <DayBar form={form} />
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Labelled label="Work hours">
            <TimeRange start={form.workStart} end={form.workEnd} onStart={(workStart) => onChange({ workStart })} onEnd={(workEnd) => onChange({ workEnd })} />
          </Labelled>
          <Labelled label="Quiet hours" icon={Moon}>
            <TimeRange start={form.dndStart} end={form.dndEnd} onStart={(dndStart) => onChange({ dndStart })} onEnd={(dndEnd) => onChange({ dndEnd })} />
          </Labelled>
          <Labelled label="Check in">
            <div className="flex items-center gap-2">
              <input type="time" value={form.checkInTime} onChange={(event) => onChange({ checkInTime: event.target.value })} className={cn(inputClass, 'w-auto')} />
              <Choices
                compact
                value={form.checkInFrequency}
                options={[
                  ['daily', 'Daily'],
                  ['weekly', 'Weekly'],
                  ['biweekly', '2 weeks'],
                ]}
                onChange={(value) => onChange({ checkInFrequency: value as SetupForm['checkInFrequency'] })}
                allowOther={false}
              />
            </div>
          </Labelled>
        </div>
      </Section>

      <Section icon={Brain} title="How your alter ego treats you" hint="Its voice, how hard it pushes, and how it helps you choose.">
        <div className="space-y-4">
          <Labelled label="Tone">
            <Choices value={form.preferredTone} options={OPTIONS.tone} onChange={(preferredTone) => onChange({ preferredTone })} />
          </Labelled>
          <Labelled label="Mentor style">
            <Choices value={form.mentorStyle} options={OPTIONS.mentor} onChange={(mentorStyle) => onChange({ mentorStyle })} />
          </Labelled>
          <Labelled label="Messages">
            <Choices value={form.coachCommunicationStyle} options={OPTIONS.message} onChange={(coachCommunicationStyle) => onChange({ coachCommunicationStyle })} />
          </Labelled>
          <Labelled label={`Challenge · ${form.coachChallengeLevel} of 10`}>
            <Slider
              value={form.coachChallengeLevel}
              min={1}
              max={10}
              onChange={(coachChallengeLevel) => onChange({ coachChallengeLevel })}
              left="Gentle"
              right="Tough"
            />
          </Labelled>
          <div className="grid gap-4 lg:grid-cols-2">
            <Labelled label="Accountability">
              <Choices value={form.coachAccountabilityMode} options={OPTIONS.accountability} onChange={(coachAccountabilityMode) => onChange({ coachAccountabilityMode })} />
            </Labelled>
            <Labelled label="When you decide">
              <Choices value={form.coachDecisionStyle} options={OPTIONS.decision} onChange={(coachDecisionStyle) => onChange({ coachDecisionStyle })} />
            </Labelled>
          </div>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section icon={ListChecks} title="Focus and planning">
          <div className="space-y-4">
            <Labelled label="How you focus">
              <Choices value={form.productivityFocusStyle} options={OPTIONS.focus} onChange={(productivityFocusStyle) => onChange({ productivityFocusStyle })} />
            </Labelled>
            <Labelled label="Deep work a day">
              <Stepper
                value={form.productivityDeepWorkTargetMinutes}
                step={15}
                min={0}
                max={720}
                display={minutesLabel}
                onChange={(productivityDeepWorkTargetMinutes) => onChange({ productivityDeepWorkTargetMinutes })}
              />
            </Labelled>
            <Labelled label="How often you plan">
              <Choices value={form.productivityPlanningCadence} options={OPTIONS.cadence} onChange={(productivityPlanningCadence) => onChange({ productivityPlanningCadence })} />
            </Labelled>
            <Labelled label="What comes first">
              <Choices value={form.productivityPrioritySystem} options={OPTIONS.priority} onChange={(productivityPrioritySystem) => onChange({ productivityPrioritySystem })} />
            </Labelled>
          </div>
        </Section>

        <Section icon={HeartPulse} title="Health">
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Labelled label="Sleep">
                <Stepper
                  value={form.healthSleepTargetHours}
                  step={0.5}
                  min={0}
                  max={14}
                  display={(value) => `${value}h`}
                  onChange={(healthSleepTargetHours) => onChange({ healthSleepTargetHours })}
                />
              </Labelled>
              <Labelled label="Movement">
                <Stepper
                  value={form.healthMovementGoalMinutes}
                  step={5}
                  min={0}
                  max={300}
                  display={minutesLabel}
                  onChange={(healthMovementGoalMinutes) => onChange({ healthMovementGoalMinutes })}
                />
              </Labelled>
            </div>
            <Labelled label="When things get heavy">
              <Choices value={form.healthStressApproach} options={OPTIONS.stress} onChange={(healthStressApproach) => onChange({ healthStressApproach })} />
            </Labelled>
            <Labelled label="How you eat">
              <Choices value={form.healthNutritionStyle} options={OPTIONS.nutrition} onChange={(healthNutritionStyle) => onChange({ healthNutritionStyle })} />
            </Labelled>
          </div>
        </Section>

        <Section icon={Wallet} title="Money">
          <div className="space-y-4">
            <Labelled label="Budget check">
              <Choices value={form.financeBudgetCadence} options={OPTIONS.budget} onChange={(financeBudgetCadence) => onChange({ financeBudgetCadence })} />
            </Labelled>
            <Labelled label="Saving">
              <Choices value={form.financeSavingsPriority} options={OPTIONS.savings} onChange={(financeSavingsPriority) => onChange({ financeSavingsPriority })} />
            </Labelled>
            <Labelled label="Risk">
              <Choices value={form.financeRiskProfile} options={OPTIONS.risk} onChange={(financeRiskProfile) => onChange({ financeRiskProfile })} />
            </Labelled>
            <Labelled label={`Warn me at ${form.financeSpendingGuardrailPercent}% of budget`}>
              <Slider
                value={form.financeSpendingGuardrailPercent}
                min={0}
                max={100}
                step={5}
                onChange={(financeSpendingGuardrailPercent) => onChange({ financeSpendingGuardrailPercent })}
                left="0%"
                right="100%"
              />
            </Labelled>
          </div>
        </Section>

        <Section icon={BookOpen} title="Reflection">
          <div className="space-y-4">
            <Labelled label="How often">
              <Choices value={form.journalReflectionFrequency} options={OPTIONS.reflect} onChange={(journalReflectionFrequency) => onChange({ journalReflectionFrequency })} />
            </Labelled>
            <Labelled label="How much">
              <Choices value={form.journalReflectionDepth} options={OPTIONS.depth} onChange={(journalReflectionDepth) => onChange({ journalReflectionDepth })} />
            </Labelled>
            <Labelled label="Gratitude">
              <Choices value={form.journalGratitudeMode} options={OPTIONS.gratitude} onChange={(journalGratitudeMode) => onChange({ journalGratitudeMode })} />
            </Labelled>
          </div>
        </Section>
      </div>

      <Section icon={Bell} title="Reminders and sync">
        <div className="grid gap-2 sm:grid-cols-3">
          <Toggle icon={Bell} label="Reminders" hint="Check-ins and nudges" checked={form.remindersEnabled} onChange={(remindersEnabled) => onChange({ remindersEnabled })} />
          <Toggle icon={CalendarDays} label="Calendar sync" hint="Share your calendar" checked={form.calendarSync} onChange={(calendarSync) => onChange({ calendarSync })} />
          <Toggle icon={ListChecks} label="Task sync" hint="Share your tasks" checked={form.taskManagementSync} onChange={(taskManagementSync) => onChange({ taskManagementSync })} />
        </div>
      </Section>

      {dirty && (
        <div className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-20 md:bottom-4">
          <div className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-primary/40 bg-popover/95 px-4 py-3 shadow-2xl backdrop-blur animate-in fade-in-0 slide-in-from-bottom-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
            <p className="min-w-0 flex-1 text-sm text-foreground">
              Unsaved changes
              <span className="hidden text-muted-foreground sm:inline"> · they change how your alter ego answers</span>
            </p>
            <button type="button" onClick={onDiscard} disabled={saving} className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
              Discard
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save
            </button>
          </div>
        </div>
      )}
    </form>
  );
};

// ---------- pieces ----------

const inputClass =
  'h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30';

const Section = ({ icon: Icon, title, hint, children }: { icon: LucideIcon; title: string; hint?: string; children: ReactNode }) => (
  <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="mb-4 flex items-start gap-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
    {children}
  </section>
);

const Labelled = ({ label, icon: Icon, children }: { label: string; icon?: LucideIcon; children: ReactNode }) => (
  <div className="space-y-1.5">
    <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
      {Icon && <Icon className="h-3.5 w-3.5" />}
      {label}
    </p>
    {children}
  </div>
);

const Choices = ({
  value,
  options,
  onChange,
  allowOther = true,
  compact = false,
}: {
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  allowOther?: boolean;
  compact?: boolean;
}) => {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const known = options.some(([option]) => option.toLowerCase() === value.toLowerCase());
  const list: Option[] = [...options];
  if (value && !known) list.push([value, pretty(value)]);

  return (
    <div role="radiogroup" className="flex flex-wrap gap-1.5">
      {list.map(([option, label]) => {
        const on = option.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option)}
            className={cn(
              'rounded-full border text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5',
              on ? 'border-primary bg-primary/15 font-medium text-primary' : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
            )}
          >
            {label}
          </button>
        );
      })}
      {allowOther &&
        (typing ? (
          <input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (draft.trim()) onChange(draft.trim());
                setTyping(false);
                setDraft('');
              } else if (event.key === 'Escape') {
                setTyping(false);
                setDraft('');
              }
            }}
            onBlur={() => {
              if (draft.trim()) onChange(draft.trim());
              setTyping(false);
              setDraft('');
            }}
            placeholder="Your own words"
            className="h-8 w-40 rounded-full border border-primary/50 bg-background px-3 text-sm text-foreground outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => setTyping(true)}
            className="rounded-full border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground hover:border-primary/40 hover:text-foreground"
          >
            Other…
          </button>
        ))}
    </div>
  );
};

const Slider = ({
  value,
  min,
  max,
  step = 1,
  left,
  right,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  left: string;
  right: string;
  onChange: (value: number) => void;
}) => (
  <div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
      className="w-full accent-[hsl(var(--primary))]"
    />
    <div className="flex justify-between text-[11px] text-muted-foreground">
      <span>{left}</span>
      <span>{right}</span>
    </div>
  </div>
);

const Stepper = ({
  value,
  step,
  min,
  max,
  display,
  onChange,
}: {
  value: number;
  step: number;
  min: number;
  max: number;
  display: (value: number) => string;
  onChange: (value: number) => void;
}) => (
  <div className="inline-flex h-10 items-center rounded-xl border border-border bg-background">
    <button
      type="button"
      aria-label="Less"
      disabled={value <= min}
      onClick={() => onChange(Math.max(min, +(value - step).toFixed(2)))}
      className="grid h-full w-9 place-items-center rounded-l-xl text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
    >
      <Minus className="h-4 w-4" />
    </button>
    <span className="min-w-[4.5rem] text-center text-sm font-semibold tabular-nums text-foreground">{display(value)}</span>
    <button
      type="button"
      aria-label="More"
      disabled={value >= max}
      onClick={() => onChange(Math.min(max, +(value + step).toFixed(2)))}
      className="grid h-full w-9 place-items-center rounded-r-xl text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
    >
      <Plus className="h-4 w-4" />
    </button>
  </div>
);

const TimeRange = ({ start, end, onStart, onEnd }: { start: string; end: string; onStart: (v: string) => void; onEnd: (v: string) => void }) => (
  <div className="flex items-center gap-2">
    <input type="time" value={start} onChange={(event) => onStart(event.target.value)} className={cn(inputClass, 'min-w-0')} aria-label="From" />
    <span className="text-muted-foreground">–</span>
    <input type="time" value={end} onChange={(event) => onEnd(event.target.value)} className={cn(inputClass, 'min-w-0')} aria-label="Until" />
  </div>
);

const Toggle = ({
  icon: Icon,
  label,
  hint,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-3 text-left transition-colors hover:bg-accent/40"
  >
    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium text-foreground">{label}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </span>
    <span className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-muted')}>
      <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-card shadow transition-all', checked ? 'left-[1.125rem]' : 'left-0.5')} />
    </span>
  </button>
);

// ---------- the day at a glance ----------

const toMinutes = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : 0;
};

/** Segments of [start, end) on a 24h line, wrapping past midnight. */
const spans = (start: string, end: string): Array<[number, number]> => {
  const a = toMinutes(start);
  const b = toMinutes(end);
  if (a === b) return [];
  return a < b ? [[a, b]] : [[a, 1440], [0, b]];
};

/** 24 hours at a glance: work in colour, quiet hours shaded, the check-in as a pin. */
const DayBar = ({ form }: { form: SetupForm }) => {
  const pct = (minutes: number) => `${(minutes / 1440) * 100}%`;
  const checkIn = toMinutes(form.checkInTime);
  return (
    <div>
      <div className="relative h-8 overflow-hidden rounded-lg bg-muted">
        {spans(form.dndStart, form.dndEnd).map(([a, b]) => (
          <div
            key={`q${a}`}
            className="absolute inset-y-0 bg-[repeating-linear-gradient(135deg,transparent,transparent_4px,hsl(var(--muted-foreground)/0.15)_4px,hsl(var(--muted-foreground)/0.15)_8px)]"
            style={{ left: pct(a), width: pct(b - a) }}
            title="Quiet hours"
          />
        ))}
        {spans(form.workStart, form.workEnd).map(([a, b]) => (
          <div key={`w${a}`} className="absolute inset-y-1 rounded-md bg-primary/70" style={{ left: pct(a), width: pct(b - a) }} title="Work hours" />
        ))}
        <div className="absolute inset-y-0 w-0.5 bg-success" style={{ left: pct(checkIn) }} title="Check-in" />
      </div>
      <div className="mt-1 flex justify-between text-[10px] tabular-nums text-muted-foreground">
        {['00', '06', '12', '18', '24'].map((hour) => (
          <span key={hour}>{hour}</span>
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-primary/70" /> Work
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-muted-foreground/30" /> Quiet
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-0.5 bg-success" /> Check-in
        </span>
      </div>
    </div>
  );
};
