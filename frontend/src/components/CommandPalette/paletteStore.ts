import { create } from 'zustand';

/**
 * all: search everything. task: the line becomes a new task. timer: the line
 * becomes what the timer is tracking.
 */
export type PaletteMode = 'all' | 'task' | 'timer';

type PaletteState = {
  open: boolean;
  mode: PaletteMode;
  shortcutsOpen: boolean;
};

export const usePalette = create<PaletteState>()(() => ({ open: false, mode: 'all', shortcutsOpen: false }));

export const openPalette = (mode: PaletteMode = 'all') => usePalette.setState({ open: true, mode });
export const closePalette = () => usePalette.setState({ open: false });
export const openShortcuts = () => usePalette.setState({ open: false, shortcutsOpen: true });

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modKey = isMac ? '⌘' : 'Ctrl';
