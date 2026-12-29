import { invoke } from "@tauri-apps/api/core";
import type {
  AiChatResponse,
  AiConfig,
  AiTestResult,
  AppSnapshot,
  CalendarEvent,
  DockMode,
  MemoItem,
  ProjectItem,
  ProjectUpdate,
  QuickItem,
  TodoItem,
} from "./types";

export const isTauri = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const attachmentCache = new Map<string, string>();

export function todayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function weekdayStr(): string {
  const names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return names[new Date().getDay()];
}

export function nowStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${todayStr()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function daysDiff(dateStr: string): number | null {
  if (!dateStr) return null;
  const a = new Date(todayStr() + "T00:00:00");
  const b = new Date(dateStr + "T00:00:00");
  if (Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function eventMatchesDate(ev: CalendarEvent, dateStr: string): boolean {
  if (ev.date === dateStr) return true;
  if (ev.repeatRule === "none" || dateStr < ev.date) return false;
  const base = new Date(ev.date + "T00:00:00");
  const cur = new Date(dateStr + "T00:00:00");
  if (ev.repeatRule === "daily") return true;
  if (ev.repeatRule === "weekly") return base.getDay() === cur.getDay();
  if (ev.repeatRule === "monthly") return base.getDate() === cur.getDate();
  if (ev.repeatRule === "yearly")
    return base.getMonth() === cur.getMonth() && base.getDate() === cur.getDate();
  return false;
}

export function fmtLocalDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function getMondayOfDate(dateStr: string): Date {
  const d = new Date(dateStr + "T00:00:00");
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function getYearWeek1Monday(year: number, anchors: Record<string, string>): Date {
  const custom = anchors[String(year)];
  if (custom && /^\d{4}-\d{2}-\d{2}$/.test(custom)) {
    return getMondayOfDate(custom);
  }
  // ISO 8601 default: week containing Jan 4
  return getMondayOfDate(`${year}-01-04`);
}

export function getWeekInfo(
  dateStr: string,
  anchors: Record<string, string>
): { year: number; week: number; mondayStr: string } {
  const mon = getMondayOfDate(dateStr);
  const monYear = mon.getFullYear();
  const nextW1 = getYearWeek1Monday(monYear + 1, anchors);
  const curW1 = getYearWeek1Monday(monYear, anchors);
  const prevW1 = getYearWeek1Monday(monYear - 1, anchors);

  let year = monYear;
  let baseW1 = curW1;
  if (mon.getTime() >= nextW1.getTime()) {
    year = monYear + 1;
    baseW1 = nextW1;
  } else if (mon.getTime() < curW1.getTime()) {
    year = monYear - 1;
    baseW1 = prevW1;
  }
  const diffDays = Math.round((mon.getTime() - baseW1.getTime()) / 86400000);
  const week = Math.floor(diffDays / 7) + 1;
  return { year, week, mondayStr: fmtLocalDate(mon) };
}

export async function loadAllData(): Promise<AppSnapshot> {
  if (!isTauri()) {
    return {
      dataDir: "%APPDATA%\\SideDesk (浏览器预览模式)",
      settings: {
        themeId: "paper",
        alwaysOnTop: "true",
        autoHideEnabled: "false",
        autoRollover: "true",
        clickOutsideCollapse: "true",
        panelWidth: "560",
      },
      events: [],
      todos: [],
      projects: [],
      memos: [],
      quickItems: [],
      holidays: [],
    };
  }
  return invoke<AppSnapshot>("load_all_data");
}

export async function saveSetting(key: string, value: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("save_setting", { key, value });
}

export async function runDailyRollover(): Promise<number> {
  if (!isTauri()) return 0;
  return invoke<number>("run_daily_rollover");
}

export async function upsertEvent(event: CalendarEvent): Promise<void> {
  if (!isTauri()) return;
  await invoke("upsert_event", { event });
}

export async function deleteEvent(id: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("delete_event", { id });
}

export async function upsertTodo(todo: TodoItem): Promise<void> {
  if (!isTauri()) return;
  await invoke("upsert_todo", { todo });
}

export async function deleteTodo(id: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("delete_todo", { id });
}

export async function upsertProject(project: ProjectItem): Promise<void> {
  if (!isTauri()) return;
  await invoke("upsert_project", { project });
}

export async function deleteProject(id: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("delete_project", { id });
}

export async function reorderProjects(ids: string[]): Promise<void> {
  if (!isTauri()) return;
  await invoke("reorder_projects", { ids });
}

export async function addProjectUpdate(
  id: string,
  projectId: string,
  content: string,
  deadlineChange: string,
  imagesJson = "[]",
  customTime?: string
): Promise<ProjectUpdate> {
  if (!isTauri()) {
    const now = nowStr();
    const created = customTime?.trim() || now;
    return {
      id,
      projectId,
      content,
      deadlineChange,
      imagesJson,
      createdAt: created,
      updatedAt: now,
    };
  }
  return invoke<ProjectUpdate>("add_project_update", {
    id,
    projectId,
    content,
    deadlineChange,
    imagesJson,
    customTime: customTime?.trim() ? customTime.trim() : null,
  });
}

export async function editProjectUpdate(
  id: string,
  content: string,
  deadlineChange: string,
  imagesJson = "[]",
  customTime?: string
): Promise<void> {
  if (!isTauri()) return;
  await invoke("edit_project_update", {
    id,
    content,
    deadlineChange,
    imagesJson,
    customTime: customTime?.trim() ? customTime.trim() : null,
  });
}

export async function deleteProjectUpdate(id: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("delete_project_update", { id });
}

export async function upsertMemo(memo: MemoItem): Promise<void> {
  if (!isTauri()) return;
  await invoke("upsert_memo", { memo });
}

export async function deleteMemo(id: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("delete_memo", { id });
}

export async function upsertQuickItem(item: QuickItem): Promise<void> {
  if (!isTauri()) return;
  await invoke("upsert_quick_item", { item });
}

export async function deleteQuickItem(id: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("delete_quick_item", { id });
}

export async function reorderQuickItems(ids: string[]): Promise<void> {
  if (!isTauri()) return;
  await invoke("reorder_quick_items", { ids });
}

export async function importHolidaysJson(filePath: string): Promise<number> {
  if (!isTauri()) return 0;
  return invoke<number>("import_holidays_json", { filePath });
}

export async function saveAttachment(
  base64Data: string,
  ext: string
): Promise<{ relPath: string; dataUrl: string }> {
  if (!isTauri()) {
    const relPath = `attachments/${uid("img")}.${ext}`;
    attachmentCache.set(relPath, base64Data);
    return { relPath, dataUrl: base64Data };
  }
  const relPath = await invoke<string>("save_attachment", { base64Data, ext });
  attachmentCache.set(relPath, base64Data);
  return { relPath, dataUrl: base64Data };
}

export async function resolveAttachmentUrl(relPath: string): Promise<string> {
  const cached = attachmentCache.get(relPath);
  if (cached) return cached;
  if (!isTauri()) return "";
  try {
    const dataUrl = await invoke<string>("read_attachment_data_url", { relPath });
    attachmentCache.set(relPath, dataUrl);
    return dataUrl;
  } catch {
    return "";
  }
}

export async function exportBackup(destPath: string): Promise<string> {
  return invoke<string>("export_backup", { destPath });
}

export async function importBackup(srcPath: string): Promise<void> {
  await invoke("import_backup", { srcPath });
  attachmentCache.clear();
}

export async function exportTextFile(destPath: string, content: string): Promise<void> {
  await invoke("export_text_file", { destPath, content });
}

export async function openDataFolder(): Promise<void> {
  if (!isTauri()) return;
  await invoke("open_data_folder");
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await invoke("open_external_url", { url });
}

export async function launchQuickTarget(category: string, target: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("launch_quick_target", { category, target });
}

export async function setWindowMode(
  mode: DockMode,
  panelWidth?: number,
  dockYRatio?: number
): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_window_mode", {
    mode,
    panelWidth: panelWidth ?? null,
    dockYRatio: dockYRatio ?? null,
  });
}

export async function setAlwaysOnTop(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_always_on_top", { enabled });
}

export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    return await invoke<boolean>("get_autostart_enabled");
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_autostart_enabled", { enabled });
}

export async function getAiConfig(): Promise<AiConfig> {
  if (!isTauri()) {
    return {
      apiUrl: "https://openrouter.ai/api/v1",
      apiKey: "",
      model: "nvidia/nemotron-3-super-120b-a12b:free",
      tavilyApiKey: "",
      supportsVision: true,
      enableWebSearch: true,
      enableLocalQuery: true,
    };
  }
  return invoke<AiConfig>("get_ai_config");
}

export async function saveAiConfig(config: AiConfig): Promise<void> {
  if (!isTauri()) return;
  await invoke("save_ai_config", { config });
}

export async function testAiConnection(config: AiConfig): Promise<AiTestResult> {
  if (!isTauri()) {
    return { ok: false, latencyMs: 0, message: "浏览器预览模式不支持直接测试，请在桌面版运行" };
  }
  return invoke<AiTestResult>("test_ai_connection", { config });
}

export async function testTavilySearch(tavilyApiKey: string): Promise<AiTestResult> {
  if (!isTauri()) {
    return { ok: false, latencyMs: 0, message: "浏览器预览模式不支持直接测试，请在桌面版运行" };
  }
  return invoke<AiTestResult>("test_tavily_search", { tavilyApiKey });
}

export async function sendAiChat(request: {
  prompt: string;
  images: string[];
  history: { role: string; content: string }[];
  localContext: string;
  useWebSearch: boolean;
  todayDate: string;
  weekday: string;
}): Promise<AiChatResponse> {
  return invoke<AiChatResponse>("ai_chat", { request });
}
