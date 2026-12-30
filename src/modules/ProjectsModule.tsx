import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bold,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  GripVertical,
  Highlighter,
  ImagePlus,
  Italic,
  Pencil,
  Pin,
  Plus,
  Repeat,
  Trash2,
  Underline,
} from "lucide-react";
import type {
  CalendarEvent,
  ProjectItem,
  ProjectUpdate,
  ProjectUpdateImage,
  TodoItem,
  WidthPreset,
} from "../types";
import {
  daysDiff,
  formatRepeatRule,
  nowStr,
  resolveAttachmentUrl,
  saveAttachment,
  todayStr,
  uid,
} from "../api";
import { SOFT_COLORS } from "../themes";
import { RichTextEditor } from "../components/RichTextEditor";

interface ProjectsModuleProps {
  wideMode: boolean;
  widthPreset: WidthPreset;
  projects: ProjectItem[];
  events: CalendarEvent[];
  todos: TodoItem[];
  projectSort: "manual" | "updated" | "deadline" | "created";
  activeProjectId: string | null;
  onChangeSort: (sort: "manual" | "updated" | "deadline" | "created") => void;
  onSelectProject: (id: string | null) => void;
  onSaveProject: (project: ProjectItem) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onReorderProjects: (ids: string[]) => Promise<void>;
  onSaveEvent: (ev: CalendarEvent) => Promise<void>;
  onSaveTodo: (todo: TodoItem) => Promise<void>;
  onAddUpdate: (
    projectId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string,
    customTime?: string
  ) => Promise<void>;
  onEditUpdate: (
    projectId: string,
    updateId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string,
    customTime?: string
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

/** Converts "YYYY-MM-DD HH:MM" to "YYYY-MM-DDTHH:MM" for <input type="datetime-local"> */
function toDatetimeLocal(ts: string): string {
  const m = ts.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
  if (m) return `${m[1]}T${m[2]}`;
  return nowStr().replace(" ", "T");
}

/** Converts "YYYY-MM-DDTHH:MM" back to "YYYY-MM-DD HH:MM" */
function fromDatetimeLocal(val: string): string {
  return val.trim().replace("T", " ").slice(0, 16);
}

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

/** Styled text + multi-image + editable timestamp modal for timeline updates. */
const TimelineUpdateEditorModal: React.FC<{
  mode: "add" | "edit";
  currentDeadline: string;
  initialContent: string;
  initialDeadlineChange: string;
  initialImages: ProjectUpdateImage[];
  initialTime: string;
  onPreviewImage: (src: string, caption?: string) => void;
  onSave: (
    contentHtml: string,
    deadlineChange: string,
    images: ProjectUpdateImage[],
    editedTime: string
  ) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}> = ({
  mode,
  currentDeadline,
  initialContent,
  initialDeadlineChange,
  initialImages,
  initialTime,
  onPreviewImage,
  onSave,
  onClose,
  onToast,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [deadlineChange, setDeadlineChange] = useState(initialDeadlineChange);
  const [timeInput, setTimeInput] = useState(() => toDatetimeLocal(initialTime || nowStr()));
  const [timeTouched, setTimeTouched] = useState(false);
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
    // If adding and user didn't modify time, pass empty so backend stamps exact current real-time clock;
    // if user edited time (either add or edit), pass their chosen YYYY-MM-DD HH:MM!
    const finalTime =
      mode === "add"
        ? timeTouched
          ? fromDatetimeLocal(timeInput)
          : ""
        : fromDatetimeLocal(timeInput);
    await onSave(html, deadlineChange, images, finalTime);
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
          支持文字标色高亮与多张截图；默认自动使用当前实时时间，也可以在下方手动调整时间。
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
              className="sd-rte p-3 min-h-[105px] max-h-[210px] overflow-y-auto sd-scroll text-sm"
              style={{ color: "var(--sd-text)" }}
            />
          </div>

          {/* Attached Images */}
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
                      <div className="flex-1 min-w-0 flex items-center gap-1 flex-wrap">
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

          {/* Editable Update Timestamp + Optional Deadline Adjustment */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-medium flex items-center gap-1" style={{ color: "var(--sd-text-2)" }}>
                  <Clock className="w-3.5 h-3.5" /> 更新时间（可修改）
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setTimeInput(toDatetimeLocal(nowStr()));
                    setTimeTouched(false);
                  }}
                  className="hover:underline cursor-pointer"
                  style={{ color: "var(--sd-proj)" }}
                >
                  设为现在
                </button>
              </div>
              <input
                type="datetime-local"
                value={timeInput}
                onChange={(e) => {
                  setTimeInput(e.target.value);
                  setTimeTouched(true);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular"
                style={{
                  background: "var(--sd-input-bg)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>

            <div>
              <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                截止日期变化（当前：{currentDeadline || "未设"}）
              </label>
              <input
                type="date"
                value={deadlineChange}
                onChange={(e) => setDeadlineChange(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular"
                style={{
                  background: "var(--sd-input-bg)",
                  borderColor: "var(--sd-border)",
                  color: "var(--sd-text)",
                }}
              />
            </div>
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
  projects,
  events,
  todos,
  projectSort,
  activeProjectId,
  onChangeSort,
  onSelectProject,
  onSaveProject,
  onDeleteProject,
  onReorderProjects,
  onSaveEvent,
  onSaveTodo,
  onAddUpdate,
  onEditUpdate,
  onDeleteUpdate,
  onPreviewImage,
  onBusyChange,
  onToast,
}) => {
  const [search, setSearch] = useState("");
  // Default filter: ONLY show "进行中" projects as requested!
  const [statusFilter, setStatusFilter] = useState<"进行中" | "已完成" | "已暂停" | "全部">("进行中");
  const [quickLinkKind, setQuickLinkKind] = useState<"todo" | "event">("todo");
  const [quickLinkTitle, setQuickLinkTitle] = useState("");

  // Pointer-event drag-reorder state (works 100% natively in Windows WebView2!)
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragJustFinishedRef = useRef<number>(0);

  const [projectModal, setProjectModal] = useState<ProjectItem | null>(null);
  const [updateModal, setUpdateModal] = useState<{
    mode: "add" | "edit";
    projectId: string;
    updateId?: string;
    content: string;
    deadlineChange: string;
    images: ProjectUpdateImage[];
    initialTime: string;
  } | null>(null);

  useEffect(() => {
    onBusyChange?.(Boolean(projectModal || updateModal || draggingId));
    return () => onBusyChange?.(false);
  }, [projectModal, updateModal, draggingId, onBusyChange]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const statusCounts = useMemo(() => {
    let active = 0;
    let done = 0;
    let paused = 0;
    projects.forEach((p) => {
      if (p.status === "进行中") active += 1;
      else if (p.status === "已完成") done += 1;
      else paused += 1;
    });
    return { 进行中: active, 已完成: done, 已暂停: paused, 全部: projects.length };
  }, [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...projects]
      .filter((p) => {
        if (statusFilter !== "全部" && p.status !== statusFilter) return false;
        if (q && !p.name.toLowerCase().includes(q)) return false;
        return true;
      })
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
  }, [projects, search, statusFilter, projectSort]);

  // Pointer-based drag reorder handler (rock-solid on Windows WebView2)
  const startPointerDrag = (e: React.PointerEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingId(id);
    setDragOverId(id);
    let currentOver = id;

    const findTargetAtPoint = (clientX: number, clientY: number): string | null => {
      let bestId: string | null = null;
      let bestDist = Infinity;
      for (const item of filtered) {
        const el = cardRefs.current[item.id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (
          clientX >= rect.left - 8 &&
          clientX <= rect.right + 8 &&
          clientY >= rect.top - 6 &&
          clientY <= rect.bottom + 6
        ) {
          return item.id;
        }
        const cx = (rect.left + rect.right) / 2;
        const cy = (rect.top + rect.bottom) / 2;
        const dist = Math.hypot(clientX - cx, clientY - cy);
        if (dist < bestDist) {
          bestDist = dist;
          bestId = item.id;
        }
      }
      return bestDist < 120 ? bestId : null;
    };

    const onMove = (ev: PointerEvent) => {
      const target = findTargetAtPoint(ev.clientX, ev.clientY);
      if (target) {
        currentOver = target;
        setDragOverId(target);
      }
    };

    const onUp = async () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      dragJustFinishedRef.current = Date.now();
      setDraggingId(null);
      setDragOverId(null);

      if (!currentOver || currentOver === id) return;

      const visibleIds = filtered.map((p) => p.id);
      const fromIdx = visibleIds.indexOf(id);
      const toIdx = visibleIds.indexOf(currentOver);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;

      const reorderedVisible = [...visibleIds];
      const [moved] = reorderedVisible.splice(fromIdx, 1);
      reorderedVisible.splice(toIdx, 0, moved);

      // Merge visible reordered list back with any filtered-out projects cleanly
      const visibleSet = new Set(reorderedVisible);
      const hiddenIds = projects.map((p) => p.id).filter((pid) => !visibleSet.has(pid));
      const finalIds = [...reorderedVisible, ...hiddenIds];

      if (projectSort !== "manual") {
        onChangeSort("manual");
      }
      await onReorderProjects(finalIds);
      onToast("项目顺序已调整并保存");
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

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

  /* =========================================================
     Project Detail View:
     - Top: Project Info + Timeline
     - Bottom (Always at the bottom!): 总结 & 备注
     ========================================================= */
  if (activeProject) {
    const sortedUpdates = [...activeProject.updates].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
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

        <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3.5 space-y-4">
          {/* Upper Section: Project Info + Timeline */}
          <div className={`grid ${wideMode ? "grid-cols-12" : "grid-cols-1"} gap-4`}>
            <div className={wideMode ? "col-span-6" : ""}>
              <div
                className="rounded-xl border p-3.5 space-y-2 h-full"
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
                  minHeight={160}
                  onChange={(html) =>
                    void onSaveProject({ ...activeProject, infoHtml: html, updatedAt: nowStr() })
                  }
                  onPreviewImage={onPreviewImage}
                />
              </div>
            </div>

            <div className={wideMode ? "col-span-6" : ""}>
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
                        initialTime: nowStr(),
                      })
                    }
                    className="px-2.5 py-1 rounded-lg text-xs font-medium text-white cursor-pointer hover:opacity-90"
                    style={{ background: "var(--sd-proj)" }}
                  >
                    ＋ 添加更新
                  </button>
                </div>

                {sortedUpdates.length === 0 ? (
                  <div
                    className="rounded-xl border border-dashed p-5 text-xs text-center"
                    style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                  >
                    还没有手动更新记录，点击「＋ 添加更新」可记录文字标色与截图
                  </div>
                ) : (
                  <div
                    className="space-y-3.5 relative pl-4"
                    style={{ borderLeft: "1px solid var(--sd-border)" }}
                  >
                    {sortedUpdates.map((u: ProjectUpdate) => {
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
                                    initialTime: u.createdAt,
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

          {/* Linked Schedules & Todos for this Project */}
          {(() => {
            const linkedEvents = events
              .filter((e) => e.projectId === activeProject.id)
              .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
            const linkedTodos = todos
              .filter((t) => t.projectId === activeProject.id)
              .sort((a, b) => {
                if (a.done !== b.done) return a.done ? 1 : -1;
                return b.createdAt.localeCompare(a.createdAt);
              });

            const handleQuickAddLinked = async () => {
              const title = quickLinkTitle.trim();
              if (!title) return;
              const ts = nowStr();
              const today = todayStr();
              if (quickLinkKind === "event") {
                await onSaveEvent({
                  id: uid("ev"),
                  title,
                  date: today,
                  startTime: "14:00",
                  endTime: "15:00",
                  location: "",
                  notesHtml: "",
                  repeatRule: "none",
                  projectId: activeProject.id,
                  done: false,
                  createdAt: ts,
                  updatedAt: ts,
                });
                onToast("已创建关联日程并同步至日历");
              } else {
                await onSaveTodo({
                  id: uid("todo"),
                  title,
                  isToday: true,
                  done: false,
                  important: false,
                  dueDate: today,
                  rolledOver: false,
                  todayDate: today,
                  notesHtml: "",
                  projectId: activeProject.id,
                  createdAt: ts,
                  completedAt: null,
                  sortOrder: 0,
                });
                onToast("已创建关联今日待办并同步至待办列表");
              }
              setQuickLinkTitle("");
            };

            return (
              <div
                className="rounded-xl border p-3.5 space-y-2.5"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-1.5 h-4 rounded-full" style={{ background: "var(--sd-cal)" }} />
                    关联日程与待办
                  </span>
                  <span className="tabular" style={{ color: "var(--sd-text-3)" }}>
                    {linkedEvents.length} 日程 · {linkedTodos.filter((t) => !t.done).length}/
                    {linkedTodos.length} 待办
                  </span>
                </div>

                {linkedEvents.length === 0 && linkedTodos.length === 0 ? (
                  <div
                    className="rounded-lg border border-dashed py-3 px-3 text-xs text-center"
                    style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                  >
                    暂无关联的日程或待办，可在下方直接新建，或在日历/待办中选择关联此项目
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {linkedEvents.map((ev) => {
                      const rep = formatRepeatRule(ev.repeatRule, ev.date);
                      return (
                        <div
                          key={ev.id}
                          className="rounded-lg border px-2.5 py-1.5 flex items-start gap-2 text-xs"
                          style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
                        >
                          <input
                            type="checkbox"
                            checked={ev.done}
                            onChange={() =>
                              void onSaveEvent({ ...ev, done: !ev.done, updatedAt: nowStr() })
                            }
                            className="mt-0.5 w-3.5 h-3.5 cursor-pointer shrink-0"
                            style={{ accentColor: "var(--sd-cal)" }}
                          />
                          <div className="flex-1 min-w-0">
                            <div className={`break-words leading-snug ${ev.done ? "line-through opacity-55" : ""}`}>
                              <span
                                className="inline-flex items-center gap-0.5 mr-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                              >
                                <Calendar className="w-2.5 h-2.5" /> 日程
                              </span>
                              {ev.title}
                            </div>
                            <div className="flex items-center gap-2 flex-wrap mt-0.5 text-[11px] tabular" style={{ color: "var(--sd-text-3)" }}>
                              <span>
                                {ev.date} {ev.startTime}-{ev.endTime}
                              </span>
                              {rep && (
                                <span className="inline-flex items-center gap-0.5" style={{ color: "var(--sd-cal)" }}>
                                  <Repeat className="w-2.5 h-2.5" /> {rep}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {linkedTodos.map((td) => (
                      <div
                        key={td.id}
                        className="rounded-lg border px-2.5 py-1.5 flex items-start gap-2 text-xs"
                        style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
                      >
                        <input
                          type="checkbox"
                          checked={td.done}
                          onChange={() => {
                            const nextDone = !td.done;
                            void onSaveTodo({
                              ...td,
                              done: nextDone,
                              completedAt: nextDone ? nowStr() : null,
                              rolledOver: nextDone ? false : td.rolledOver,
                            });
                          }}
                          className="mt-0.5 w-3.5 h-3.5 cursor-pointer shrink-0"
                          style={{ accentColor: "var(--sd-todo)" }}
                        />
                        <div className="flex-1 min-w-0">
                          <div className={`break-words leading-snug ${td.done ? "line-through opacity-55" : ""}`}>
                            <span
                              className="inline-flex items-center gap-0.5 mr-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                              style={{ background: "var(--sd-tint-todo)", color: "var(--sd-todo)" }}
                            >
                              <CheckSquare className="w-2.5 h-2.5" /> {td.isToday ? "今日待办" : "待办"}
                            </span>
                            {td.title}
                          </div>
                          {td.dueDate && (
                            <div className="text-[11px] tabular mt-0.5" style={{ color: "var(--sd-text-3)" }}>
                              截止 {td.dueDate}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline Quick Add Linked Todo / Event */}
                <div className="flex items-center gap-1.5 pt-1 text-xs">
                  <select
                    value={quickLinkKind}
                    onChange={(e) => setQuickLinkKind(e.target.value as "todo" | "event")}
                    className="px-2 py-1.5 rounded-lg border text-xs shrink-0"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text-2)",
                    }}
                  >
                    <option value="todo">关联待办</option>
                    <option value="event">关联日程</option>
                  </select>
                  <input
                    type="text"
                    value={quickLinkTitle}
                    onChange={(e) => setQuickLinkTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.nativeEvent.isComposing &&
                        e.keyCode !== 229
                      ) {
                        e.preventDefault();
                        void handleQuickAddLinked();
                      }
                    }}
                    placeholder="输入内容，回车直接创建并关联到此项目…"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                  <button
                    type="button"
                    disabled={!quickLinkTitle.trim()}
                    onClick={() => void handleQuickAddLinked()}
                    className="px-2.5 py-1.5 rounded-lg text-white font-medium shrink-0 cursor-pointer hover:opacity-90 disabled:opacity-45"
                    style={{ background: quickLinkKind === "event" ? "var(--sd-cal)" : "var(--sd-todo)" }}
                  >
                    ＋ 添加
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Bottom Full-Width Section: 总结 & 备注 */}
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

        {updateModal && (
          <TimelineUpdateEditorModal
            mode={updateModal.mode}
            currentDeadline={activeProject.deadline}
            initialContent={updateModal.content}
            initialDeadlineChange={updateModal.deadlineChange}
            initialImages={updateModal.images}
            initialTime={updateModal.initialTime}
            onPreviewImage={onPreviewImage}
            onSave={async (html, deadlineChange, imgs, editedTime) => {
              const imagesJson = JSON.stringify(imgs);
              if (updateModal.mode === "add") {
                await onAddUpdate(
                  updateModal.projectId,
                  html,
                  deadlineChange,
                  imagesJson,
                  editedTime || undefined
                );
                onToast("已添加项目更新记录");
              } else if (updateModal.updateId) {
                await onEditUpdate(
                  updateModal.projectId,
                  updateModal.updateId,
                  html,
                  deadlineChange,
                  imagesJson,
                  editedTime || undefined
                );
                onToast("已更新该条记录");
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

  /* =========================================================
     Project List View:
     - Top (Scrollable): Compact Flat Draggable Project Cards
     - Bottom Docked: Status Filter (Default: 进行中) + Search + Sort + 新建项目
     ========================================================= */
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Compact Flat Project Cards (Top / Scrollable) */}
      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3">
        {filtered.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-7 text-center space-y-2"
            style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
          >
            <div className="text-sm">
              {statusFilter === "全部" ? "还没有项目记录" : `当前没有「${statusFilter}」的项目`}
            </div>
            <div className="flex items-center justify-center gap-2">
              {statusFilter !== "全部" && projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter("全部")}
                  className="px-3 py-1.5 rounded-lg border text-xs cursor-pointer"
                  style={{ borderColor: "var(--sd-border)", background: "var(--sd-card)" }}
                >
                  查看全部项目
                </button>
              )}
              <button
                type="button"
                onClick={openNewProject}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
                style={{ background: "var(--sd-proj)" }}
              >
                ＋ 新建项目
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={`grid ${wideMode ? "grid-cols-2 lg:grid-cols-3" : "grid-cols-1"} gap-2`}>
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
                const isDragging = draggingId === p.id;
                const isOver = dragOverId === p.id && draggingId !== null && draggingId !== p.id;
                const linkedTodoCount = todos.filter((t) => t.projectId === p.id && !t.done).length;
                const linkedEventCount = events.filter((e) => e.projectId === p.id && !e.done).length;

                return (
                  <div
                    key={p.id}
                    ref={(el) => {
                      cardRefs.current[p.id] = el;
                    }}
                    onClick={() => {
                      if (Date.now() - dragJustFinishedRef.current < 200) return;
                      onSelectProject(p.id);
                    }}
                    className="group rounded-xl border px-2.5 py-2 cursor-pointer transition-all hover:shadow-xs flex items-center gap-2"
                    style={{
                      background: isDragging ? "var(--sd-tint-proj)" : "var(--sd-card)",
                      borderColor: isOver ? "var(--sd-proj)" : "var(--sd-border)",
                      borderLeft: `3px solid ${p.accent}`,
                      opacity: isDragging ? 0.72 : 1,
                      boxShadow: isOver ? "0 0 0 2px var(--sd-proj)" : undefined,
                    }}
                  >
                    {/* Pointer-event Drag Handle */}
                    <div
                      onPointerDown={(e) => startPointerDrag(e, p.id)}
                      onClick={(e) => e.stopPropagation()}
                      title="按住上下拖动调整顺序"
                      className="self-stretch px-0.5 flex items-center cursor-grab active:cursor-grabbing opacity-45 group-hover:opacity-100 shrink-0 touch-none"
                      style={{ color: "var(--sd-text-3)" }}
                    >
                      <GripVertical className="w-4 h-4" />
                    </div>

                    {/* Compact 2-Line Body */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className="px-1.5 py-0.5 rounded text-xs font-medium shrink-0 leading-none"
                            style={statusBadgeStyle(p.status)}
                          >
                            {p.status}
                          </span>
                          {p.pinned && (
                            <Pin className="w-3 h-3 shrink-0" style={{ color: "var(--sd-proj)" }} />
                          )}
                          <h3 className="text-sm font-semibold leading-snug break-words min-w-0">
                            {p.name}
                          </h3>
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
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicate(p)}
                            title="复制项目"
                            className="p-1 rounded hover:bg-black/5 cursor-pointer"
                            style={{ color: "var(--sd-text-3)" }}
                          >
                            <Copy className="w-3 h-3" />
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
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular">
                        <span style={{ color: "var(--sd-text-2)" }}>
                          截止 {p.deadline || "未设"}
                        </span>
                        {badge && (
                          <span
                            className="px-1.5 py-0.5 rounded font-medium leading-none"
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
                        {linkedTodoCount > 0 && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[11px] leading-none"
                            style={{ background: "var(--sd-tint-todo)", color: "var(--sd-todo)" }}
                          >
                            {linkedTodoCount}待办
                          </span>
                        )}
                        {linkedEventCount > 0 && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[11px] leading-none"
                            style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                          >
                            {linkedEventCount}日程
                          </span>
                        )}
                        <span style={{ color: "var(--sd-text-3)" }}>
                          更新 {p.updatedAt.slice(5)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="text-xs mt-2.5" style={{ color: "var(--sd-text-3)" }}>
              按住卡片左侧把手上下拖动即可排序（自动保存）；点开项目可查看并管理关联日程与待办。
            </div>
          </>
        )}
      </div>

      {/* Bottom Docked Status Filter + Search + Sort + Add Project */}
      <div
        className="shrink-0 px-3.5 py-2.5 border-t space-y-2"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
      >
        {/* Status Filter Pills (Default: 进行中) */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          {(["进行中", "已完成", "已暂停", "全部"] as const).map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className="px-2.5 py-1 rounded-full border font-medium flex items-center gap-1 cursor-pointer transition-colors"
                style={
                  active
                    ? {
                        background: "var(--sd-tint-proj)",
                        borderColor: "var(--sd-proj)",
                        color: "var(--sd-proj)",
                      }
                    : {
                        background: "var(--sd-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text-2)",
                      }
                }
              >
                <span>{st}</span>
                <span className="tabular opacity-75">{statusCounts[st]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索项目名称…"
            className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg border text-xs outline-none"
            style={{
              background: "var(--sd-bg)",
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
                background: "var(--sd-bg)",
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
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-white flex items-center gap-1 cursor-pointer hover:opacity-90 shrink-0"
              style={{ background: "var(--sd-proj)" }}
            >
              <Plus className="w-3.5 h-3.5" /> 新建项目
            </button>
          </div>
        </div>
      </div>

      {renderProjectModal()}
    </div>
  );
};
