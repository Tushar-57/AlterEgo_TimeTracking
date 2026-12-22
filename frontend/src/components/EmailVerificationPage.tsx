import { useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthShell } from './auth/AuthShell';
import { messageOf, postAuth } from './auth/authApi';
import { CodeField, Field, linkClass, Notice, SubmitButton } from './auth/fields';
import { homeFor } from './auth/home';
import { emailProblem, inboxLink } from './auth/rules';
import { useResend } from './auth/useResend';

type Handed = { sent?: boolean; name?: string; devCode?: string; emailFailed?: boolean };

const EMAIL_FAILED = 'We couldn’t send the email just now. Wait a moment, then send a new code.';

export default function EmailVerificationPage() {
  const { isAuthenticated, user, login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const handed = useLocation().state as Handed | null;
  const known = (searchParams.get('email') || '').trim();

  const [email, setEmail] = useState(known);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState(handed?.devCode);
  const [emailError, setEmailError] = useState<string | null>(null);
  const notSent = Boolean(handed?.emailFailed) && !handed?.devCode;
  const [error, setError] = useState<string | null>(notSent ? EMAIL_FAILED : null);
  const [news, setNews] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const checking = useRef(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const { left, restart } = useResend(Boolean(handed?.sent) && !notSent);

  if (isAuthenticated) return <Navigate to={homeFor(user)} replace />;

  const address = email.trim().toLowerCase();
  const inbox = inboxLink(address);

  const check = async (digits: string) => {
    // The sixth digit sends it by itself, and Enter may follow right behind.
    if (checking.current) return;
    const problem = emailProblem(email);
    setEmailError(problem);
    if (problem) return;
    if (digits.length !== 6) {
      setError('Enter all 6 digits.');
      codeRef.current?.focus();
      return;
    }

    checking.current = true;
    setBusy(true);
    setError(null);
    setNews(null);
    try {
      const reply = await postAuth('email-verification/confirm', { email: address, code: digits });
      if (reply.token && reply.user) {
        login(reply.user, reply.token);
        navigate(homeFor(reply.user), { replace: true });
      } else {
        // Verified before, on another tab or earlier: only the password is left.
        navigate('/login', { replace: true, state: { email: address, note: 'Your email is already verified. Sign in to continue.' } });
      }
    } catch (failure) {
      setError(messageOf(failure));
      setCode('');
      codeRef.current?.focus();
    } finally {
      checking.current = false;
      setBusy(false);
    }
  };

  const resend = async () => {
    const problem = emailProblem(email);
    setEmailError(problem);
    if (problem) return;
    setSending(true);
    setError(null);
    setNews(null);
    try {
      const reply = await postAuth('email-verification/request', { email: address });
      setDevCode(reply.devCode);
      if (reply.emailFailed && !reply.devCode) {
        setError(EMAIL_FAILED);
      } else {
        setNews('Sent. If the earlier email turns up first, its code works too.');
        restart();
      }
      codeRef.current?.focus();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthShell
      title="Check your email"
      lead={known ? (
        <>
          Enter the 6-digit code we sent to <strong className="[overflow-wrap:anywhere] font-semibold text-auth-ink">{known}</strong>.{' '}
          <Link to="/signup" state={{ name: handed?.name, email: known }} className={linkClass}>Wrong address?</Link>
        </>
      ) : 'Enter your email and the 6-digit code we sent to it.'}
      footer={
        <div className="space-y-2 border-t border-auth-ink/10 pt-6">
          <p className="font-semibold text-auth-ink">No code after a minute?</p>
          <ul className="list-disc space-y-1.5 pl-4">
            <li>Look in spam or promotions. The subject says “Alter Ego”.</li>
            <li>
              Signed up before? Then there’s no code.{' '}
              <Link to="/login" state={{ email: address }} className={linkClass}>Sign in</Link> or{' '}
              <Link to="/forgot-password" state={{ email: address }} className={linkClass}>reset your password</Link>.
            </li>
          </ul>
        </div>
      }
    >
      <form
        noValidate
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void check(code);
        }}
      >
        {!known && (
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={email}
            onChange={(next) => { setEmail(next); setEmailError(null); }}
            error={emailError}
          />
        )}
        <CodeField
          value={code}
          onChange={(next) => {
            setCode(next);
            setError(null);
            if (next.length === 6 && next !== code && !emailProblem(email)) void check(next);
          }}
          autoFocus={Boolean(known)}
          inputRef={codeRef}
          readOnly={busy}
        />
        {devCode && <p className="text-sm text-warning">Local server, no email sent. Code: {devCode}</p>}
        {error && <Notice tone="error">{error}</Notice>}
        {news && <Notice tone="info">{news}</Notice>}
        <SubmitButton busy={busy} busyLabel="Checking…">Continue</SubmitButton>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          <button
            type="button"
            onClick={() => void resend()}
            disabled={sending || left > 0}
            className={`${linkClass} min-h-10 disabled:cursor-default disabled:font-normal disabled:text-auth-ink/70 disabled:no-underline`}
          >
            {sending ? 'Sending…' : left > 0 ? `Send a new code in ${left}s` : 'Send a new code'}
          </button>
          {inbox && (
            <a href={inbox} target="_blank" rel="noreferrer" className={`${linkClass} inline-flex min-h-10 items-center gap-1.5`}>
              Find it in Gmail <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </form>
    </AuthShell>
  );
}
