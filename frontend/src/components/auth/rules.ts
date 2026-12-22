/** What the server accepts (SignupRequest), so the page can say it before the server has to. */
export const PASSWORD_MAX_LENGTH = 128;

export const passwordRules: { label: string; met: (value: string) => boolean }[] = [
  { label: '12 characters', met: (value) => value.length >= 12 },
  { label: 'A capital letter', met: (value) => /[A-Z]/.test(value) },
  { label: 'A small letter', met: (value) => /[a-z]/.test(value) },
  { label: 'A number', met: (value) => /[0-9]/.test(value) },
  { label: 'A symbol, like !', met: (value) => /[^A-Za-z0-9]/.test(value) },
];

export const passwordProblem = (value: string): string | null => {
  if (!value) return 'Choose a password.';
  const missing = passwordRules.filter((rule) => !rule.met(value));
  return missing.length ? `Still needs: ${missing.map((rule) => rule.label.toLowerCase()).join(', ')}` : null;
};

export const nameProblem = (value: string): string | null => {
  const name = value.trim();
  if (!name) return 'Tell us your name.';
  if (name.length < 2) return 'Use at least 2 letters.';
  if (!/^[\p{L}][\p{L}\p{M} .,'’-]{1,79}$/u.test(name)) return 'Use letters only, no numbers or emoji.';
  return null;
};

export const emailProblem = (value: string): string | null => {
  const email = value.trim();
  if (!email) return 'Enter your email.';
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? null : 'That doesn’t look like an email address.';
};

const COMMON_DOMAINS = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com'];

/** One letter missing, extra, wrong or swapped with its neighbour. */
const nearlyEqual = (a: string, b: string): boolean => {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const restA = a.slice(start, endA);
  const restB = b.slice(start, endB);
  return (restA.length <= 1 && restB.length <= 1)
    || (restA.length === 2 && restB.length === 2 && restA[0] === restB[1] && restA[1] === restB[0]);
};

/** "gmial.com" is a real domain that takes the code and tells nobody. */
export const emailSuggestion = (value: string): string | null => {
  const [name, domain] = value.trim().toLowerCase().split('@');
  if (!name || !domain || COMMON_DOMAINS.includes(domain)) return null;
  const meant = COMMON_DOMAINS.find((common) => nearlyEqual(domain, common));
  return meant ? `${name}@${meant}` : null;
};

/** A search of the inbox for our mail. "in:anywhere" looks in spam too. */
export const inboxLink = (email: string): string | null =>
  /@(gmail|googlemail)\.com$/i.test(email)
    ? 'https://mail.google.com/mail/u/0/#search/in%3Aanywhere+%22Alter+Ego%22+newer_than%3A1d'
    : null;
