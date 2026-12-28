import React, { useMemo, useState } from "react";
import { ArrowLeft, Copy, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import type { ProjectItem, ProjectUpdate } from "../types";
import { daysDiff, nowStr, todayStr, uid } from "../api";
import { SOFT_COLORS } from "../themes";
import { RichTextEditor } from "../components/RichTextEditor";

interface ProjectsModuleProps {
  wideMode: boolean;
  projects: ProjectItem[];
  activeProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onSaveProject: (project: ProjectItem) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onAddUpdate: (projectId: string, content: string, deadlineChange: string) => Promise<void>;
  onEditUpdate: (projectId: string, updateId: string, content: string, deadlineChange: string) => Promise<void>;
  onDeleteUpdate: (projectId: string, updateId: string) => Promise<void>;
  onPreviewImage: (src: string, caption?: string) => void;
  onToast: (msg: string) => void;
}

export const ProjectsModule: React.FC<ProjectsModuleProps> = ({
  wideMode,
  projects,
  activeProjectId,
  onSelectProject,
  onSaveProject,
  onDeleteProject,
  onAddUpdate,
  onEditUpdate,
  onDeleteUpdate,
  onPreviewImage,
  onToast,
}) => {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"updated" | "deadline" | "created">("updated");
  const [projectModal, setProjectModal] = useState<ProjectItem | null>(null);
  const [updateModal, setUpdateModal] = useState<{
    mode: "add" | "edit";
    projectId: string;
    updateId?: string;
    content: string;
    deadlineChange: string;
    originalTime?: string;
  } | null>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...projects]
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sortBy === "deadline") {
          return (a.deadline || "9999-12-31").localeCompare(b.deadline || "9999-12-31");
        }
        if (sortBy === "created") return b.createdAt.localeCompare(a.createdAt);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [projects, search, sortBy]);

  const statusBadgeStyle = (status: ProjectItem["status"]) => {
    if (status === "进行中") return { background: "var(--sd-tint-proj)", color: "var(--sd-proj)" };
    if (status === "已完成") return { background: "var(--sd-tint-todo)", color: "var(--sd-todo)" };
    return { background: "var(--sd-tint-warn)", color: "var(--sd-warn)" };
  };

  const openNewProject = () => {
    const ts = nowStr();
    setProjectModal({
      id: uid("proj"),
      name: "",
      status: "进行中",
      pinned: false,
      accent: "#2D8894",
      deadline: todayStr(),
      infoHtml: "",
      summaryHtml: "",
      createdAt: todayStr(),
      updatedAt: ts,
      sortOrder: 0,
      updates: [],
    });
  };

  const handleSaveProjectModal = async () => {
    if (!projectModal) return;
    if (!projectModal.name.trim()) {
      onToast("请输入项目名称");
      return;
    }
    const isNew = !projects.some((p) => p.id === projectModal.id);
    await onSaveProject({
      ...projectModal,
      name: projectModal.name.trim(),
      updatedAt: nowStr(),
    });
    if (isNew) onSelectProject(projectModal.id);
    setProjectModal(null);
    onToast(isNew ? "项目已创建" : "项目信息已更新");
  };

  const handleDuplicate = async (p: ProjectItem) => {
    const ts = nowStr();
    await onSaveProject({
      ...p,
      id: uid("proj"),
      name: `${p.name}（副本）`,
      pinned: false,
      createdAt: todayStr(),
      updatedAt: ts,
      updates: [],
    });
    onToast("已复制项目");
  };

  const handleSaveUpdateModal = async () => {
    if (!updateModal) return;
    if (!updateModal.content.trim()) {
      onToast("请填写更新内容");
      return;
    }
    if (updateModal.mode === "add") {
      await onAddUpdate(
        updateModal.projectId,
        updateModal.content.trim(),
        updateModal.deadlineChange
      );
      onToast("已添加更新时间轴记录");
    } else if (updateModal.updateId) {
      await onEditUpdate(
        updateModal.projectId,
        updateModal.updateId,
        updateModal.content.trim(),
        updateModal.deadlineChange
      );
      onToast("已修改记录（保留原首次创建时间）");
    }
    setUpdateModal(null);
  };

  if (activeProject) {
    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Project Detail Header */}
        <div
          className="shrink-0 px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onSelectProject(null)}
              className="px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1 hover:opacity-80 cursor-pointer"
              style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> 返回
            </button>
            <h2 className="text-sm font-semibold truncate">{activeProject.name}</h2>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <select
              value={activeProject.status}
              onChange={(e) =>
                void onSaveProject({
                  ...activeProject,
                  status: e.target.value as ProjectItem["status"],
                  updatedAt: nowStr(),
                })
              }
              className="px-2 py-1 rounded-lg border font-medium cursor-pointer"
              style={{
                ...statusBadgeStyle(activeProject.status),
                borderColor: "var(--sd-proj)",
              }}
            >
              <option value="进行中">进行中</option>
              <option value="已完成">已完成</option>
              <option value="已暂停">已暂停</option>
            </select>
            <input
              type="date"
              value={activeProject.deadline}
              onChange={(e) =>
                void onSaveProject({
                  ...activeProject,
                  deadline: e.target.value,
                  updatedAt: nowStr(),
                })
              }
              title="修改截止日期"
              className="px-2 py-1 rounded-lg border text-xs tabular"
              style={{
                background: "var(--sd-input-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text-2)",
              }}
            />
            <button
              type="button"
              onClick={() => setProjectModal({ ...activeProject })}
              title="编辑项目基础信息"
              className="p-1.5 rounded-lg border hover:opacity-80 cursor-pointer"
              style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={async () => {
                await onDeleteProject(activeProject.id);
                onSelectProject(null);
                onToast("项目已删除");
              }}
              title="删除项目"
              className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
              style={{ color: "var(--sd-danger)" }}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Left: Info + Summary | Right: Timeline */}
        <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-4">
          <div className={`grid ${wideMode ? "grid-cols-12" : "grid-cols-1"} gap-4`}>
            <div className={`${wideMode ? "col-span-7" : ""} space-y-4`}>
              <div
                className="rounded-xl border p-3.5 space-y-2"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-1.5 h-4 rounded-full" style={{ background: "var(--sd-proj)" }} />
                    项目信息
                  </span>
                  <span className="tabular" style={{ color: "var(--sd-text-3)" }}>
                    创建于 {activeProject.createdAt}
                  </span>
                </div>
                <RichTextEditor
                  key={`${activeProject.id}_info`}
                  value={activeProject.infoHtml}
                  placeholder="记录项目背景、需求说明，支持 Ctrl+V 粘贴截图与链接…"
                  minHeight={150}
                  onChange={(html) =>
                    void onSaveProject({ ...activeProject, infoHtml: html, updatedAt: nowStr() })
                  }
                  onPreviewImage={onPreviewImage}
                />
              </div>

              <div
                className="rounded-xl border p-3.5 space-y-2"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-1.5 h-4 rounded-full" style={{ background: "var(--sd-quick)" }} />
                    总结 &amp; 备注
                  </span>
                  <span style={{ color: "var(--sd-text-3)" }}>自动保存</span>
                </div>
                <RichTextEditor
                  key={`${activeProject.id}_summary`}
                  value={activeProject.summaryHtml}
                  placeholder="记录阶段总结、注意事项或临时备注…"
                  minHeight={130}
                  onChange={(html) =>
                    void onSaveProject({ ...activeProject, summaryHtml: html, updatedAt: nowStr() })
                  }
                  onPreviewImage={onPreviewImage}
                />
              </div>
            </div>

            <div className={`${wideMode ? "col-span-5" : ""}`}>
              <div
                className="rounded-xl border p-4 h-full flex flex-col"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                <div
                  className="flex items-center justify-between pb-3 mb-3 border-b"
                  style={{ borderColor: "var(--sd-border)" }}
                >
                  <span className="text-xs font-semibold">更新时间轴</span>
                  <button
                    type="button"
                    onClick={() =>
                      setUpdateModal({
                        mode: "add",
                        projectId: activeProject.id,
                        content: "",
                        deadlineChange: "",
                      })
                    }
                    className="px-2.5 py-1 rounded-lg text-xs font-medium text-white cursor-pointer hover:opacity-90"
                    style={{ background: "var(--sd-proj)" }}
                  >
                    ＋ 添加更新
                  </button>
                </div>

                {activeProject.updates.length === 0 ? (
                  <div
                    className="rounded-xl border border-dashed p-5 text-xs text-center"
                    style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                  >
                    还没有手动更新记录，点击「＋ 添加更新」记录进展
                  </div>
                ) : (
                  <div
                    className="space-y-4 relative pl-4"
                    style={{ borderLeft: "1px solid var(--sd-border)" }}
                  >
                    {activeProject.updates.map((u: ProjectUpdate) => (
                      <div key={u.id} className="relative group">
                        <span
                          className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full"
                          style={{
                            background: "var(--sd-proj)",
                            boxShadow: "0 0 0 4px var(--sd-card)",
                          }}
                        />
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs tabular font-medium" style={{ color: "var(--sd-text-3)" }}>
                            {u.createdAt}
                          </span>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                setUpdateModal({
                                  mode: "edit",
                                  projectId: activeProject.id,
                                  updateId: u.id,
                                  content: u.content,
                                  deadlineChange: u.deadlineChange,
                                  originalTime: u.createdAt,
                                })
                              }
                              className="px-1.5 py-0.5 rounded hover:bg-black/5 cursor-pointer"
                              style={{ color: "var(--sd-text-2)" }}
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void onDeleteUpdate(activeProject.id, u.id);
                                onToast("已删除该条更新记录");
                              }}
                              className="px-1.5 py-0.5 rounded hover:bg-black/5 cursor-pointer"
                              style={{ color: "var(--sd-danger)" }}
                            >
                              删除
                            </button>
                          </div>
                        </div>
                        <div
                          className="rounded-lg border p-2.5 text-xs leading-relaxed space-y-1.5 select-text"
                          style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
                        >
                          <div className="whitespace-pre-wrap">{u.content}</div>
                          {u.deadlineChange && (
                            <div
                              className="inline-block px-2 py-0.5 rounded-md font-medium tabular"
                              style={{ background: "var(--sd-tint-warn)", color: "var(--sd-warn)" }}
                            >
                              截止日期调整为：{u.deadlineChange}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Add / Edit Timeline Update Modal */}
        {updateModal && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setUpdateModal(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
          >
            <div
              className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
              style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
            >
              <h3 className="text-base font-semibold mb-1">
                {updateModal.mode === "add" ? "添加项目更新" : "编辑更新记录"}
              </h3>
              <p className="text-xs mb-3" style={{ color: "var(--sd-text-3)" }}>
                {updateModal.mode === "add"
                  ? "保存时由系统自动写入当前实时时间，不可手动修改。"
                  : `编辑将严格保留原始首次创建时间：${updateModal.originalTime}`}
              </p>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    更新内容
                  </label>
                  <textarea
                    rows={4}
                    value={updateModal.content}
                    onChange={(e) => setUpdateModal({ ...updateModal, content: e.target.value })}
                    placeholder="例如：已完成字段精简并同步相关同事确认"
                    className="w-full p-2.5 rounded-lg border text-sm outline-none"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                </div>
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    截止日期变化（可选，当前：{activeProject.deadline || "未设置"}）
                  </label>
                  <input
                    type="date"
                    value={updateModal.deadlineChange}
                    onChange={(e) =>
                      setUpdateModal({ ...updateModal, deadlineChange: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border text-sm tabular"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setUpdateModal(null)}
                    className="px-3.5 py-1.5 rounded-lg border cursor-pointer"
                    style={{ borderColor: "var(--sd-border)" }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveUpdateModal()}
                    className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
                    style={{ background: "var(--sd-proj)" }}
                  >
                    保存
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edit Project Metadata Modal */}
        {projectModal && renderProjectModal()}
      </div>
    );
  }

  function renderProjectModal() {
    if (!projectModal) return null;
    return (
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) setProjectModal(null);
        }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
      >
        <div
          className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
          style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
        >
          <h3 className="text-base font-semibold mb-3">
            {projects.some((p) => p.id === projectModal.id) ? "编辑项目" : "新建项目"}
          </h3>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                项目名称
              </label>
              <input
                type="text"
                value={projectModal.name}
                onChange={(e) => setProjectModal({ ...projectModal, name: e.target.value })}
                placeholder="输入项目名称"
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
                  项目状态
                </label>
                <select
                  value={projectModal.status}
                  onChange={(e) =>
                    setProjectModal({
                      ...projectModal,
                      status: e.target.value as ProjectItem["status"],
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border text-sm"
                  style={{
                    background: "var(--sd-input-bg)",
                    borderColor: "var(--sd-border)",
                    color: "var(--sd-text)",
                  }}
                >
                  <option value="进行中">进行中</option>
                  <option value="已完成">已完成</option>
                  <option value="已暂停">已暂停</option>
                </select>
              </div>
              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  截止日期
                </label>
                <input
                  type="date"
                  value={projectModal.deadline}
                  onChange={(e) => setProjectModal({ ...projectModal, deadline: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border text-sm tabular"
                  style={{
                    background: "var(--sd-input-bg)",
                    borderColor: "var(--sd-border)",
                    color: "var(--sd-text)",
                  }}
                />
              </div>
            </div>
            <div>
              <label className="block mb-1.5 font-medium" style={{ color: "var(--sd-text-2)" }}>
                卡片强调色
              </label>
              <div className="flex items-center gap-2">
                {SOFT_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setProjectModal({ ...projectModal, accent: c.color })}
                    className="w-6 h-6 rounded-full cursor-pointer transition-transform hover:scale-110"
                    style={{
                      background: c.color,
                      boxShadow: projectModal.accent === c.color ? `0 0 0 2px var(--sd-card), 0 0 0 4px ${c.color}` : "none",
                    }}
                    title={c.label}
                  />
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                className="px-3.5 py-1.5 rounded-lg border cursor-pointer"
                style={{ borderColor: "var(--sd-border)" }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveProjectModal()}
                className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
                style={{ background: "var(--sd-proj)" }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div
        className="shrink-0 px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: "var(--sd-border)" }}
      >
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索项目名称…"
          className="flex-1 min-w-[150px] px-3 py-1.5 rounded-lg border text-xs outline-none"
          style={{
            background: "var(--sd-card)",
            borderColor: "var(--sd-border)",
            color: "var(--sd-text)",
          }}
        />
        <div className="flex items-center gap-1.5">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "updated" | "deadline" | "created")}
            className="px-2.5 py-1.5 rounded-lg border text-xs"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text-2)",
            }}
          >
            <option value="updated">按最近更新</option>
            <option value="deadline">按截止日期</option>
            <option value="created">按创建时间</option>
          </select>
          <button
            type="button"
            onClick={openNewProject}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-white flex items-center gap-1 cursor-pointer hover:opacity-90"
            style={{ background: "var(--sd-proj)" }}
          >
            <Plus className="w-3.5 h-3.5" /> 新建项目
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-4">
        {filtered.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-8 text-center space-y-2"
            style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
          >
            <div className="text-sm">还没有项目记录</div>
            <button
              type="button"
              onClick={openNewProject}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
              style={{ background: "var(--sd-proj)" }}
            >
              ＋ 新建第一个项目
            </button>
          </div>
        ) : (
          <div className={`grid ${wideMode ? "grid-cols-2" : "grid-cols-1"} gap-3`}>
            {filtered.map((p) => {
              const diff = daysDiff(p.deadline);
              const badge =
                p.status === "已完成" || diff === null
                  ? ""
                  : diff < 0
                  ? `已逾期 ${-diff} 天`
                  : diff === 0
                  ? "今天截止"
                  : `剩 ${diff} 天`;

              return (
                <div
                  key={p.id}
                  onClick={() => onSelectProject(p.id)}
                  className="group rounded-xl border p-4 cursor-pointer transition-all hover:shadow-sm flex flex-col justify-between gap-3"
                  style={{
                    background: "var(--sd-card)",
                    borderColor: "var(--sd-border)",
                    borderLeft: `3px solid ${p.accent}`,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="px-2 py-0.5 rounded-full text-xs font-medium"
                          style={statusBadgeStyle(p.status)}
                        >
                          {p.status}
                        </span>
                        {p.pinned && (
                          <Pin className="w-3.5 h-3.5" style={{ color: "var(--sd-proj)" }} />
                        )}
                      </div>
                      <h3 className="text-sm font-semibold leading-snug">{p.name}</h3>
                    </div>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => void onSaveProject({ ...p, pinned: !p.pinned })}
                        title={p.pinned ? "取消置顶" : "置顶"}
                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                        style={{ color: p.pinned ? "var(--sd-proj)" : "var(--sd-text-3)" }}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicate(p)}
                        title="复制项目"
                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                        style={{ color: "var(--sd-text-3)" }}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteProject(p.id);
                          onToast("项目已删除");
                        }}
                        title="删除项目"
                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                        style={{ color: "var(--sd-danger)" }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-between text-xs pt-2 border-t"
                    style={{ borderColor: "var(--sd-border-subtle)" }}
                  >
                    <div className="flex items-center gap-1.5 tabular">
                      <span style={{ color: "var(--sd-text-2)" }}>
                        截止 {p.deadline || "未设置"}
                      </span>
                      {badge && (
                        <span
                          className="px-1.5 py-0.5 rounded-md font-medium"
                          style={{
                            background:
                              diff !== null && diff < 0 ? "var(--sd-tint-danger)" : "var(--sd-bg)",
                            color:
                              diff !== null && diff < 0 ? "var(--sd-danger)" : "var(--sd-text-2)",
                          }}
                        >
                          {badge}
                        </span>
                      )}
                    </div>
                    <span className="tabular" style={{ color: "var(--sd-text-3)" }}>
                      更新 {p.updatedAt.slice(5)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {renderProjectModal()}
    </div>
  );
};
