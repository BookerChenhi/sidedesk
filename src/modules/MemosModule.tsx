import React, { useEffect, useMemo, useState } from "react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { CalendarPlus, CheckSquare, Copy, Download, Pin, Plus, Trash2, X } from "lucide-react";
import type { MemoItem } from "../types";
import { exportTextFile, isTauri, nowStr, todayStr, uid } from "../api";
import { SOFT_COLORS } from "../themes";
import { RichTextEditor } from "../components/RichTextEditor";

interface MemosModuleProps {
  wideMode: boolean;
  memos: MemoItem[];
  onSaveMemo: (memo: MemoItem) => Promise<void>;
  onDeleteMemo: (id: string) => Promise<void>;
  onConvertToTodo: (memo: MemoItem) => Promise<void>;
  onConvertToEvent: (memo: MemoItem) => Promise<void>;
  onPreviewImage: (src: string, caption?: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onToast: (msg: string) => void;
}

function stripHtml(html: string): string {
  const div = document.createElement("div");
  div.innerHTML = html || "";
  return (div.textContent || div.innerText || "").trim();
}

export const MemosModule: React.FC<MemosModuleProps> = ({
  wideMode,
  memos,
  onSaveMemo,
  onDeleteMemo,
  onConvertToTodo,
  onConvertToEvent,
  onPreviewImage,
  onBusyChange,
  onToast,
}) => {
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "pinned">("all");
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    onBusyChange?.(Boolean(editingId));
    return () => onBusyChange?.(false);
  }, [editingId, onBusyChange]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...memos]
      .filter((m) => {
        if (filterMode === "pinned" && !m.pinned) return false;
        if (
          q &&
          !m.title.toLowerCase().includes(q) &&
          !stripHtml(m.contentHtml).toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [memos, search, filterMode]);

  const activeMemo = memos.find((m) => m.id === editingId) || null;
  const pinnedCount = useMemo(() => memos.filter((m) => m.pinned).length, [memos]);

  const handleCreateMemo = async () => {
    const ts = nowStr();
    const item: MemoItem = {
      id: uid("memo"),
      title: "新备忘",
      contentHtml: "",
      pinned: false,
      accent: "#7561AC",
      createdAt: ts,
      updatedAt: ts,
    };
    await onSaveMemo(item);
    setEditingId(item.id);
  };

  const handleDuplicate = async (m: MemoItem) => {
    const ts = nowStr();
    await onSaveMemo({
      ...m,
      id: uid("memo"),
      title: `${m.title}（副本）`,
      pinned: false,
      createdAt: ts,
      updatedAt: ts,
    });
    onToast("已复制备忘");
  };

  const handleExportMarkdown = async (list: MemoItem[], defaultName: string) => {
    const md = list
      .map(
        (m) =>
          `# ${m.title}\n\n> 更新时间：${m.updatedAt}\n\n${stripHtml(m.contentHtml)}\n`
      )
      .join("\n---\n\n");

    if (!isTauri()) {
      await navigator.clipboard?.writeText(md);
      onToast("已复制 Markdown 内容到剪贴板");
      return;
    }
    try {
      const dest = await saveDialog({
        defaultPath: defaultName,
        filters: [{ name: "Markdown 文件", extensions: ["md", "txt"] }],
      });
      if (!dest) return;
      await exportTextFile(dest, md);
      onToast("备忘已导出");
    } catch (err) {
      onToast(`导出失败: ${String(err)}`);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
      {/* Main Scrollable Memo Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3.5">
        {filtered.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-8 text-center space-y-2"
            style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
          >
            <div className="text-sm">
              {filterMode === "pinned" ? "暂无置顶备忘" : "还没有备忘笔记"}
            </div>
            <button
              type="button"
              onClick={() => void handleCreateMemo()}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
              style={{ background: "var(--sd-memo)" }}
            >
              ＋ 记下第一条备忘
            </button>
          </div>
        ) : (
          <div className={`grid ${wideMode ? "grid-cols-3" : "grid-cols-2"} gap-2.5`}>
            {filtered.map((m) => {
              const previewText = stripHtml(m.contentHtml) || "（暂无正文，点击编辑）";
              const hasImg = m.contentHtml.includes("data-attachment");
              return (
                <div
                  key={m.id}
                  onClick={() => setEditingId(m.id)}
                  className="group rounded-xl border overflow-hidden flex flex-col justify-between transition-all hover:shadow-sm cursor-pointer"
                  style={{
                    background: "var(--sd-card)",
                    borderColor: "var(--sd-border)",
                    borderTop: `3px solid ${m.accent}`,
                  }}
                >
                  <div className="p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-1">
                      <h3 className="text-sm font-semibold leading-snug break-words">{m.title}</h3>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onSaveMemo({ ...m, pinned: !m.pinned });
                        }}
                        title={m.pinned ? "取消置顶" : "置顶"}
                        className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
                        style={{ color: m.pinned ? "var(--sd-memo)" : "var(--sd-text-3)" }}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p
                      className="text-xs leading-relaxed line-clamp-4 whitespace-pre-line break-words"
                      style={{ color: "var(--sd-text-2)" }}
                    >
                      {previewText}
                    </p>
                    {hasImg && (
                      <div className="text-xs" style={{ color: "var(--sd-text-3)" }}>
                        🖼 包含图片附件（点击打开）
                      </div>
                    )}
                  </div>

                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="px-3 py-1.5 border-t flex items-center justify-between text-xs"
                    style={{ borderColor: "var(--sd-border-subtle)", color: "var(--sd-text-3)" }}
                  >
                    <span className="tabular">{m.updatedAt.slice(5)}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void onConvertToTodo(m)}
                        title="转为今日待办"
                        className="hover:underline font-medium cursor-pointer"
                        style={{ color: "var(--sd-todo)" }}
                      >
                        转待办
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(stripHtml(m.contentHtml));
                          onToast("已复制正文");
                        }}
                        className="hover:underline cursor-pointer"
                      >
                        复制
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Docked Category Filter + Search + Export + Add Memo Bar */}
      <div
        className="shrink-0 px-3.5 py-2.5 border-t space-y-2"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            {(
              [
                ["all", `全部 (${memos.length})`],
                ["pinned", `已置顶 (${pinnedCount})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterMode(k)}
                className="px-2.5 py-0.5 rounded-full border font-medium cursor-pointer"
                style={
                  filterMode === k
                    ? {
                        background: "var(--sd-tint-memo)",
                        borderColor: "var(--sd-memo)",
                        color: "var(--sd-memo)",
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

          {memos.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExportMarkdown(memos, `SideDesk-全部备忘-${todayStr()}.md`)}
              title="导出全部备忘为 Markdown"
              className="px-2 py-0.5 rounded-lg border flex items-center gap-1 hover:opacity-80 cursor-pointer shrink-0"
              style={{
                background: "var(--sd-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text-2)",
              }}
            >
              <Download className="w-3 h-3" /> 导出全部
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索备忘标题或正文…"
            className="flex-1 px-3 py-1.5 rounded-lg border text-xs outline-none"
            style={{
              background: "var(--sd-bg)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
          <button
            type="button"
            onClick={() => void handleCreateMemo()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-white flex items-center gap-1 shrink-0 cursor-pointer hover:opacity-90"
            style={{ background: "var(--sd-memo)" }}
          >
            <Plus className="w-3.5 h-3.5" /> 新建备忘
          </button>
        </div>
      </div>

      {/* Full Rich Memo Editor Drawer */}
      {activeMemo && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingId(null);
          }}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 backdrop-blur-xs p-4"
        >
          <div
            className="w-full max-w-lg rounded-2xl border overflow-hidden shadow-2xl flex flex-col max-h-[86vh]"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              borderTop: `4px solid ${activeMemo.accent}`,
              color: "var(--sd-text)",
            }}
          >
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-2"
              style={{ borderColor: "var(--sd-border)" }}
            >
              <input
                type="text"
                value={activeMemo.title}
                onChange={(e) =>
                  void onSaveMemo({ ...activeMemo, title: e.target.value, updatedAt: nowStr() })
                }
                placeholder="备忘标题"
                className="flex-1 text-base font-semibold bg-transparent outline-none"
                style={{ color: "var(--sd-text)" }}
              />
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void onConvertToTodo(activeMemo)}
                  title="一键转为待办"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  style={{ color: "var(--sd-todo)" }}
                >
                  <CheckSquare className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void onConvertToEvent(activeMemo)}
                  title="一键转为今日日程"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  style={{ color: "var(--sd-cal)" }}
                >
                  <CalendarPlus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleExportMarkdown([activeMemo], `${activeMemo.title || "备忘"}.md`)
                  }
                  title="导出单条备忘"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  style={{ color: "var(--sd-text-2)" }}
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDuplicate(activeMemo)}
                  title="复制备忘"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  style={{ color: "var(--sd-text-2)" }}
                >
                  <Copy className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteMemo(activeMemo.id);
                    setEditingId(null);
                    onToast("备忘已删除");
                  }}
                  title="删除备忘"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  style={{ color: "var(--sd-danger)" }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                  style={{ color: "var(--sd-text-2)" }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 flex-1 overflow-y-auto sd-scroll space-y-3">
              <RichTextEditor
                key={activeMemo.id}
                value={activeMemo.contentHtml}
                onChange={(html) =>
                  void onSaveMemo({ ...activeMemo, contentHtml: html, updatedAt: nowStr() })
                }
                minHeight={240}
                onPreviewImage={onPreviewImage}
              />

              <div className="flex items-center justify-between text-xs pt-1">
                <div className="flex items-center gap-1.5">
                  <span style={{ color: "var(--sd-text-3)" }}>顶边色：</span>
                  {SOFT_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        void onSaveMemo({ ...activeMemo, accent: c.color, updatedAt: nowStr() })
                      }
                      className="w-5 h-5 rounded-full cursor-pointer"
                      style={{
                        background: c.color,
                        boxShadow:
                          activeMemo.accent === c.color
                            ? `0 0 0 2px var(--sd-card), 0 0 0 3.5px ${c.color}`
                            : "none",
                      }}
                      title={c.label}
                    />
                  ))}
                </div>
                <span className="tabular" style={{ color: "var(--sd-text-3)" }}>
                  自动保存 · {activeMemo.updatedAt}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
