import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { AlertCircle, Check, Circle, Eye, EyeOff, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PASSWORD_MAX_LENGTH, passwordRules } from './rules';

export const linkClass =
  'rounded font-semibold text-auth-ink underline decoration-auth-ink/30 underline-offset-4 hover:decoration-auth-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-auth-ink';

const inputClass = (invalid: boolean) =>
  cn(
    // 16px text: anything smaller makes iPhones zoom the page in on focus.
    'block min-h-12 w-full rounded-lg border bg-transparent px-3 text-base text-auth-ink placeholder:text-auth-ink/45 focus:outline-none focus:ring-2',
    invalid ? 'border-destructive focus:ring-destructive/40' : 'border-auth-ink/25 focus:border-auth-ink focus:ring-auth-ink/30',
  );

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  label: string;
  error?: string | null;
  hint?: ReactNode;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  trailing?: ReactNode;
};

export const Field = ({ label, error, hint, onChange, inputRef, trailing, className, ...input }: FieldProps) => {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-auth-ink">{label}</label>
      <div className="relative">
        <input
          {...input}
          id={id}
          ref={inputRef}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          className={cn(inputClass(Boolean(error)), Boolean(trailing) && 'pr-12', className)}
        />
        {trailing}
      </div>
      {(error || hint) && (
        <div id={`${id}-note`} className="mt-1.5 text-sm">
          {error ? <p className="text-destructive dark:text-red-300">{error}</p> : hint}
        </div>
      )}
    </div>
  );
};

/** Shown on request, so it needs typing only once. */
export const PasswordField = ({ showRules, value, ...props }: FieldProps & { value: string; showRules?: boolean }) => {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <Field
        {...props}
        value={value}
        type={shown ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={PASSWORD_MAX_LENGTH}
        trailing={
          <button
            type="button"
            onClick={() => setShown((now) => !now)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-lg text-auth-ink/60 hover:text-auth-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-auth-ink"
          >
            {shown ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        }
      />
      {showRules && (
        <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm" aria-label="Your password needs">
          {passwordRules.map((rule) => {
            const met = rule.met(value);
            const Icon = met ? Check : Circle;
            return (
              <li key={rule.label} className={cn('flex items-center gap-1.5', met ? 'text-success' : 'text-auth-ink/70')}>
                <Icon className={cn('h-3.5 w-3.5 shrink-0', !met && 'opacity-50')} aria-hidden="true" />
                {rule.label}
                <span className="sr-only">{met ? ' (done)' : ' (missing)'}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export const CodeField = ({ value, onChange, ...props }: Omit<FieldProps, 'label'> & { value: string }) => (
  <Field
    {...props}
    label="6-digit code"
    value={value}
    // Pasted codes come with spaces and dashes.
    onChange={(next) => onChange(next.replace(/\D/g, '').slice(0, 6))}
    type="text"
    inputMode="numeric"
    autoComplete="one-time-code"
    placeholder="000000"
    className="min-h-14 text-center font-mono text-2xl tracking-[0.4em] placeholder:tracking-[0.4em] placeholder:text-auth-ink/25"
  />
);

export const Notice = ({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) => {
  const Icon = tone === 'error' ? AlertCircle : Info;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex gap-2.5 rounded-lg px-3.5 py-3 text-sm leading-relaxed',
        tone === 'error' ? 'bg-destructive/10 text-destructive dark:bg-destructive/20 dark:text-red-200' : 'bg-auth-ink/5 text-auth-ink',
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
};

export const SubmitButton = ({ busy, busyLabel, children }: { busy: boolean; busyLabel: string; children: ReactNode }) => (
  <button
    type="submit"
    disabled={busy}
    className="flex min-h-12 w-full items-center justify-center rounded-lg bg-auth-ink px-4 text-base font-semibold text-auth-card transition-colors hover:bg-auth-ink-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-auth-ink focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
  >
    {busy ? busyLabel : children}
  </button>
);
