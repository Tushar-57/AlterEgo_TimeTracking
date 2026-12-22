import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Plus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authHeaders } from '../../lib/http';
import { cn } from '../../lib/utils';
import { getStoredAuthToken } from '../../utils/auth';
import {
  answersFrom,
  AVATARS,
  guessCategory,
  newGoal,
  ROLES,
  sameTitle,
  suggestionsFor,
  toProfile,
  VOICES,
  type SavedProfile,
  type SetupAnswers,
} from './setupModel';

const STEPS = 3;
const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';
const focusWithinRing = 'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background';
const inputClass =
  'min-h-12 rounded-xl border border-border bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring';

/** The first thing after signing up: three short screens, then the app. */
export const Setup = ({ onComplete }: { onComplete: (firstTime: boolean) => void }) => {
  const { logout } = useAuth();
  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saved, setSaved] = useState<SavedProfile | null>(null);
  const [answers, setAnswers] = useState<SetupAnswers>(() => answersFrom(null));
  const [step, setStep] = useState(1);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ownGoal, setOwnGoal] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    setLoaded('loading');
    try {
      const response = await fetch('/api/onboarding/getOnboardingData', {
        headers: authHeaders(getStoredAuthToken()),
        credentials: 'include',
      });
      // 404 is someone new. Any other failure may be someone redoing setup, and
      // starting them from blank would save over the profile they have.
      if (!response.ok && response.status !== 404) throw new Error('load failed');
      const profile = response.ok ? ((await response.json()) as SavedProfile) : null;
      setSaved(profile);
      setAnswers(answersFrom(profile));
      setLoaded('ready');
    } catch {
      setLoaded('failed');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change = (patch: Partial<SetupAnswers>) => {
    setAnswers((now) => ({ ...now, ...patch }));
    setProblem(null);
  };

  const goTo = (next: number) => {
    setStep(next);
    setProblem(null);
    window.scrollTo({ top: 0 });
    // After the new screen is drawn, so a screen reader hears its title.
    window.setTimeout(() => headingRef.current?.focus({ preventScroll: true }), 0);
  };

  const withOwnGoal = () => {
    const title = ownGoal.trim();
    if (!title || answers.goals.some((goal) => sameTitle(goal.title, title))) return answers.goals;
    return [...answers.goals, newGoal(title, guessCategory(title))];
  };

  const addOwnGoal = () => {
    change({ goals: withOwnGoal() });
    setOwnGoal('');
  };

  const finish = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const response = await fetch('/api/onboarding/onboardNewUser', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(getStoredAuthToken()) },
        credentials: 'include',
        body: JSON.stringify(toProfile(answers, saved)),
      });
      if (!response.ok) throw new Error('save failed');
      // The next page would otherwise open as far down as this one was scrolled.
      window.scrollTo({ top: 0 });
      onComplete(saved === null);
    } catch {
      setProblem('We couldn’t save this. Your answers are still here. Check your connection and try again.');
      setSaving(false);
    }
  };

  const next = () => {
    if (saving) return;
    if (step === 1) {
      if (!answers.role) return setProblem('Pick the one that fits best.');
      if (!answers.workStart || !answers.workEnd) return setProblem('Fill in both times.');
      return goTo(2);
    }
    if (step === 2) {
      // Typed but not added still counts.
      addOwnGoal();
      return goTo(3);
    }
    if (!answers.name.trim()) return setProblem('Give it a name.');
    if (!answers.checkInTime) return setProblem('Pick a time for the check-in.');
    return void finish();
  };

  if (loaded !== 'ready') {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-background p-6 text-center" role="status">
        {loaded === 'loading' ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            <p className="text-foreground">We can’t reach the service right now.</p>
            <button type="button" onClick={() => void load()} className={cn('min-h-11 rounded-xl bg-primary px-5 font-medium text-primary-foreground', focusRing)}>
              Try again
            </button>
          </div>
        )}
      </div>
    );
  }

  const suggestions = suggestionsFor(answers.role);
  const ownGoals = answers.goals.filter((goal) => !suggestions.some((item) => sameTitle(item.title, goal.title)));
  // A voice from an earlier setup that is no longer offered stays on the list.
  const voices = VOICES.some((voice) => voice.style === answers.style || voice.style === saved?.mentor?.style) || !saved?.mentor?.style
    ? VOICES
    : [...VOICES, { archetype: saved.mentor.archetype || 'Guide', style: saved.mentor.style, label: saved.mentor.style, sample: 'The voice you picked before.' }];

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <header className="mx-auto flex w-full max-w-xl items-center gap-4 px-5 pt-5">
        <div className="flex flex-1 gap-1.5" role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={step}>
          {Array.from({ length: STEPS }, (_, index) => (
            <span key={index} className={cn('h-1.5 flex-1 rounded-full transition-colors', index < step ? 'bg-primary' : 'bg-muted')} />
          ))}
        </div>
        <button type="button" onClick={logout} className={cn('min-h-10 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground', focusRing)}>
          Sign out
        </button>
      </header>

      <form
        noValidate
        className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5"
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        <div className="flex-1 pb-8 pt-8 sm:flex-none sm:pt-12">
          {step === 1 && (
            <>
              <Heading innerRef={headingRef} title="What fills your days?" lead="So your alter ego suggests things that fit." />
              <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="What fills your days?">
                {ROLES.map((role) => (
                  <Choice key={role.id} kind="radio" name="role" chosen={answers.role === role.id} onChoose={() => change({ role: role.id })}>
                    {role.label}
                  </Choice>
                ))}
              </div>
              <fieldset className="mt-8">
                <legend className="font-medium text-foreground">Your usual hours</legend>
                <p className="mt-1 text-sm text-muted-foreground">It won’t plan work outside them without telling you why.</p>
                <div className="mt-3 flex items-center gap-3">
                  <TimeInput label="From" value={answers.workStart} onChange={(workStart) => change({ workStart })} />
                  <span className="text-muted-foreground" aria-hidden="true">to</span>
                  <TimeInput label="To" value={answers.workEnd} onChange={(workEnd) => change({ workEnd })} />
                </div>
              </fieldset>
            </>
          )}

          {step === 2 && (
            <>
              <Heading innerRef={headingRef} title="What would the better you do?" lead="Tap one to three. You can change them any time in Profile." />
              <div className="flex flex-wrap gap-2.5">
                {suggestions.map((item) => {
                  const chosen = answers.goals.some((goal) => sameTitle(goal.title, item.title));
                  return (
                    <Choice
                      key={item.title}
                      kind="checkbox"
                      name="goals"
                      chosen={chosen}
                      onChoose={() =>
                        change({
                          goals: chosen
                            ? answers.goals.filter((goal) => !sameTitle(goal.title, item.title))
                            : [...answers.goals, newGoal(item.title, item.category)],
                        })
                      }
                    >
                      {item.title}
                    </Choice>
                  );
                })}
              </div>

              <label htmlFor="own-goal" className="mt-8 block font-medium text-foreground">Something of your own</label>
              <div className="mt-3 flex gap-2">
                <input
                  id="own-goal"
                  value={ownGoal}
                  maxLength={120}
                  onChange={(event) => setOwnGoal(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !ownGoal.trim()) return;
                    event.preventDefault();
                    addOwnGoal();
                  }}
                  placeholder="Read before bed"
                  enterKeyHint="done"
                  className={cn(inputClass, 'min-w-0 flex-1')}
                />
                <button
                  type="button"
                  onClick={addOwnGoal}
                  disabled={!ownGoal.trim()}
                  className={cn('inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-border bg-card px-4 font-medium text-foreground hover:bg-accent disabled:opacity-50', focusRing)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" /> Add
                </button>
              </div>
              {ownGoals.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {ownGoals.map((goal) => (
                    <li key={goal.id} className="flex items-center gap-3 rounded-xl border border-primary bg-primary/10 pl-4 text-foreground">
                      <span className="min-w-0 flex-1 break-words py-2.5">{goal.title}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${goal.title}`}
                        onClick={() => change({ goals: answers.goals.filter((item) => item.id !== goal.id) })}
                        className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:text-foreground', focusRing)}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <Heading innerRef={headingRef} title="How should it talk to you?" lead="This is the version of you that follows through." />
              <div className="grid gap-2.5" role="radiogroup" aria-label="How should it talk to you?">
                {voices.map((voice) => (
                  <Choice
                    key={voice.style}
                    kind="radio"
                    name="voice"
                    chosen={answers.style === voice.style}
                    onChoose={() => change({ style: voice.style, archetype: voice.style === saved?.mentor?.style ? saved.mentor.archetype || voice.archetype : voice.archetype })}
                  >
                    <span className="block font-medium">{voice.label}</span>
                    <span className="block text-sm text-muted-foreground">{voice.sample}</span>
                  </Choice>
                ))}
              </div>

              <div className="mt-8 grid gap-6 sm:grid-cols-2">
                <div>
                  <label htmlFor="ego-name" className="block font-medium text-foreground">Its name</label>
                  <input
                    id="ego-name"
                    value={answers.name}
                    maxLength={40}
                    autoComplete="off"
                    onChange={(event) => change({ name: event.target.value })}
                    className={cn(inputClass, 'mt-3 w-full')}
                  />
                </div>
                <div>
                  <span className="block font-medium text-foreground">Daily check-in at</span>
                  <div className="mt-3 flex">
                    <TimeInput label="Daily check-in at" value={answers.checkInTime} onChange={(checkInTime) => change({ checkInTime })} />
                  </div>
                </div>
              </div>

              <p className="mt-8 font-medium text-foreground" id="face-label">Its face</p>
              <div className="mt-3 grid grid-cols-6 gap-2 sm:grid-cols-9" role="radiogroup" aria-labelledby="face-label">
                {AVATARS.map((avatar, index) => (
                  <label
                    key={avatar}
                    className={cn(
                      'relative aspect-square cursor-pointer overflow-hidden rounded-full border-2 bg-card p-0.5 transition-colors',
                      answers.avatar === avatar ? 'border-primary' : 'border-transparent hover:border-border',
                      focusWithinRing,
                    )}
                  >
                    <input
                      type="radio"
                      name="face"
                      aria-label={`Face ${index + 1}`}
                      checked={answers.avatar === avatar}
                      onChange={() => change({ avatar })}
                      className="sr-only"
                    />
                    <img src={avatar} alt="" className="h-full w-full rounded-full object-cover" />
                  </label>
                ))}
              </div>
            </>
          )}
        </div>

        <footer className={cn('sticky bottom-0 -mx-5 border-t border-border bg-background px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3', step < STEPS && 'sm:border-t-0')}>
          {problem && <p role="alert" className="mb-3 text-sm text-destructive dark:text-red-300">{problem}</p>}
          <div className="flex gap-3">
            {step > 1 && (
              <button
                type="button"
                onClick={() => goTo(step - 1)}
                disabled={saving}
                className={cn('inline-flex min-h-12 items-center gap-1.5 rounded-xl px-4 font-medium text-muted-foreground hover:bg-accent hover:text-foreground', focusRing)}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className={cn('min-h-12 flex-1 rounded-xl bg-primary px-5 font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60', focusRing)}
            >
              {saving
                ? 'Saving…'
                : step === STEPS
                  ? 'Start using Alter Ego'
                  : step === 2 && answers.goals.length === 0 && !ownGoal.trim()
                    ? 'Skip for now'
                    : 'Continue'}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
};

const Heading = ({ title, lead, innerRef }: { title: string; lead: string; innerRef: React.Ref<HTMLHeadingElement> }) => (
  <div className="mb-6">
    <h1 ref={innerRef} tabIndex={-1} className="text-balance text-2xl font-bold tracking-tight text-foreground focus:outline-none sm:text-3xl">{title}</h1>
    <p className="mt-2 text-muted-foreground">{lead}</p>
  </div>
);

// Real inputs, so arrow keys and screen readers work as they do anywhere else.
const Choice = ({ kind, name, chosen, onChoose, children }: {
  kind: 'radio' | 'checkbox';
  name: string;
  chosen: boolean;
  onChoose: () => void;
  children: ReactNode;
}) => (
  <label
    className={cn(
      'relative flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-foreground transition-colors',
      chosen ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-accent',
      focusWithinRing,
    )}
  >
    <input type={kind} name={name} checked={chosen} onChange={onChoose} className="sr-only" />
    <span
      aria-hidden="true"
      className={cn(
        'grid h-5 w-5 shrink-0 place-items-center border',
        kind === 'radio' ? 'rounded-full' : 'rounded-[5px]',
        chosen ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40',
      )}
    >
      {chosen && <Check className="h-3.5 w-3.5" />}
    </span>
    <span className="min-w-0">{children}</span>
  </label>
);

const TimeInput = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <input type="time" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className={cn(inputClass, 'min-w-0 flex-1')} />
);
