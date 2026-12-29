import React, { useMemo, useState } from "react";
import { Calendar, Check, Clock, Copy, MapPin, Search, Star, Trash2, X } from "lucide-react";
import type { CalendarEvent, TodoItem } from "../types";
import { daysDiff, eventMatchesDate, nowStr, todayStr, uid } from "../api";
import { RichTextEditor } from "../components/RichTextEditor";

interface TodoModuleProps {
  wideMode: boolean;
  events: CalendarEvent[];
  todos: TodoItem[];
  autoRollover: boolean;
  onToggleAutoRollover: (val: boolean) => void;
  onSaveEvent: (ev: CalendarEvent) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onSaveTodo: (todo: TodoItem) => Promise<void>;
  onDeleteTodo: (id: string) => Promise<void>;
  onPreviewImage: (src: string, caption?: string) => void;
  onToast: (msg: string) => void;
}

type SelectedRef = { kind: "todo"; id: string } | { kind: "event"; id: string } | null;

type TodayEntry =
  | { kind: "event"; event: CalendarEvent }
  | { kind: "todo"; todo: TodoItem };

export const TodoModule: React.FC<TodoModuleProps> = ({
  wideMode,
  events,
  todos,
  autoRollover,
  onToggleAutoRollover,
  onSaveEvent,
  onDeleteEvent,
  onSaveTodo,
  onDeleteTodo,
  onPreviewImage,
  onToast,
}) => {
  const today = todayStr();
  const [quickTitle, setQuickTitle] = useState("");
  const [quickKind, setQuickKind] = useState<"today" | "long" | "event">("today");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "event" | "todo" | "important" | "overdue">("all");
  const [sortBy, setSortBy] = useState<"default" | "time" | "important" | "created">("default");
  const [selected, setSelected] = useState<SelectedRef>(null);
  const [showDone, setShowDone] = useState(false);

  const q = search.trim().toLowerCase();

  // Shared Today Entries: Today's Calendar Events + Today's Todos (single source of truth!)
  const { todayActive, longActive, doneEntries } = useMemo(() => {
    const matchTodo = (t: TodoItem) => {
      if (filter === "event") return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.notesHtml.toLowerCase().includes(q)) {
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
      if (
        q &&
        !e.title.toLowerCase().includes(q) &&
        !e.location.toLowerCase().includes(q) &&
        !e.notesHtml.toLowerCase().includes(q)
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

    // Sort active shared today list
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
      // Smart default: scheduled events in chronological order first, then important todos, then remaining todos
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
  }, [events, todos, today, q, filter, sortBy]);

  const selectedTodo =
    selected?.kind === "todo" ? todos.find((t) => t.id === selected.id) || null : null;
  const selectedEvent =
    selected?.kind === "event" ? events.find((e) => e.id === selected.id) || null : null;

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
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

  const renderEventRow = (ev: CalendarEvent) => {
    const isSelected = selected?.kind === "event" && selected.id === ev.id;
    return (
      <div
        key={`ev_${ev.id}`}
        onClick={() => setSelected({ kind: "event", id: ev.id })}
        className="group rounded-xl border px-3 py-2.5 flex items-center gap-2.5 cursor-pointer transition-all"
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
          className="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          style={{
            borderColor: ev.done ? "var(--sd-cal)" : "var(--sd-cal)",
            background: ev.done ? "var(--sd-cal)" : "transparent",
            color: "#fff",
          }}
        >
          {ev.done && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="px-1.5 py-0.5 rounded-md text-xs font-semibold shrink-0"
              style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
            >
              日程
            </span>
            <span className={`text-sm font-medium truncate ${ev.done ? "line-through" : ""}`}>
              {ev.title}
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap mt-1 text-xs" style={{ color: "var(--sd-text-3)" }}>
            <span
              className="inline-flex items-center gap-1 tabular px-1.5 py-0.5 rounded-md font-medium"
              style={{ background: "var(--sd-bg)", color: "var(--sd-cal)" }}
            >
              <Clock className="w-3 h-3" />
              {ev.startTime} - {ev.endTime}
            </span>
            {ev.location && (
              <span className="inline-flex items-center gap-0.5 truncate max-w-[180px]">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="truncate">{ev.location}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderTodoRow = (t: TodoItem, showTypeTag = true) => {
    const diff = daysDiff(t.dueDate);
    const isOverdue = diff !== null && diff < 0 && !t.done;
    const isSelected = selected?.kind === "todo" && selected.id === t.id;
    const hasImg = t.notesHtml.includes("data-attachment");

    return (
      <div
        key={`td_${t.id}`}
        onClick={() => setSelected({ kind: "todo", id: t.id })}
        className="group rounded-xl border px-3 py-2.5 flex items-center gap-2.5 cursor-pointer transition-all"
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
          className="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          style={{
            borderColor: t.done ? "var(--sd-todo)" : "var(--sd-text-3)",
            background: t.done ? "var(--sd-todo)" : "transparent",
            color: "#fff",
          }}
        >
          {t.done && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {showTypeTag && (
              <span
                className="px-1.5 py-0.5 rounded-md text-xs font-semibold shrink-0"
                style={{ background: "var(--sd-tint-todo)", color: "var(--sd-todo)" }}
              >
                待办
              </span>
            )}
            <span className={`text-sm font-medium truncate ${t.done ? "line-through" : ""}`}>
              {t.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
            {t.rolledOver && !t.done && (
              <span
                className="px-1.5 py-0.5 rounded-full text-xs font-medium"
                style={{ background: "var(--sd-tint-warn)", color: "var(--sd-warn)" }}
              >
                昨日未完成
              </span>
            )}
            {t.dueDate && (
              <span
                className="px-1.5 py-0.5 rounded-full text-xs tabular"
                style={{
                  background: isOverdue ? "var(--sd-tint-danger)" : "var(--sd-bg)",
                  color: isOverdue ? "var(--sd-danger)" : "var(--sd-text-3)",
                }}
              >
                {isOverdue ? "已逾期 " : ""}
                {t.dueDate.slice(5)}
              </span>
            )}
            {hasImg && (
              <span className="text-xs" style={{ color: "var(--sd-text-3)" }} title="包含图片备注">
                🖼
              </span>
            )}
          </div>
        </div>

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
          className="opacity-0 group-hover:opacity-100 px-1.5 py-1 rounded-md text-xs transition-opacity cursor-pointer"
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
          className="shrink-0 cursor-pointer"
          style={{ color: t.important ? "var(--sd-warn)" : "var(--sd-text-3)" }}
        >
          <Star className="w-4 h-4" fill={t.important ? "currentColor" : "none"} />
        </button>
      </div>
    );
  };

  // Detail Pane: supports editing BOTH CalendarEvent and TodoItem directly in place!
  const detailPane = selectedEvent ? (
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
            className="mt-1 w-4 h-4 cursor-pointer"
            style={{ accentColor: "var(--sd-cal)" }}
          />
          <input
            type="text"
            value={selectedEvent.title}
            onChange={(e) =>
              void onSaveEvent({ ...selectedEvent, title: e.target.value, updatedAt: nowStr() })
            }
            className="flex-1 text-sm font-semibold bg-transparent border-b border-transparent focus:border-current outline-none pb-0.5"
            style={{ color: "var(--sd-text)" }}
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block mb-1" style={{ color: "var(--sd-text-3)" }}>
              日期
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
            <label className="block mb-1" style={{ color: "var(--sd-text-3)" }}>
              重复规则
            </label>
            <select
              value={selectedEvent.repeatRule}
              onChange={(e) =>
                void onSaveEvent({
                  ...selectedEvent,
                  repeatRule: e.target.value as CalendarEvent["repeatRule"],
                  updatedAt: nowStr(),
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
              style={{
                background: "var(--sd-input-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text)",
              }}
            >
              <option value="none">不重复</option>
              <option value="daily">每天</option>
              <option value="weekly">每周</option>
              <option value="monthly">每月</option>
              <option value="yearly">每年</option>
            </select>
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

        <div className="text-xs pt-2 border-t" style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}>
          提示：一次性日程不自动结转到第二天，修改和勾选会直接作用于日历原始记录。
        </div>
      </div>
    </div>
  ) : selectedTodo ? (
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
            className="mt-1 w-4 h-4 cursor-pointer"
            style={{ accentColor: "var(--sd-todo)" }}
          />
          <input
            type="text"
            value={selectedTodo.title}
            onChange={(e) => void onSaveTodo({ ...selectedTodo, title: e.target.value })}
            className="flex-1 text-sm font-semibold bg-transparent border-b border-transparent focus:border-current outline-none pb-0.5"
            style={{ color: "var(--sd-text)" }}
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
      {/* Quick Add & Filter Toolbar */}
      <div className="shrink-0 px-4 py-3 border-b space-y-2.5" style={{ borderColor: "var(--sd-border)" }}>
        <form onSubmit={(e) => void handleQuickAdd(e)} className="flex items-center gap-2">
          <select
            value={quickKind}
            onChange={(e) => setQuickKind(e.target.value as "today" | "long" | "event")}
            className="px-2 py-2 rounded-xl border text-xs font-medium shrink-0"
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
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="＋ 添加今日待办或日程，回车快速创建…"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border text-sm outline-none"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
          <button
            type="submit"
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-white shrink-0 cursor-pointer hover:opacity-90"
            style={{ background: quickKind === "event" ? "var(--sd-cal)" : "var(--sd-todo)" }}
          >
            添加
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1 flex-wrap">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                style={{ color: "var(--sd-text-3)" }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索…"
                className="w-24 pl-7 pr-2 py-1 rounded-full border text-xs outline-none"
                style={{
                  background: "var(--sd-card)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>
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
                className="px-2 py-1 rounded-full border font-medium cursor-pointer"
                style={
                  filter === k
                    ? {
                        background: k === "event" ? "var(--sd-tint-cal)" : "var(--sd-tint-todo)",
                        borderColor: k === "event" ? "var(--sd-cal)" : "var(--sd-todo)",
                        color: k === "event" ? "var(--sd-cal)" : "var(--sd-todo)",
                      }
                    : {
                        background: "var(--sd-card)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text-2)",
                      }
                }
              >
                {lbl}
              </button>
            ))}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "default" | "time" | "important" | "created")}
              className="px-2 py-1 rounded-full border text-xs"
              style={{
                background: "var(--sd-card)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text-2)",
              }}
            >
              <option value="default">默认排序</option>
              <option value="time">按时间</option>
              <option value="important">重要优先</option>
              <option value="created">按创建</option>
            </select>
          </div>

          <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--sd-text-3)" }}>
            <input
              type="checkbox"
              checked={autoRollover}
              onChange={(e) => onToggleAutoRollover(e.target.checked)}
              style={{ accentColor: "var(--sd-todo)" }}
            />
            <span>未完成待办自动移到明天</span>
          </label>
        </div>
      </div>

      {/* Shared Today List + Long-term List + Detail Pane */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div
          className={`${wideMode ? "w-[54%] border-r" : "w-full"} h-full overflow-y-auto sd-scroll p-4 space-y-4`}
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

          {/* Completed Section (Both Done Events & Done Todos) */}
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
                className="w-[88%] max-w-[420px] h-full border-l shadow-xl"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                {detailPane}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};
