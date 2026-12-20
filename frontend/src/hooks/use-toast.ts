import * as React from 'react';

import type { ToastActionElement, ToastProps } from '../components/ui/toast';

// Allow a small burst; a single slot silently swallowed follow-up toasts.
const TOAST_LIMIT = 3;
// ~16 minutes previously, i.e. toasts never went away on their own.
// How long a toast stays before it takes itself away. Radix runs its own
// timer too, but pauses it on pointer-enter and when the window loses focus —
// on a phone a stray touch anywhere near the toast used to leave it up
// indefinitely, and until it went the strip underneath it swallowed taps.
// This is the backstop that does not pause.
const TOAST_REMOVE_DELAY = 5000;
const TOAST_DISMISS_AFTER = 4000;

type ToasterToast = ToastProps & {
  id: string;
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: ToastActionElement;
};

let count = 0;

function genId() {
  count = (count + 1) % Number.MAX_SAFE_INTEGER;
  return count.toString();
}

type Action =
  | {
      type: 'ADD_TOAST';
      toast: ToasterToast;
    }
  | {
      type: 'UPDATE_TOAST';
      toast: Partial<ToasterToast>;
    }
  | {
      type: 'DISMISS_TOAST';
      toastId?: ToasterToast['id'];
    }
  | {
      type: 'REMOVE_TOAST';
      toastId?: ToasterToast['id'];
    };

interface State {
  toasts: ToasterToast[];
}

const toastTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

const addToRemoveQueue = (toastId: string) => {
  if (toastTimeouts.has(toastId)) {
    return;
  }

  const timeout = setTimeout(() => {
    toastTimeouts.delete(toastId);
    dispatch({
      type: 'REMOVE_TOAST',
      toastId,
    });
  }, TOAST_REMOVE_DELAY);

  toastTimeouts.set(toastId, timeout);
};

const dismissTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

/** A toast that asks for a decision (Undo, Stop & save) sets a longer `duration`, and gets it. */
const addToDismissQueue = (toastId: string, duration?: number) => {
  if (dismissTimeouts.has(toastId)) return;
  const timeout = setTimeout(() => {
    dismissTimeouts.delete(toastId);
    dispatch({ type: 'DISMISS_TOAST', toastId });
  }, Math.max(TOAST_DISMISS_AFTER, Number.isFinite(duration) ? Number(duration) : 0));
  dismissTimeouts.set(toastId, timeout);
};

const reducer = (state: State, action: Action): State => {
  switch (action.type) {
    case 'ADD_TOAST':
      // Schedule its own dismissal the moment it appears. Before this the
      // only path to DISMISS_TOAST was the close button, so a toast nobody
      // tapped stayed on screen for good.
      addToDismissQueue(action.toast.id, action.toast.duration);
      return {
        ...state,
        toasts: [action.toast, ...state.toasts].slice(0, TOAST_LIMIT),
      };

    case 'UPDATE_TOAST':
      return {
        ...state,
        toasts: state.toasts.map((toast) =>
          toast.id === action.toast.id ? { ...toast, ...action.toast } : toast,
        ),
      };

    case 'DISMISS_TOAST': {
      const { toastId } = action;

      if (toastId) {
        addToRemoveQueue(toastId);
      } else {
        state.toasts.forEach((toast) => {
          addToRemoveQueue(toast.id);
        });
      }

      return {
        ...state,
        toasts: state.toasts.map((toast) =>
          toast.id === toastId || toastId === undefined
            ? {
                ...toast,
                open: false,
              }
            : toast,
        ),
      };
    }

    case 'REMOVE_TOAST':
      if (action.toastId !== undefined) {
        const pending = dismissTimeouts.get(action.toastId);
        if (pending) {
          clearTimeout(pending);
          dismissTimeouts.delete(action.toastId);
        }
      }
      if (action.toastId === undefined) {
        return {
          ...state,
          toasts: [],
        };
      }

      return {
        ...state,
        toasts: state.toasts.filter((toast) => toast.id !== action.toastId),
      };

    default:
      return state;
  }
};

const listeners: Array<(state: State) => void> = [];
let memoryState: State = { toasts: [] };

function dispatch(action: Action) {
  memoryState = reducer(memoryState, action);
  listeners.forEach((listener) => {
    listener(memoryState);
  });
}

type Toast = Omit<ToasterToast, 'id'>;

function toast({ ...props }: Toast) {
  const id = genId();

  const update = (next: ToasterToast) =>
    dispatch({
      type: 'UPDATE_TOAST',
      toast: { ...next, id },
    });

  const dismiss = () => dispatch({ type: 'DISMISS_TOAST', toastId: id });

  dispatch({
    type: 'ADD_TOAST',
    toast: {
      ...props,
      id,
      open: true,
      onOpenChange: (open) => {
        if (!open) {
          dismiss();
        }
      },
    },
  });

  return {
    id,
    dismiss,
    update,
  };
}

function useToast() {
  const [state, setState] = React.useState<State>(memoryState);

  React.useEffect(() => {
    listeners.push(setState);
    // A toast raised between this hook's first render and now (by a child's
    // effect, say) changed memoryState with no listener to hear it.
    setState(memoryState);
    return () => {
      const index = listeners.indexOf(setState);
      if (index > -1) {
        listeners.splice(index, 1);
      }
    };
  }, []);

  return {
    ...state,
    toast,
    dismiss: (toastId?: string) => dispatch({ type: 'DISMISS_TOAST', toastId }),
  };
}

export { useToast, toast };