import { useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthShell } from './auth/AuthShell';
import { messageOf, postAuth } from './auth/authApi';
import { Field, linkClass, Notice, PasswordField, SubmitButton } from './auth/fields';
import { homeFor } from './auth/home';
import { emailProblem, emailSuggestion, nameProblem, passwordProblem } from './auth/rules';

type Problems = { name?: string | null; email?: string | null; password?: string | null };

export default function SignupPage() {
  const { isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  // Back from the code page to correct the address: what was typed is still here.
  const typed = useLocation().state as { name?: string; email?: string } | null;

  const [name, setName] = useState(typed?.name ?? '');
  const [email, setEmail] = useState(typed?.email ?? '');
  const [password, setPassword] = useState('');
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  if (isAuthenticated) return <Navigate to={homeFor(user)} replace />;

  const suggestion = emailSuggestion(email);
  const clear = (field: keyof Problems) => setProblems((now) => ({ ...now, [field]: null }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;

    const found = { name: nameProblem(name), email: emailProblem(email), password: passwordProblem(password) };
    setProblems(found);
    setFailure(null);
    const first = found.name ? nameRef : found.email ? emailRef : found.password ? passwordRef : null;
    if (first) {
      first.current?.focus();
      return;
    }

    setBusy(true);
    try {
      const address = email.trim().toLowerCase();
      const reply = await postAuth('signup', { name: name.trim(), email: address, password });
      navigate(`/verify-email?email=${encodeURIComponent(address)}`, {
        state: { sent: true, name: name.trim(), devCode: reply.devCode, emailFailed: reply.emailFailed },
      });
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      lead="We’ll email you a 6-digit code to finish."
      footer={<>Already have an account? <Link to="/login" state={{ email }} className={linkClass}>Sign in</Link></>}
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field
          label="Your name"
          name="name"
          autoComplete="name"
          autoFocus={!typed}
          value={name}
          onChange={(next) => { setName(next); clear('name'); }}
          error={problems.name}
          inputRef={nameRef}
        />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={Boolean(typed)}
          value={email}
          onChange={(next) => { setEmail(next); clear('email'); }}
          onBlur={() => email && setProblems((now) => ({ ...now, email: emailProblem(email) }))}
          error={problems.email}
          inputRef={emailRef}
          hint={suggestion && (
            <p className="text-auth-ink">
              Did you mean{' '}
              <button type="button" onClick={() => setEmail(suggestion)} className={linkClass}>{suggestion}</button>?
            </p>
          )}
        />
        <PasswordField
          label="Password"
          name="new-password"
          autoComplete="new-password"
          value={password}
          onChange={(next) => { setPassword(next); clear('password'); }}
          error={problems.password}
          inputRef={passwordRef}
          showRules
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <SubmitButton busy={busy} busyLabel="Creating your account…">Create account</SubmitButton>
      </form>
    </AuthShell>
  );
}
