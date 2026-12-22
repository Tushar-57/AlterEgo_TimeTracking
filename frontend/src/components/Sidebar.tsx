import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowUpRight,
  BarChart2,
  BarChart3,
  CalendarCheck2,
  Briefcase,
  Compass,
  Database,
  FileText,
  FolderKanban,
  Keyboard,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Moon,
  Search,
  Settings,
  Sparkles,
  Tag,
  Timer,
  WatchIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ThemeToggle from './ThemeToggle';
import { SidebarTimer } from './TimerStatus';
import { DESTINATIONS } from './CommandPalette/navigation';
import { modKey, openPalette, openShortcuts } from './CommandPalette/paletteStore';
import { startTour } from './Tour/tourStore';

const SHORTCUT_BY_PATH = new Map(DESTINATIONS.filter((d) => d.key).map((d) => [d.to, d.key!.toUpperCase()]));

type NavItemProps = {
  icon: LucideIcon;
  label: string;
  to: string;
  /** Marks routes that hand off to the external Agentic Coach product. */
  external?: boolean;
  onNavigate?: () => void;
};

const NavItem = ({ icon: Icon, label, to, external, onNavigate }: NavItemProps) => {
  const location = useLocation();
  const isActive = location.pathname === to || location.pathname.startsWith(`${to}/`);
  const shortcut = SHORTCUT_BY_PATH.get(to);

  return (
    <Link
      to={to}
      onClick={onNavigate}
      aria-current={isActive ? 'page' : undefined}
      aria-label={external ? `${label} (opens Coach)` : undefined}
      title={external ? 'Opens the Coach workspace' : shortcut ? `${label} · G then ${shortcut}` : undefined}
      className={`group relative flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        isActive
          ? 'bg-primary/10 font-semibold text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-primary'
          : 'font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground'
      }`}
    >
      <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-primary' : ''}`} />
      <span className="flex-1 truncate">{label}</span>
      {external ? (
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
      ) : shortcut ? (
        <span className="hidden shrink-0 items-center gap-0.5 text-[10px] font-medium text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 md:flex">
          <kbd className="rounded border border-border px-1">G</kbd>
          <kbd className="rounded border border-border px-1">{shortcut}</kbd>
        </span>
      ) : null}
    </Link>
  );
};

const NavGroup = ({ label, tourName, children }: { label: string; tourName?: string; children: React.ReactNode }) => (
  <div className="mb-4" data-tour={tourName}>
    <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
      {label}
    </div>
    <div className="space-y-0.5">{children}</div>
  </div>
);

const initialsOf = (name?: string, email?: string) => {
  const source = (name || email || '?').trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[1][0] : '')).toUpperCase();
};

type SidebarProps = {
  mobileOpen: boolean;
  onMobileClose: () => void;
};

const Sidebar = ({ mobileOpen, onMobileClose }: SidebarProps) => {
  const { logout, user } = useAuth();
  const location = useLocation();

  // Close the phone drawer after navigating. Only a change of page counts:
  // reacting to mobileOpen too closed the drawer the moment it opened.
  const lastPath = useRef(location.pathname);
  useEffect(() => {
    if (lastPath.current === location.pathname) return;
    lastPath.current = location.pathname;
    onMobileClose();
  }, [location.pathname, onMobileClose]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onMobileClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onMobileClose]);

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-foreground/40 transition-opacity duration-300 md:hidden ${
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={onMobileClose}
        aria-hidden="true"
      />

      <aside
        className={`fixed left-0 top-0 z-50 flex h-[100dvh] w-64 flex-col border-r border-border bg-card px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-[calc(env(safe-area-inset-top)+1rem)] shadow-xl transition-transform duration-300 md:z-20 md:translate-x-0 md:shadow-none md:pt-4 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-4 flex items-center justify-between px-1">
          <Link to="/dashboard" className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <WatchIcon className="h-[18px] w-[18px]" />
            </span>
            <span className="text-base font-semibold tracking-tight text-foreground">Alter Ego</span>
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle className="h-8 w-8 border-transparent p-0 shadow-none" />
            <button
              type="button"
              onClick={onMobileClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground md:hidden"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <button
          type="button"
          data-tour="search"
          onClick={() => {
            onMobileClose();
            openPalette('all');
          }}
          className="mb-4 flex w-full items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-sm text-muted-foreground shadow-sm transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="flex-1 text-left">Search or jump to…</span>
          <span className="hidden items-center gap-0.5 md:flex">
            <kbd className="rounded border border-border bg-muted px-1 text-[10px] font-medium">{modKey}</kbd>
            <kbd className="rounded border border-border bg-muted px-1 text-[10px] font-medium">K</kbd>
          </span>
        </button>

        <nav className="no-scrollbar -mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1" aria-label="Main">
          <NavGroup label="Overview">
            <NavItem icon={Timer} label="Timer" to="/timer" onNavigate={onMobileClose} />
            <NavItem icon={LayoutDashboard} label="Dashboard" to="/dashboard" onNavigate={onMobileClose} />
            <NavItem icon={BarChart3} label="Reports" to="/reports" onNavigate={onMobileClose} />
            <NavItem icon={Moon} label="Sleep" to="/sleep" onNavigate={onMobileClose} />
          </NavGroup>

          <NavGroup label="Plan">
            <NavItem icon={ListChecks} label="Tasks" to="/tasks" onNavigate={onMobileClose} />
          </NavGroup>

          {/* These four open the other half of the same product, so they carry
              the names those screens actually use. */}
          <NavGroup label="Alter Ego" tourName="alter-ego">
            <NavItem icon={Sparkles} label="Talk" to="/coach/chat" external onNavigate={onMobileClose} />
            <NavItem icon={CalendarCheck2} label="Today" to="/coach/notifications" external onNavigate={onMobileClose} />
            <NavItem icon={BarChart2} label="Insights" to="/coach/analytics" external onNavigate={onMobileClose} />
            <NavItem icon={Database} label="Memory" to="/coach/knowledge" external onNavigate={onMobileClose} />
          </NavGroup>

          <NavGroup label="Manage">
            <NavItem icon={FolderKanban} label="Projects" to="/projects" onNavigate={onMobileClose} />
            <NavItem icon={Briefcase} label="Clients" to="/clients" onNavigate={onMobileClose} />
            <NavItem icon={FileText} label="Invoices" to="/invoices" onNavigate={onMobileClose} />
            <NavItem icon={Tag} label="Tags" to="/tags" onNavigate={onMobileClose} />
          </NavGroup>

          <button
            type="button"
            onClick={() => {
              onMobileClose();
              startTour();
            }}
            className="mb-2 flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Compass className="h-[18px] w-[18px] shrink-0" />
            Show me around
          </button>
        </nav>

        <div className="mt-2 space-y-2 border-t border-border pt-3">
          <SidebarTimer />

          <div className="flex items-center gap-1">
            <Link
              to="/profile"
              onClick={onMobileClose}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Your profile"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                {initialsOf(user?.name, user?.email)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">{user?.name || 'Your profile'}</span>
                {user?.email && <span className="block truncate text-[11px] text-muted-foreground">{user.email}</span>}
              </span>
            </Link>
            <button
              type="button"
              onClick={openShortcuts}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:inline-flex"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <Link
              to="/settings"
              onClick={onMobileClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => {
                onMobileClose();
                logout();
              }}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
              aria-label="Log out"
              title="Log out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
