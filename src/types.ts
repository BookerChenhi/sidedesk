export type ModuleId = "calendar" | "todo" | "projects" | "memos" | "quick";
export type DockMode = "hidden" | "docked" | "expanded";
export type WidthPreset = "narrow" | "standard" | "wide";

export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD (start date)
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  location: string;
  notesHtml: string;
  /**
   * Supported repeat rules:
   * - "none"
   * - "daily"
   * - "workdays" (Mon-Fri)
   * - "weekly" (same weekday as start date)
   * - "weekly:1,3,5" (custom weekdays: 0=Sun, 1=Mon ... 6=Sat)
   * - "biweekly" (every 2 weeks on same weekday as start date)
   * - "monthly" (same day of month)
   * - "yearly" (same month & day)
   */
  repeatRule: string;
  projectId: string; // Optional linked project ID (empty string if unlinked)
  done: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TodoItem {
  id: string;
  title: string;
  isToday: boolean;
  done: boolean;
  important: boolean;
  dueDate: string;
  rolledOver: boolean;
  todayDate: string;
  notesHtml: string;
  projectId: string; // Optional linked project ID (empty string if unlinked)
  createdAt: string;
  completedAt: string | null;
  sortOrder: number;
}

export interface ProjectUpdateImage {
  path: string; // attachments/uuid.png
  width: number; // percentage: 40 | 65 | 100
}

export interface ProjectUpdate {
  id: string;
  projectId: string;
  content: string; // Supports both legacy plain text and rich HTML
  deadlineChange: string;
  imagesJson: string; // JSON string of ProjectUpdateImage[]
  createdAt: string;
  updatedAt: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  status: "进行中" | "已完成" | "已暂停";
  pinned: boolean;
  accent: string;
  deadline: string;
  infoHtml: string;
  summaryHtml: string;
  createdAt: string;
  updatedAt: string;
  sortOrder: number;
  updates: ProjectUpdate[];
}

export interface MemoItem {
  id: string;
  title: string;
  contentHtml: string;
  pinned: boolean;
  accent: string;
  createdAt: string;
  updatedAt: string;
}

export type QuickCategory = "软件" | "文件夹" | "网址" | "命令/常用语";

export interface QuickItem {
  id: string;
  name: string;
  category: QuickCategory;
  target: string;
  badge: string;
  colorId: string;
  shortcut: string;
  sortOrder: number;
}

export interface HolidayItem {
  date: string;
  kind: "rest" | "work";
  name: string;
  fullName: string;
}

export interface AppSnapshot {
  dataDir: string;
  settings: Record<string, string>;
  events: CalendarEvent[];
  todos: TodoItem[];
  projects: ProjectItem[];
  memos: MemoItem[];
  quickItems: QuickItem[];
  holidays: HolidayItem[];
}
