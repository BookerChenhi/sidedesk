import React, { useMemo, useState } from "react";
import { Check, Copy, Search, Star, Trash2, X } from "lucide-react";
import type { TodoItem } from "../types";
import { daysDiff, nowStr, todayStr, uid } from "../api";
import { RichTextEditor } from "../components/RichTextEditor";

interface TodoModuleProps {
  wideMode: boolean;
  todos: TodoItem[];
  autoRollover: boolean;
  onToggleAutoRollover: (val: boolean) => void;
  onSaveTodo: (todo: TodoItem) => Promise<void>;
  onDeleteTodo: (id: string) => Promise<void>;
  onPreviewImage: (src: string, caption?: string) => void;
  onToast: (msg: string) => void;
}

export const TodoModule: React.FC<TodoModuleProps> = ({
  wideMode,
  todos,
  autoRollover,
  onToggleAutoRollover,
  onSaveTodo,
  onDeleteTodo,
  onPreviewImage,
  onToast,
}) => {
  const [quickTitle, setQuickTitle] = useState("");
  const [quickGroup, setQuickGroup] = useState<"today" | "long">("today");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "important" | "overdue">("all");
  const [sortBy, setSortBy] = useState<"default" | "due" | "created">("default");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = todos.filter((t) => {
      if (q && !t.title.toLowerCase().includes(q) && !t.notesHtml.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === "important" && !t.important) return false;
      if (filter === "overdue") {
        const diff = daysDiff(t.dueDate);
        if (diff === null || diff >= 0 || t.done) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (sortBy === "due") {
        return (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31");
      }
      if (sortBy === "created") {
        return b.createdAt.localeCompare(a.createdAt);
      }
      if (a.important !== b.important) return a.important ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [todos, search, filter, sortBy]);

  const todayActive = filtered.filter((t) => t.isToday && !t.done);
  const longActive = filtered.filter((t) => !t.isToday && !t.done);
  const doneList = filtered.filter((t) => t.done);
  const selected = todos.find((t) => t.id === selectedId) || null;

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    const isToday = quickGroup === "today";
    const item: TodoItem = {
      id: uid("todo"),
      title,
      isToday,
      done: false,
      important: false,
      dueDate: isToday ? todayStr() : "",
      rolledOver: false,
      todayDate: isToday ? todayStr() : "",
      notesHtml: "",
      createdAt: nowStr(),
      completedAt: null,
      sortOrder: 0,
    };
    await onSaveTodo(item);
    setQuickTitle("");
    onToast(isToday ? "已添加到「今日待办」" : "已添加到「长期待办」");
  };

  const toggleDone = async (t: TodoItem) => {
    const nextDone = !t.done;
    await onSaveTodo({
      ...t,
      done: nextDone,
      completedAt: nextDone ? nowStr() : null,
      rolledOver: nextDone ? false : t.rolledOver,
    });
    onToast(nextDone ? "已完成 ✓" : "已恢复为未完成");
  };

  const postpone = async (t: TodoItem, daysFromToday: number) => {
    const d = new Date(todayStr() + "T00:00:00");
    d.setDate(d.getDate() + daysFromToday);
    const p = (n: number) => String(n).padStart(2, "0");
    const nextDue = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    await onSaveTodo({ ...t, dueDate: nextDue, rolledOver: false });
    onToast(`截止日期已调整为 ${nextDue}`);
  };

  const duplicateTodo = async (t: TodoItem) => {
    const copy: TodoItem = {
      ...t,
      id: uid("todo"),
      title: `${t.title}（副本）`,
      done: false,
      rolledOver: false,
      completedAt: null,
      createdAt: nowStr(),
      todayDate: t.isToday ? todayStr() : "",
    };
    await onSaveTodo(copy);
    onToast("已复制待办");
  };

  const renderRow = (t: TodoItem) => {
    const diff = daysDiff(t.dueDate);
    const isOverdue = diff !== null && diff < 0 && !t.done;
    const isSelected = selectedId === t.id;
    const hasImg = t.notesHtml.includes("data-attachment");

    return (
      <div
        key={t.id}
        onClick={() => setSelectedId(t.id)}
        className="group rounded-xl border px-3 py-2.5 flex items-center gap-2.5 cursor-pointer transition-all"
        style={{
          background: isSelected ? "var(--sd-tint-todo)" : "var(--sd-card)",
          borderColor: isSelected ? "var(--sd-todo)" : "var(--sd-border)",
          opacity: t.done ? 0.6 : 1,
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void toggleDone(t);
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
          <div className={`text-sm font-medium truncate ${t.done ? "line-through" : ""}`}>
            {t.title}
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
              todayDate: nextToday ? todayStr() : "",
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

  const detailPane = selected ? (
    <div className="h-full flex flex-col">
      <div
        className="p-3.5 border-b flex items-center justify-between gap-2"
        style={{ borderColor: "var(--sd-border)" }}
      >
        <span className="text-xs font-semibold" style={{ color: "var(--sd-text-3)" }}>
          待办详情
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void duplicateTodo(selected)}
            title="复制待办"
            className="p-1.5 rounded-md border text-xs hover:opacity-80 cursor-pointer"
            style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={async () => {
              await onDeleteTodo(selected.id);
              setSelectedId(null);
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
              onClick={() => setSelectedId(null)}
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
            checked={selected.done}
            onChange={() => void toggleDone(selected)}
            className="mt-1 w-4 h-4 cursor-pointer"
            style={{ accentColor: "var(--sd-todo)" }}
          />
          <input
            type="text"
            value={selected.title}
            onChange={(e) => void onSaveTodo({ ...selected, title: e.target.value })}
            className="flex-1 text-sm font-semibold bg-transparent border-b border-transparent focus:border-current outline-none pb-0.5"
            style={{ color: "var(--sd-text)" }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              const nextToday = !selected.isToday;
              void onSaveTodo({
                ...selected,
                isToday: nextToday,
                todayDate: nextToday ? todayStr() : "",
                rolledOver: false,
              });
            }}
            className="px-3 py-2 rounded-xl border text-left font-medium cursor-pointer"
            style={{
              background: selected.isToday ? "var(--sd-tint-todo)" : "var(--sd-bg)",
              borderColor: selected.isToday ? "var(--sd-todo)" : "var(--sd-border)",
              color: selected.isToday ? "var(--sd-todo)" : "var(--sd-text-2)",
            }}
          >
            ☀ {selected.isToday ? "已在今日待办" : "加入今日待办"}
          </button>
          <button
            type="button"
            onClick={() => void onSaveTodo({ ...selected, important: !selected.important })}
            className="px-3 py-2 rounded-xl border text-left font-medium cursor-pointer"
            style={{
              background: selected.important ? "var(--sd-tint-warn)" : "var(--sd-bg)",
              borderColor: selected.important ? "var(--sd-warn)" : "var(--sd-border)",
              color: selected.important ? "var(--sd-warn)" : "var(--sd-text-2)",
            }}
          >
            {selected.important ? "★ 已标记重要" : "☆ 标记为重要"}
          </button>
        </div>

        <div className="text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <label style={{ color: "var(--sd-text-3)" }}>截止日期</label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void postpone(selected, 0)}
                className="px-2 py-0.5 rounded border hover:opacity-80 cursor-pointer"
                style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => void postpone(selected, 1)}
                className="px-2 py-0.5 rounded border hover:opacity-80 cursor-pointer"
                style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
              >
                明天
              </button>
              {selected.dueDate && (
                <button
                  type="button"
                  onClick={() => void onSaveTodo({ ...selected, dueDate: "" })}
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
            value={selected.dueDate}
            onChange={(e) => void onSaveTodo({ ...selected, dueDate: e.target.value, rolledOver: false })}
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
            key={selected.id}
            value={selected.notesHtml}
            onChange={(html) => void onSaveTodo({ ...selected, notesHtml: html })}
            minHeight={130}
            onPreviewImage={onPreviewImage}
          />
        </div>

        <div
          className="text-xs pt-2 border-t space-y-0.5 tabular"
          style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
        >
          <div>创建时间：{selected.createdAt}</div>
          {selected.completedAt && <div>完成时间：{selected.completedAt}</div>}
        </div>
      </div>
    </div>
  ) : (
    <div className="h-full flex items-center justify-center text-xs" style={{ color: "var(--sd-text-3)" }}>
      点击左侧任意待办查看或编辑详情
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Quick Add & Filter Bar */}
      <div className="shrink-0 px-4 py-3 border-b space-y-2.5" style={{ borderColor: "var(--sd-border)" }}>
        <form onSubmit={(e) => void handleQuickAdd(e)} className="flex items-center gap-2">
          <select
            value={quickGroup}
            onChange={(e) => setQuickGroup(e.target.value as "today" | "long")}
            className="px-2 py-2 rounded-xl border text-xs font-medium shrink-0"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text-2)",
            }}
          >
            <option value="today">今日</option>
            <option value="long">长期</option>
          </select>
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="＋ 添加一条待办，按回车快速创建…"
            className="flex-1 px-3 py-2 rounded-xl border text-sm outline-none"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
          <button
            type="submit"
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-white shrink-0 cursor-pointer hover:opacity-90"
            style={{ background: "var(--sd-todo)" }}
          >
            添加
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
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
                className="w-28 pl-7 pr-2 py-1 rounded-full border text-xs outline-none"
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
                ["important", "重要"],
                ["overdue", "已逾期"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className="px-2.5 py-1 rounded-full border font-medium cursor-pointer"
                style={
                  filter === k
                    ? {
                        background: "var(--sd-tint-todo)",
                        borderColor: "var(--sd-todo)",
                        color: "var(--sd-todo)",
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
              onChange={(e) => setSortBy(e.target.value as "default" | "due" | "created")}
              className="px-2 py-1 rounded-full border text-xs"
              style={{
                background: "var(--sd-card)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text-2)",
              }}
            >
              <option value="default">重要优先</option>
              <option value="due">按截止日期</option>
              <option value="created">按创建时间</option>
            </select>
          </div>

          <label className="flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--sd-text-3)" }}>
            <input
              type="checkbox"
              checked={autoRollover}
              onChange={(e) => onToggleAutoRollover(e.target.checked)}
              style={{ accentColor: "var(--sd-todo)" }}
            />
            <span>未完成自动移到明天</span>
          </label>
        </div>
      </div>

      {/* Master / Detail */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div
          className={`${wideMode ? "w-[54%] border-r" : "w-full"} h-full overflow-y-auto sd-scroll p-4 space-y-4`}
          style={{ borderColor: "var(--sd-border)" }}
        >
          <section className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold" style={{ color: "var(--sd-text-2)" }}>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ background: "var(--sd-todo)" }} />
                今日待办
              </span>
              <span className="tabular" style={{ color: "var(--sd-text-3)" }}>
                {todayActive.length}
              </span>
            </div>
            <div className="space-y-1.5">
              {todayActive.length > 0 ? (
                todayActive.map(renderRow)
              ) : (
                <div
                  className="text-xs py-3 text-center rounded-xl border border-dashed"
                  style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                >
                  今日待办已全部完成
                </div>
              )}
            </div>
          </section>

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
                longActive.map(renderRow)
              ) : (
                <div className="text-xs py-2 text-center" style={{ color: "var(--sd-text-3)" }}>
                  暂无长期待办
                </div>
              )}
            </div>
          </section>

          {doneList.length > 0 && (
            <section className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDone((s) => !s)}
                className="text-xs font-medium cursor-pointer"
                style={{ color: "var(--sd-text-3)" }}
              >
                {showDone ? "▾" : "▸"} 已完成 ({doneList.length})
              </button>
              {showDone && <div className="space-y-1.5">{doneList.map(renderRow)}</div>}
            </section>
          )}
        </div>

        {wideMode ? (
          <div className="w-[46%] h-full overflow-hidden" style={{ background: "var(--sd-card)" }}>
            {detailPane}
          </div>
        ) : (
          selected && (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelectedId(null);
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
