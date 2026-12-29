export type ModuleId = "calendar" | "todo" | "projects" | "ai" | "quick";
export type DockMode = "hidden" | "docked" | "expanded";
export type WidthPreset = "narrow" | "standard" | "wide";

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

export interface AiConfig {
  apiUrl: string;
  apiKey: string;
  model: string;
  tavilyApiKey: string;
  supportsVision: boolean;
  enableWebSearch: boolean;
  enableLocalQuery: boolean;
}

export interface AiTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface WebSearchSource {
  title: string;
  url: string;
  snippet: string;
}

export type AiOpAction = "create" | "update" | "delete";
export type AiOpModule =
  | "event"
  | "todo"
  | "project"
  | "project_update"
  | "project_info"
  | "project_summary"
  | "quick"
  | "setting"
  | "memo";

export interface AiOperation {
  opId: string;
  action: AiOpAction;
  module: AiOpModule;
  targetId: string;
  targetName: string;
  beforeSummary: string;
  afterSummary: string;
  impactScope: string;
  needsStrongConfirm: boolean;
  payload: Record<string, unknown>;
  selected: boolean;
  status: "pending" | "executed" | "failed";
  errorMsg?: string;
}

export interface AiChatResponse {
  rawContent: string;
  usedWebSearch: boolean;
  webSearchProvider?: string;
  webSearchError?: string | null;
  sources: WebSearchSource[];
}

export interface AiChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  images?: string[];
  factSummary?: string;
  clarification?: string;
  usedWebSearch?: boolean;
  webSearchProvider?: string;
  webSearchError?: string | null;
  sources?: WebSearchSource[];
  operations?: AiOperation[];
  error?: string;
  timestamp: string;
}
