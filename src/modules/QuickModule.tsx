import React, { useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ArrowDown, ArrowUp, Copy, FolderOpen, LayoutGrid, List, Pencil, Plus, Trash2 } from "lucide-react";
import type { QuickCategory, QuickItem } from "../types";
import { isTauri, launchQuickTarget, uid } from "../api";
import { getSoftColor, SOFT_COLORS } from "../themes";

interface QuickModuleProps {
  wideMode: boolean;
  isDark: boolean;
  items: QuickItem[];
  onSaveItem: (item: QuickItem) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onReorderItems: (ids: string[]) => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  onToast: (msg: string) => void;
}

const CATEGORIES: ("全部" | QuickCategory)[] = ["全部", "软件", "文件夹", "网址", "命令/常用语"];

export const QuickModule: React.FC<QuickModuleProps> = ({
  wideMode,
  isDark,
  items,
  onSaveItem,
  onDeleteItem,
  onReorderItems,
  onBusyChange,
  onToast,
}) => {
  const [cat, setCat] = useState<"全部" | QuickCategory>("全部");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [editing, setEditing] = useState<QuickItem | null>(null);

  React.useEffect(() => {
    onBusyChange?.(Boolean(editing || pendingDeleteId));
    return () => onBusyChange?.(false);
  }, [editing, pendingDeleteId, onBusyChange]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (cat !== "全部" && item.category !== cat) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.target.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, cat, search]);

  const openEditor = (existing: QuickItem | null) => {
    if (existing) {
      setEditing({ ...existing });
    } else {
      setEditing({
        id: uid("quick"),
        name: "",
        category: cat === "全部" ? "软件" : cat,
        target: "",
        badge: "",
        colorId: "amber",
        shortcut: "",
        sortOrder: items.length,
      });
    }
  };

  const handleBrowseTarget = async (directory: boolean) => {
    if (!isTauri() || !editing) return;
    try {
      const selected = await openDialog({
        directory,
        multiple: false,
      });
      if (!selected || Array.isArray(selected)) return;
      const base = selected.split(/[\\/]/).filter(Boolean).pop() || "";
      const cleanName = base.replace(/\.(exe|lnk|bat|cmd)$/i, "");
      setEditing({
        ...editing,
        target: selected,
        name: editing.name || cleanName,
      });
    } catch (err) {
      onToast(`选择路径失败: ${String(err)}`);
    }
  };

  const handleSave = async () => {
    if (!editing) return;
    const name = editing.name.trim();
    const target = editing.target.trim();
    if (!name || !target) {
      onToast("请填写名称和目标路径/内容");
      return;
    }
    const badge = editing.badge.trim() || name.slice(0, 2);
    const isNew = !items.some((x) => x.id === editing.id);
    await onSaveItem({ ...editing, name, target, badge });
    setEditing(null);
    onToast(isNew ? `已新增快捷入口：${name}` : `已更新快捷入口：${name}`);
  };

  const handleLaunch = async (item: QuickItem) => {
    // For "命令/常用语": if it looks like a plain phrase (no .bat/.cmd/.ps1/cmd prefix), copy to clipboard!
    const looksLikeScript = /\.(bat|cmd|ps1|exe)$/i.test(item.target.trim()) || /^(start |cmd |powershell )/i.test(item.target.trim());
    if (item.category === "命令/常用语" && !looksLikeScript) {
      try {
        await navigator.clipboard.writeText(item.target);
        onToast(`已复制「${item.name}」到剪贴板`);
      } catch {
        onToast("复制失败，请手动复制");
      }
      return;
    }
    try {
      await launchQuickTarget(item.category, item.target);
      onToast(`已打开：${item.name}`);
    } catch (err) {
      onToast(String(err));
    }
  };

  const handleMove = async (id: string, delta: number) => {
    const idx = items.findIndex((x) => x.id === id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    await onReorderItems(next.map((x) => x.id));
  };

  const iconBoxStyle = (colorId: string): React.CSSProperties => {
    const c = getSoftColor(colorId);
    return isDark
      ? { background: `${c.color}28`, color: c.color, border: `1px solid ${c.color}48` }
      : { background: c.bg, color: c.color, border: `1px solid ${c.color}36` };
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 px-4 py-3 border-b space-y-2.5" style={{ borderColor: "var(--sd-border)" }}>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索软件、目录、网址或常用语…"
            className="flex-1 px-3 py-1.5 rounded-lg border text-xs outline-none"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
          <button
            type="button"
            onClick={() => setView((v) => (v === "grid" ? "list" : "grid"))}
            title={view === "grid" ? "切换为列表视图" : "切换为图标网格"}
            className="p-1.5 rounded-lg border hover:opacity-80 cursor-pointer"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text-2)",
            }}
          >
            {view === "grid" ? <List className="w-4 h-4" /> : <LayoutGrid className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => openEditor(null)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-white flex items-center gap-1 shrink-0 cursor-pointer hover:opacity-90"
            style={{ background: "var(--sd-quick)" }}
          >
            <Plus className="w-3.5 h-3.5" /> 新增
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              className="px-2.5 py-1 rounded-full border text-xs font-medium shrink-0 transition-colors cursor-pointer"
              style={
                cat === c
                  ? {
                      background: "var(--sd-tint-quick)",
                      borderColor: "var(--sd-quick)",
                      color: "var(--sd-quick)",
                    }
                  : {
                      background: "var(--sd-card)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text-2)",
                    }
              }
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {/* Items */}
      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-4">
        {filtered.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-8 text-center space-y-2"
            style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
          >
            <div className="text-sm">当前分类暂无快捷入口</div>
            <button
              type="button"
              onClick={() => openEditor(null)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
              style={{ background: "var(--sd-quick)" }}
            >
              ＋ 添加快捷入口
            </button>
          </div>
        ) : view === "grid" ? (
          <>
            <div className={`grid ${wideMode ? "grid-cols-4" : "grid-cols-3"} gap-3`}>
              {filtered.map((item) => {
                const confirming = pendingDeleteId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (!confirming) void handleLaunch(item);
                    }}
                    className="group relative rounded-xl border p-3.5 flex flex-col items-center text-center gap-2 transition-all hover:shadow-sm cursor-pointer"
                    style={{
                      background: "var(--sd-card)",
                      borderColor: confirming ? "var(--sd-danger)" : "var(--sd-border)",
                    }}
                  >
                    {!confirming && (
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditor(item);
                          }}
                          title="编辑"
                          className="w-6 h-6 rounded-md flex items-center justify-center hover:opacity-80 cursor-pointer"
                          style={{ background: "var(--sd-bg)", color: "var(--sd-text-2)" }}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteId(item.id);
                          }}
                          title="删除"
                          className="w-6 h-6 rounded-md flex items-center justify-center hover:opacity-80 cursor-pointer"
                          style={{ background: "var(--sd-tint-danger)", color: "var(--sd-danger)" }}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    <div
                      className="w-11 h-11 rounded-xl flex items-center justify-center text-xs font-semibold transition-transform group-hover:scale-105"
                      style={iconBoxStyle(item.colorId)}
                    >
                      {item.badge || item.name.slice(0, 2)}
                    </div>

                    <div className="w-full">
                      <div className="text-xs font-semibold truncate">{item.name}</div>
                      <div className="text-xs truncate mt-0.5" style={{ color: "var(--sd-text-3)" }}>
                        {item.category}
                      </div>
                    </div>

                    {confirming && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full pt-1.5 mt-0.5 border-t flex items-center justify-center gap-1.5 text-xs"
                        style={{ borderColor: "var(--sd-border)" }}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteItem(item.id);
                            setPendingDeleteId(null);
                            onToast(`已删除：${item.name}`);
                          }}
                          className="px-2 py-0.5 rounded-md text-white font-medium cursor-pointer"
                          style={{ background: "var(--sd-danger)" }}
                        >
                          确认删
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(null)}
                          className="px-2 py-0.5 rounded-md border cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
                        >
                          取消
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="text-xs mt-3" style={{ color: "var(--sd-text-3)" }}>
              提示：悬停任意卡片右上角即可编辑或删除，切到「列表」视图可上下调整顺序。
            </div>
          </>
        ) : (
          <div className="space-y-2">
            {filtered.map((item) => {
              const confirming = pendingDeleteId === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (!confirming) void handleLaunch(item);
                  }}
                  className="rounded-xl border px-3 py-2.5 flex items-center gap-3 cursor-pointer transition-colors"
                  style={{
                    background: "var(--sd-card)",
                    borderColor: confirming ? "var(--sd-danger)" : "var(--sd-border)",
                  }}
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0"
                    style={iconBoxStyle(item.colorId)}
                  >
                    {item.badge || item.name.slice(0, 2)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{item.name}</div>
                    <div className="text-xs truncate" style={{ color: "var(--sd-text-3)" }}>
                      {item.target}
                    </div>
                  </div>
                  {confirming ? (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1.5 text-xs shrink-0"
                    >
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteItem(item.id);
                          setPendingDeleteId(null);
                          onToast(`已删除：${item.name}`);
                        }}
                        className="px-2.5 py-1 rounded-md text-white font-medium cursor-pointer"
                        style={{ background: "var(--sd-danger)" }}
                      >
                        确认删除
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(null)}
                        className="px-2 py-1 rounded-md border cursor-pointer"
                        style={{ borderColor: "var(--sd-border)" }}
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => void handleMove(item.id, -1)}
                        title="上移"
                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                        style={{ color: "var(--sd-text-3)" }}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMove(item.id, 1)}
                        title="下移"
                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                        style={{ color: "var(--sd-text-3)" }}
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const copy: QuickItem = {
                            ...item,
                            id: uid("quick"),
                            name: `${item.name}（副本）`,
                            sortOrder: items.length,
                          };
                          void onSaveItem(copy);
                          onToast("已复制快捷入口");
                        }}
                        title="复制"
                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                        style={{ color: "var(--sd-text-3)" }}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditor(item)}
                        className="px-2 py-1 rounded-md text-xs border hover:opacity-80 cursor-pointer"
                        style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(item.id)}
                        className="px-2 py-1 rounded-md text-xs hover:opacity-80 cursor-pointer"
                        style={{ background: "var(--sd-tint-danger)", color: "var(--sd-danger)" }}
                      >
                        删除
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {editing && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
        >
          <div
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
          >
            <h3 className="text-base font-semibold mb-3">
              {items.some((x) => x.id === editing.id) ? "编辑快捷入口" : "新增快捷入口"}
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  名称
                </label>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="例如：微信 / 项目目录 / 审批系统 / 发票抬头"
                  className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
                  style={{
                    background: "var(--sd-input-bg)",
                    borderColor: "var(--sd-border)",
                    color: "var(--sd-text)",
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    分类
                  </label>
                  <select
                    value={editing.category}
                    onChange={(e) =>
                      setEditing({ ...editing, category: e.target.value as QuickCategory })
                    }
                    className="w-full px-3 py-2 rounded-lg border text-sm"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  >
                    <option value="软件">软件</option>
                    <option value="文件夹">文件夹</option>
                    <option value="网址">网址</option>
                    <option value="命令/常用语">命令/常用语</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    图标简称（1-2字）
                  </label>
                  <input
                    type="text"
                    maxLength={3}
                    value={editing.badge}
                    onChange={(e) => setEditing({ ...editing, badge: e.target.value })}
                    placeholder="留空自动取前2字"
                    className="w-full px-3 py-2 rounded-lg border text-sm"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium" style={{ color: "var(--sd-text-2)" }}>
                    {editing.category === "软件"
                      ? "程序路径（.exe / .lnk）"
                      : editing.category === "文件夹"
                      ? "文件夹路径"
                      : editing.category === "网址"
                      ? "网址 URL"
                      : "命令脚本 或 一键复制的常用文本"}
                  </label>
                  {(editing.category === "软件" || editing.category === "文件夹") && (
                    <button
                      type="button"
                      onClick={() => void handleBrowseTarget(editing.category === "文件夹")}
                      className="flex items-center gap-1 font-medium hover:underline cursor-pointer"
                      style={{ color: "var(--sd-quick)" }}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {editing.category === "文件夹" ? "浏览文件夹" : "浏览程序"}
                    </button>
                  )}
                </div>
                {editing.category === "命令/常用语" ? (
                  <textarea
                    rows={5}
                    value={editing.target}
                    onChange={(e) => setEditing({ ...editing, target: e.target.value })}
                    placeholder="支持多行换行输入：可直接输入多行常用语（如开票信息、模板回复），或输入脚本命令"
                    className="w-full px-3 py-2 rounded-lg border text-sm leading-relaxed outline-none resize-y select-text"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                ) : (
                  <input
                    type="text"
                    value={editing.target}
                    onChange={(e) => setEditing({ ...editing, target: e.target.value })}
                    placeholder={
                      editing.category === "网址"
                        ? "https://..."
                        : "点右上角浏览选择，或手动粘贴路径"
                    }
                    className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                )}
              </div>

              <div>
                <label className="block mb-1.5 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  柔和图标配色
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {SOFT_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setEditing({ ...editing, colorId: c.id })}
                      className="px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-all"
                      style={{
                        background: c.bg,
                        color: c.color,
                        borderColor: `${c.color}45`,
                        boxShadow: editing.colorId === c.id ? `0 0 0 2px ${c.color}` : "none",
                      }}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-3.5 py-1.5 rounded-lg border cursor-pointer"
                  style={{ borderColor: "var(--sd-border)" }}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
                  style={{ background: "var(--sd-quick)" }}
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
