import { invoke } from "@tauri-apps/api/core";
import type {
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

export const WEEKDAY_NAMES_SHORT = ["日", "一", "二", "三", "四", "五", "六"];
export const WEEKDAY_NAMES_FULL = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function todayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function weekdayStr(): string {
  return WEEKDAY_NAMES_FULL[new Date().getDay()];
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

export function parseWeeklyRuleDays(rule: string, fallbackDate?: string): number[] {
  if (rule.startsWith("weekly:")) {
    const nums = rule
      .slice("weekly:".length)
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    if (nums.length > 0) return Array.from(new Set(nums));
  }
  if (fallbackDate) {
    const d = new Date(fallbackDate + "T00:00:00");
    if (!Number.isNaN(d.getTime())) return [d.getDay()];
  }
  return [new Date().getDay()];
}

export function formatRepeatRule(rule: string, baseDate?: string): string {
  if (!rule || rule === "none") return "";
  if (rule === "daily") return "每天";
  if (rule === "workdays") return "每个工作日";
  if (rule === "monthly") {
    if (baseDate && baseDate.length >= 10) {
      return `每月${Number(baseDate.slice(8, 10))}日`;
    }
    return "每月";
  }
  if (rule === "yearly") {
    if (baseDate && baseDate.length >= 10) {
      return `每年${Number(baseDate.slice(5, 7))}月${Number(baseDate.slice(8, 10))}日`;
    }
    return "每年";
  }
  if (rule === "biweekly") {
    if (baseDate) {
      const d = new Date(baseDate + "T00:00:00");
      if (!Number.isNaN(d.getTime())) return `隔周${WEEKDAY_NAMES_FULL[d.getDay()]}`;
    }
    return "每两周";
  }
  if (rule === "weekly" || rule.startsWith("weekly:")) {
    const days = parseWeeklyRuleDays(rule, baseDate);
    // Order Mon..Sun (1,2,3,4,5,6,0)
    const order = [1, 2, 3, 4, 5, 6, 0];
    const sorted = [...days].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (sorted.length === 1) return `每${WEEKDAY_NAMES_FULL[sorted[0]]}`;
    if (sorted.length === 5 && sorted.every((d, i) => d === i + 1)) return "每个工作日";
    return `每周${sorted.map((d) => WEEKDAY_NAMES_SHORT[d]).join("、")}`;
  }
  return "";
}

export function eventMatchesDate(ev: CalendarEvent, dateStr: string): boolean {
  if (!ev.date || !dateStr) return false;
  if (ev.date === dateStr) return true;
  const rule = ev.repeatRule || "none";
  if (rule === "none" || dateStr < ev.date) return false;
  const base = new Date(ev.date + "T00:00:00");
  const cur = new Date(dateStr + "T00:00:00");
  if (Number.isNaN(base.getTime()) || Number.isNaN(cur.getTime())) return false;

  if (rule === "daily") return true;
  if (rule === "workdays") {
    const dow = cur.getDay();
    return dow >= 1 && dow <= 5;
  }
  if (rule === "weekly") return base.getDay() === cur.getDay();
  if (rule.startsWith("weekly:")) {
    const allowed = parseWeeklyRuleDays(rule, ev.date);
    return allowed.includes(cur.getDay());
  }
  if (rule === "biweekly") {
    if (base.getDay() !== cur.getDay()) return false;
    const diffDays = Math.round((cur.getTime() - base.getTime()) / 86400000);
    return diffDays >= 0 && Math.floor(diffDays / 7) % 2 === 0;
  }
  if (rule === "monthly") return base.getDate() === cur.getDate();
  if (rule === "yearly") {
    return base.getMonth() === cur.getMonth() && base.getDate() === cur.getDate();
  }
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
