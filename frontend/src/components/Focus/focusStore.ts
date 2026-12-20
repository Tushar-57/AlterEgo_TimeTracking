import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { rankNextUp } from '../../lib/nextUp';
import { useTaskStore } from '../../store/taskStore';

export type FocusKind = 'focus' | 'break';

export type FocusSession = {
  kind: FocusKind;
  taskId: string | null;
  title: string;
  minutes: number;
  startedAt: number;
  endsAt: number;
  /** The timer this session started, so ending the session stops that one and nothing else. */
  timerId: number | null;
};

type Draft = { taskId: string | null; title: string; minutes: number };

type FocusState = {
  open: boolean;
  draft: Draft;
  session: FocusSession | null;
};

export const FOCUS_LENGTHS = [5, 15, 25, 45] as const;

export const useFocus = create<FocusState>()(
  persist(
    (): FocusState => ({
      open: false,
      draft: { taskId: null, title: '', minutes: 25 },
      session: null,
    }),
    {
      name: 'alterego_focus_session',
      // A countdown survives a reload; whether the overlay is open does not.
      partialize: (state) => ({ session: state.session, draft: state.draft }),
    },
  ),
);

/**
 * Opens focus mode. With a session running it just shows it; otherwise it
 * prepares one for the given task, or for whatever should come next.
 */
export const openFocus = (options: { taskId?: string | null; title?: string; minutes?: number } = {}) => {
  const { session, draft } = useFocus.getState();
  if (session) {
    useFocus.setState({ open: true });
    return;
  }
  let { taskId = null, title = '' } = options;
  if (!taskId && !title) {
    const next = rankNextUp(useTaskStore.getState().tasks)[0];
    if (next) {
      taskId = next.task.id;
      title = next.task.title;
    }
  } else if (taskId && !title) {
    title = useTaskStore.getState().tasks.find((task) => task.id === taskId)?.title ?? '';
  }
  useFocus.setState({ open: true, draft: { taskId, title, minutes: options.minutes ?? draft.minutes ?? 25 } });
};

export const hideFocus = () => useFocus.setState({ open: false });

export const resetFocus = () => useFocus.setState({ open: false, session: null });
