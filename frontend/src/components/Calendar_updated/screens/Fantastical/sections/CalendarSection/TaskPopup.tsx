import { useState, useEffect, useMemo, useRef } from 'react';
import { useBodyScrollLock } from '../../../../../../hooks/useBodyScrollLock';
import { useUnsavedChangesGuard } from '../../../../../../hooks/useUnsavedChangesGuard';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import { useToast } from '../../../../components/hooks/use-toast';
import { useAuth } from '../../../../../../context/AuthContext';
import { X, Clock, ChevronDown, ChevronUp, Sparkles, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Switch } from '../../../../components/ui/switch';
import { calculatePosition } from '../../../../../Dashboard';
import type { CalendarEvent } from '../../../../types';
import { formatMinutesAsHoursMinutes } from '../../../../../../utils/utils';
// import { Label } from '../../../../components/ui/label';

interface TaskPopupProps {
  isOpen: boolean;
  onClose: () => void;
  defaultStartTime?: Date;
  initialEntry?: CalendarEvent | null;
  onSave: () => Promise<void>;
  onDelete?: (entryId: number) => Promise<void> | void;
  onContinue?: (entryId: number) => Promise<void> | void;
}

interface Project {
  id: number;
  name: string;
}

interface Tag {
  id: number;
  name: string;
}

interface OnboardingGoal {
  title?: string;
}

const toLocalDateTimeString = (date: Date) => {
  const pad = (value: number) => value.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const roundToNextMinute = (date: Date) => {
  const rounded = new Date(date);
  rounded.setSeconds(0, 0);
  rounded.setMinutes(rounded.getMinutes() + 1);
  return rounded;
};

const formatDateInput = (date: Date) => {
  const pad = (value: number) => value.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const formatTimeInput = (date: Date) =>
  `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;

/** Every field the user can edit, gathered so the popup can tell clean from dirty. */
interface TaskFormValues {
  description: string;
  entryDate: string;
  startTime: string;
  endTime: string;
  projectId: string | null;
  selectedTagIds: string[];
  billable: boolean;
  linkedGoal: string | null;
  focusScore: string;
  energyScore: string;
  contextNotes: string;
  blockers: string;
  aiDetail: string;
}

const EMPTY_FORM: TaskFormValues = {
  description: '',
  entryDate: '',
  startTime: '',
  endTime: '',
  projectId: null,
  selectedTagIds: [],
  billable: false,
  linkedGoal: null,
  focusScore: '',
  energyScore: '',
  contextNotes: '',
  blockers: '',
  aiDetail: '',
};

// Tag order only records which chip was clicked first, so it is normalised away:
// removing a tag and putting it back is not an unsaved edit.
const serializeForm = (values: TaskFormValues) =>
  JSON.stringify({ ...values, selectedTagIds: [...values.selectedTagIds].sort() });

const buildCreateForm = (baseDate?: Date): TaskFormValues => {
  const start = baseDate ? new Date(baseDate) : roundToNextMinute(new Date());
  const end = new Date(start);
  end.setHours(end.getHours() + 1);

  return {
    ...EMPTY_FORM,
    entryDate: formatDateInput(start),
    startTime: formatTimeInput(start),
    endTime: formatTimeInput(end),
  };
};

const buildEditForm = (entry: CalendarEvent): TaskFormValues => {
  const start = new Date(entry.startTime);
  const fallbackDurationSeconds = Number.isFinite(entry.durationSeconds)
    ? (entry.durationSeconds as number)
    : Math.max(900, Math.round((Number.parseFloat(entry.height) / 60) * 3600));
  const end = new Date(start.getTime() + fallbackDurationSeconds * 1000);

  return {
    description: entry.title ?? '',
    entryDate: formatDateInput(start),
    startTime: formatTimeInput(start),
    endTime: formatTimeInput(end),
    projectId: entry.projectId !== null && entry.projectId !== undefined ? entry.projectId.toString() : null,
    selectedTagIds: (entry.tagIds ?? []).map((id) => id.toString()),
    billable: entry.billable ?? false,
    linkedGoal: entry.linkedGoal ?? null,
    focusScore: entry.focusScore !== null && entry.focusScore !== undefined ? String(entry.focusScore) : '',
    energyScore: entry.energyScore !== null && entry.energyScore !== undefined ? String(entry.energyScore) : '',
    contextNotes: entry.contextNotes ?? '',
    blockers: entry.blockers ?? '',
    aiDetail: entry.aiDetail ?? '',
  };
};

export function TaskPopup({ isOpen, onClose, defaultStartTime, initialEntry, onSave, onDelete, onContinue }: TaskPopupProps) {
  const [description, setDescription] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [billable, setBillable] = useState(false);
  const [linkedGoal, setLinkedGoal] = useState<string | null>(null);
  const [focusScore, setFocusScore] = useState<string>('');
  const [energyScore, setEnergyScore] = useState<string>('');
  const [contextNotes, setContextNotes] = useState('');
  const [blockers, setBlockers] = useState('');
  const [aiDetail, setAiDetail] = useState('');
  const [duration, setDuration] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [goalOptions, setGoalOptions] = useState<string[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isContinuing, setIsContinuing] = useState(false);
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  /** Serialized values the popup opened with — the yardstick for "unsaved edits". */
  const [pristineForm, setPristineForm] = useState('');
  const { toast } = useToast();
  const { token } = useAuth();
  const popupRef = useRef<HTMLDivElement>(null);

  const applyForm = (values: TaskFormValues) => {
    setDescription(values.description);
    setEntryDate(values.entryDate);
    setStartTime(values.startTime);
    setEndTime(values.endTime);
    setProjectId(values.projectId);
    setSelectedTagIds(values.selectedTagIds);
    setBillable(values.billable);
    setLinkedGoal(values.linkedGoal);
    setFocusScore(values.focusScore);
    setEnergyScore(values.energyScore);
    setContextNotes(values.contextNotes);
    setBlockers(values.blockers);
    setAiDetail(values.aiDetail);
    setPristineForm(serializeForm(values));
  };

  const currentForm = useMemo<TaskFormValues>(
    () => ({
      description,
      entryDate,
      startTime,
      endTime,
      projectId,
      selectedTagIds,
      billable,
      linkedGoal,
      focusScore,
      energyScore,
      contextNotes,
      blockers,
      aiDetail,
    }),
    [
      description,
      entryDate,
      startTime,
      endTime,
      projectId,
      selectedTagIds,
      billable,
      linkedGoal,
      focusScore,
      energyScore,
      contextNotes,
      blockers,
      aiDetail,
    ]
  );

  // Compared against the opening values, so typing an edit and undoing it
  // leaves the popup clean and freely dismissable.
  const hasUnsavedChanges = pristineForm !== '' && serializeForm(currentForm) !== pristineForm;

  const { isDiscardPromptOpen, requestClose, discardAndClose, keepEditing } = useUnsavedChangesGuard({
    isOpen,
    isDirty: hasUnsavedChanges,
    onClose,
  });

  const toggleTagSelection = (tagValue: string) => {
    setSelectedTagIds((previous) =>
      previous.includes(tagValue)
        ? previous.filter((currentTag) => currentTag !== tagValue)
        : [...previous, tagValue]
    );
  };

  // Initialize form state whenever popup opens in create or edit mode.
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setShowAdvancedFields(Boolean(initialEntry));
    applyForm(initialEntry ? buildEditForm(initialEntry) : buildCreateForm(defaultStartTime));
  }, [isOpen, defaultStartTime, initialEntry]);

  // Fetch projects and tags
  useEffect(() => {
    const fetchData = async () => {
      try {
        if (!token) {
          toast({
            title: 'Signed out',
            description: 'Please log in to load data.',
            variant: 'destructive',
            className: 'bg-background text-foreground border-border',
          });
          window.location.href = '/login';
          return;
        }

        const [projectsRes, tagsRes, onboardingRes] = await Promise.all([
          fetch('/api/projects/userProjects', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/tags', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/onboarding/getOnboardingData', {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (projectsRes.status === 401 || tagsRes.status === 401 || onboardingRes.status === 401) {
          throw new Error('Unauthorized');
        }

        const projectsData = await projectsRes.json();
        const tagsData = await tagsRes.json();
        const onboardingData = await onboardingRes.json();

        setProjects(Array.isArray(projectsData) ? projectsData : []);
        setTags(Array.isArray(tagsData) ? tagsData : []);

        const goals = Array.isArray(onboardingData?.goals) ? onboardingData.goals as OnboardingGoal[] : [];
        const goalTitles = goals
          .map((goal) => goal?.title?.trim())
          .filter((title): title is string => Boolean(title));
        setGoalOptions(goalTitles);
        setCatalogLoaded(true);
      } catch (error) {
        console.error('Error fetching data:', error);
        toast({
          title: 'Error',
          description: 'Failed to load projects or tags. Using fallback options.',
          variant: 'destructive',
          className: 'bg-background text-foreground border-border',
        });
      }
    };

    if (isOpen && !catalogLoaded) {
      fetchData();
    }
  }, [catalogLoaded, isOpen, toast]);

  // Calculate duration
  useEffect(() => {
    if (entryDate && startTime && endTime) {
      const [yearRaw, monthRaw, dayRaw] = entryDate.split('-').map(Number);
      const [startHours, startMinutes] = startTime.split(':').map(Number);
      const [endHours, endMinutes] = endTime.split(':').map(Number);

      if (
        !Number.isFinite(yearRaw)
        || !Number.isFinite(monthRaw)
        || !Number.isFinite(dayRaw)
        || !Number.isFinite(startHours)
        || !Number.isFinite(startMinutes)
        || !Number.isFinite(endHours)
        || !Number.isFinite(endMinutes)
      ) {
        setDuration('');
        return;
      }

      const start = new Date(yearRaw, monthRaw - 1, dayRaw, startHours, startMinutes, 0, 0);
      const end = new Date(yearRaw, monthRaw - 1, dayRaw, endHours, endMinutes, 0, 0);
      const diffMs = end.getTime() - start.getTime();
      if (diffMs > 0) {
        const totalMinutes = Math.floor(diffMs / (1000 * 60));
        setDuration(formatMinutesAsHoursMinutes(totalMinutes));
      } else {
        setDuration('');
      }
    } else {
      setDuration('');
    }
  }, [entryDate, startTime, endTime]);

  // Handle outside click, ignoring dropdowns. Both dismissals go through the
  // unsaved-changes guard so a stray click can't wipe out a half-edited entry.
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // The discard prompt is modal within the popup — the only ways past it
      // are its own two buttons.
      if (isDiscardPromptOpen) {
        return;
      }

      if (
        popupRef.current &&
        !popupRef.current.contains(event.target as Node) &&
        !(event.target as HTMLElement).closest('.radix-select-content')
      ) {
        requestClose();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }

      if (isDiscardPromptOpen) {
        keepEditing();
        return;
      }

      requestClose();
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isDiscardPromptOpen, keepEditing, requestClose]);

  // Safe scroll lock using ref-counted hook
  useBodyScrollLock(isOpen);

  const handleSave = async () => {
    if (!description || !entryDate || !startTime || !endTime) {
      toast({
        title: 'Check this',
        description: 'Please fill in all required fields.',
        variant: 'destructive',
        className: 'bg-background text-foreground border-border',
      });
      return;
    }

    try {
      setLoading(true);
      if (!token) {
        toast({
          title: 'Signed out',
          description: 'Please log in to save the task.',
          variant: 'destructive',
          className: 'bg-background text-foreground border-border',
        });
        window.location.href = '/login';
        return;
      }

      // Construct start and end times in local datetime format expected by backend
      const [yearRaw, monthRaw, dayRaw] = entryDate.split('-').map(Number);
      const [startHours, startMinutes] = startTime.split(':').map(Number);
      const [endHours, endMinutes] = endTime.split(':').map(Number);

      if (
        !Number.isFinite(yearRaw)
        || !Number.isFinite(monthRaw)
        || !Number.isFinite(dayRaw)
        || !Number.isFinite(startHours)
        || !Number.isFinite(startMinutes)
        || !Number.isFinite(endHours)
        || !Number.isFinite(endMinutes)
      ) {
        toast({
          title: 'Check this',
          description: 'Please pick a valid date and time range.',
          variant: 'destructive',
          className: 'bg-background text-foreground border-border',
        });
        return;
      }

      const startDate = new Date(yearRaw, monthRaw - 1, dayRaw, startHours, startMinutes, 0, 0);
      const endDate = new Date(startDate);
      endDate.setHours(endHours, endMinutes, 0, 0);

      if (endDate <= startDate) {
        toast({
          title: 'Check this',
          description: 'End time must be after start time.',
          variant: 'destructive',
          className: 'bg-background text-foreground border-border',
        });
        return;
      }

      const startTimeLocal = toLocalDateTimeString(startDate);
      const endTimeLocal = toLocalDateTimeString(endDate);
      const { top, left } = calculatePosition(startTimeLocal);

      const payload = {
        description,
        startTime: startTimeLocal,
        endTime: endTimeLocal,
        projectId: projectId ? parseInt(projectId) : null,
        tagIds: selectedTagIds.map((tagValue) => parseInt(tagValue, 10)).filter((id) => Number.isInteger(id)),
        billable,
        positionTop: top,
        positionLeft: left,
        linkedGoal: linkedGoal || null,
        focusScore: focusScore.trim() ? Number(focusScore) : null,
        energyScore: energyScore.trim() ? Number(energyScore) : null,
        blockers: blockers.trim() || null,
        contextNotes: contextNotes.trim() || null,
        aiDetail: aiDetail.trim() || null,
      };

      // Explicit guard: an edit flow with a missing/invalid id is a frontend
      // bug — without this guard the save silently downgrades to an addTimer
      // POST, creating a phantom duplicate of whatever the user thought they
      // were editing. Surface the issue instead of papering over it.
      const editingExisting = Boolean(initialEntry);
      const editingId = editingExisting
        ? Number(initialEntry?.id)
        : null;
      if (editingExisting && (!editingId || !Number.isFinite(editingId))) {
        console.error('[TaskPopup] edit flow missing valid id', { initialEntry });
        toast({
          title: 'Cannot save edit',
          description: 'This entry has no stable id yet. Refresh and try again.',
          variant: 'destructive',
          className: 'bg-background text-foreground border-border',
        });
        return;
      }

      const endpoint = editingExisting
        ? `/api/timers/${editingId}`
        : '/api/timers/addTimer';
      const method = editingExisting ? 'PUT' : 'POST';
      console.info('[TaskPopup] save', { mode: editingExisting ? 'update' : 'create', endpoint, method, id: editingId });

      const response = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      console.log('Time entry response:', data);
      if (!data.success) {
        throw new Error(data.message || 'Failed to save time entry');
      }

      toast({
        title: initialEntry ? 'Updated' : 'Saved',
        description: initialEntry
          ? 'Your task has been updated successfully.'
          : 'Your task has been saved successfully.',
        className: 'bg-background text-foreground border-border',
      });
      await onSave();
      onClose();
    } catch (error) {
      console.error('Error saving task:', error);
      toast({
        title: 'Error',
        description: 'Failed to save task. Please try again.',
        variant: 'destructive',
        className: 'bg-background text-foreground border-border',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!initialEntry || !onDelete) {
      return;
    }

    try {
      setIsDeleting(true);
      await onDelete(initialEntry.id);
      onClose();
    } catch (error) {
      console.error('Error deleting task:', error);
      toast({
        title: 'Couldn’t delete',
        description: 'Unable to delete this task right now.',
        variant: 'destructive',
        className: 'bg-background text-foreground border-border',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleContinue = async () => {
    if (!initialEntry || !onContinue) {
      return;
    }

    try {
      setIsContinuing(true);
      await onContinue(initialEntry.id);
      onClose();
    } catch (error) {
      console.error('Error continuing task as timer:', error);
      toast({
        title: 'Couldn’t continue',
        description: 'Unable to continue this entry right now.',
        variant: 'destructive',
        className: 'bg-background text-foreground border-border',
      });
    } finally {
      setIsContinuing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 backdrop-blur-sm sm:p-4"
      >
        <motion.div
          ref={popupRef}
          initial={{ scale: 0.9, y: 50 }}
          animate={{ scale: 1, y: 0 }}
          exit={{ scale: 0.9, y: 50 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="w-full max-h-[95dvh] overflow-y-auto rounded-2xl border border-border bg-card px-4 pt-4 text-foreground shadow-2xl sm:max-h-[92vh] sm:max-w-[680px] sm:px-6 sm:pt-6"
        >
          <div className="sticky top-0 z-10 mb-4 flex items-center justify-between border-b border-border bg-card/95 pb-3 pt-1 backdrop-blur">
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              {initialEntry ? 'Edit entry' : 'New entry'}
            </h3>
            <Button
              variant="ghost"
              size="icon"
              onClick={requestClose}
              aria-label="Close"
              className="rounded-full text-muted-foreground hover:bg-accent"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="col-span-2">
              <label htmlFor="description" className="text-sm font-medium text-foreground">
                Description
              </label>
              <Input
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Enter task description"
                className="mt-1 h-12 rounded-xl border-border bg-card text-base text-foreground shadow-sm transition-all duration-200 hover:shadow-md focus:border-primary focus:ring-ring"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="entryDate" className="text-sm font-medium text-foreground">
                Date
              </label>
              <Input
                id="entryDate"
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="mt-1 rounded-xl border-border bg-card text-foreground shadow-sm transition-all duration-200 hover:shadow-md focus:border-primary focus:ring-ring"
              />
            </div>
            <div>
              
              <label htmlFor="startTime" className="text-sm font-medium text-foreground">
                Starts
              </label>
              <Input
                id="startTime"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 rounded-xl border-border bg-card text-foreground shadow-sm transition-all duration-200 hover:shadow-md focus:border-primary focus:ring-ring"
              />
            </div>
            <div>
              <label htmlFor="endTime" className="text-sm font-medium text-foreground">
                Ends
              </label>
              <Input
                id="endTime"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 rounded-xl border-border bg-card text-foreground shadow-sm transition-all duration-200 hover:shadow-md focus:border-primary focus:ring-ring"
              />
            </div>
            <div>
              <label htmlFor="project" className="text-sm font-medium text-foreground">
                Project
              </label>
              <Select
                value={projectId || ''}
                onValueChange={(value) => {
                  console.log('Project:', value);
                  setProjectId(value === '0' ? null : value);
                }}
              >
                <SelectTrigger className="z-10 mt-1 rounded-xl border-border bg-card text-foreground shadow-sm focus:border-primary focus:ring-ring">
                  <SelectValue placeholder="Select project" />
                </SelectTrigger>
                <SelectContent className="radix-select-content z-50 border-border bg-card text-foreground">
                  <SelectItem value="0">No project</SelectItem>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id.toString()}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="tags" className="text-sm font-medium text-foreground">
                Tags
              </label>
              <div
                id="tags"
                className="mt-1 flex min-h-[44px] flex-wrap gap-2 rounded-xl border border-border bg-card p-2 shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => setSelectedTagIds([])}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    selectedTagIds.length === 0
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:bg-accent'
                  }`}
                >
                  No tags
                </button>
                {tags.map((tag) => {
                  const tagValue = tag.id.toString();
                  const isSelected = selectedTagIds.includes(tagValue);

                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTagSelection(tagValue)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                        isSelected
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground hover:bg-accent'
                      }`}
                    >
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="col-span-2 flex items-center gap-2">
              <Switch
                id="billable"
                checked={billable}
                onCheckedChange={setBillable}
                className="data-[state=checked]:bg-primary"
              />
              <label htmlFor="billable" className="text-sm text-muted-foreground">
                Billable
              </label>
            </div>
            <div className="col-span-2 flex items-center gap-2 text-sm text-muted-foreground">
              <Clock className="h-4 w-4 text-muted-foreground" />
              <span>Duration: {duration || 'Not set'}</span>
            </div>

            <div className="col-span-2 rounded-xl border border-border bg-muted/60 p-3">
              <button
                type="button"
                onClick={() => setShowAdvancedFields((previous) => !previous)}
                className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-left"
              >
                <div>
                  <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                    <Sparkles className="h-4 w-4" />
                    Extra detail
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {showAdvancedFields
                      ? 'Hide detailed fields'
                      : 'Expand to add goals, focus, energy, blockers, and detailed notes'}
                  </p>
                </div>
                {showAdvancedFields ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showAdvancedFields && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-sm font-medium text-foreground">Linked goal</label>
                  <Select
                    value={linkedGoal || ''}
                    onValueChange={(value) => setLinkedGoal(value === 'none' ? null : value)}
                  >
                    <SelectTrigger className="mt-1 rounded-xl border-border bg-card text-foreground shadow-sm focus:border-primary focus:ring-ring">
                      <SelectValue placeholder="Select a goal" />
                    </SelectTrigger>
                    <SelectContent className="radix-select-content z-50 border-border bg-card text-foreground">
                      <SelectItem value="none">No linked goal</SelectItem>
                      {goalOptions.map((goal) => (
                        <SelectItem key={goal} value={goal}>
                          {goal}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="text-sm font-medium text-foreground">How focused were you? (1–10)</label>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={focusScore}
                    onChange={(event) => setFocusScore(event.target.value)}
                    className="mt-1 rounded-xl border-border bg-card text-foreground shadow-sm focus:border-primary focus:ring-ring"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-foreground">Energy (1-10)</label>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={energyScore}
                    onChange={(event) => setEnergyScore(event.target.value)}
                    className="mt-1 rounded-xl border-border bg-card text-foreground shadow-sm focus:border-primary focus:ring-ring"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-foreground">Blockers</label>
                  <Input
                    value={blockers}
                    onChange={(event) => setBlockers(event.target.value)}
                    placeholder="Context switch, dependency, distraction..."
                    className="mt-1 rounded-xl border-border bg-card text-foreground shadow-sm focus:border-primary focus:ring-ring"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-sm font-medium text-foreground">Notes</label>
                  <textarea
                    value={contextNotes}
                    onChange={(event) => setContextNotes(event.target.value)}
                    placeholder="What made this session productive or difficult?"
                    className="mt-1 min-h-[88px] w-full rounded-xl border border-border bg-card p-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-sm font-medium text-foreground">Detailed AI Notes</label>
                  <textarea
                    value={aiDetail}
                    onChange={(event) => setAiDetail(event.target.value)}
                    placeholder="Add rich details that should be included in AI memory and embeddings"
                    className="mt-1 min-h-[112px] w-full rounded-xl border border-border bg-card p-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
              </div>
              )}
            </div>
          </div>

          {/* The scroll box has no bottom padding: it lives here, so nothing shows under the sticky footer. */}
          <div className="sticky bottom-0 mt-4 flex flex-col-reverse gap-2 border-t border-border bg-card pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:flex-row sm:justify-end sm:pb-6">
            {initialEntry && onDelete && (
              <Button
                variant="outline"
                onClick={handleDelete}
                disabled={loading || isDeleting}
                className="w-full rounded-xl border-destructive/30 px-4 py-2 text-destructive hover:bg-destructive/10 sm:mr-auto sm:w-auto"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {isDeleting ? 'Deleting...' : 'Delete'}
              </Button>
            )}
            {initialEntry && onContinue && (
              <Button
                variant="outline"
                onClick={handleContinue}
                disabled={loading || isContinuing}
                className="w-full rounded-xl border-success/30 px-4 py-2 text-success hover:bg-success/10 sm:w-auto"
              >
                <Clock className="mr-2 h-4 w-4" />
                {isContinuing ? 'Continuing...' : 'Continue as a timer'}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={requestClose}
              className="w-full rounded-xl border-border px-4 py-2 text-foreground hover:bg-accent sm:w-auto"
            >
              Cancel
            </Button>
            <motion.div
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              animate={loading ? { opacity: 0.7 } : { opacity: 1 }}
            >
              <Button
                onClick={handleSave}
                disabled={loading}
                className="w-full rounded-xl bg-primary px-5 py-2 text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 sm:w-auto"
              >
                {loading ? 'Saving…' : 'Save'}
              </Button>
            </motion.div>
          </div>
        </motion.div>

        {/* Sits over the card rather than replacing it, so the edits being
            argued about stay visible behind the question. */}
        {isDiscardPromptOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="task-popup-discard-title"
            aria-describedby="task-popup-discard-description"
            className="absolute inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              className="w-full max-w-sm rounded-2xl border border-border bg-muted/40 p-5 text-foreground shadow-2xl"
            >
              <h4 id="task-popup-discard-title" className="text-base font-semibold">
                Discard changes?
              </h4>
              <p
                id="task-popup-discard-description"
                className="mt-2 text-sm text-muted-foreground"
              >
                {initialEntry
                  ? 'Your edits to this entry haven’t been saved yet. Closing now loses them.'
                  : 'This task hasn’t been saved yet. Closing now loses what you’ve entered.'}
              </p>
              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  autoFocus
                  variant="outline"
                  onClick={keepEditing}
                  className="w-full rounded-xl border-border px-4 py-2 text-foreground hover:bg-accent sm:w-auto"
                >
                  Keep editing
                </Button>
                <Button
                  variant="outline"
                  onClick={discardAndClose}
                  className="w-full rounded-xl border-destructive/30 px-4 py-2 text-destructive hover:bg-destructive/10 sm:w-auto"
                >
                  Discard changes
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}