export type Status = "todo" | "in_progress" | "in_review" | "done";
/** 0 none, 1 low, 2 medium, 3 high, 4 urgent */
export type Priority = 0 | 1 | 2 | 3 | 4;

export const STATUSES: { id: Status; label: string; color: string }[] = [
  { id: "todo", label: "To Do", color: "#8e806c" },
  { id: "in_progress", label: "In Progress", color: "#b08a3e" },
  { id: "in_review", label: "In Review", color: "#7d6280" },
  { id: "done", label: "Completed", color: "#78815b" },
];

export const PRIORITIES: { id: Priority; label: string; color: string }[] = [
  { id: 4, label: "Urgent", color: "#a8382e" },
  { id: 3, label: "High", color: "#c06a3e" },
  { id: 2, label: "Medium", color: "#b08a3e" },
  { id: 1, label: "Low", color: "#5f7a86" },
  { id: 0, label: "None", color: "#8e806c" },
];

export const priorityMeta = (p: number) => PRIORITIES.find((x) => x.id === p) ?? PRIORITIES[4];

/** Vintage Earth colours for projects, habits, goals and labels: terracotta, olive, ochre, slate, rose clay, sage, brick, plum, stone. */
export const PALETTE = ["#a65d45", "#78815b", "#b08a3e", "#5f7a86", "#b0646f", "#8a9a7b", "#8c4a3a", "#7d6280", "#8e806c"];

export type Recurrence = {
  freq: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  /** 0 = Sunday. Only meaningful for weekly recurrence. */
  weekdays?: number[];
  until?: string | null;
};

export type ChecklistItem = { id: string; text: string; done: boolean };

export type Task = {
  id: string;
  projectId: string | null;
  categoryId: string | null;
  parentId: string | null;
  title: string;
  description: string;
  status: Status;
  priority: number;
  startAt: string | null;
  dueAt: string | null;
  timed: boolean;
  estimateMinutes: number | null;
  actualMinutes: number | null;
  recurrence: Recurrence | null;
  reminderMinutes: number | null;
  position: number;
  inbox: boolean;
  completedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  labelIds: string[];
  checklist: ChecklistItem[];
};

export type Project = {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  deadline: string | null;
  archivedAt: string | null;
  createdAt: string;
};

export type Label = { id: string; name: string; color: string };
export type Category = Label;

export type Habit = {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  frequency: "daily" | "weekly";
  weeklyTarget: number;
  reminderTime: string | null;
  archivedAt: string | null;
  createdAt: string;
};

export type HabitLog = { habitId: string; date: string };

export type FocusSession = {
  id: string;
  taskId: string | null;
  kind: "pomodoro" | "custom";
  plannedSeconds: number;
  actualSeconds: number;
  completed: boolean;
  startedAt: string;
  endedAt: string;
};

export type Milestone = { id: string; goalId: string; title: string; dueDate: string | null; doneAt: string | null; position: number };

export type Goal = {
  id: string;
  title: string;
  description: string;
  targetDate: string | null;
  color: string;
  status: "active" | "achieved" | "dropped";
  createdAt: string;
  projectIds: string[];
  milestones: Milestone[];
};

export type NotificationType = "reminder" | "overdue" | "habit" | "focus" | "system";

export type AppNotification = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  href: string | null;
  dedupeKey: string;
  readAt: string | null;
  dismissedAt: string | null;
  createdAt: string;
};

export type Activity = { id: string; verb: string; entity: string; entityId: string | null; title: string; createdAt: string };

export type Settings = {
  theme: "dark" | "light" | "system";
  accent: "mint" | "iris" | "ember" | "rose" | "sky";
  timezone: string;
  weekStart: 0 | 1;
  defaultPriority: number;
  workStart: string;
  workEnd: string;
  dayCapacityMinutes: number;
  defaultEstimateMinutes: number;
  pomodoroWork: number;
  pomodoroShort: number;
  pomodoroLong: number;
  pomodoroLongEvery: number;
  notifyBrowser: boolean;
  notifyDue: boolean;
  notifyOverdue: boolean;
  notifyHabits: boolean;
  notifyFocus: boolean;
  defaultReminderMinutes: number;
  /** Named task-list views: a filter and a sort, saved with the account so every device has them. */
  savedViews: SavedView[];
  onboardingDismissed: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  // Warm Cream (light) is the Vintage Earth default; "mint" is the Terracotta accent.
  theme: "light",
  accent: "mint",
  timezone: "UTC",
  weekStart: 1,
  defaultPriority: 0,
  workStart: "09:00",
  workEnd: "18:00",
  dayCapacityMinutes: 360,
  defaultEstimateMinutes: 30,
  pomodoroWork: 25,
  pomodoroShort: 5,
  pomodoroLong: 15,
  pomodoroLongEvery: 4,
  notifyBrowser: false,
  notifyDue: true,
  notifyOverdue: true,
  notifyHabits: true,
  notifyFocus: true,
  defaultReminderMinutes: 15,
  savedViews: [],
  onboardingDismissed: false,
};

export type Profile = {
  id: string;
  email: string;
  name: string;
  settings: Settings;
  createdAt: string;
  /** A shared demo account: everything can be viewed, nothing is saved. Set by the server only. */
  readOnly?: boolean;
};

export type AppData = {
  /** The account's data version when this copy was read; see users.dataVersion. */
  version: number;
  user: Profile;
  projects: Project[];
  categories: Category[];
  labels: Label[];
  tasks: Task[];
  habits: Habit[];
  habitLogs: HabitLog[];
  focusSessions: FocusSession[];
  goals: Goal[];
  notifications: AppNotification[];
  activity: Activity[];
};

export type SavedViewFilters = {
  query: string;
  statuses: Status[];
  priorities: number[];
  projectId: string | null;
  categoryId: string | null;
  labelId: string | null;
  due: "any" | "overdue" | "today" | "week" | "none";
  view: "active" | "completed" | "archived" | "all";
};

export type SavedView = { id: string; name: string; filters: SavedViewFilters; sort: "manual" | "priority" | "due" | "created" | "title" | "updated" };
