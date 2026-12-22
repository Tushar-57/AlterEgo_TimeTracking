import { useState, type ComponentType } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CalendarPlus, Clock, LayoutDashboard, ListChecks, ListPlus, Menu, Play, Plus, Sparkles, Target } from 'lucide-react';
import { cn } from '../lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './Calendar_updated/components/ui/dialog';
import { openPalette } from './CommandPalette/paletteStore';
import { openFocus } from './Focus/focusStore';
import { useChat } from './AIChat/ChatContext';
import { formatElapsed, useActiveTimer } from '../store/activeTimer';
import { useNow } from '../hooks/useNow';

const TABS = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Timer', to: '/timer', icon: Clock },
  null,
  { label: 'Tasks', to: '/tasks', icon: ListChecks },
] as const;

type Action = {
  label: string;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  tone: string;
  run: () => void;
};

const isOn = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

/**
 * The phone's bottom bar. The middle button holds what people reach for with
 * one thumb: start a timer, log time after the fact, jot a task, focus, or ask.
 */
export const MobileNav = ({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { toggleChat } = useChat();
  const [quickOpen, setQuickOpen] = useState(false);
  const timer = useActiveTimer((state) => state.timer);
  const now = useNow(Boolean(timer));
  const elapsed = timer ? formatElapsed(Math.max(0, (now - timer.start.getTime()) / 1000)) : null;

  const act = (run: () => void) => () => {
    setQuickOpen(false);
    // Let the sheet close first so the next dialog takes focus cleanly.
    window.setTimeout(run, 120);
  };

  const actions: Action[] = [
    { label: 'Start a timer', hint: 'Track what you are doing now', icon: Play, tone: 'bg-primary/15 text-primary', run: () => openPalette('timer') },
    {
      label: 'Add time',
      hint: 'Log something you already did',
      icon: CalendarPlus,
      tone: 'bg-success/15 text-success',
      run: () => navigate('/dashboard?add=1'),
    },
    { label: 'New task', hint: 'Write it down before it slips', icon: ListPlus, tone: 'bg-warning/15 text-warning', run: () => openPalette('task') },
    { label: 'Focus session', hint: 'One thing, a countdown, no noise', icon: Target, tone: 'bg-destructive/15 text-destructive', run: () => openFocus() },
    { label: 'Ask your alter ego', hint: 'Plan, unstick, or reflect', icon: Sparkles, tone: 'bg-accent text-accent-foreground', run: toggleChat },
  ];

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 items-end border-t border-border bg-card/95 px-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur-xl md:hidden"
      >
        {TABS.map((tab) =>
          tab === null ? (
            <div key="quick" className="flex justify-center">
              <button
                type="button"
                onClick={() => setQuickOpen(true)}
                aria-label="Quick add"
                data-tour="quick-add"
                aria-haspopup="dialog"
                className={cn(
                  '-mt-5 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-4 ring-background transition-transform active:scale-95',
                  quickOpen && 'rotate-45'
                )}
              >
                <Plus className="h-6 w-6" />
              </button>
            </div>
          ) : (
            <NavButton
              key={tab.to}
              label={tab.to === '/timer' && elapsed ? elapsed : tab.label}
              icon={tab.icon}
              active={isOn(location.pathname, tab.to)}
              live={tab.to === '/timer' && Boolean(elapsed)}
              onClick={() => navigate(tab.to)}
            />
          )
        )}
        <NavButton label="More" icon={Menu} active={moreOpen} onClick={onMore} tourName="more" />
      </nav>

      <Dialog open={quickOpen} onOpenChange={setQuickOpen}>
        <DialogContent className="gap-0 p-0 sm:max-w-sm">
          <div className="px-5 pb-2 pt-6">
            <DialogTitle className="text-base">Quick add</DialogTitle>
            <DialogDescription className="text-xs">What do you want to do?</DialogDescription>
          </div>
          <ul className="px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            {actions.map((action) => (
              <li key={action.label}>
                <button
                  type="button"
                  onClick={act(action.run)}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-accent active:bg-accent"
                >
                  <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', action.tone)}>
                    <action.icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">{action.label}</span>
                    <span className="block text-xs text-muted-foreground">{action.hint}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
};

const NavButton = ({
  label,
  icon: Icon,
  active,
  live = false,
  onClick,
  tourName,
}: {
  label: string;
  icon: ComponentType<{ className?: string }>;
  active: boolean;
  /** A timer is running: the label is its elapsed time. */
  live?: boolean;
  onClick: () => void;
  tourName?: string;
}) => (
  <button
    type="button"
    data-tour={tourName}
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    className={cn(
      'flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium transition-colors',
      live ? 'text-primary' : active ? 'text-foreground' : 'text-muted-foreground'
    )}
  >
    <span
      className={cn(
        'relative inline-flex h-7 w-12 items-center justify-center rounded-full transition-colors',
        active ? 'bg-primary/15 text-primary' : ''
      )}
    >
      <Icon className="h-5 w-5" />
      {live && <span className="absolute right-2.5 top-0.5 h-2 w-2 animate-pulse rounded-full bg-success ring-2 ring-card" aria-hidden />}
    </span>
    <span className={cn(live && 'font-mono tabular-nums')}>{label}</span>
  </button>
);
