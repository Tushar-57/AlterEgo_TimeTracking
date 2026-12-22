import { useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthShell } from './auth/AuthShell';
import { messageOf, postAuth } from './auth/authApi';
import { CodeField, Field, linkClass, Notice, PasswordField, SubmitButton } from './auth/fields';
import { homeFor } from './auth/home';
import { emailProblem, passwordProblem } from './auth/rules';
import { useResend } from './auth/useResend';

const EMAIL_FAILED = 'We couldn’t send the email just now. Wait a moment, then try again.';

export default function ForgotPasswordPage() {
  const { isAuthenticated, user, login } = useAuth();
  const navigate = useNavigate();
  const handed = useLocation().state as { email?: string } | null;

  const [step, setStep] = useState<'ask' | 'change'>('ask');
  const [email, setEmail] = useState(handed?.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [devCode, setDevCode] = useState<string | undefined>();
  const [problems, setProblems] = useState<{ email?: string | null; code?: string | null; password?: string | null }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [news, setNews] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { left, restart } = useResend(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  if (isAuthenticated) return <Navigate to={homeFor(user)} replace />;

  const address = email.trim().toLowerCase();

  const sendCode = async (again: boolean) => {
    const problem = emailProblem(email);
    setProblems({ email: problem });
    setFailure(null);
    setNews(null);
    if (problem) {
      emailRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const reply = await postAuth('password-reset/request', { email: address });
      setDevCode(reply.devCode);
      if (reply.emailFailed && !reply.devCode) {
        setFailure(EMAIL_FAILED);
        return;
      }
      setStep('change');
      restart();
      if (again) setNews('Sent. If the earlier email turns up first, its code works too.');
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const change = async () => {
    const found = {
      code: code.length === 6 ? null : 'Enter all 6 digits.',
      password: passwordProblem(password),
    };
    setProblems(found);
    setFailure(null);
    setNews(null);
    if (found.code || found.password) {
      (found.code ? codeRef : passwordRef).current?.focus();
      return;
    }
    setBusy(true);
    try {
      const reply = await postAuth('password-reset/confirm', { email: address, code, newPassword: password });
      if (reply.token && reply.user) {
        login(reply.user, reply.token);
        navigate(homeFor(reply.user), { replace: true });
      } else {
        navigate('/login', { replace: true, state: { email: address, note: 'Password changed. Sign in with the new one.' } });
      }
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };

  const backToSignIn = <Link to="/login" state={{ email: address }} className={linkClass}>Back to sign in</Link>;

  if (step === 'ask') {
    return (
      <AuthShell title="Reset your password" lead="We’ll email you a 6-digit code." footer={backToSignIn}>
        <form noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); void sendCode(false); }}>
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={email}
            onChange={(next) => { setEmail(next); setProblems({}); }}
            error={problems.email}
            inputRef={emailRef}
          />
          {failure && <Notice tone="error">{failure}</Notice>}
          <SubmitButton busy={busy} busyLabel="Sending…">Email me a code</SubmitButton>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      lead={
        <>
          If <strong className="[overflow-wrap:anywhere] font-semibold text-auth-ink">{address}</strong> has an account, a code is on its way.{' '}
          <button type="button" onClick={() => { setStep('ask'); setFailure(null); setNews(null); }} className={linkClass}>Wrong address?</button>
        </>
      }
      footer={
        <div className="space-y-2 border-t border-auth-ink/10 pt-6">
          <p>
            No code after a minute? Look in spam. If this address has no account yet,{' '}
            <Link to="/signup" state={{ email: address }} className={linkClass}>create one</Link>.
          </p>
          <p>{backToSignIn}</p>
        </div>
      }
    >
      <form noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); void change(); }}>
        <CodeField
          value={code}
          onChange={(next) => { setCode(next); setProblems((now) => ({ ...now, code: null })); }}
          error={problems.code}
          autoFocus
          inputRef={codeRef}
        />
        {devCode && <p className="text-sm text-warning">Local server, no email sent. Code: {devCode}</p>}
        <PasswordField
          label="New password"
          name="new-password"
          autoComplete="new-password"
          value={password}
          onChange={(next) => { setPassword(next); setProblems((now) => ({ ...now, password: null })); }}
          error={problems.password}
          inputRef={passwordRef}
          showRules
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        {news && <Notice tone="info">{news}</Notice>}
        <SubmitButton busy={busy} busyLabel="One moment…">Save and sign in</SubmitButton>
        <button
          type="button"
          onClick={() => void sendCode(true)}
          disabled={busy || left > 0}
          className={`${linkClass} min-h-10 text-sm disabled:cursor-default disabled:font-normal disabled:text-auth-ink/70 disabled:no-underline`}
        >
          {left > 0 ? `Send a new code in ${left}s` : 'Send a new code'}
        </button>
      </form>
    </AuthShell>
  );
}
