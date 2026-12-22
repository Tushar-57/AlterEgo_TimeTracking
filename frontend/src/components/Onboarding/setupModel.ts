/** What setup asks for, and how the answers become the profile the server keeps. */

export type Role = 'student' | 'professional' | 'freelancer' | 'other';

/**
 * The alter ego sorts goals into its areas by these words, so a goal filed under
 * anything else never reaches the part of it that plans work, health or money.
 */
export type GoalCategory = 'Productivity' | 'Health' | 'Finance';

type SmartField = { checked: boolean; note: string };

export type SetupGoal = {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: string;
  milestones: string[];
  endDate?: string | null;
  estimatedEffortHours?: number | null;
  whyItMatters: string;
  smartCriteria: Record<'specific' | 'measurable' | 'achievable' | 'relevant' | 'timeBound', SmartField>;
};

type Availability = {
  workHours: { start: string; end: string };
  dndHours: { start: string; end: string };
  checkIn: { preferredTime: string; frequency: string };
  timezone: string;
};

/** A saved profile, as the server returns it. Anything may be missing. */
export type SavedProfile = {
  role?: string;
  preferredTone?: string;
  coachPreferences?: unknown;
  domainPreferences?: unknown;
  mentor?: { archetype?: string; style?: string; name?: string; avatar?: string };
  goals?: SetupGoal[];
  answers?: unknown[];
  schedule?: Partial<Availability>;
  planner?: {
    notifications?: { remindersEnabled?: boolean };
    integrations?: { calendarSync?: boolean; taskManagementSync?: boolean };
  };
};

export type SetupAnswers = {
  role: Role | null;
  workStart: string;
  workEnd: string;
  goals: SetupGoal[];
  archetype: string;
  style: string;
  name: string;
  avatar: string;
  checkInTime: string;
};

export const ROLES: { id: Role; label: string }[] = [
  { id: 'student', label: 'I’m studying' },
  { id: 'professional', label: 'I have a job' },
  { id: 'freelancer', label: 'I work for myself' },
  { id: 'other', label: 'Something else' },
];

type Suggestion = { title: string; category: GoalCategory };

const ROLE_GOALS: Record<Role, Suggestion[]> = {
  student: [
    { title: 'Study every day', category: 'Productivity' },
    { title: 'Hand in work on time', category: 'Productivity' },
    { title: 'Do well in my exams', category: 'Productivity' },
  ],
  professional: [
    { title: 'Protect time for deep work', category: 'Productivity' },
    { title: 'Stop working late', category: 'Productivity' },
    { title: 'Learn a new skill', category: 'Productivity' },
  ],
  freelancer: [
    { title: 'Bill for every hour I work', category: 'Finance' },
    { title: 'Win more clients', category: 'Productivity' },
    { title: 'Finish projects on time', category: 'Productivity' },
  ],
  other: [
    { title: 'Build a daily routine', category: 'Productivity' },
    { title: 'Make time for a side project', category: 'Productivity' },
    { title: 'Waste less time on my phone', category: 'Productivity' },
  ],
};

const EVERYONES_GOALS: Suggestion[] = [
  { title: 'Exercise three times a week', category: 'Health' },
  { title: 'Sleep eight hours a night', category: 'Health' },
  { title: 'Save money every month', category: 'Finance' },
];

export const suggestionsFor = (role: Role | null): Suggestion[] => [...ROLE_GOALS[role ?? 'other'], ...EVERYONES_GOALS];

/** A first guess for a goal in their own words. Profile lets them change it. */
export const guessCategory = (title: string): GoalCategory => {
  if (/\b(sleep|exercise|gym|run|running|walk|weight|diet|eat|eating|health|healthy|smok\w*|drink\w*|yoga|meditat\w*|swim\w*|cycl\w*)\b/i.test(title)) {
    return 'Health';
  }
  return /\b(sav(e|ing|ings)|money|debt|loan|budget|spend|spending|invest\w*|income|earn)\b/i.test(title) ? 'Finance' : 'Productivity';
};

const unset = (): SmartField => ({ checked: false, note: '' });

export const newGoal = (title: string, category: GoalCategory): SetupGoal => ({
  id: crypto.randomUUID(),
  title,
  description: '',
  category,
  priority: 'Medium',
  milestones: [],
  whyItMatters: '',
  smartCriteria: { specific: unset(), measurable: unset(), achievable: unset(), relevant: unset(), timeBound: unset() },
});

export const sameTitle = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** One choice sets both how it thinks and how it speaks. */
export type Voice = { archetype: string; style: string; label: string; sample: string };

export const VOICES: Voice[] = [
  { archetype: 'Guide', style: 'Friendly', label: 'Friendly', sample: 'Two hours on the report. Good. Want to finish it before lunch?' },
  { archetype: 'Master', style: 'Direct', label: 'Straight to the point', sample: 'Report: two hours in, one to go. Do it next.' },
  { archetype: 'Challenger', style: 'Challenging', label: 'Pushes me', sample: 'You said the report was today. It’s 3pm. What’s stopping you?' },
  { archetype: 'Guide', style: 'Encouraging', label: 'Cheers me on', sample: 'You kept at the report for two hours. One more and it’s done.' },
  { archetype: 'Sage', style: 'Patient', label: 'Calm', sample: 'The report needs another hour. There’s room for it after lunch.' },
];

export const AVATARS = Array.from({ length: 17 }, (_, index) => `/avatars/av${index + 1}.svg`);

const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

const isRole = (value: unknown): value is Role => ROLES.some((role) => role.id === value);

/** Where setup starts: their own answers if they have been here before. */
export const answersFrom = (saved: SavedProfile | null): SetupAnswers => {
  const role = saved?.role?.toLowerCase();
  const avatar = saved?.mentor?.avatar ?? '';
  return {
    role: isRole(role) ? role : saved?.role ? 'other' : null,
    workStart: saved?.schedule?.workHours?.start || '09:00',
    workEnd: saved?.schedule?.workHours?.end || '17:00',
    goals: saved?.goals ?? [],
    archetype: saved?.mentor?.archetype || VOICES[0].archetype,
    style: saved?.mentor?.style || VOICES[0].style,
    name: saved?.mentor?.name || 'Alex',
    avatar: AVATARS.includes(avatar) ? avatar : AVATARS[0],
    checkInTime: saved?.schedule?.checkIn?.preferredTime || '09:00',
  };
};

/**
 * The whole profile, because saving replaces it. What setup does not ask about
 * (quiet hours, reminders, preferences set in Profile) is passed back unchanged.
 */
export const toProfile = (answers: SetupAnswers, saved: SavedProfile | null) => {
  const availability: Availability = {
    workHours: { start: answers.workStart, end: answers.workEnd },
    dndHours: {
      start: saved?.schedule?.dndHours?.start || '22:00',
      end: saved?.schedule?.dndHours?.end || '08:00',
    },
    checkIn: { preferredTime: answers.checkInTime, frequency: saved?.schedule?.checkIn?.frequency || 'daily' },
    timezone: saved?.schedule?.timezone || browserTimeZone(),
  };
  const voiceKept = saved?.mentor?.style === answers.style;
  // A role of their own wording shows as "Something else", and stays as they wrote it.
  const savedRole = saved?.role;
  const role = answers.role === 'other' && savedRole && !isRole(savedRole.toLowerCase()) ? savedRole : answers.role;

  return {
    role,
    preferredTone: (voiceKept && saved?.preferredTone) || answers.style,
    coachAvatar: answers.avatar,
    coachPreferences: saved?.coachPreferences ?? undefined,
    domainPreferences: saved?.domainPreferences ?? undefined,
    mentor: { archetype: answers.archetype, style: answers.style, name: answers.name.trim(), avatar: answers.avatar },
    goals: answers.goals,
    answers: saved?.answers ?? [],
    schedule: availability,
    planner: {
      goals: answers.goals,
      availability,
      notifications: { remindersEnabled: saved?.planner?.notifications?.remindersEnabled ?? true },
      integrations: {
        calendarSync: saved?.planner?.integrations?.calendarSync ?? false,
        taskManagementSync: saved?.planner?.integrations?.taskManagementSync ?? false,
      },
    },
  };
};
