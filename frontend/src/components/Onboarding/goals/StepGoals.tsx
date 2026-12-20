import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, X, Target, CheckCircle, AlertCircle } from 'lucide-react';
import { Goal, UserRole, SmartCriteria } from '../utils/onboardingUtils';
import {
  SUGGESTED_GOALS_STUDENT,
  SUGGESTED_GOALS_WORK,
  SUGGESTED_GOALS_FREELANCER,
  SUGGESTED_GOALS_OTHER,
} from '../utils/onboardingUtils';
import { StepHeader } from '../UI/StepHeader';

interface StepGoalsProps {
  selectedGoals: Goal[];
  userRole: UserRole | null;
  onSelect: (goals: Goal[]) => void;
  onUpdateGoals: (goals: Goal[]) => void;
  onBack: () => void;
}

interface GoalFormState {
  title: string;
  description: string;
  category: string;
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  estimatedEffortHours?: number;
  endDate?: string;
  whyItMatters?: string;
  milestones: string[];
  smartCriteria: SmartCriteria;
  isEditing?: boolean;
  editGoalId?: string;
}

export const GoalForm: React.FC<{
  goalForm: GoalFormState;
  setGoalForm: React.Dispatch<React.SetStateAction<GoalFormState>>;
  onSubmit: () => void;
  onCancel: () => void;
}> = ({ goalForm, setGoalForm, onSubmit, onCancel }) => {
  const [errors, setErrors] = useState<{ title?: string; description?: string }>({});
  const requiredFields = [
    { name: 'title', value: goalForm.title.trim() },
    { name: 'description', value: goalForm.description.trim() },
  ];
  const completedFields = requiredFields.filter((field) => field.value).length;

  useEffect(() => {
    setErrors({
      title: goalForm.title.trim() ? undefined : 'Title is required',
      description: goalForm.description.trim() ? undefined : 'Description is required',
    });
  }, [goalForm.title, goalForm.description]);

  const handleFormChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value, type } = e.target;
    if (name.includes('smartCriteria.')) {
      const parts = name.split('.');
      const criterion = parts[1];
      const field = parts[2];
      setGoalForm({
        ...goalForm,
        smartCriteria: {
          ...goalForm.smartCriteria,
          [criterion]: {
            ...goalForm.smartCriteria[criterion as keyof SmartCriteria],
            [field]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value,
          },
        },
      });
    } else {
      setGoalForm({
        ...goalForm,
        [name]: type === 'number' ? (value ? Number(value) : undefined) : value,
      });
    }
  };

  const addMilestone = () => {
    setGoalForm({
      ...goalForm,
      milestones: [...goalForm.milestones, ''],
    });
  };

  const updateMilestone = (index: number, value: string) => {
    const updatedMilestones = [...goalForm.milestones];
    updatedMilestones[index] = value;
    setGoalForm({
      ...goalForm,
      milestones: updatedMilestones,
    });
  };

  const removeMilestone = (index: number) => {
    setGoalForm({
      ...goalForm,
      milestones: goalForm.milestones.filter((_, i) => i !== index),
    });
  };

  const validateAndSubmit = () => {
    if (!goalForm.title.trim() || !goalForm.description.trim()) {
      return;
    }
    onSubmit();
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="fixed inset-0 flex items-center justify-center z-50 bg-black/50"
    >
      <div className="bg-card rounded-2xl shadow-lg p-8 max-w-2xl w-full mx-4 max-h-[85vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-2xl font-bold text-foreground">
            {goalForm.isEditing ? 'Edit goal' : 'Create goal'}
          </h3>
          <button type="button" onClick={onCancel} aria-label="Close" className="rounded-md p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="mb-6">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium text-foreground">What is needed</h4>
            <span className="text-sm text-muted-foreground">{completedFields}/2 completed</span>
          </div>
          <div className="mt-2 h-2 bg-muted rounded-full">
            <div
              className="h-full bg-gradient-to-r from-primary to-primary/70 rounded-full transition-all duration-300"
              style={{ width: `${(completedFields / 2) * 100}%` }}
            />
          </div>
        </div>

        <div className="space-y-8">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
          >
            <h4 className="text-lg font-semibold text-foreground mb-4">The basics</h4>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Title <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  name="title"
                  value={goalForm.title}
                  onChange={handleFormChange}
                  placeholder="Enter goal title"
                  className={`w-full p-3 border ${
                    errors.title ? 'border-destructive' : 'border-border'
                  } rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200`}
                />
                {errors.title && (
                  <p className="text-destructive text-sm mt-1 flex items-center">
                    <AlertCircle className="h-4 w-4 mr-1" /> {errors.title}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Description <span className="text-destructive">*</span>
                </label>
                <textarea
                  name="description"
                  value={goalForm.description}
                  onChange={handleFormChange}
                  placeholder="Describe your goal"
                  className={`w-full p-3 border ${
                    errors.description ? 'border-destructive' : 'border-border'
                  } rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200`}
                  rows={4}
                />
                {errors.description && (
                  <p className="text-destructive text-sm mt-1 flex items-center">
                    <AlertCircle className="h-4 w-4 mr-1" /> {errors.description}
                  </p>
                )}
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
          >
            <h4 className="text-lg font-semibold text-foreground mb-4">Details</h4>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Why it matters
                </label>
                <textarea
                  name="whyItMatters"
                  value={goalForm.whyItMatters || ''}
                  onChange={handleFormChange}
                  placeholder="Why is this goal important?"
                  className="w-full p-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200"
                  rows={3}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">Category</label>
                  <input
                    type="text"
                    name="category"
                    value={goalForm.category}
                    onChange={handleFormChange}
                    className="w-full p-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">Priority</label>
                  <select
                    name="priority"
                    value={goalForm.priority}
                    onChange={handleFormChange}
                    className="w-full p-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">
                    Rough effort (hours)
                  </label>
                  <input
                    type="number"
                    name="estimatedEffortHours"
                    value={goalForm.estimatedEffortHours || ''}
                    onChange={handleFormChange}
                    className="w-full p-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">Ends</label>
                  <input
                    type="date"
                    name="endDate"
                    value={goalForm.endDate || ''}
                    onChange={handleFormChange}
                    className="w-full p-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200"
                  />
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
          >
            <h4 className="text-lg font-semibold text-foreground mb-4">Milestones</h4>
            {goalForm.milestones.length === 0 && (
              <p className="text-muted-foreground text-sm mb-2">None yet. Useful when a goal is too big to finish in one go.</p>
            )}
            {goalForm.milestones.map((milestone, index) => (
              <div key={index} className="flex items-center gap-2 mb-2">
                <input
                  type="text"
                  value={milestone}
                  onChange={(e) => updateMilestone(index, e.target.value)}
                  placeholder={`Milestone ${index + 1}`}
                  className="w-full p-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200"
                />
                <button
                  type="button"
                  onClick={() => removeMilestone(index)}
                  aria-label={`Remove milestone ${index + 1}`}
                  className="text-destructive hover:text-destructive/80 shrink-0"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            ))}
            <button
              onClick={addMilestone}
              className="mt-2 bg-gradient-to-r from-primary to-primary/70 text-white px-4 py-2 rounded-xl shadow-sm hover:shadow-md transition-all duration-300 flex items-center"
            >
              <Plus className="h-4 w-4 mr-1" /> Add a milestone
            </button>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
          >
            <h4 className="text-lg font-semibold text-foreground mb-4">Make it specific</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Object.entries(goalForm.smartCriteria).map(([key, value]) => (
                <div key={key} className="space-y-2">
                  <label className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      name={`smartCriteria.${key}.checked`}
                      checked={value.checked}
                      onChange={handleFormChange}
                      className="h-4 w-4 text-primary rounded focus:ring-ring/40"
                    />
                    <span className="text-sm font-medium text-foreground capitalize">{key}</span>
                  </label>
                  {value.checked && (
                    <textarea
                      name={`smartCriteria.${key}.note`}
                      value={value.note}
                      onChange={handleFormChange}
                      placeholder={`How is this goal ${key}?`}
                      className="w-full p-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent transition-all duration-200"
                      rows={2}
                    />
                  )}
                </div>
              ))}
            </div>
          </motion.div>
        </div>

        <div className="flex justify-end gap-3 mt-8">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-muted-foreground hover:text-foreground rounded-xl bg-muted hover:bg-accent transition-all duration-300"
          >
            Cancel
          </button>
          <button
            onClick={validateAndSubmit}
            disabled={!goalForm.title.trim() || !goalForm.description.trim()}
            className="bg-gradient-to-r from-primary to-primary/70 text-white px-6 py-2 rounded-xl shadow-md hover:shadow-lg transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Save Goal
          </button>
        </div>
      </div>
    </motion.div>
  );
};

const StepGoals: React.FC<StepGoalsProps> = ({ selectedGoals, userRole, onSelect, onUpdateGoals, onBack }) => {
  const [goalInput, setGoalInput] = useState('');
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [localGoals, setLocalGoals] = useState<Goal[]>(selectedGoals);
  const [goalForm, setGoalForm] = useState<GoalFormState>({
    title: '',
    description: '',
    category: userRole || 'General',
    priority: 'Medium',
    estimatedEffortHours: undefined,
    endDate: undefined,
    whyItMatters: '',
    milestones: [],
    smartCriteria: {
      specific: { checked: false, note: '' },
      measurable: { checked: false, note: '' },
      achievable: { checked: false, note: '' },
      relevant: { checked: false, note: '' },
      timeBound: { checked: false, note: '' },
    },
  });

  useEffect(() => {
    setLocalGoals(selectedGoals);
  }, [selectedGoals]);

  const suggestedGoals = (() => {
    switch (userRole?.toLowerCase()) {
      case 'student':
        return SUGGESTED_GOALS_STUDENT;
      case 'professional':
        return SUGGESTED_GOALS_WORK;
      case 'freelancer':
        return SUGGESTED_GOALS_FREELANCER;
      case 'other':
        return SUGGESTED_GOALS_OTHER;
      default:
        return [];
    }
  })().filter((goal) => !localGoals.some((g) => g.title === goal));

  const handleAddGoal = () => {
    if (!goalInput.trim()) return;
    setGoalForm({
      ...goalForm,
      title: goalInput.trim(),
      description: `Custom goal: ${goalInput.trim()}`,
      isEditing: false,
      editGoalId: undefined,
    });
    setShowGoalForm(true);
    setGoalInput('');
  };

  const handleSuggestedGoal = (goalTitle: string) => {
    setGoalForm({
      ...goalForm,
      title: goalTitle,
      description: `Suggested goal: ${goalTitle}`,
      category: userRole || 'General',
      isEditing: false,
      editGoalId: undefined,
    });
    setShowGoalForm(true);
  };

  const handleEditGoal = (goal: Goal) => {
    setGoalForm({
      ...goal,
      isEditing: true,
      editGoalId: goal.id,
    });
    setShowGoalForm(true);
  };

  const handleFormSubmit = () => {
    if (!goalForm.title.trim() || !goalForm.description.trim()) return;
    const newGoal: Goal = {
      id: goalForm.isEditing ? goalForm.editGoalId! : Math.random().toString(36).substring(2, 15),
      title: goalForm.title,
      description: goalForm.description,
      category: goalForm.category,
      priority: goalForm.priority,
      estimatedEffortHours: goalForm.estimatedEffortHours,
      endDate: goalForm.endDate,
      whyItMatters: goalForm.whyItMatters,
      milestones: goalForm.milestones,
      smartCriteria: goalForm.smartCriteria,
    };
    const updatedGoals = goalForm.isEditing
      ? localGoals.map((g) => (g.id === newGoal.id ? newGoal : g))
      : [...localGoals, newGoal];
    setLocalGoals(updatedGoals);
    onUpdateGoals(updatedGoals);
    setShowGoalForm(false);
    setGoalForm({
      title: '',
      description: '',
      category: userRole || 'General',
      priority: 'Medium',
      estimatedEffortHours: undefined,
      endDate: undefined,
      whyItMatters: '',
      milestones: [],
      smartCriteria: {
        specific: { checked: false, note: '' },
        measurable: { checked: false, note: '' },
        achievable: { checked: false, note: '' },
        relevant: { checked: false, note: '' },
        timeBound: { checked: false, note: '' },
      },
      isEditing: false,
      editGoalId: undefined,
    });
  };

  const handleRemoveGoal = (goalId: string) => {
    const updatedGoals = localGoals.filter((g) => g.id !== goalId);
    setLocalGoals(updatedGoals);
    onUpdateGoals(updatedGoals);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddGoal();
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto p-4 relative">
      <StepHeader
        title="What goals would you like to achieve?"
        description="Add custom goals or choose from suggestions. Add at least one goal to continue."
        onBack={onBack}
      />

      <div className="mb-8">
        <div className="flex mb-4 bg-card rounded-2xl shadow-sm border border-border">
          <input
            type="text"
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Add a custom goal and press +"
            className="min-w-0 flex-1 bg-transparent p-4 text-foreground placeholder:text-muted-foreground rounded-l-2xl focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
          <button
            type="button"
            onClick={handleAddGoal}
            disabled={!goalInput.trim()}
            aria-label="Add goal"
            className="bg-gradient-to-r from-primary to-primary/70 text-white px-6 rounded-r-2xl transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>

        {localGoals.length > 0 && (
          <div className="mb-8">
            <h3 className="text-sm font-medium text-foreground mb-2">
              Your goals ({localGoals.length} selected):
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {localGoals.map((goal, index) => (
                <motion.div
                  key={goal.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: index * 0.1 }}
                  className="group relative overflow-hidden rounded-2xl bg-card p-6 shadow-sm hover:shadow-md transition-shadow duration-300 ring-2 ring-ring glow"
                >
                  <div className="absolute top-2 right-2">
                    <CheckCircle className="h-5 w-5 text-primary" />
                  </div>
                  <div className="relative z-10">
                    <div className="inline-block p-3 rounded-xl bg-gradient-to-br from-primary to-primary/70 text-white mb-4 group-hover:scale-105 transition-transform duration-300">
                      <Target className="w-6 h-6" />
                    </div>
                    <h3 className="text-lg font-semibold text-foreground">{goal.title}</h3>
                    <p className="text-muted-foreground text-sm">
                      Category: {goal.category} | Priority: {goal.priority}
                    </p>
                    <p className="text-muted-foreground text-sm mt-1 truncate">
                      {goal.whyItMatters || 'No reason specified'}
                    </p>
                    <div className="flex gap-2 mt-2">
                      <button
                        onClick={() => handleEditGoal(goal)}
                        className="text-primary hover:text-primary/80 text-sm font-medium"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleRemoveGoal(goal.id)}
                        className="text-destructive hover:text-destructive/80 text-sm font-medium"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <div className="absolute inset-0 bg-gradient-to-br from-primary to-primary/70 opacity-0 group-hover:opacity-10 transition-opacity duration-300" />
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {suggestedGoals.length > 0 && (
          <div className="mb-8">
            <h3 className="text-sm font-medium text-foreground mb-2">Suggested goals:</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {suggestedGoals.slice(0, 4).map((goalTitle, index) => (
                <motion.button
                  key={goalTitle}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                  onClick={() => handleSuggestedGoal(goalTitle)}
                  className="group relative overflow-hidden rounded-2xl bg-card p-6 shadow-sm hover:shadow-md transition-shadow duration-300"
                >
                  <div className="relative z-10">
                    <div className="inline-block p-3 rounded-xl bg-gradient-to-br from-primary to-primary/70 text-white mb-4 group-hover:scale-105 transition-transform duration-300">
                      <Target className="w-6 h-6" />
                    </div>
                    <h3 className="text-lg font-semibold text-foreground">{goalTitle}</h3>
                    <p className="text-muted-foreground text-sm">
                      Category: {userRole || 'General'} | Priority: Medium
                    </p>
                  </div>
                  <div className="absolute inset-0 bg-gradient-to-br from-primary to-primary/70 opacity-0 group-hover:opacity-10 transition-opacity duration-300" />
                </motion.button>
              ))}
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {showGoalForm && (
          <GoalForm
            goalForm={goalForm}
            setGoalForm={setGoalForm}
            onSubmit={handleFormSubmit}
            onCancel={() => setShowGoalForm(false)}
          />
        )}
      </AnimatePresence>

      <motion.button
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.5 }}
        onClick={() => onSelect(localGoals)}
        disabled={localGoals.length === 0}
        className="mx-auto block bg-gradient-to-r from-primary to-primary/70 text-white px-8 py-3 rounded-full shadow-lg hover:shadow-xl transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Continue
      </motion.button>
    </div>
  );
};

export default StepGoals;