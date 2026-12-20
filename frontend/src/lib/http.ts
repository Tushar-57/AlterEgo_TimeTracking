/**
 * Small fetch helpers shared by the CRUD pages (Projects, Tags, …).
 */

/** Cookie sessions keep no token in memory, so only send Bearer when there is one. */
export const authHeaders = (token: string | null | undefined): Record<string, string> =>
  token ? { Authorization: `Bearer ${token}` } : {};

/** Server errors carry a user-facing `message`; fall back to a plain sentence. */
export const readErrorMessage = async (response: Response, fallback: string): Promise<string> => {
  try {
    const body = await response.json();
    if (body && typeof body.message === 'string' && body.message.trim()) {
      return body.message as string;
    }
  } catch {
    // Non-JSON body; use the fallback.
  }
  return fallback;
};
