import { BarChart3, Bot, CalendarDays, CalendarClock, CheckSquare, Columns3, FolderKanban, Goal, Inbox, LayoutDashboard, Repeat, Settings, Timer, Bell, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; shortcut?: string };

export const NAV_MAIN: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, shortcut: "G D" },
  { href: "/inbox", label: "Inbox", icon: Inbox, shortcut: "G I" },
  { href: "/tasks", label: "Tasks", icon: CheckSquare, shortcut: "G T" },
  { href: "/calendar", label: "Calendar", icon: CalendarDays, shortcut: "G C" },
  { href: "/board", label: "Board", icon: Columns3, shortcut: "G B" },
  { href: "/projects", label: "Projects", icon: FolderKanban, shortcut: "G P" },
];

export const NAV_GROW: NavItem[] = [
  { href: "/planner", label: "Day Planner", icon: CalendarClock, shortcut: "G L" },
  { href: "/habits", label: "Habits", icon: Repeat, shortcut: "G H" },
  { href: "/focus", label: "Focus", icon: Timer, shortcut: "G F" },
  { href: "/goals", label: "Goals", icon: Goal, shortcut: "G O" },
  { href: "/analytics", label: "Analytics", icon: BarChart3, shortcut: "G A" },
  { href: "/assistant", label: "Assistant", icon: Bot, shortcut: "G X" },
];

export const NAV_OTHER: NavItem[] = [
  { href: "/notifications", label: "Notifications", icon: Bell, shortcut: "G N" },
  { href: "/settings", label: "Settings", icon: Settings, shortcut: "G S" },
];

export const ALL_NAV = [...NAV_MAIN, ...NAV_GROW, ...NAV_OTHER];

export const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));
