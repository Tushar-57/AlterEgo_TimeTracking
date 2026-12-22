import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthShell } from './auth/AuthShell';
import { AuthError, messageOf, postAuth } from './auth/authApi';
import { Field, linkClass, Notice, PasswordField, SubmitButton } from './auth/fields';
import { homeFor } from './auth/home';
import { emailProblem } from './auth/rules';

const MAX_FAILED_ATTEMPTS = 5;
const COOLDOWN_MS = 30_000;

const getSafeNextPath = (nextPathRaw: string | null): string | null => {
  if (!nextPathRaw) {
    return null;
  }

  try {
    const parsed = new URL(nextPathRaw, window.location.origin);
    const blockedTargets = new Set(['/login', '/signup', '/verify-email', '/forgot-password']);

    if (parsed.origin !== window.location.origin) {
      return null;
    }

    if (!parsed.pathname.startsWith('/')) {
      return null;
    }

    if (blockedTargets.has(parsed.pathname)) {
      return '/';
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
};

export default function LoginPage() {
  const { isAuthenticated, user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const handed = location.state as { email?: string; note?: string } | null;

  const [email, setEmail] = useState(handed?.email ?? '');
  const [password, setPassword] = useState('');
  const [problems, setProblems] = useState<{ email?: string | null; password?: string | null }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [wrongPassword, setWrongPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [coolingDown, setCoolingDown] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = window.setTimeout(() => {
      setCoolingDown(false);
      setFailedAttempts(0);
      setFailure(null);
    }, COOLDOWN_MS);
    return () => window.clearTimeout(timer);
  }, [coolingDown]);

  if (isAuthenticated) return <Navigate to={homeFor(user)} replace />;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || coolingDown) return;

    const found = { email: emailProblem(email), password: password ? null : 'Enter your password.' };
    setProblems(found);
    setFailure(null);
    setWrongPassword(false);
    if (found.email || found.password) {
      (found.email ? emailRef : passwordRef).current?.focus();
      return;
    }

    setBusy(true);
    const address = email.trim().toLowerCase();
    try {
      const reply = await postAuth('login', { email: address, password });
      if (!reply.user) throw new AuthError('That didn’t work. Try again.', null);
      login(reply.user, reply.token ?? null);
      const next = getSafeNextPath(new URLSearchParams(location.search).get('next'));
      navigate(next || homeFor(reply.user), { replace: true });
    } catch (error) {
      setBusy(false);
      if (error instanceof AuthError && error.reply.error === 'EMAIL_NOT_VERIFIED') {
        // Right password, address not proven yet: signing in just emailed a code.
        navigate(`/verify-email?email=${encodeURIComponent(address)}`, {
          state: { sent: true, devCode: error.reply.devCode, emailFailed: error.reply.emailFailed },
        });
        return;
      }

      // Only a wrong email or password counts toward the pause.
      const wrong = error instanceof AuthError && error.status === 401;
      setWrongPassword(wrong);
      setFailure(wrong ? 'That email and password don’t match.' : messageOf(error));
      if (wrong) {
        passwordRef.current?.select();
        const attempts = failedAttempts + 1;
        setFailedAttempts(attempts);
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          setCoolingDown(true);
          setFailure('That’s 5 wrong tries. Wait 30 seconds before the next one.');
        }
      }
    }
  };

  return (
    <AuthShell
      title="Sign in"
      lead="Pick up where you left off."
      footer={<>New here? <Link to="/signup" state={email ? { email } : undefined} className={linkClass}>Create an account</Link></>}
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        {handed?.note && <Notice tone="info">{handed.note}</Notice>}
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={!handed?.email}
          value={email}
          onChange={(next) => { setEmail(next); setProblems((now) => ({ ...now, email: null })); }}
          error={problems.email}
          inputRef={emailRef}
        />
        <div>
          <PasswordField
            label="Password"
            name="password"
            autoComplete="current-password"
            autoFocus={Boolean(handed?.email)}
            value={password}
            onChange={(next) => { setPassword(next); setProblems((now) => ({ ...now, password: null })); }}
            error={problems.password}
            inputRef={passwordRef}
          />
          <p className="mt-2 text-right text-sm">
            <Link to="/forgot-password" state={{ email }} className={linkClass}>Forgot password?</Link>
          </p>
        </div>
        {failure && (
          <Notice tone="error">
            {failure}
            {wrongPassword && !coolingDown && (
              <> New here? <Link to="/signup" state={{ email }} className="font-semibold underline underline-offset-4">Create an account</Link>.</>
            )}
          </Notice>
        )}
        <SubmitButton busy={busy} busyLabel="Signing in…">Sign in</SubmitButton>
      </form>
    </AuthShell>
  );
}
