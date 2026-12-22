export type SignedIn = {
  token?: string;
  user?: { email: string; name?: string; onboardingCompleted: boolean };
};

export type AuthReply = SignedIn & {
  message?: string;
  error?: string;
  /** The email carrying the code could not be handed over. */
  emailFailed?: boolean;
  /** Only from a local server: the code it would have emailed. */
  devCode?: string;
};

export class AuthError extends Error {
  constructor(message: string, readonly status: number | null, readonly reply: AuthReply = {}) {
    super(message);
  }
}

const UNREACHABLE = 'We can’t reach the service right now. Try again in a moment.';

export const postAuth = async (path: string, body: Record<string, string>): Promise<AuthReply> => {
  let response: Response;
  try {
    response = await fetch(`/api/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthError(navigator.onLine ? UNREACHABLE : 'You’re offline. Connect and try again.', null);
  }

  const reply = (await response.json().catch(() => ({}))) as AuthReply;
  if (response.ok) return reply;
  if (response.status === 429) {
    throw new AuthError('Too many tries in a row. Wait a minute, then try again.', 429, reply);
  }
  // Only what was written for people: a proxy's error page has no message.
  throw new AuthError(reply.message?.trim() || (response.status >= 500 ? UNREACHABLE : 'That didn’t work. Try again.'), response.status, reply);
};

export const messageOf = (error: unknown): string =>
  error instanceof AuthError ? error.message : 'Something went wrong. Try again.';
