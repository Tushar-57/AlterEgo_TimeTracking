import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState, useMemo } from 'react';
import { useBodyScrollLock } from './hooks/useBodyScrollLock';
import { authHeaders } from './lib/http';
import { Brain, Clock, LayoutDashboard, ListChecks, Menu, Search } from 'lucide-react';
import Sidebar from './components/Sidebar';
import TimeTracker from './components/TimeTracker/TimeTracker';
import LoginClassic from './components/LoginFunctionality';
import SignupClassic from './components/SignupFunctionality';
import EmailVerificationPage from './components/EmailVerificationPage';
import ForgotPasswordPage from './components/ForgotPasswordPage';
import ProjectPage from './components/Project/ProjectPage';
import TaskManager from './components/TaskManager';
import { AuthProvider, useAuth, LoadingSpinner } from './context/AuthContext';
import { Dashboard } from './components/Dashboard';
import { UserTagPage } from './components/UserTags';
import { Toaster } from './components/ui/toaster';
import { Setup } from './components/Onboarding/Setup';
import CoachWorkspace from './components/Integration/CoachWorkspace';
import ProfilePage from './components/Profile/ProfilePage';
import SettingsPage from './components/Settings/SettingsPage';
import { ReportsPage } from './components/Workspace/ReportsPage';
import { ClientsPage } from './components/Workspace/ClientsPage';
import { InvoicesPage } from './components/Workspace/InvoicesPage';
import CheckupPrompt from './components/checkups/CheckupPrompt';
import { ChatProvider } from './components/AIChat/ChatContext';
import FullScreenChat from './components/AIChat/FullScreenChat';
import ChatToggleButton from './components/AIChat/ChatToggleButton';
import { MobileNav } from './components/MobileNav';
import { SleepPage } from './components/Sleep/SleepPage';
import { SleepWatcher } from './components/Sleep/SleepWatcher';
import CommandPalette from './components/CommandPalette/CommandPalette';
import ShortcutsDialog from './components/CommandPalette/ShortcutsDialog';
import { Tour } from './components/Tour/Tour';
import { offerTour } from './components/Tour/tourStore';
import FocusMode from './components/Focus/FocusMode';
import { useGlobalShortcuts } from './components/CommandPalette/useGlobalShortcuts';
import { openPalette } from './components/CommandPalette/paletteStore';
import { DocumentTitle, TopBarTimer, useActiveTimerSync, useHyperfocusCheck } from './components/TimerStatus';
import { useTimeboxAlert } from './components/TimeTracker/timebox';
import { ThemeProvider } from './context/ThemeContext';
import { getStoredAuthToken } from './utils/auth';
import { useNudges } from './hooks/useNudges';

/** A new page starts at the top, instead of wherever the last one was scrolled to. */
const ScrollToTop = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
};

const App = () => (
  <Router>
    <ScrollToTop />
    <ThemeProvider>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginClassic />} />
          <Route path="/signup" element={<SignupClassic />} />
          <Route path="/verify-email" element={<EmailVerificationPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/onboarding" element={<ProtectedOnboarding />} />
          <Route path="/*" element={<ProtectedRoutes />} />
        </Routes>
        <Toaster />
      </AuthProvider>
    </ThemeProvider>
  </Router>
);

const ProtectedOnboarding = () => {
  const { isAuthenticated, user, loading, setOnboardingCompleted } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const onboardingRedoRequested = new URLSearchParams(location.search).get('redo') === 'true';

  if (loading) return <LoadingSpinner />;

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.onboardingCompleted && !onboardingRedoRequested) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <Setup
      onComplete={(firstTime) => {
        if (firstTime) offerTour();
        setOnboardingCompleted(true);
        // Leave explicitly: on a redo the flag was already true, so the guard
        // above never fired and the finished flow sat on an empty page.
        navigate('/dashboard', { replace: true });
      }}
    />
  );
};

const MOBILE_TABS = [
  { label: 'Timer', to: '/timer', icon: Clock },
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Tasks', to: '/tasks', icon: ListChecks },
  { label: 'Coach', to: '/coach/chat', icon: Brain },
];

/** Top-bar title on phones for pages that have no bottom tab. */
const PAGE_TITLES: Record<string, string> = {
  '/timer': 'Timer',
  '/dashboard': 'Dashboard',
  '/tasks': 'Tasks',
  '/reports': 'Reports',
  '/sleep': 'Sleep',
  '/projects': 'Projects',
  '/clients': 'Clients',
  '/invoices': 'Invoices',
  '/tags': 'Tags',
  '/profile': 'Profile',
  '/settings': 'Settings',
};

const ProtectedRoutes = () => {
  const { isAuthenticated, user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const activeMobileTab = useMemo(
    () => MOBILE_TABS.find((tab) => location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`)),
    [location.pathname]
  );

  // The day's three check-ins, from the agentic service. They arrive here as
  // well as in the coach app so that having this tab open — which is the tab
  // people actually leave open — is enough to be reached.
  useNudges({
    enabled: isAuthenticated && Boolean(user?.onboardingCompleted),
    onOpen: ({ beat }) =>
      navigate(beat === 'morning' || beat === 'evening' ? `/coach/notifications?checkin=${beat}` : '/coach/chat'),
  });

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      navigate('/login', { replace: true });
    } else if (!loading && isAuthenticated && user && !user.onboardingCompleted) {
      navigate('/onboarding', { replace: true });
    }
  }, [isAuthenticated, user, loading, navigate]);

  // Trigger agentic sync on login to populate knowledge base (throttled to prevent duplicates)
  useEffect(() => {
    if (isAuthenticated && user?.onboardingCompleted) {
      const token = getStoredAuthToken();
      if (!token) return;

      // Throttle sync to prevent repeated calls on refresh
      const APP_SYNC_MARKER = 'alterego-app-sync-ts';
      const APP_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes minimum between syncs

      try {
        const now = Date.now();
        const lastSync = window.localStorage.getItem(APP_SYNC_MARKER);
        const lastSyncTime = lastSync ? Number.parseInt(lastSync, 10) : 0;

        if (Number.isFinite(lastSyncTime) && lastSyncTime > 0 && now - lastSyncTime < APP_SYNC_INTERVAL_MS) {
          // Skip sync - ran too recently
          return;
        }

        window.localStorage.setItem(APP_SYNC_MARKER, String(now));
      } catch {
        // Continue even if localStorage fails
      }

      // Trigger onboarding snapshot sync
      fetch('/api/onboarding/syncAgenticSnapshot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        credentials: 'include',
      }).catch(() => {
        // Silent fail - sync is best-effort
      });

      // Trigger time entries backfill
      fetch('/api/timers/sync/agentic/backfill?limit=100', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(token),
        },
        credentials: 'include',
      }).catch(() => {
        // Silent fail - backfill is best-effort
      });
    }
  }, [isAuthenticated, user]);

  // Safe scroll lock using ref-counted hook
  useBodyScrollLock(mobileNavOpen);

  useActiveTimerSync(isAuthenticated && Boolean(user?.onboardingCompleted));
  useGlobalShortcuts();
  useHyperfocusCheck();
  useTimeboxAlert();

  const pageTitle =
    PAGE_TITLES[location.pathname] ?? (location.pathname.startsWith('/coach') ? 'Coach' : 'Alter Ego');

  if (loading) return <LoadingSpinner />;

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user && !user.onboardingCompleted) {
    return <Navigate to="/onboarding" replace />;
  }

  return (
    <ChatProvider>
      <div className="relative flex min-h-[100dvh] overflow-x-hidden bg-background text-foreground">
        <div className="fixed left-0 right-0 top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top))] items-center justify-between border-b border-border bg-card/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <TopBarTimer
            fallback={
              <div className="text-center">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Alter Ego</p>
                <p className="text-sm font-semibold text-foreground">{activeMobileTab?.label ?? pageTitle}</p>
              </div>
            }
          />
          <button
            type="button"
            onClick={() => openPalette('all')}
            data-tour="search"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            aria-label="Search and commands"
          >
            <Search className="h-5 w-5" />
          </button>
        </div>

        <Sidebar mobileOpen={mobileNavOpen} onMobileClose={() => setMobileNavOpen(false)} />
        <main className="ml-0 min-h-0 min-w-0 flex-1 overflow-y-auto pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-[calc(4rem+env(safe-area-inset-top))] md:ml-64 md:pb-24 md:pt-0">
          {/* A short fade between sections. Keyed by the first path segment so the
              Coach views, which share an iframe, are not reloaded. */}
          <div
            key={location.pathname.split('/')[1] || 'home'}
            className="min-h-full animate-in fade-in-0 slide-in-from-bottom-1 duration-300 motion-reduce:animate-none"
          >
          <Routes>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/timer" element={<TimeTracker />} />
            <Route path="/tasks" element={<TaskManager />} />
            <Route path="/analytics" element={<Navigate to="/coach/analytics" replace />} />
            <Route path="/notifications" element={<Navigate to="/coach/notifications" replace />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/sleep" element={<SleepPage />} />
            <Route path="/projects" element={<ProjectPage />} />
            <Route path="/clients" element={<ClientsPage />} />
            <Route path="/invoices" element={<InvoicesPage />} />
            <Route path="/tags" element={<UserTagPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            {/* "Coach" now means the coach. It redirected to the Memory tab,
                so every entry point labelled Coach opened something else. */}
            <Route path="/coach" element={<Navigate to="/coach/chat" replace />} />
            <Route
              path="/coach/chat"
              element={<CoachWorkspace autoLaunch targetView="chat" returnPath="/dashboard" />}
            />
            <Route
              path="/coach/knowledge"
              element={<CoachWorkspace autoLaunch targetView="knowledge" returnPath="/dashboard" />}
            />
            <Route
              path="/coach/analytics"
              element={<CoachWorkspace autoLaunch targetView="analytics" returnPath="/dashboard" />}
            />
            <Route
              path="/coach/notifications"
              element={<CoachWorkspace autoLaunch targetView="notifications" returnPath="/dashboard" />}
            />
            <Route path="/coach/launcher" element={<CoachWorkspace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
          </div>
        </main>

        <MobileNav onMore={() => setMobileNavOpen(true)} moreOpen={mobileNavOpen} />

        <CommandPalette />
        <ShortcutsDialog />
        <FocusMode />
        <DocumentTitle page={pageTitle} />
        <CheckupPrompt />
        <SleepWatcher />
        <FullScreenChat />
        <ChatToggleButton />
        <Tour />
      </div>
    </ChatProvider>
  );
};

export default App;