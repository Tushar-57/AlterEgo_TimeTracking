import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock3, LogOut, RefreshCcw, Sparkles, Target, UserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authHeaders } from '../../lib/http';
import { ProfileGoals } from './ProfileGoals';
import { ProfileSetup } from './ProfileSetup';
import { Button, EmptyState, PageHeader } from '../ui';
import { useToast } from '../Calendar_updated/components/hooks/use-toast';

type Frequency = 'daily' | 'weekly' | 'biweekly';

type SmartCriteriaField = {
  checked: boolean;
  note: string;
};

type SmartCriteria = {
  specific: SmartCriteriaField;
  measurable: SmartCriteriaField;
  achievable: SmartCriteriaField;
  relevant: SmartCriteriaField;
  timeBound: SmartCriteriaField;
};

type Goal = {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: string;
  milestones: string[];
  endDate: string;
  estimatedEffortHours: number;
  whyItMatters: string;
  smartCriteria: SmartCriteria;
};

type Answer = {
  id: string;
  answer: string;
  description: string;
};

type Availability = {
  workHours: { start: string; end: string };
  dndHours: { start: string; end: string };
  checkIn: { preferredTime: string; frequency: Frequency };
  timezone: string;
};

type Mentor = {
  archetype: string;
  style: string;
  name: string;
  avatar: string;
};

type CoachPreferences = {
  communicationStyle: string;
  challengeLevel: number;
  accountabilityMode: string;
  decisionStyle: string;
};

type DomainPreferences = {
  productivity: {
    focusStyle: string;
    deepWorkTargetMinutes: number;
    planningCadence: string;
    prioritySystem: string;
  };
  health: {
    sleepTargetHours: number;
    movementGoalMinutes: number;
    stressApproach: string;
    nutritionStyle: string;
  };
  finance: {
    budgetCadence: string;
    savingsPriority: string;
    riskProfile: string;
    spendingGuardrailPercent: number;
  };
  journal: {
    reflectionFrequency: string;
    reflectionDepth: string;
    gratitudeMode: string;
  };
};

type OnboardingSnapshot = {
  role: string;
  preferredTone: string;
  coachAvatar: string;
  coachPreferences: CoachPreferences;
  domainPreferences: DomainPreferences;
  mentor: Mentor;
  goals: Goal[];
  answers: Answer[];
  schedule: Availability;
  planner: {
    goals: Goal[];
    availability: Availability;
    notifications: { remindersEnabled: boolean };
    integrations: { calendarSync: boolean; taskManagementSync: boolean };
  };
};

type FormState = {
  role: string;
  preferredTone: string;
  mentorStyle: string;
  coachCommunicationStyle: string;
  coachChallengeLevel: number;
  coachAccountabilityMode: string;
  coachDecisionStyle: string;
  productivityFocusStyle: string;
  productivityDeepWorkTargetMinutes: number;
  productivityPlanningCadence: string;
  productivityPrioritySystem: string;
  healthSleepTargetHours: number;
  healthMovementGoalMinutes: number;
  healthStressApproach: string;
  healthNutritionStyle: string;
  financeBudgetCadence: string;
  financeSavingsPriority: string;
  financeRiskProfile: string;
  financeSpendingGuardrailPercent: number;
  journalReflectionFrequency: string;
  journalReflectionDepth: string;
  journalGratitudeMode: string;
  timezone: string;
  workStart: string;
  workEnd: string;
  dndStart: string;
  dndEnd: string;
  checkInTime: string;
  checkInFrequency: Frequency;
  remindersEnabled: boolean;
  calendarSync: boolean;
  taskManagementSync: boolean;
};

const defaultSmartField = (): SmartCriteriaField => ({ checked: false, note: '' });

const defaultSmartCriteria = (): SmartCriteria => ({
  specific: defaultSmartField(),
  measurable: defaultSmartField(),
  achievable: defaultSmartField(),
  relevant: defaultSmartField(),
  timeBound: defaultSmartField(),
});

const defaultAvailability = (): Availability => ({
  workHours: { start: '09:00', end: '17:00' },
  dndHours: { start: '22:00', end: '08:00' },
  checkIn: { preferredTime: '09:00', frequency: 'daily' },
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
});

const defaultCoachPreferences = (): CoachPreferences => ({
  communicationStyle: 'adaptive',
  challengeLevel: 6,
  accountabilityMode: 'balanced',
  decisionStyle: 'data-driven',
});

const defaultDomainPreferences = (): DomainPreferences => ({
  productivity: {
    focusStyle: 'deep-work',
    deepWorkTargetMinutes: 120,
    planningCadence: 'daily',
    prioritySystem: 'impact-first',
  },
  health: {
    sleepTargetHours: 7.5,
    movementGoalMinutes: 45,
    stressApproach: 'mindfulness',
    nutritionStyle: 'balanced',
  },
  finance: {
    budgetCadence: 'weekly',
    savingsPriority: 'steady',
    riskProfile: 'moderate',
    spendingGuardrailPercent: 80,
  },
  journal: {
    reflectionFrequency: 'daily',
    reflectionDepth: 'balanced',
    gratitudeMode: '3-things',
  },
});

const asObject = (value: unknown): Record<string, unknown> => {
  if (typeof value === 'object' && value !== null) {
    return value as Record<string, unknown>;
  }
  return {};
};

const asString = (value: unknown, fallback = ''): string => {
  return typeof value === 'string' ? value : fallback;
};

const asBoolean = (value: unknown, fallback = false): boolean => {
  return typeof value === 'boolean' ? value : fallback;
};

const asNumber = (value: unknown, fallback = 0): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return fallback;
};

const asStringArray = (value: unknown): string[] => {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
};

const toFrequency = (value: unknown): Frequency => {
  if (value === 'daily' || value === 'weekly' || value === 'biweekly') {
    return value;
  }
  return 'daily';
};

const normalizeSmartCriteriaField = (value: unknown): SmartCriteriaField => {
  const field = asObject(value);
  return {
    checked: asBoolean(field.checked, false),
    note: asString(field.note, ''),
  };
};

const normalizeGoal = (value: unknown, index: number): Goal => {
  const goal = asObject(value);
  const smartCriteria = asObject(goal.smartCriteria);
  return {
    id: asString(goal.id, `goal-${index + 1}`),
    title: asString(goal.title, `Goal ${index + 1}`),
    description: asString(goal.description, ''),
    category: asString(goal.category, 'General'),
    priority: asString(goal.priority, 'Medium'),
    milestones: asStringArray(goal.milestones),
    endDate: asString(goal.endDate, ''),
    estimatedEffortHours: typeof goal.estimatedEffortHours === 'number' ? goal.estimatedEffortHours : 0,
    whyItMatters: asString(goal.whyItMatters, ''),
    smartCriteria: {
      specific: normalizeSmartCriteriaField(smartCriteria.specific),
      measurable: normalizeSmartCriteriaField(smartCriteria.measurable),
      achievable: normalizeSmartCriteriaField(smartCriteria.achievable),
      relevant: normalizeSmartCriteriaField(smartCriteria.relevant),
      timeBound: normalizeSmartCriteriaField(smartCriteria.timeBound),
    },
  };
};

const normalizeSnapshot = (value: unknown, fallbackName: string): OnboardingSnapshot => {
  const source = asObject(value);
  const planner = asObject(source.planner);
  const schedule = asObject(source.schedule);
  const availability = asObject(planner.availability);
  const selectedAvailability = Object.keys(availability).length > 0 ? availability : schedule;

  const workHours = asObject(selectedAvailability.workHours);
  const dndHours = asObject(selectedAvailability.dndHours);
  const checkIn = asObject(selectedAvailability.checkIn);

  const goals = Array.isArray(source.goals)
    ? source.goals.map((goal, index) => normalizeGoal(goal, index))
    : [];

  const mentor = asObject(source.mentor);
  const coachPreferencesSource = asObject(source.coachPreferences);
  const domainPreferencesSource = asObject(source.domainPreferences);
  const productivityPrefs = asObject(domainPreferencesSource.productivity);
  const healthPrefs = asObject(domainPreferencesSource.health);
  const financePrefs = asObject(domainPreferencesSource.finance);
  const journalPrefs = asObject(domainPreferencesSource.journal);
  const notifications = asObject(planner.notifications);
  const integrations = asObject(planner.integrations);

  const coachDefaults = defaultCoachPreferences();
  const domainDefaults = defaultDomainPreferences();

  const normalizedCoachPreferences: CoachPreferences = {
    communicationStyle: asString(coachPreferencesSource.communicationStyle, coachDefaults.communicationStyle),
    challengeLevel: asNumber(coachPreferencesSource.challengeLevel, coachDefaults.challengeLevel),
    accountabilityMode: asString(coachPreferencesSource.accountabilityMode, coachDefaults.accountabilityMode),
    decisionStyle: asString(coachPreferencesSource.decisionStyle, coachDefaults.decisionStyle),
  };

  const normalizedDomainPreferences: DomainPreferences = {
    productivity: {
      focusStyle: asString(productivityPrefs.focusStyle, domainDefaults.productivity.focusStyle),
      deepWorkTargetMinutes: asNumber(
        productivityPrefs.deepWorkTargetMinutes,
        domainDefaults.productivity.deepWorkTargetMinutes
      ),
      planningCadence: asString(productivityPrefs.planningCadence, domainDefaults.productivity.planningCadence),
      prioritySystem: asString(productivityPrefs.prioritySystem, domainDefaults.productivity.prioritySystem),
    },
    health: {
      sleepTargetHours: asNumber(healthPrefs.sleepTargetHours, domainDefaults.health.sleepTargetHours),
      movementGoalMinutes: asNumber(healthPrefs.movementGoalMinutes, domainDefaults.health.movementGoalMinutes),
      stressApproach: asString(healthPrefs.stressApproach, domainDefaults.health.stressApproach),
      nutritionStyle: asString(healthPrefs.nutritionStyle, domainDefaults.health.nutritionStyle),
    },
    finance: {
      budgetCadence: asString(financePrefs.budgetCadence, domainDefaults.finance.budgetCadence),
      savingsPriority: asString(financePrefs.savingsPriority, domainDefaults.finance.savingsPriority),
      riskProfile: asString(financePrefs.riskProfile, domainDefaults.finance.riskProfile),
      spendingGuardrailPercent: asNumber(
        financePrefs.spendingGuardrailPercent,
        domainDefaults.finance.spendingGuardrailPercent
      ),
    },
    journal: {
      reflectionFrequency: asString(journalPrefs.reflectionFrequency, domainDefaults.journal.reflectionFrequency),
      reflectionDepth: asString(journalPrefs.reflectionDepth, domainDefaults.journal.reflectionDepth),
      gratitudeMode: asString(journalPrefs.gratitudeMode, domainDefaults.journal.gratitudeMode),
    },
  };

  const normalizedAvailability: Availability = {
    workHours: {
      start: asString(workHours.start, '09:00'),
      end: asString(workHours.end, '17:00'),
    },
    dndHours: {
      start: asString(dndHours.start, '22:00'),
      end: asString(dndHours.end, '08:00'),
    },
    checkIn: {
      preferredTime: asString(checkIn.preferredTime, '09:00'),
      frequency: toFrequency(checkIn.frequency),
    },
    timezone: asString(selectedAvailability.timezone, defaultAvailability().timezone),
  };

  const answers = Array.isArray(source.answers)
    ? source.answers
        .map((answer, index) => {
          const answerObj = asObject(answer);
          return {
            id: asString(answerObj.id, `answer-${index + 1}`),
            answer: asString(answerObj.answer, ''),
            description: asString(answerObj.description, ''),
          };
        })
        .filter((answer) => answer.answer.length > 0)
    : [];

  return {
    role: asString(source.role, 'Professional'),
    preferredTone: asString(source.preferredTone, 'Friendly'),
    coachAvatar: asString(source.coachAvatar, '/avatars/default.svg'),
    coachPreferences: normalizedCoachPreferences,
    domainPreferences: normalizedDomainPreferences,
    mentor: {
      archetype: asString(mentor.archetype, 'Guide'),
      style: asString(mentor.style, 'Friendly'),
      name: asString(mentor.name, fallbackName),
      avatar: asString(mentor.avatar, asString(source.coachAvatar, '/avatars/default.svg')),
    },
    goals: goals.map((goal) => ({
      ...goal,
      smartCriteria: goal.smartCriteria ?? defaultSmartCriteria(),
    })),
    answers,
    schedule: normalizedAvailability,
    planner: {
      goals,
      availability: normalizedAvailability,
      notifications: {
        remindersEnabled: asBoolean(notifications.remindersEnabled, true),
      },
      integrations: {
        calendarSync: asBoolean(integrations.calendarSync, false),
        taskManagementSync: asBoolean(integrations.taskManagementSync, false),
      },
    },
  };
};

const toFormState = (snapshot: OnboardingSnapshot): FormState => ({
  role: snapshot.role,
  preferredTone: snapshot.preferredTone,
  mentorStyle: snapshot.mentor.style,
  coachCommunicationStyle: snapshot.coachPreferences.communicationStyle,
  coachChallengeLevel: snapshot.coachPreferences.challengeLevel,
  coachAccountabilityMode: snapshot.coachPreferences.accountabilityMode,
  coachDecisionStyle: snapshot.coachPreferences.decisionStyle,
  productivityFocusStyle: snapshot.domainPreferences.productivity.focusStyle,
  productivityDeepWorkTargetMinutes: snapshot.domainPreferences.productivity.deepWorkTargetMinutes,
  productivityPlanningCadence: snapshot.domainPreferences.productivity.planningCadence,
  productivityPrioritySystem: snapshot.domainPreferences.productivity.prioritySystem,
  healthSleepTargetHours: snapshot.domainPreferences.health.sleepTargetHours,
  healthMovementGoalMinutes: snapshot.domainPreferences.health.movementGoalMinutes,
  healthStressApproach: snapshot.domainPreferences.health.stressApproach,
  healthNutritionStyle: snapshot.domainPreferences.health.nutritionStyle,
  financeBudgetCadence: snapshot.domainPreferences.finance.budgetCadence,
  financeSavingsPriority: snapshot.domainPreferences.finance.savingsPriority,
  financeRiskProfile: snapshot.domainPreferences.finance.riskProfile,
  financeSpendingGuardrailPercent: snapshot.domainPreferences.finance.spendingGuardrailPercent,
  journalReflectionFrequency: snapshot.domainPreferences.journal.reflectionFrequency,
  journalReflectionDepth: snapshot.domainPreferences.journal.reflectionDepth,
  journalGratitudeMode: snapshot.domainPreferences.journal.gratitudeMode,
  timezone: snapshot.schedule.timezone,
  workStart: snapshot.schedule.workHours.start,
  workEnd: snapshot.schedule.workHours.end,
  dndStart: snapshot.schedule.dndHours.start,
  dndEnd: snapshot.schedule.dndHours.end,
  checkInTime: snapshot.schedule.checkIn.preferredTime,
  checkInFrequency: snapshot.schedule.checkIn.frequency,
  remindersEnabled: snapshot.planner.notifications.remindersEnabled,
  calendarSync: snapshot.planner.integrations.calendarSync,
  taskManagementSync: snapshot.planner.integrations.taskManagementSync,
});

const ProfilePage = () => {
  const { user, setOnboardingCompleted, logout } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [snapshot, setSnapshot] = useState<OnboardingSnapshot | null>(null);
  const [formState, setFormState] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [redoing, setRedoing] = useState(false);
  const [endingAllSessions, setEndingAllSessions] = useState(false);

  const { token } = useAuth();
  // 'missing' is a person with no onboarding on file yet, not a failure.
  const [loadError, setLoadError] = useState<'missing' | 'failed' | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      // The route is already behind sign-in. The session may be a cookie with
      // no stored token, so send the token when there is one rather than
      // bouncing to /login when there isn't.
      const response = await fetch('/api/onboarding/getOnboardingData', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });

      if (response.status === 404) {
        setLoadError('missing');
        return;
      }
      if (!response.ok) {
        throw new Error(`Profile request failed with status ${response.status}`);
      }

      const data = await response.json();
      const normalized = normalizeSnapshot(data, user?.name || 'Your alter ego');
      setSnapshot(normalized);
      setFormState(toFormState(normalized));
    } catch (error) {
      console.error('Could not load profile:', error);
      setLoadError('failed');
    } finally {
      setLoading(false);
    }
  }, [token, user?.name]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleSave = async (event?: React.FormEvent, goalsOverride?: Goal[]) => {
    event?.preventDefault();

    if (!snapshot || !formState) {
      return;
    }

    const role = formState.role.trim();
    if (!role) {
      toast({
        title: 'Role required',
        description: 'Please set your role before saving.',
        variant: 'destructive',
      });
      return;
    }

    const goals = goalsOverride ?? snapshot.goals;
    const availability: Availability = {
      workHours: { start: formState.workStart, end: formState.workEnd },
      dndHours: { start: formState.dndStart, end: formState.dndEnd },
      checkIn: {
        preferredTime: formState.checkInTime,
        frequency: formState.checkInFrequency,
      },
      timezone: formState.timezone,
    };

    const mentor: Mentor = {
      archetype: snapshot.mentor.archetype,
      style: formState.mentorStyle,
      name: snapshot.mentor.name || user?.name || 'Your alter ego',
      avatar: snapshot.mentor.avatar || snapshot.coachAvatar || '/avatars/default.svg',
    };

    const coachPreferences: CoachPreferences = {
      communicationStyle: formState.coachCommunicationStyle,
      challengeLevel: Number(formState.coachChallengeLevel) || 0,
      accountabilityMode: formState.coachAccountabilityMode,
      decisionStyle: formState.coachDecisionStyle,
    };

    const domainPreferences: DomainPreferences = {
      productivity: {
        focusStyle: formState.productivityFocusStyle,
        deepWorkTargetMinutes: Number(formState.productivityDeepWorkTargetMinutes) || 0,
        planningCadence: formState.productivityPlanningCadence,
        prioritySystem: formState.productivityPrioritySystem,
      },
      health: {
        sleepTargetHours: Number(formState.healthSleepTargetHours) || 0,
        movementGoalMinutes: Number(formState.healthMovementGoalMinutes) || 0,
        stressApproach: formState.healthStressApproach,
        nutritionStyle: formState.healthNutritionStyle,
      },
      finance: {
        budgetCadence: formState.financeBudgetCadence,
        savingsPriority: formState.financeSavingsPriority,
        riskProfile: formState.financeRiskProfile,
        spendingGuardrailPercent: Number(formState.financeSpendingGuardrailPercent) || 0,
      },
      journal: {
        reflectionFrequency: formState.journalReflectionFrequency,
        reflectionDepth: formState.journalReflectionDepth,
        gratitudeMode: formState.journalGratitudeMode,
      },
    };

    const payload: OnboardingSnapshot = {
      role,
      preferredTone: formState.preferredTone,
      coachAvatar: snapshot.coachAvatar || mentor.avatar,
      coachPreferences,
      domainPreferences,
      mentor,
      goals: goals.map((goal) => ({
        ...goal,
        smartCriteria: goal.smartCriteria || defaultSmartCriteria(),
      })),
      answers: snapshot.answers,
      schedule: availability,
      planner: {
        goals,
        availability,
        notifications: {
          remindersEnabled: formState.remindersEnabled,
        },
        integrations: {
          calendarSync: formState.calendarSync,
          taskManagementSync: formState.taskManagementSync,
        },
      },
    };

    setSaving(true);
    try {
      const response = await fetch('/api/onboarding/updateOnboardingData', {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error('Profile update failed');
      }

      setSnapshot(payload);
      setFormState(toFormState(payload));
      toast(
        goalsOverride
          ? { title: 'Goals saved', description: 'The Coach and the goal pickers use the new list.' }
          : { title: 'Profile updated', description: 'Your preferences were saved.' },
      );
      return true;
    } catch (error) {
      toast({
        title: 'Save failed',
        description: error instanceof Error ? error.message : 'Unable to save profile updates.',
        variant: 'destructive',
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleRedoOnboarding = async () => {
    if (!window.confirm('Redo onboarding will open the onboarding flow again. Continue?')) {
      return;
    }

    setRedoing(true);
    try {
      const response = await fetch('/api/onboarding/redo', {
        method: 'PATCH',
        credentials: 'include',
        headers: authHeaders(token),
      });

      if (!response.ok) {
        throw new Error('Unable to start onboarding redo');
      }

      setOnboardingCompleted(false);
      toast({
        title: 'Onboarding reset',
        description: 'You can now walk through onboarding again.',
      });
      navigate('/onboarding?redo=true', { replace: true });
    } catch (error) {
      toast({
        title: 'Redo unavailable',
        description: error instanceof Error ? error.message : 'Please try again in a moment.',
        variant: 'destructive',
      });
    } finally {
      setRedoing(false);
    }
  };

  const handleLogoutAllDevices = async () => {
    if (!window.confirm('This will sign you out from all devices. Continue?')) {
      return;
    }

    setEndingAllSessions(true);
    try {
      const response = await fetch('/api/auth/logout-all', {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Unable to revoke all sessions right now.');
      }

      toast({
        title: 'All sessions ended',
        description: 'You have been logged out on all devices.',
      });
      logout();
    } catch (error) {
      toast({
        title: 'Could not end all sessions',
        description: error instanceof Error ? error.message : 'Please try again shortly.',
        variant: 'destructive',
      });
    } finally {
      setEndingAllSessions(false);
    }
  };

  if (!loading && loadError) {
    return (
      <div className="min-h-full bg-background px-4 py-6 sm:px-6 md:px-8">
        <div className="mx-auto max-w-xl pt-10">
          {loadError === 'missing' ? (
            <EmptyState
              icon={Sparkles}
              title="No profile yet"
              description="Answer a few questions and your alter ego will have something to work from."
              action={<Button onClick={() => navigate('/onboarding?redo=true')}>Set up your profile</Button>}
            />
          ) : (
            <EmptyState
              icon={RefreshCcw}
              title="Couldn’t load your profile"
              description="Something went wrong on our side. Nothing you saved is lost."
              action={<Button onClick={() => void loadProfile()}>Try again</Button>}
            />
          )}
        </div>
      </div>
    );
  }

  const setupDirty =
    Boolean(formState && snapshot) && JSON.stringify(formState) !== JSON.stringify(toFormState(snapshot as OnboardingSnapshot));

  if (loading || !formState || !snapshot) {
    return (
      <div className="min-h-full bg-background px-4 py-6 sm:px-6 md:px-8">
        <div className="mx-auto max-w-6xl animate-pulse space-y-4">
          <div className="h-28 rounded-3xl bg-muted" />
          <div className="h-40 rounded-2xl bg-muted" />
          <div className="h-72 rounded-2xl bg-muted" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-background px-4 py-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          icon={Sparkles}
          title={user?.name || 'Your profile'}
          description="Keep this current and everything else stays aligned with it."
        />

        <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <article className="min-w-0 rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-5">
            <div className="mb-3 hidden rounded-lg sm:inline-flex bg-accent p-2 text-accent-foreground">
              <Target className="h-4 w-4" />
            </div>
            <p className="text-xl font-semibold text-foreground sm:text-2xl">{snapshot.goals.length}</p>
            <p className="text-xs text-muted-foreground sm:text-sm">Goals you are working on</p>
          </article>

          <article className="min-w-0 rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-5">
            <div className="mb-3 hidden rounded-lg sm:inline-flex bg-accent p-2 text-accent-foreground">
              <Clock3 className="h-4 w-4" />
            </div>
            <p className="text-xl font-semibold capitalize text-foreground sm:text-2xl">{formState.checkInFrequency}</p>
            <p className="text-xs text-muted-foreground sm:text-sm">How often you check in</p>
          </article>

          <article className="min-w-0 rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-5">
            <div className="mb-3 hidden rounded-lg sm:inline-flex bg-accent p-2 text-accent-foreground">
              <UserRound className="h-4 w-4" />
            </div>
            <p className="text-xl font-semibold text-foreground sm:text-2xl">{snapshot.mentor.archetype}</p>
            <p className="text-xs text-muted-foreground sm:text-sm">How it thinks</p>
          </article>

          <article className="min-w-0 rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-5">
            <div className="mb-3 hidden rounded-lg sm:inline-flex bg-accent p-2 text-accent-foreground">
              <Sparkles className="h-4 w-4" />
            </div>
            <p className="truncate text-lg font-semibold text-foreground" title={formState.timezone}>{formState.timezone.split('/').pop()?.replace(/_/g, ' ')}</p>
            <p className="text-xs text-muted-foreground sm:text-sm">Your timezone</p>
          </article>
        </section>

        <div data-tour="goals">
          <ProfileGoals goals={snapshot.goals} saving={saving} onSave={(next) => handleSave(undefined, next)} />
        </div>

        <section className="space-y-4">
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-foreground">Your setup</h2>
              <p className="text-sm text-muted-foreground">Tap to change anything. Save appears once you do.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLogoutAllDevices}
                disabled={endingAllSessions}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-muted px-4 py-2 text-sm font-medium text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LogOut className="h-4 w-4" />
                {endingAllSessions ? 'Ending Sessions...' : 'Log out everywhere'}
              </button>
              <button
                type="button"
                onClick={handleRedoOnboarding}
                disabled={redoing}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-destructive/30 bg-card px-4 py-2 text-sm font-medium text-destructive transition hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCcw className="h-4 w-4" />
                {redoing ? 'Preparing...' : 'Run setup again'}
              </button>
            </div>
          </div>

          <ProfileSetup
            form={formState}
            dirty={setupDirty}
            saving={saving}
            onChange={(patch) => setFormState((prev) => (prev ? { ...prev, ...patch } : prev))}
            onSave={() => void handleSave()}
            onDiscard={() => setFormState(toFormState(snapshot))}
          />
        </section>
      </div>
    </div>
  );
};

export default ProfilePage;
