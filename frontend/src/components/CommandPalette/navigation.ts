import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  Briefcase,
  CalendarCheck2,
  FileText,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  Moon,
  Settings,
  Sparkles,
  Tag,
  Timer,
  UserRound,
} from 'lucide-react';

/** Every page you can jump to, with its "g then letter" shortcut. */
export type Destination = { label: string; to: string; icon: LucideIcon; key?: string; keywords?: string };

export const DESTINATIONS: Destination[] = [
  { label: 'Timer', to: '/timer', icon: Timer, key: 't', keywords: 'track stopwatch pomodoro' },
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, key: 'd', keywords: 'home today calendar' },
  { label: 'Tasks', to: '/tasks', icon: ListChecks, key: 'k', keywords: 'todo habits' },
  { label: 'Reports', to: '/reports', icon: BarChart3, key: 'r', keywords: 'hours summary export csv' },
  { label: 'Sleep', to: '/sleep', icon: Moon, key: 'z', keywords: 'bedtime night wake sign off rest' },
  { label: 'Projects', to: '/projects', icon: FolderKanban, key: 'p' },
  { label: 'Clients', to: '/clients', icon: Briefcase, key: 'c' },
  { label: 'Invoices', to: '/invoices', icon: FileText, key: 'i', keywords: 'billing bill' },
  { label: 'Tags', to: '/tags', icon: Tag },
  { label: 'Talk to your alter ego', to: '/coach/chat', icon: Sparkles, key: 'a', keywords: 'coach chat ai' },
  { label: 'Today with your alter ego', to: '/coach/notifications', icon: CalendarCheck2, keywords: 'check-in checkin morning evening plan promise alerts' },
  { label: 'Profile', to: '/profile', icon: UserRound },
  { label: 'Settings', to: '/settings', icon: Settings, key: 's' },
];

export const DESTINATION_BY_KEY = new Map(
  DESTINATIONS.filter((destination) => destination.key).map((destination) => [destination.key!, destination]),
);
