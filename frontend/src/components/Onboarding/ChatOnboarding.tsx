import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Message, PlannerData, UserRole, Answer, Goal, Mentor, ChatBubbleProps } from './utils/onboardingUtils';
import { ChatContainer } from './UI/ChatContainer';
import RoleSelection from './introduction/RoleSelection';
import StepGoals from './goals/StepGoals';
import Personalization from './introduction/Personalization';
import StepPlanner from './planner/StepPlanner';
import ProgressBar from './UI/ProgressBar';
import { browserTimeZone, createMessage } from './utils/onboardingUtils';
import StepMentor from './Mentor/MentorComponent';
import LoadingScreen from './loading/LoadingScreen';
import { useAuth } from '../../context/AuthContext';

interface ChatOnboardingProps {
  onComplete: (data: {
    role: UserRole;
    goals: Goal[];
    answers: Answer[];
    mentor: Mentor;
    planner: PlannerData;
  }) => void;
}

const ChatOnboarding: React.FC<ChatOnboardingProps> = ({ onComplete }) => {
  const { token } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [currentStep, setCurrentStep] = useState<'intro' | 'role' | 'personalization' | 'goals' | 'planner' | 'mentor' | 'complete'>('intro');
  const [, setPreviousStep] = useState<'intro' | 'role' | 'personalization' | 'goals' | 'planner' | 'mentor' | 'complete'>('intro');
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [selectedGoals, setSelectedGoals] = useState<Goal[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Answer[]>([]);
  const [plannerData, setPlannerData] = useState<PlannerData>({
    goals: [],
    availability: {
      workHours: { start: '09:00', end: '17:00' },
      dndHours: { start: '22:00', end: '08:00' },
      checkIn: { preferredTime: '09:00', frequency: 'daily' },
      timezone: browserTimeZone(),
    },
    notifications: {
      remindersEnabled: true,
    },
    integrations: {
      calendarSync: false,
      taskManagementSync: false,
    },
  });
  const [isLoading, setIsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingMentor, setPendingMentor] = useState<Mentor | null>(null);
  // StepPlanner writes ChatBubbleProps-shaped entries here. The value is
  // deliberately not destructured: nothing reads this history back.
  const [, setChatHistory] = useState<ChatBubbleProps[]>([]);

  const addMessage = (content: string | React.ReactNode, sender: 'user' | 'assistant', delay = 0) => {
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        setMessages((prev) => [...prev, createMessage(content, sender)]);
        resolve();
      }, delay);
    });
  };

  const simulateTyping = async (duration = 1500) => {
    setIsTyping(true);
    await new Promise((resolve) => setTimeout(resolve, duration));
    setIsTyping(false);
  };

  const handleIntroductionSelect = async () => {
    setCurrentStep('role');
    await addMessage("Let's start onboarding!", 'user');
    await simulateTyping();
    await addMessage("Let's begin by selecting your role.", 'assistant', 300);
    setPreviousStep('intro');
  };

  const handleRoleSelect = async (role: UserRole) => {
    setCurrentStep('personalization');
    setSelectedRole(role);
    await addMessage(
      <div className="flex items-center gap-2">
        <span>I'm currently a</span>
        <span className="rounded-full bg-primary-foreground/20 px-2 py-1 text-sm text-primary-foreground">{role}</span>
      </div>,
      'user'
    );
    await simulateTyping();
    await addMessage(
      "Great choice! Let's personalize your experience by selecting your priorities.",
      'assistant',
      300
    );
    setPreviousStep('role');
  };

  const handlePersonalizationSelect = async (answers: Answer[]) => {
    setCurrentStep('goals');
    setSelectedAnswers(answers);
    await addMessage(
      <div className="flex flex-col gap-2">
        <span>My priorities are:</span>
        {answers.map((answer) => (
          <div key={answer.id} className="rounded-full bg-primary-foreground/20 px-2 py-1 text-sm text-primary-foreground">
            <span className="font-semibold">{answer.answer}</span>: {answer.description}
          </div>
        ))}
      </div>,
      'user'
    );
    await simulateTyping();
    await addMessage(
      "Thanks for sharing! Let's identify which goals you'd like to achieve.",
      'assistant',
      300
    );
    setPreviousStep('personalization');
  };

  const handleGoalsUpdate = (goals: Goal[]) => {
    setSelectedGoals(goals);
    setPlannerData({ ...plannerData, goals });
  };

  const handleGoalsSelect = async (goals: Goal[]) => {
    setCurrentStep('planner');
    setSelectedGoals(goals);
    setPlannerData({ ...plannerData, goals });
    await addMessage(
      <div className="flex flex-col gap-2">
        <span>My goals are:</span>
        {goals.map((goal) => (
          <span key={goal.id} className="rounded-full bg-primary-foreground/20 px-2 py-1 text-sm text-primary-foreground">
            {goal.title}
          </span>
        ))}
      </div>,
      'user'
    );
    await simulateTyping();
    await addMessage(
      "Awesome goals! Let's set up your planner to achieve them.",
      'assistant',
      300
    );
    setPreviousStep('goals');
  };

  const handlePlannerSubmit = async () => {
  setCurrentStep('mentor');
  await addMessage(
    <div className="flex flex-col gap-2">
      <span>My planner is set up with {plannerData.goals.length} {plannerData.goals.length === 1 ? 'goal' : 'goals'}.</span>
      <div className="flex flex-wrap gap-2">
        {plannerData.goals.map((goal) => (
          <span key={goal.id} className="rounded-full bg-primary-foreground/20 px-2 py-1 text-sm text-primary-foreground">
            Goal: {goal.title}{goal.whyItMatters ? ` (${goal.whyItMatters})` : ''}
          </span>
        ))}
        <span className="rounded-full bg-primary-foreground/20 px-2 py-1 text-sm text-primary-foreground">
          Availability: {plannerData.availability.workHours.start} - {plannerData.availability.workHours.end}
        </span>
        <span className="rounded-full bg-primary-foreground/20 px-2 py-1 text-sm text-primary-foreground">
          Reminders: {plannerData.notifications.remindersEnabled ? 'Enabled' : 'Disabled'}
        </span>
      </div>
    </div>,
    'user'
  );
  await simulateTyping();
  await addMessage(
    "Great! Now, let’s meet your AI Alter Ego!",
    'assistant',
    300
  );
  setPreviousStep('planner');
};

  /**
   * Saves onboarding. Only a save that reached the server finishes it: a
   * failure used to be logged and then reported as done, so the person landed
   * on the dashboard, and was sent back through every step at the next sign-in.
   */
  const submitOnboarding = async (selectedMentor: Mentor) => {
    const onboardingData = {
      role: selectedRole!,
      goals: plannerData.goals,
      answers: selectedAnswers,
      mentor: selectedMentor,
      preferredTone: selectedMentor.style,
      coachAvatar: selectedMentor.avatar,
      schedule: plannerData.availability,
      planner: plannerData,
    };

    setSubmitting(true);
    setSubmitError(null);
    try {
      const response = await fetch('/api/onboarding/onboardNewUser', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify(onboardingData),
      });

      if (!response.ok) {
        throw new Error(`Saving onboarding failed with status ${response.status}`);
      }

      setPendingMentor(selectedMentor);
      setCurrentStep('complete');
      setPreviousStep('mentor');
      setIsLoading(true);
    } catch (error) {
      console.error('Error submitting onboarding data:', error);
      setPendingMentor(selectedMentor);
      setSubmitError('We couldn’t save your answers. Check your connection and try again — nothing you picked is lost.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMentorSelect = async (selectedMentor: Mentor) => {
    if (submitting) return;
    await addMessage(
      <div className="flex flex-col gap-2">
        <span>My AI AlterEgo:</span>
        <span className="rounded-full bg-primary-foreground/20 px-2 py-1 text-sm text-primary-foreground">
          {selectedMentor.name} ({selectedMentor.archetype}, {selectedMentor.style})
        </span>
      </div>,
      'user'
    );
    await submitOnboarding(selectedMentor);
  };

  const finishOnboarding = () => {
    setIsLoading(false);
    // Marking it complete lets the onboarding route send the person on to the app.
    onComplete({
      role: selectedRole!,
      goals: plannerData.goals,
      answers: selectedAnswers,
      planner: plannerData,
      mentor: pendingMentor!,
    });
  };

  const handleBack = async () => {
    if (currentStep === 'role') {
      await simulateTyping();
      await addMessage(
        <div className="space-y-3">
          <h2 className="text-xl font-bold text-foreground">Welcome to Alter Ego</h2>
          <p className="text-muted-foreground">Five steps, so it knows who you want to become.</p>
        </div>,
        'assistant'
      );
      setCurrentStep('intro');
      setPreviousStep('intro');
    } else if (currentStep === 'personalization') {
      await simulateTyping();
      await addMessage("Let's begin by selecting your role.", 'assistant', 300);
      setCurrentStep('role');
      setPreviousStep('intro');
      setSelectedAnswers([]);
    } else if (currentStep === 'goals') {
      await simulateTyping();
      await addMessage(
        "Let's personalize your experience by selecting your priorities.",
        'assistant',
        300
      );
      setCurrentStep('personalization');
      setPreviousStep('role');
      setSelectedGoals([]);
      setPlannerData({ ...plannerData, goals: [] });
    } else if (currentStep === 'planner') {
      await simulateTyping();
      await addMessage(
        "Let's identify which goals you'd like to achieve.",
        'assistant',
        300
      );
      setCurrentStep('goals');
      setPreviousStep('personalization');
    } else if (currentStep === 'mentor') {
      await simulateTyping();
      await addMessage(
        "Awesome goals! Let's set up your planner to achieve them.",
        'assistant',
        300
      );
      setCurrentStep('planner');
      setPreviousStep('goals');
    }
  };

  useEffect(() => {
    let isMounted = true;
    const initialize = async () => {
      await simulateTyping(1000);
      if (!isMounted) return;
      await addMessage(
        <div className="space-y-3">
          <h2 className="text-xl font-bold text-foreground">Welcome to Alter Ego</h2>
          <p className="text-muted-foreground">Five steps, so it knows who you want to become.</p>
        </div>,
        'assistant'
      );
      setCurrentStep('intro');
      setPreviousStep('intro');
    };
    initialize();
    return () => {
      isMounted = false;
    };
  }, []);

  return ( 
    <div className="min-h-screen w-full flex flex-col bg-background">
      {isLoading && <LoadingScreen onComplete={finishOnboarding} />}
      <div className="p-4 z-20">
        <ProgressBar currentStep={currentStep} tone={null} />
      </div>
      <div className="relative flex-1 overflow-x-clip">
        <ChatContainer messages={messages} isTyping={isTyping} className="mx-auto min-h-full w-full max-w-3xl px-4 pb-12" coachAvatar="">
          <AnimatePresence mode="wait">
            {!isTyping && currentStep !== 'complete' && (
              <motion.div
                key={currentStep}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.2 }}
                className="mx-auto my-6 w-full max-w-2xl"
              >
                {currentStep === 'intro' && (
                  // <ChatBubble isUser={true}>
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={handleIntroductionSelect}
                        className="rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        Get started
                      </button>
                    </div>
                  // </ChatBubble>
                )}
                {currentStep === 'role' && <RoleSelection onSelect={handleRoleSelect} />}
                {currentStep === 'personalization' && (
                  <Personalization
                    userRole={selectedRole}
                    onSelect={handlePersonalizationSelect}
                    onBack={handleBack}
                  />
                )}
                {currentStep === 'goals' && (
                  <StepGoals
                    selectedGoals={selectedGoals}
                    userRole={selectedRole}
                    onSelect={handleGoalsSelect}
                    onUpdateGoals={handleGoalsUpdate}
                    onBack={handleBack}
                  />
                )}
                {currentStep === 'planner' && (
                  <StepPlanner
                    plannerData={plannerData}
                    onUpdatePlanner={setPlannerData}
                    onSubmit={handlePlannerSubmit}
                    setChatHistory={setChatHistory}
                    errors={{}}
                    onBack={handleBack}
                  />
                )}
                {currentStep === 'mentor' && (
                  <StepMentor onSelect={handleMentorSelect} onBack={handleBack} />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </ChatContainer>
      </div>
      {(submitting || submitError) && (
        <div className="sticky bottom-4 z-10 mx-auto w-full max-w-2xl px-4" role="status" aria-live="polite">
          {submitting ? (
            <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground shadow-sm">
              Saving your answers…
            </div>
          ) : (
            <div className="flex flex-col gap-3 rounded-xl border border-destructive/40 bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-foreground">{submitError}</p>
              <button
                type="button"
                onClick={() => pendingMentor && void submitOnboarding(pendingMentor)}
                className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Try again
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ChatOnboarding;