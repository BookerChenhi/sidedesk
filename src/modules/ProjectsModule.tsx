import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bold,
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
  Highlighter,
  ImagePlus,
  Italic,
  Pencil,
  Pin,
  Plus,
  Trash2,
  Underline,
} from "lucide-react";
import type { ProjectItem, ProjectUpdate, ProjectUpdateImage, WidthPreset } from "../types";
import { daysDiff, nowStr, resolveAttachmentUrl, saveAttachment, todayStr, uid } from "../api";
import { SOFT_COLORS } from "../themes";
import { RichTextEditor } from "../components/RichTextEditor";

interface ProjectsModuleProps {
  wideMode: boolean;
  widthPreset: WidthPreset;
  projects: ProjectItem[];
  projectSort: "manual" | "updated" | "deadline" | "created";
  activeProjectId: string | null;
  onChangeSort: (sort: "manual" | "updated" | "deadline" | "created") => void;
  onSelectProject: (id: string | null) => void;
  onSaveProject: (project: ProjectItem) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onReorderProjects: (ids: string[]) => Promise<void>;
  onAddUpdate: (
    projectId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string
  ) => Promise<void>;
  onEditUpdate: (
    projectId: string,
    updateId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string
  ) => Promise<void>;
  onDeleteUpdate: (projectId: string, updateId: string) => Promise<void>;
  onPreviewImage: (src: string, caption?: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onToast: (msg: string) => void;
}

const TEXT_COLORS = [
  { label: "默认", value: "inherit", dot: "#5E626A" },
  { label: "醒目红", value: "#C95B5B", dot: "#C95B5B" },
  { label: "柔雾蓝", value: "#3A6FA5", dot: "#3A6FA5" },
  { label: "豆沙绿", value: "#3B8042", dot: "#3B8042" },
  { label: "丁香紫", value: "#7059A8", dot: "#7059A8" },
  { label: "暖琥珀", value: "#B86E24", dot: "#B86E24" },
];

const HIGHLIGHT_COLORS = [
  { label: "黄高亮", value: "#FEF08A" },
  { label: "绿高亮", value: "#DCFCE7" },
  { label: "蓝高亮", value: "#DBEAFE" },
  { label: "粉高亮", value: "#FCE7F3" },
  { label: "清除", value: "transparent" },
];

function parseUpdateImages(raw?: string): ProjectUpdateImage[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && typeof x.path === "string")
      .map((x) => ({
        path: x.path,
        width: typeof x.width === "number" ? x.width : 100,
      }));
  } catch {
    return [];
  }
}

function isHtmlLike(text: string): boolean {
  return /<(b|strong|i|em|u|span|font|div|p|br|mark|ul|ol|li)\b/i.test(text);
}

/** Displays local attachment images for a timeline update record. */
const UpdateImagesGallery: React.FC<{
  images: ProjectUpdateImage[];
  onPreview: (src: string, caption?: string) => void;
}> = ({ images, onPreview }) => {
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    images.forEach(async (img) => {
      if (!urls[img.path]) {
        const u = await resolveAttachmentUrl(img.path);
        if (alive && u) {
          setUrls((prev) => ({ ...prev, [img.path]: u }));
        }
      }
    });
    return () => {
      alive = false;
    };
  }, [images]);

  if (images.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {images.map((img, idx) => {
        const src = urls[img.path];
        return (
          <div
            key={`${img.path}_${idx}`}
            style={{ width: img.width >= 95 ? "100%" : `${Math.max(32, img.width)}%` }}
            className="rounded-lg overflow-hidden border"
          >
            {src ? (
              <img
                src={src}
                alt={`更新图片 ${idx + 1}`}
                onClick={() => onPreview(src, `项目更新图片 ${idx + 1}`)}
                className="w-full h-auto block cursor-zoom-in hover:opacity-95 transition-opacity"
              />
            ) : (
              <div
                className="h-16 flex items-center justify-center text-xs"
                style={{ background: "var(--sd-card)", color: "var(--sd-text-3)" }}
              >
                加载图片中…
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

/** Styled text + multi-image editor modal for adding/editing a project timeline update. */
const TimelineUpdateEditorModal: React.FC<{
  mode: "add" | "edit";
  currentDeadline: string;
  initialContent: string;
  initialDeadlineChange: string;
  initialImages: ProjectUpdateImage[];
  originalTime?: string;
  onPreviewImage: (src: string, caption?: string) => void;
  onSave: (contentHtml: string, deadlineChange: string, images: ProjectUpdateImage[]) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}> = ({
  mode,
  currentDeadline,
  initialContent,
  initialDeadlineChange,
  initialImages,
  originalTime,
  onPreviewImage,
  onSave,
  onClose,
  onToast,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [deadlineChange, setDeadlineChange] = useState(initialDeadlineChange);
  const [images, setImages] = useState<ProjectUpdateImage[]>(initialImages);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (editorRef.current) {
      if (isHtmlLike(initialContent)) {
        editorRef.current.innerHTML = initialContent;
      } else {
        editorRef.current.textContent = initialContent;
      }
    }
  }, [initialContent]);

  useEffect(() => {
    let alive = true;
    images.forEach(async (img) => {
      if (!thumbUrls[img.path]) {
        const u = await resolveAttachmentUrl(img.path);
        if (alive && u) setThumbUrls((prev) => ({ ...prev, [img.path]: u }));
      }
    });
    return () => {
      alive = false;
    };
  }, [images]);

  const exec = (cmd: string, val?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
  };

  const addImageFiles = async (blobs: { blob: Blob; ext: string }[]) => {
    for (const { blob, ext } of blobs) {
      await new Promise<void>((resolve) => {
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result || "");
          if (dataUrl) {
            try {
              const { relPath } = await saveAttachment(dataUrl, ext);
              setThumbUrls((prev) => ({ ...prev, [relPath]: dataUrl }));
              setImages((prev) => [...prev, { path: relPath, width: 100 }]);
            } catch (err) {
              onToast(`保存图片失败: ${String(err)}`);
            }
          }
          resolve();
        };
        reader.readAsDataURL(blob);
      });
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const found: { blob: Blob; ext: string }[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const f = items[i].getAsFile();
        if (f) found.push({ blob: f, ext: items[i].type.split("/")[1] || "png" });
      }
    }
    if (found.length > 0) {
      e.preventDefault();
      void addImageFiles(found);
    }
  };

  const moveImage = (idx: number, delta: number) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= images.length) return;
    setImages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const resizeImage = (idx: number, width: number) => {
    setImages((prev) => prev.map((img, i) => (i === idx ? { ...img, width } : img)));
  };

  const removeImage = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    const html = (editorRef.current?.innerHTML || "").trim();
    const plain = (editorRef.current?.textContent || "").trim();
    if (!plain && images.length === 0) {
      onToast("请填写更新内容或添加图片");
      return;
    }
    await onSave(html, deadlineChange, images);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
    >
      <div
        className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl max-h-[90vh] overflow-y-auto sd-scroll"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
      >
        <h3 className="text-base font-semibold mb-1">
          {mode === "add" ? "添加项目更新" : "编辑更新记录"}
        </h3>
        <p className="text-xs mb-3" style={{ color: "var(--sd-text-3)" }}>
          {mode === "add"
            ? "支持加粗/斜体/下划线/标色/高亮及粘贴多张截图，保存时自动写入实时时间。"
            : `编辑将严格保留原始首次创建时间：${originalTime}`}
        </p>

        <div className="space-y-3 text-xs">
          {/* Rich Style Toolbar */}
          <div
            className="rounded-xl border overflow-hidden"
            style={{ borderColor: "var(--sd-border)", background: "var(--sd-input-bg)" }}
          >
            <div
              className="px-2 py-1.5 border-b flex flex-wrap items-center gap-1"
              style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border-subtle)" }}
            >
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  exec("bold");
                }}
                title="加粗"
                className="p-1.5 rounded hover:bg-black/5 cursor-pointer"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  exec("italic");
                }}
                title="斜体"
                className="p-1.5 rounded hover:bg-black/5 cursor-pointer"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  exec("underline");
                }}
                title="下划线"
                className="p-1.5 rounded hover:bg-black/5 cursor-pointer"
              >
                <Underline className="w-3.5 h-3.5" />
              </button>

              <span className="opacity-25 mx-0.5">|</span>

              {/* Text Color Dots */}
              <div className="flex items-center gap-1" title="选中文字后点击标色">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (c.value === "inherit") exec("removeFormat");
                      else exec("foreColor", c.value);
                    }}
                    title={`文字颜色：${c.label}`}
                    className="w-4 h-4 rounded-full border cursor-pointer hover:scale-110 transition-transform"
                    style={{ background: c.dot, borderColor: "rgba(0,0,0,0.15)" }}
                  />
                ))}
              </div>

              <span className="opacity-25 mx-0.5">|</span>

              {/* Highlight Pills */}
              <div className="flex items-center gap-1" title="选中文字后点击背景高亮">
                <Highlighter className="w-3.5 h-3.5 opacity-60" />
                {HIGHLIGHT_COLORS.map((h) => (
                  <button
                    key={h.label}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      exec("hiliteColor", h.value);
                    }}
                    title={`背景高亮：${h.label}`}
                    className="w-4 h-4 rounded border cursor-pointer hover:scale-110 transition-transform flex items-center justify-center text-[10px]"
                    style={{
                      background: h.value === "transparent" ? "var(--sd-card)" : h.value,
                      borderColor: "rgba(0,0,0,0.18)",
                    }}
                  >
                    {h.value === "transparent" ? "×" : ""}
                  </button>
                ))}
              </div>

              <span className="opacity-25 mx-0.5">|</span>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="px-2 py-1 rounded-md border flex items-center gap-1 hover:opacity-80 cursor-pointer"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                <ImagePlus className="w-3.5 h-3.5" /> 插入图片
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []).map((f) => ({
                    blob: f,
                    ext: f.name.split(".").pop() || "png",
                  }));
                  if (files.length) void addImageFiles(files);
                  e.target.value = "";
                }}
              />
            </div>

            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onPaste={handlePaste}
              data-placeholder="输入更新内容（选中文字可标色/高亮，直接 Ctrl+V 粘贴截图）…"
              className="sd-rte p-3 min-h-[110px] max-h-[220px] overflow-y-auto sd-scroll text-sm"
              style={{ color: "var(--sd-text)" }}
            />
          </div>

          {/* Attached Images List with Preview / Resize / Reorder / Delete */}
          {images.length > 0 && (
            <div className="space-y-2">
              <div className="font-medium" style={{ color: "var(--sd-text-2)" }}>
                本条更新图片（{images.length} 张 · 支持缩放、排序与放大预览）
              </div>
              <div className="space-y-2">
                {images.map((img, idx) => {
                  const src = thumbUrls[img.path];
                  return (
                    <div
                      key={`${img.path}_${idx}`}
                      className="rounded-xl border p-2 flex items-center gap-2.5"
                      style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
                    >
                      {src ? (
                        <img
                          src={src}
                          alt={`图 ${idx + 1}`}
                          onClick={() => onPreviewImage(src, `更新图片 ${idx + 1}`)}
                          className="w-16 h-12 object-cover rounded-lg border cursor-zoom-in shrink-0"
                          style={{ borderColor: "var(--sd-border)" }}
                        />
                      ) : (
                        <div className="w-16 h-12 rounded-lg border shrink-0 flex items-center justify-center text-xs">
                          …
                        </div>
                      )}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-1 flex-wrap">
                          {[
                            ["小", 45],
                            ["中", 70],
                            ["满宽", 100],
                          ].map(([lbl, w]) => (
                            <button
                              key={String(lbl)}
                              type="button"
                              onClick={() => resizeImage(idx, Number(w))}
                              className="px-2 py-0.5 rounded border text-xs cursor-pointer"
                              style={
                                img.width === w
                                  ? {
                                      background: "var(--sd-tint-proj)",
                                      borderColor: "var(--sd-proj)",
                                      color: "var(--sd-proj)",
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
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveImage(idx, -1)}
                          title="前移"
                          className="p-1 rounded border disabled:opacity-30 cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", background: "var(--sd-card)" }}
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === images.length - 1}
                          onClick={() => moveImage(idx, 1)}
                          title="后移"
                          className="p-1 rounded border disabled:opacity-30 cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", background: "var(--sd-card)" }}
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          title="删除图片"
                          className="p-1 rounded hover:bg-black/5 cursor-pointer"
                          style={{ color: "var(--sd-danger)" }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
              截止日期变化（可选，当前：{currentDeadline || "未设置"}）
            </label>
            <input
              type="date"
              value={deadlineChange}
              onChange={(e) => setDeadlineChange(e.target.value)}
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
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border cursor-pointer"
              style={{ borderColor: "var(--sd-border)" }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
              style={{ background: "var(--sd-proj)" }}
            >
              保存更新
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ProjectsModule: React.FC<ProjectsModuleProps> = ({
  wideMode,
  widthPreset,
  projects,
  projectSort,
  activeProjectId,
  onChangeSort,
  onSelectProject,
  onSaveProject,
  onDeleteProject,
  onReorderProjects,
  onAddUpdate,
  onEditUpdate,
  onDeleteUpdate,
  onPreviewImage,
  onBusyChange,
  onToast,
}) => {
  const [search, setSearch] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [projectModal, setProjectModal] = useState<ProjectItem | null>(null);
  const [updateModal, setUpdateModal] = useState<{
    mode: "add" | "edit";
    projectId: string;
    updateId?: string;
    content: string;
    deadlineChange: string;
    images: ProjectUpdateImage[];
    originalTime?: string;
  } | null>(null);

  useEffect(() => {
    onBusyChange?.(Boolean(projectModal || updateModal));
    return () => onBusyChange?.(false);
  }, [projectModal, updateModal, onBusyChange]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const isNarrow = widthPreset === "narrow";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...projects]
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (projectSort === "manual") {
          if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
          return b.updatedAt.localeCompare(a.updatedAt);
        }
        if (projectSort === "deadline") {
          return (a.deadline || "9999-12-31").localeCompare(b.deadline || "9999-12-31");
        }
        if (projectSort === "created") return b.createdAt.localeCompare(a.createdAt);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [projects, search, projectSort]);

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
      sortOrder: projects.length,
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
      sortOrder: projects.length,
      updates: [],
    });
    onToast("已复制项目");
  };

  const handleDropProject = async (targetId: string) => {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    const ids = filtered.map((p) => p.id);
    const fromIdx = ids.indexOf(draggingId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const reorderedVisible = [...ids];
    const [moved] = reorderedVisible.splice(fromIdx, 1);
    reorderedVisible.splice(toIdx, 0, moved);

    // Keep any hidden (filtered-out) projects at the end
    const visibleSet = new Set(reorderedVisible);
    const remaining = projects.map((p) => p.id).filter((id) => !visibleSet.has(id));
    const finalIds = [...reorderedVisible, ...remaining];

    setDraggingId(null);
    setDragOverId(null);
    if (projectSort !== "manual") {
      onChangeSort("manual");
    }
    await onReorderProjects(finalIds);
    onToast("项目顺序已更新并保存");
  };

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
                      boxShadow:
                        projectModal.accent === c.color
                          ? `0 0 0 2px var(--sd-card), 0 0 0 4px ${c.color}`
                          : "none",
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

  if (activeProject) {
    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Project Detail Header */}
        <div
          className="shrink-0 px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onSelectProject(null)}
              className="px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1 hover:opacity-80 cursor-pointer shrink-0"
              style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> 返回
            </button>
            <h2 className="text-sm font-semibold break-words leading-snug">{activeProject.name}</h2>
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

        {/* Detail Content: Left Info+Summary | Right Rich Timeline */}
        <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3.5">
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
                  minHeight={140}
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
                  minHeight={120}
                  onChange={(html) =>
                    void onSaveProject({ ...activeProject, summaryHtml: html, updatedAt: nowStr() })
                  }
                  onPreviewImage={onPreviewImage}
                />
              </div>
            </div>

            <div className={`${wideMode ? "col-span-5" : ""}`}>
              <div
                className="rounded-xl border p-3.5 h-full flex flex-col"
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
                        images: [],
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
                    还没有手动更新记录，点击「＋ 添加更新」可记录文字标色与截图
                  </div>
                ) : (
                  <div
                    className="space-y-4 relative pl-4"
                    style={{ borderLeft: "1px solid var(--sd-border)" }}
                  >
                    {activeProject.updates.map((u: ProjectUpdate) => {
                      const imgs = parseUpdateImages(u.imagesJson);
                      return (
                        <div key={u.id} className="relative group">
                          <span
                            className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full"
                            style={{
                              background: "var(--sd-proj)",
                              boxShadow: "0 0 0 4px var(--sd-card)",
                            }}
                          />
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span
                              className="text-xs tabular font-medium"
                              style={{ color: "var(--sd-text-3)" }}
                            >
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
                                    images: imgs,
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
                            className="rounded-lg border p-2.5 text-xs leading-relaxed space-y-2 select-text"
                            style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
                          >
                            {isHtmlLike(u.content) ? (
                              <div
                                className="sd-rte break-words"
                                dangerouslySetInnerHTML={{ __html: u.content }}
                              />
                            ) : (
                              <div className="whitespace-pre-wrap break-words">{u.content}</div>
                            )}

                            <UpdateImagesGallery images={imgs} onPreview={onPreviewImage} />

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
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {updateModal && (
          <TimelineUpdateEditorModal
            mode={updateModal.mode}
            currentDeadline={activeProject.deadline}
            initialContent={updateModal.content}
            initialDeadlineChange={updateModal.deadlineChange}
            initialImages={updateModal.images}
            originalTime={updateModal.originalTime}
            onPreviewImage={onPreviewImage}
            onSave={async (html, deadlineChange, imgs) => {
              const imagesJson = JSON.stringify(imgs);
              if (updateModal.mode === "add") {
                await onAddUpdate(updateModal.projectId, html, deadlineChange, imagesJson);
                onToast("已添加项目更新记录");
              } else if (updateModal.updateId) {
                await onEditUpdate(
                  updateModal.projectId,
                  updateModal.updateId,
                  html,
                  deadlineChange,
                  imagesJson
                );
                onToast("已修改记录（保留原首次创建时间）");
              }
              setUpdateModal(null);
            }}
            onClose={() => setUpdateModal(null)}
            onToast={onToast}
          />
        )}

        {projectModal && renderProjectModal()}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div
        className="shrink-0 px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: "var(--sd-border)" }}
      >
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索项目名称…"
          className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg border text-xs outline-none"
          style={{
            background: "var(--sd-card)",
            borderColor: "var(--sd-border)",
            color: "var(--sd-text)",
          }}
        />
        <div className="flex items-center gap-1.5">
          <select
            value={projectSort}
            onChange={(e) =>
              onChangeSort(e.target.value as "manual" | "updated" | "deadline" | "created")
            }
            className="px-2 py-1.5 rounded-lg border text-xs"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text-2)",
            }}
          >
            <option value="manual">手动拖拽序</option>
            <option value="updated">按最近更新</option>
            <option value="deadline">按截止日期</option>
            <option value="created">按创建时间</option>
          </select>
          <button
            type="button"
            onClick={openNewProject}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-white flex items-center gap-1 cursor-pointer hover:opacity-90 shrink-0"
            style={{ background: "var(--sd-proj)" }}
          >
            <Plus className="w-3.5 h-3.5" /> 新建
          </button>
        </div>
      </div>

      {/* Narrow-Friendly Draggable Project List */}
      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3.5">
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
          <>
            <div className={`grid ${wideMode ? "grid-cols-2" : "grid-cols-1"} gap-2.5`}>
              {filtered.map((p) => {
                const diff = daysDiff(p.deadline);
                const badge =
                  p.status === "已完成" || diff === null
                    ? ""
                    : diff < 0
                    ? `逾期${-diff}天`
                    : diff === 0
                    ? "今天截止"
                    : `剩${diff}天`;
                const isOver = dragOverId === p.id && draggingId !== p.id;

                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggingId(p.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverId(p.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === p.id) setDragOverId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleDropProject(p.id);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setDragOverId(null);
                    }}
                    onClick={() => onSelectProject(p.id)}
                    className={`group rounded-xl border ${isNarrow ? "p-3" : "p-3.5"} cursor-pointer transition-all hover:shadow-sm flex flex-col justify-between gap-2.5`}
                    style={{
                      background: "var(--sd-card)",
                      borderColor: isOver ? "var(--sd-proj)" : "var(--sd-border)",
                      borderLeft: `3px solid ${p.accent}`,
                      opacity: draggingId === p.id ? 0.55 : 1,
                      boxShadow: isOver ? "0 0 0 2px var(--sd-proj)" : undefined,
                    }}
                  >
                    <div className="space-y-1.5">
                      {/* Row 1: Drag Handle + Status + Pin + Actions */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            title="按住拖拽调整项目顺序"
                            className="cursor-grab active:cursor-grabbing opacity-45 group-hover:opacity-90 shrink-0"
                            style={{ color: "var(--sd-text-3)" }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                          <span
                            className="px-2 py-0.5 rounded-full text-xs font-medium shrink-0"
                            style={statusBadgeStyle(p.status)}
                          >
                            {p.status}
                          </span>
                          {p.pinned && (
                            <Pin className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--sd-proj)" }} />
                          )}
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

                      {/* Row 2: Full Wrapping Project Name (never clipped in narrow mode) */}
                      <h3 className="text-sm font-semibold leading-snug break-words">{p.name}</h3>
                    </div>

                    {/* Row 3: Deadline + Countdown + Recent Update (clean wrap for narrow width) */}
                    <div
                      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs pt-2 border-t"
                      style={{ borderColor: "var(--sd-border-subtle)" }}
                    >
                      <div className="flex items-center gap-1.5 flex-wrap tabular">
                        <span style={{ color: "var(--sd-text-2)" }}>
                          截止 {p.deadline || "未设"}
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
            <div className="text-xs mt-3" style={{ color: "var(--sd-text-3)" }}>
              提示：按住卡片左侧把手可拖拽调整顺序；顶栏支持切换「窄栏 / 标准 / 宽屏」并自动记忆宽度。
            </div>
          </>
        )}
      </div>

      {renderProjectModal()}
    </div>
  );
};
