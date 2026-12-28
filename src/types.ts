export type ModuleId = "calendar" | "todo" | "projects" | "memos" | "quick";
export type DockMode = "hidden" | "docked" | "expanded";

export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  location: string;
  notesHtml: string;
  repeatRule: "none" | "daily" | "weekly" | "monthly" | "yearly";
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
  createdAt: string;
  completedAt: string | null;
  sortOrder: number;
}

export interface ProjectUpdate {
  id: string;
  projectId: string;
  content: string;
  deadlineChange: string;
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
