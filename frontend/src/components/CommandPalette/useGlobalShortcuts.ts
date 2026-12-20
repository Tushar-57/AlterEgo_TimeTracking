import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { DESTINATION_BY_KEY } from './navigation';
import { openPalette, usePalette } from './paletteStore';
import { openFocus, useFocus } from '../Focus/focusStore';

const SEQUENCE_TIMEOUT_MS = 1200;

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return Boolean(element.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'));
};

/**
 * App-wide keys:
 *   ⌘K / Ctrl+K  command menu (works while typing)
 *   /            command menu
 *   N            new task
 *   F            focus mode
 *   ?            this list
 *   G then a letter, to go to a page
 *
 * Listens in the capture phase so the second key of "G then R" is not also
 * taken by the Timer page, where R on its own resets the timer.
 */
export const useGlobalShortcuts = () => {
  const navigate = useNavigate();

  useEffect(() => {
    let awaitingDestination = false;
    let sequenceTimer: number | undefined;

    const swallow = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        swallow(event);
        const { open } = usePalette.getState();
        usePalette.setState({ open: !open, mode: 'all' });
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || isTyping(event.target)) return;
      // Leave keys alone while any dialog or menu has the focus.
      if ((event.target as HTMLElement | null)?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const { open, shortcutsOpen } = usePalette.getState();
      if (open || shortcutsOpen || useFocus.getState().open) return;

      const key = event.key.toLowerCase();

      if (awaitingDestination) {
        awaitingDestination = false;
        window.clearTimeout(sequenceTimer);
        const destination = DESTINATION_BY_KEY.get(key);
        if (destination) {
          swallow(event);
          navigate(destination.to);
        }
        return;
      }

      if (key === 'g' && !event.shiftKey) {
        swallow(event);
        awaitingDestination = true;
        sequenceTimer = window.setTimeout(() => {
          awaitingDestination = false;
        }, SEQUENCE_TIMEOUT_MS);
      } else if (event.key === '?') {
        swallow(event);
        usePalette.setState({ shortcutsOpen: true });
      } else if (event.key === '/') {
        swallow(event);
        openPalette('all');
      } else if (key === 'n' && !event.shiftKey) {
        swallow(event);
        openPalette('task');
      } else if (key === 'f' && !event.shiftKey) {
        swallow(event);
        openFocus();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.clearTimeout(sequenceTimer);
    };
  }, [navigate]);
};
