import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Check,
  Clock,
  Copy,
  FolderKanban,
  MapPin,
  Maximize2,
  Minimize2,
  Plus,
  Repeat,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { CalendarEvent, ProjectItem, TodoItem } from "../types";
import {
  daysDiff,
  eventMatchesDate,
  formatRepeatRule,
  nowStr,
  parseWeeklyRuleDays,
  todayStr,
  uid,
  WEEKDAY_NAMES_SHORT,
} from "../api";
import { RichTextEditor } from "../components/RichTextEditor";

interface TodoModuleProps {
  wideMode: boolean;
  events: CalendarEvent[];
  todos: TodoItem[];
  projects: ProjectItem[];
  autoRollover: boolean;
  onToggleAutoRollover: (val: boolean) => void;
  onSaveEvent: (ev: CalendarEvent) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onSaveTodo: (todo: TodoItem) => Promise<void>;
  onDeleteTodo: (id: string) => Promise<void>;
  onOpenProject: (projectId: string) => void;
  onPreviewImage: (src: string, caption?: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onToast: (msg: string) => void;
}

type SelectedRef = { kind: "todo"; id: string } | { kind: "event"; id: string } | null;

type TodayEntry =
  | { kind: "event"; event: CalendarEvent }
  | { kind: "todo"; todo: TodoItem };

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function getRepeatMode(rule: string): string {
  if (!rule || rule === "none") return "none";
  if (rule === "weekly" || rule.startsWith("weekly:")) return "weekly_custom";
  return rule;
}

export const TodoModule: React.FC<TodoModuleProps> = ({
  wideMode,
  events,
  todos,
  projects,
  autoRollover,
  onToggleAutoRollover,
  onSaveEvent,
  onDeleteEvent,
  onSaveTodo,
  onDeleteTodo,
  onOpenProject,
  onPreviewImage,
  onBusyChange,
  onToast,
}) => {
  const today = todayStr();
  const [quickTitle, setQuickTitle] = useState("");
  const [quickKind, setQuickKind] = useState<"today" | "long" | "event">("today");
  const [quickProjectId, setQuickProjectId] = useState("");
  const [largeComposer, setLargeComposer] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "event" | "todo" | "important" | "overdue">("all");
  const [sortBy, setSortBy] = useState<"default" | "time" | "important" | "created">("default");
  const [selected, setSelected] = useState<SelectedRef>(null);
  const [showDone, setShowDone] = useState(false);

  useEffect(() => {
    onBusyChange?.(Boolean(selected || quickTitle.trim().length > 0));
    return () => onBusyChange?.(false);
  }, [selected, quickTitle, onBusyChange]);

  const projectMap = useMemo(() => {
    const map = new Map<string, ProjectItem>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const sortedProjectOptions = useMemo(() => {
    const order = { 进行中: 0, 已暂停: 1, 已完成: 2 };
    return [...projects].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
  }, [projects]);

  const q = search.trim().toLowerCase();

  // Shared Today Entries: Today's Calendar Events + Today's Todos (single source of truth!)
  const { todayActive, longActive, doneEntries } = useMemo(() => {
    const matchTodo = (t: TodoItem) => {
      if (filter === "event") return false;
      const projName = t.projectId ? projectMap.get(t.projectId)?.name || "" : "";
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.notesHtml.toLowerCase().includes(q) &&
        !projName.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (filter === "important" && !t.important) return false;
      if (filter === "overdue") {
        const diff = daysDiff(t.dueDate);
        if (diff === null || diff >= 0 || t.done) return false;
      }
      return true;
    };

    const matchEvent = (e: CalendarEvent) => {
      if (filter === "todo" || filter === "important" || filter === "overdue") return false;
      const projName = e.projectId ? projectMap.get(e.projectId)?.name || "" : "";
      if (
        q &&
        !e.title.toLowerCase().includes(q) &&
        !e.location.toLowerCase().includes(q) &&
        !e.notesHtml.toLowerCase().includes(q) &&
        !projName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    };

    const todayEvents = events
      .filter((e) => eventMatchesDate(e, today) && matchEvent(e))
      .map((event): TodayEntry => ({ kind: "event", event }));

    const todayTodos = todos
      .filter((t) => t.isToday && matchTodo(t))
      .map((todo): TodayEntry => ({ kind: "todo", todo }));

    const mergedToday = [...todayEvents, ...todayTodos];
    const activeToday = mergedToday.filter((item) =>
      item.kind === "event" ? !item.event.done : !item.todo.done
    );

    activeToday.sort((a, b) => {
      if (sortBy === "time") {
        const ka = a.kind === "event" ? `0_${a.event.startTime}` : `1_${a.todo.dueDate || "9999"}`;
        const kb = b.kind === "event" ? `0_${b.event.startTime}` : `1_${b.todo.dueDate || "9999"}`;
        return ka.localeCompare(kb);
      }
      if (sortBy === "important") {
        const ia = a.kind === "todo" && a.todo.important ? 0 : 1;
        const ib = b.kind === "todo" && b.todo.important ? 0 : 1;
        if (ia !== ib) return ia - ib;
      }
      if (sortBy === "created") {
        const ca = a.kind === "event" ? a.event.createdAt : a.todo.createdAt;
        const cb = b.kind === "event" ? b.event.createdAt : b.todo.createdAt;
        return cb.localeCompare(ca);
      }
      if (a.kind !== b.kind) return a.kind === "event" ? -1 : 1;
      if (a.kind === "event" && b.kind === "event") {
        return a.event.startTime.localeCompare(b.event.startTime);
      }
      if (a.kind === "todo" && b.kind === "todo") {
        if (a.todo.important !== b.todo.important) return a.todo.important ? -1 : 1;
        return b.todo.createdAt.localeCompare(a.todo.createdAt);
      }
      return 0;
    });

    const activeLong = todos
      .filter((t) => !t.isToday && !t.done && matchTodo(t))
      .sort((a, b) => {
        if (sortBy === "time") {
          return (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31");
        }
        if (a.important !== b.important) return a.important ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });

    const doneToday = mergedToday.filter((item) =>
      item.kind === "event" ? item.event.done : item.todo.done
    );
    const doneLong = todos
      .filter((t) => !t.isToday && t.done && matchTodo(t))
      .map((todo): TodayEntry => ({ kind: "todo", todo }));

    return {
      todayActive: activeToday,
      longActive: activeLong,
      doneEntries: [...doneToday, ...doneLong],
    };
  }, [events, todos, projectMap, today, q, filter, sortBy]);

  const selectedTodo =
    selected?.kind === "todo" ? todos.find((t) => t.id === selected.id) || null : null;
  const selectedEvent =
    selected?.kind === "event" ? events.find((e) => e.id === selected.id) || null : null;

  const submitQuickAdd = async () => {
    const title = quickTitle.trim();
    if (!title) return;

    if (quickKind === "event") {
      const ts = nowStr();
      const ev: CalendarEvent = {
        id: uid("ev"),
        title,
        date: today,
        startTime: "14:00",
        endTime: "15:00",
        location: "",
        notesHtml: "",
        repeatRule: "none",
        projectId: quickProjectId,
        done: false,
        createdAt: ts,
        updatedAt: ts,
      };
      await onSaveEvent(ev);
      setQuickTitle("");
      setSelected({ kind: "event", id: ev.id });
      onToast("已创建今日日程并同步至日历");
      return;
    }

    const isToday = quickKind === "today";
    const item: TodoItem = {
      id: uid("todo"),
      title,
      isToday,
      done: false,
      important: false,
      dueDate: isToday ? today : "",
      rolledOver: false,
      todayDate: isToday ? today : "",
      notesHtml: "",
      projectId: quickProjectId,
      createdAt: nowStr(),
      completedAt: null,
      sortOrder: 0,
    };
    await onSaveTodo(item);
    setQuickTitle("");
    onToast(isToday ? "已添加到「今日待办」" : "已添加到「长期待办」");
  };

  const toggleTodoDone = async (t: TodoItem) => {
    const nextDone = !t.done;
    await onSaveTodo({
      ...t,
      done: nextDone,
      completedAt: nextDone ? nowStr() : null,
      rolledOver: nextDone ? false : t.rolledOver,
    });
    onToast(nextDone ? "待办已完成 ✓" : "已恢复为未完成");
  };

  const toggleEventDone = async (ev: CalendarEvent) => {
    const nextDone = !ev.done;
    await onSaveEvent({ ...ev, done: nextDone, updatedAt: nowStr() });
    onToast(nextDone ? "日程已完成 ✓" : "日程已恢复未完成");
  };

  const postponeTodo = async (t: TodoItem, daysFromToday: number) => {
    const d = new Date(today + "T00:00:00");
    d.setDate(d.getDate() + daysFromToday);
    const p = (n: number) => String(n).padStart(2, "0");
    const nextDue = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    await onSaveTodo({ ...t, dueDate: nextDue, rolledOver: false });
    onToast(`待办截止日期已调整为 ${nextDue}`);
  };

  const postponeEvent = async (ev: CalendarEvent, daysFromToday: number) => {
    const d = new Date(today + "T00:00:00");
    d.setDate(d.getDate() + daysFromToday);
    const p = (n: number) => String(n).padStart(2, "0");
    const nextDate = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    await onSaveEvent({ ...ev, date: nextDate, updatedAt: nowStr() });
    onToast(`日程已延期至 ${nextDate}（日历已同步）`);
  };

  const duplicateTodo = async (t: TodoItem) => {
    await onSaveTodo({
      ...t,
      id: uid("todo"),
      title: `${t.title}（副本）`,
      done: false,
      rolledOver: false,
      completedAt: null,
      createdAt: nowStr(),
      todayDate: t.isToday ? today : "",
    });
    onToast("已复制待办");
  };

  const renderProjectPill = (projectId: string) => {
    if (!projectId) return null;
    const proj = projectMap.get(projectId);
    if (!proj) return null;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenProject(proj.id);
        }}
        title={`关联项目：${proj.name}（点击跳转）`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium hover:opacity-85 cursor-pointer max-w-full"
        style={{ background: "var(--sd-tint-proj)", color: "var(--sd-proj)" }}
      >
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: proj.accent }} />
        <span className="break-all">{proj.name}</span>
      </button>
    );
  };

  // Full-text wrapping event row (shows ALL text even in narrow 390px sidebar!)
  const renderEventRow = (ev: CalendarEvent) => {
    const isSelected = selected?.kind === "event" && selected.id === ev.id;
    const repLabel = formatRepeatRule(ev.repeatRule, ev.date);
    return (
      <div
        key={`ev_${ev.id}`}
        onClick={() => setSelected({ kind: "event", id: ev.id })}
        className="group rounded-xl border px-2.5 py-2 flex items-start gap-2 cursor-pointer transition-all"
        style={{
          background: isSelected ? "var(--sd-tint-cal)" : "var(--sd-card)",
          borderColor: isSelected ? "var(--sd-cal)" : "var(--sd-border)",
          opacity: ev.done ? 0.58 : 1,
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void toggleEventDone(ev);
          }}
          className="mt-0.5 w-4.5 h-4.5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          style={{
            borderColor: "var(--sd-cal)",
            background: ev.done ? "var(--sd-cal)" : "transparent",
            color: "#fff",
          }}
        >
          {ev.done && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div className={`text-sm font-medium whitespace-pre-wrap break-words leading-snug ${ev.done ? "line-through" : ""}`}>
            <span
              className="inline-block align-middle mr-1.5 px-1.5 py-0.5 rounded text-[11px] font-semibold leading-none"
              style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
            >
              日程
            </span>
            {ev.title}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap text-xs" style={{ color: "var(--sd-text-3)" }}>
            <span
              className="inline-flex items-center gap-1 tabular px-1.5 py-0.5 rounded-md font-medium"
              style={{ background: "var(--sd-bg)", color: "var(--sd-cal)" }}
            >
              <Clock className="w-3 h-3" />
              {ev.startTime}-{ev.endTime}
            </span>
            {repLabel && (
              <span
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px]"
                style={{ background: "var(--sd-bg)", color: "var(--sd-cal)" }}
              >
                <Repeat className="w-3 h-3" />
                {repLabel}
              </span>
            )}
            {ev.location && (
              <span className="inline-flex items-center gap-0.5 break-all">
                <MapPin className="w-3 h-3 shrink-0" />
                {ev.location}
              </span>
            )}
            {renderProjectPill(ev.projectId)}
          </div>
        </div>
      </div>
    );
  };

  // Full-text wrapping todo row (zero horizontal truncation in narrow sidebar!)
  const renderTodoRow = (t: TodoItem, showTypeTag = true) => {
    const diff = daysDiff(t.dueDate);
    const isOverdue = diff !== null && diff < 0 && !t.done;
    const isSelected = selected?.kind === "todo" && selected.id === t.id;
    const hasImg = t.notesHtml.includes("data-attachment");

    return (
      <div
        key={`td_${t.id}`}
        onClick={() => setSelected({ kind: "todo", id: t.id })}
        className="group rounded-xl border px-2.5 py-2 flex items-start gap-2 cursor-pointer transition-all"
        style={{
          background: isSelected ? "var(--sd-tint-todo)" : "var(--sd-card)",
          borderColor: isSelected ? "var(--sd-todo)" : "var(--sd-border)",
          opacity: t.done ? 0.58 : 1,
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void toggleTodoDone(t);
          }}
          className="mt-0.5 w-4.5 h-4.5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          style={{
            borderColor: t.done ? "var(--sd-todo)" : "var(--sd-text-3)",
            background: t.done ? "var(--sd-todo)" : "transparent",
            color: "#fff",
          }}
        >
          {t.done && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div className={`text-sm font-medium whitespace-pre-wrap break-words leading-snug ${t.done ? "line-through" : ""}`}>
            {showTypeTag && (
              <span
                className="inline-block align-middle mr-1.5 px-1.5 py-0.5 rounded text-[11px] font-semibold leading-none"
                style={{ background: "var(--sd-tint-todo)", color: "var(--sd-todo)" }}
              >
                待办
              </span>
            )}
            {t.title}
          </div>

          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {t.rolledOver && !t.done && (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[11px] font-medium"
                  style={{ background: "var(--sd-tint-warn)", color: "var(--sd-warn)" }}
                >
                  昨日未完成
                </span>
              )}
              {t.dueDate && (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[11px] tabular"
                  style={{
                    background: isOverdue ? "var(--sd-tint-danger)" : "var(--sd-bg)",
                    color: isOverdue ? "var(--sd-danger)" : "var(--sd-text-3)",
                  }}
                >
                  {isOverdue ? "已逾期 " : ""}
                  {t.dueDate.slice(5)}
                </span>
              )}
              {renderProjectPill(t.projectId)}
              {hasImg && (
                <span className="text-xs" style={{ color: "var(--sd-text-3)" }} title="包含图片备注">
                  🖼
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0 ml-auto">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const nextToday = !t.isToday;
                  void onSaveTodo({
                    ...t,
                    isToday: nextToday,
                    todayDate: nextToday ? today : "",
                    rolledOver: false,
                  });
                  onToast(nextToday ? "已加入「今日待办」" : "已移回「长期待办」");
                }}
                className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded text-[11px] transition-opacity cursor-pointer"
                style={{ background: "var(--sd-bg)", color: "var(--sd-text-2)" }}
              >
                {t.isToday ? "→长期" : "→今日"}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onSaveTodo({ ...t, important: !t.important });
                }}
                title={t.important ? "取消重要" : "标记重要"}
                className="p-0.5 cursor-pointer"
                style={{ color: t.important ? "var(--sd-warn)" : "var(--sd-text-3)" }}
              >
                <Star className="w-3.5 h-3.5" fill={t.important ? "currentColor" : "none"} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Detail Pane: supports editing BOTH CalendarEvent and TodoItem with multi-line title & project link!
  const detailPane = selectedEvent ? (() => {
    const repeatMode = getRepeatMode(selectedEvent.repeatRule);
    const selectedWeekdays = parseWeeklyRuleDays(selectedEvent.repeatRule, selectedEvent.date);
    const toggleWeekday = (dow: number) => {
      const exists = selectedWeekdays.includes(dow);
      let next = exists
        ? selectedWeekdays.filter((d) => d !== dow)
        : [...selectedWeekdays, dow];
      if (next.length === 0) next = [dow];
      next.sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b));
      void onSaveEvent({ ...selectedEvent, repeatRule: `weekly:${next.join(",")}`, updatedAt: nowStr() });
    };

    return (
      <div className="h-full flex flex-col">
        <div
          className="p-3.5 border-b flex items-center justify-between gap-2"
          style={{ borderColor: "var(--sd-border)" }}
        >
          <span className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "var(--sd-cal)" }}>
            <Calendar className="w-3.5 h-3.5" /> 日程详情（实时同步日历）
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void postponeEvent(selectedEvent, 1)}
              className="px-2 py-1 rounded-md border text-xs hover:opacity-80 cursor-pointer"
              style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
            >
              延期到明天
            </button>
            <button
              type="button"
              onClick={async () => {
                await onDeleteEvent(selectedEvent.id);
                setSelected(null);
                onToast("日程已删除（日历已同步）");
              }}
              title="删除日程"
              className="p-1.5 rounded-md hover:opacity-80 cursor-pointer"
              style={{ color: "var(--sd-danger)" }}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            {!wideMode && (
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-md hover:opacity-75 cursor-pointer"
                style={{ color: "var(--sd-text-2)" }}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto sd-scroll p-4 space-y-3.5 text-xs">
          <div className="flex items-start gap-2.5">
            <input
              type="checkbox"
              checked={selectedEvent.done}
              onChange={() => void toggleEventDone(selectedEvent)}
              className="mt-1.5 w-4 h-4 cursor-pointer shrink-0"
              style={{ accentColor: "var(--sd-cal)" }}
            />
            <textarea
              rows={2}
              value={selectedEvent.title}
              onChange={(e) =>
                void onSaveEvent({ ...selectedEvent, title: e.target.value, updatedAt: nowStr() })
              }
              className="flex-1 text-sm font-semibold px-2.5 py-1.5 rounded-lg border outline-none resize-y leading-snug"
              style={{
                background: "var(--sd-input-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text)",
              }}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block mb-1" style={{ color: "var(--sd-text-3)" }}>
                起始日期
              </label>
              <input
                type="date"
                value={selectedEvent.date}
                onChange={(e) =>
                  void onSaveEvent({ ...selectedEvent, date: e.target.value, updatedAt: nowStr() })
                }
                className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                style={{
                  background: "var(--sd-input-bg)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>
            <div>
              <label className="block mb-1" style={{ color: "var(--sd-text-3)" }}>
                开始时间
              </label>
              <input
                type="time"
                value={selectedEvent.startTime}
                onChange={(e) =>
                  void onSaveEvent({ ...selectedEvent, startTime: e.target.value, updatedAt: nowStr() })
                }
                className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                style={{
                  background: "var(--sd-input-bg)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>
            <div>
              <label className="block mb-1" style={{ color: "var(--sd-text-3)" }}>
                结束时间
              </label>
              <input
                type="time"
                value={selectedEvent.endTime}
                onChange={(e) =>
                  void onSaveEvent({ ...selectedEvent, endTime: e.target.value, updatedAt: nowStr() })
                }
                className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                style={{
                  background: "var(--sd-input-bg)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block" style={{ color: "var(--sd-text-3)" }}>
              重复规律
            </label>
            <select
              value={repeatMode}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "weekly_custom") {
                  const d = new Date(selectedEvent.date + "T00:00:00");
                  const dow = Number.isNaN(d.getTime()) ? new Date().getDay() : d.getDay();
                  void onSaveEvent({ ...selectedEvent, repeatRule: `weekly:${dow}`, updatedAt: nowStr() });
                } else {
                  void onSaveEvent({ ...selectedEvent, repeatRule: val, updatedAt: nowStr() });
                }
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
              style={{
                background: "var(--sd-input-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text)",
              }}
            >
              <option value="none">不重复</option>
              <option value="daily">每天</option>
              <option value="workdays">每个工作日（周一至周五）</option>
              <option value="weekly_custom">每周固定星期（可多选）</option>
              <option value="biweekly">隔周（每两周）</option>
              <option value="monthly">每月同日</option>
              <option value="yearly">每年同日</option>
            </select>
            {repeatMode === "weekly_custom" && (
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAY_ORDER.map((dow) => {
                  const active = selectedWeekdays.includes(dow);
                  return (
                    <button
                      key={dow}
                      type="button"
                      onClick={() => toggleWeekday(dow)}
                      className="py-1 rounded-md border text-[11px] font-medium cursor-pointer"
                      style={
                        active
                          ? { background: "var(--sd-cal)", borderColor: "var(--sd-cal)", color: "#fff" }
                          : { background: "var(--sd-bg)", borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }
                      }
                    >
                      {WEEKDAY_NAMES_SHORT[dow]}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block mb-1" style={{ color: "var(--sd-text-3)" }}>
                地点 / 会议号 / 链接
              </label>
              <input
                type="text"
                value={selectedEvent.location}
                onChange={(e) =>
                  void onSaveEvent({ ...selectedEvent, location: e.target.value, updatedAt: nowStr() })
                }
                placeholder="可选"
                className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                style={{
                  background: "var(--sd-input-bg)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>
            <div>
              <label className="block mb-1 flex items-center gap-1" style={{ color: "var(--sd-text-3)" }}>
                <FolderKanban className="w-3 h-3" style={{ color: "var(--sd-proj)" }} />
                关联项目
              </label>
              <div className="flex items-center gap-1">
                <select
                  value={selectedEvent.projectId || ""}
                  onChange={(e) =>
                    void onSaveEvent({ ...selectedEvent, projectId: e.target.value, updatedAt: nowStr() })
                  }
                  className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border text-xs"
                  style={{
                    background: "var(--sd-input-bg)",
                    borderColor: "var(--sd-border)",
                    color: "var(--sd-text)",
                  }}
                >
                  <option value="">不关联</option>
                  {sortedProjectOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.status}] {p.name}
                    </option>
                  ))}
                </select>
                {selectedEvent.projectId && projectMap.has(selectedEvent.projectId) && (
                  <button
                    type="button"
                    onClick={() => onOpenProject(selectedEvent.projectId)}
                    title="打开关联项目"
                    className="px-2 py-1.5 rounded-lg border text-xs shrink-0 cursor-pointer hover:opacity-85"
                    style={{
                      background: "var(--sd-tint-proj)",
                      borderColor: "var(--sd-proj)",
                      color: "var(--sd-proj)",
                    }}
                  >
                    跳转
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label style={{ color: "var(--sd-text-3)" }}>日程备注（支持截图与链接）</label>
            <RichTextEditor
              key={selectedEvent.id}
              value={selectedEvent.notesHtml}
              onChange={(html) =>
                void onSaveEvent({ ...selectedEvent, notesHtml: html, updatedAt: nowStr() })
              }
              minHeight={120}
              onPreviewImage={onPreviewImage}
            />
          </div>
        </div>
      </div>
    );
  })() : selectedTodo ? (
    <div className="h-full flex flex-col">
      <div
        className="p-3.5 border-b flex items-center justify-between gap-2"
        style={{ borderColor: "var(--sd-border)" }}
      >
        <span className="text-xs font-semibold" style={{ color: "var(--sd-todo)" }}>
          待办详情
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void duplicateTodo(selectedTodo)}
            title="复制待办"
            className="p-1.5 rounded-md border text-xs hover:opacity-80 cursor-pointer"
            style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={async () => {
              await onDeleteTodo(selectedTodo.id);
              setSelected(null);
              onToast("待办已删除");
            }}
            title="删除待办"
            className="p-1.5 rounded-md text-xs hover:opacity-80 cursor-pointer"
            style={{ color: "var(--sd-danger)" }}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {!wideMode && (
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="p-1.5 rounded-md hover:opacity-75 cursor-pointer"
              style={{ color: "var(--sd-text-2)" }}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto sd-scroll p-4 space-y-3.5">
        <div className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={selectedTodo.done}
            onChange={() => void toggleTodoDone(selectedTodo)}
            className="mt-1.5 w-4 h-4 cursor-pointer shrink-0"
            style={{ accentColor: "var(--sd-todo)" }}
          />
          <textarea
            rows={3}
            value={selectedTodo.title}
            onChange={(e) => void onSaveTodo({ ...selectedTodo, title: e.target.value })}
            className="flex-1 text-sm font-semibold px-2.5 py-2 rounded-xl border outline-none resize-y leading-relaxed"
            style={{
              background: "var(--sd-input-bg)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              const nextToday = !selectedTodo.isToday;
              void onSaveTodo({
                ...selectedTodo,
                isToday: nextToday,
                todayDate: nextToday ? today : "",
                rolledOver: false,
              });
            }}
            className="px-3 py-2 rounded-xl border text-left font-medium cursor-pointer"
            style={{
              background: selectedTodo.isToday ? "var(--sd-tint-todo)" : "var(--sd-bg)",
              borderColor: selectedTodo.isToday ? "var(--sd-todo)" : "var(--sd-border)",
              color: selectedTodo.isToday ? "var(--sd-todo)" : "var(--sd-text-2)",
            }}
          >
            ☀ {selectedTodo.isToday ? "已在今日待办" : "加入今日待办"}
          </button>
          <button
            type="button"
            onClick={() => void onSaveTodo({ ...selectedTodo, important: !selectedTodo.important })}
            className="px-3 py-2 rounded-xl border text-left font-medium cursor-pointer"
            style={{
              background: selectedTodo.important ? "var(--sd-tint-warn)" : "var(--sd-bg)",
              borderColor: selectedTodo.important ? "var(--sd-warn)" : "var(--sd-border)",
              color: selectedTodo.important ? "var(--sd-warn)" : "var(--sd-text-2)",
            }}
          >
            {selectedTodo.important ? "★ 已标记重要" : "☆ 标记为重要"}
          </button>
        </div>

        {/* Project Link Selector */}
        <div className="text-xs space-y-1.5">
          <label className="flex items-center gap-1" style={{ color: "var(--sd-text-3)" }}>
            <FolderKanban className="w-3.5 h-3.5" style={{ color: "var(--sd-proj)" }} />
            关联项目
          </label>
          <div className="flex items-center gap-1.5">
            <select
              value={selectedTodo.projectId || ""}
              onChange={(e) => void onSaveTodo({ ...selectedTodo, projectId: e.target.value })}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border text-xs"
              style={{
                background: "var(--sd-input-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text)",
              }}
            >
              <option value="">不关联项目</option>
              {sortedProjectOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.status}] {p.name}
                </option>
              ))}
            </select>
            {selectedTodo.projectId && projectMap.has(selectedTodo.projectId) && (
              <button
                type="button"
                onClick={() => onOpenProject(selectedTodo.projectId)}
                className="px-2.5 py-1.5 rounded-lg border text-xs font-medium shrink-0 cursor-pointer hover:opacity-85"
                style={{
                  background: "var(--sd-tint-proj)",
                  borderColor: "var(--sd-proj)",
                  color: "var(--sd-proj)",
                }}
              >
                打开项目 →
              </button>
            )}
          </div>
        </div>

        <div className="text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <label style={{ color: "var(--sd-text-3)" }}>截止日期</label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void postponeTodo(selectedTodo, 0)}
                className="px-2 py-0.5 rounded border hover:opacity-80 cursor-pointer"
                style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => void postponeTodo(selectedTodo, 1)}
                className="px-2 py-0.5 rounded border hover:opacity-80 cursor-pointer"
                style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
              >
                明天
              </button>
              {selectedTodo.dueDate && (
                <button
                  type="button"
                  onClick={() => void onSaveTodo({ ...selectedTodo, dueDate: "" })}
                  className="px-2 py-0.5 rounded hover:opacity-80 cursor-pointer"
                  style={{ color: "var(--sd-danger)" }}
                >
                  清除
                </button>
              )}
            </div>
          </div>
          <input
            type="date"
            value={selectedTodo.dueDate}
            onChange={(e) =>
              void onSaveTodo({ ...selectedTodo, dueDate: e.target.value, rolledOver: false })
            }
            className="w-full px-3 py-1.5 rounded-lg border text-xs tabular"
            style={{
              background: "var(--sd-input-bg)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
        </div>

        <div className="text-xs space-y-1.5">
          <label style={{ color: "var(--sd-text-3)" }}>备注（文字 / Ctrl+V 粘贴截图 / 链接）</label>
          <RichTextEditor
            key={selectedTodo.id}
            value={selectedTodo.notesHtml}
            onChange={(html) => void onSaveTodo({ ...selectedTodo, notesHtml: html })}
            minHeight={130}
            onPreviewImage={onPreviewImage}
          />
        </div>

        <div
          className="text-xs pt-2 border-t space-y-0.5 tabular"
          style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
        >
          <div>创建时间：{selectedTodo.createdAt}</div>
          {selectedTodo.completedAt && <div>完成时间：{selectedTodo.completedAt}</div>}
        </div>
      </div>
    </div>
  ) : (
    <div className="h-full flex items-center justify-center text-xs" style={{ color: "var(--sd-text-3)" }}>
      点击左侧任意日程或待办查看与编辑详情
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Main Content Area (Top / Scrollable): Shared Today List + Long-term List + Detail Pane */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div
          className={`${wideMode ? "w-[54%] border-r" : "w-full"} h-full overflow-y-auto sd-scroll p-3.5 space-y-4`}
          style={{ borderColor: "var(--sd-border)" }}
        >
          {/* Shared Today Section (Today Schedules + Today Todos) */}
          <section className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold" style={{ color: "var(--sd-text-2)" }}>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ background: "var(--sd-todo)" }} />
                今日日程与待办（{today.slice(5)}）
              </span>
              <span className="tabular" style={{ color: "var(--sd-text-3)" }}>
                {todayActive.length}
              </span>
            </div>
            <div className="space-y-1.5">
              {todayActive.length > 0 ? (
                todayActive.map((entry) =>
                  entry.kind === "event"
                    ? renderEventRow(entry.event)
                    : renderTodoRow(entry.todo, true)
                )
              ) : (
                <div
                  className="text-xs py-3 text-center rounded-xl border border-dashed"
                  style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                >
                  今日日程与待办已全部完成
                </div>
              )}
            </div>
          </section>

          {/* Long-term Todos */}
          {filter !== "event" && (
            <section className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold" style={{ color: "var(--sd-text-2)" }}>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: "var(--sd-text-3)" }} />
                  长期待办
                </span>
                <span className="tabular" style={{ color: "var(--sd-text-3)" }}>
                  {longActive.length}
                </span>
              </div>
              <div className="space-y-1.5">
                {longActive.length > 0 ? (
                  longActive.map((t) => renderTodoRow(t, false))
                ) : (
                  <div className="text-xs py-2 text-center" style={{ color: "var(--sd-text-3)" }}>
                    暂无长期待办
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Completed Section */}
          {doneEntries.length > 0 && (
            <section className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDone((s) => !s)}
                className="text-xs font-medium cursor-pointer"
                style={{ color: "var(--sd-text-3)" }}
              >
                {showDone ? "▾" : "▸"} 已完成 ({doneEntries.length})
              </button>
              {showDone && (
                <div className="space-y-1.5">
                  {doneEntries.map((entry) =>
                    entry.kind === "event"
                      ? renderEventRow(entry.event)
                      : renderTodoRow(entry.todo, true)
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        {wideMode ? (
          <div className="w-[46%] h-full overflow-hidden" style={{ background: "var(--sd-card)" }}>
            {detailPane}
          </div>
        ) : (
          (selectedTodo || selectedEvent) && (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelected(null);
              }}
              className="absolute inset-0 z-10 flex justify-end bg-black/15"
            >
              <div
                className="w-[90%] max-w-[440px] h-full border-l shadow-xl"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                {detailPane}
              </div>
            </div>
          )
        )}
      </div>

      {/* Bottom Docked Category Filter + Spacious Multi-line Add Box */}
      <div
        className="shrink-0 px-3.5 py-2.5 border-t space-y-2"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
      >
        {/* Category Filters & Search Row */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                ["all", "全部"],
                ["event", "日程"],
                ["todo", "待办"],
                ["important", "重要"],
                ["overdue", "逾期"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className="px-2 py-0.5 rounded-full border font-medium cursor-pointer"
                style={
                  filter === k
                    ? {
                        background: k === "event" ? "var(--sd-tint-cal)" : "var(--sd-tint-todo)",
                        borderColor: k === "event" ? "var(--sd-cal)" : "var(--sd-todo)",
                        color: k === "event" ? "var(--sd-cal)" : "var(--sd-todo)",
                      }
                    : {
                        background: "var(--sd-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text-2)",
                      }
                }
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="relative">
              <Search
                className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2"
                style={{ color: "var(--sd-text-3)" }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索…"
                className="w-22 pl-6 pr-2 py-0.5 rounded-full border text-xs outline-none"
                style={{
                  background: "var(--sd-bg)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "default" | "time" | "important" | "created")}
              className="px-1.5 py-0.5 rounded-full border text-xs"
              style={{
                background: "var(--sd-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text-2)",
              }}
            >
              <option value="default">默认排序</option>
              <option value="time">按时间</option>
              <option value="important">重要优先</option>
              <option value="created">按创建</option>
            </select>
            <label
              className="flex items-center gap-1 cursor-pointer"
              title="开启后，未完成的今日待办跨天会自动移到第二天"
              style={{ color: "var(--sd-text-3)" }}
            >
              <input
                type="checkbox"
                checked={autoRollover}
                onChange={(e) => onToggleAutoRollover(e.target.checked)}
                style={{ accentColor: "var(--sd-todo)" }}
              />
              <span>自动结转</span>
            </label>
          </div>
        </div>

        {/* Larger Multi-line Add Box */}
        <div
          className="rounded-xl border p-2 space-y-1.5"
          style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
        >
          <textarea
            rows={largeComposer ? 6 : 3}
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                void submitQuickAdd();
              }
            }}
            placeholder="输入较长的待办或日程内容也能一眼看全…（Enter 快速添加，Shift+Enter 换行）"
            className="w-full px-2 py-1 rounded-lg bg-transparent text-sm leading-relaxed outline-none resize-y"
            style={{ color: "var(--sd-text)" }}
          />
          <div className="flex items-center justify-between gap-1.5 flex-wrap text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <select
                value={quickKind}
                onChange={(e) => setQuickKind(e.target.value as "today" | "long" | "event")}
                className="px-2 py-1 rounded-lg border text-xs font-medium"
                style={{
                  background: "var(--sd-card)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text-2)",
                }}
              >
                <option value="today">今日待办</option>
                <option value="event">今日日程</option>
                <option value="long">长期待办</option>
              </select>

              <select
                value={quickProjectId}
                onChange={(e) => setQuickProjectId(e.target.value)}
                title="可选：将此待办或日程关联到项目"
                className="px-2 py-1 rounded-lg border text-xs max-w-[155px]"
                style={{
                  background: quickProjectId ? "var(--sd-tint-proj)" : "var(--sd-card)",
                  borderColor: quickProjectId ? "var(--sd-proj)" : "var(--sd-border)",
                  color: quickProjectId ? "var(--sd-proj)" : "var(--sd-text-2)",
                }}
              >
                <option value="">不关联项目</option>
                {sortedProjectOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    ◆ {p.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setLargeComposer((v) => !v)}
                title={largeComposer ? "收起输入框高度" : "展开更大输入窗口"}
                className="p-1 rounded-lg border hover:opacity-80 cursor-pointer"
                style={{
                  background: "var(--sd-card)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text-3)",
                }}
              >
                {largeComposer ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <button
              type="button"
              disabled={!quickTitle.trim()}
              onClick={() => void submitQuickAdd()}
              className="px-3 py-1 rounded-lg text-xs font-medium text-white flex items-center gap-1 cursor-pointer hover:opacity-90 disabled:opacity-45 shrink-0"
              style={{ background: quickKind === "event" ? "var(--sd-cal)" : "var(--sd-todo)" }}
            >
              <Plus className="w-3.5 h-3.5" /> 添加
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
