import React, { useEffect, useRef, useState } from "react";
import { Bold, List, Heading3, ImagePlus, Link2, Trash2 } from "lucide-react";
import { openExternalUrl, resolveAttachmentUrl, saveAttachment } from "../api";

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
  onPreviewImage: (src: string, caption?: string) => void;
}

/**
 * Strips inline base64 data URLs from images that already have a `data-attachment` path,
 * keeping SQLite small while storing actual image files in `<data_dir>/attachments/`.
 */
function serializeEditorHtml(root: HTMLElement): string {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("img[data-attachment]").forEach((img) => {
    img.removeAttribute("src");
  });
  return clone.innerHTML;
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder = "自由输入文字，支持 Ctrl+V 直接粘贴截图或插入链接…",
  minHeight = 110,
  onPreviewImage,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastSerializedRef = useRef<string>(value);
  const [selectedImg, setSelectedImg] = useState<HTMLImageElement | null>(null);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkText, setLinkText] = useState("");

  // Hydrate HTML and resolve `data-attachment` images asynchronously
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastSerializedRef.current || el.innerHTML === "") {
      el.innerHTML = value || "";
      lastSerializedRef.current = value || "";
    }
    const imgs = Array.from(el.querySelectorAll<HTMLImageElement>("img[data-attachment]"));
    imgs.forEach(async (img) => {
      const rel = img.getAttribute("data-attachment");
      if (rel && !img.getAttribute("src")) {
        const dataUrl = await resolveAttachmentUrl(rel);
        if (dataUrl) img.setAttribute("src", dataUrl);
      }
    });
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const serialized = serializeEditorHtml(el);
    lastSerializedRef.current = serialized;
    onChange(serialized);
  };

  const insertImageBlob = async (blob: Blob, ext = "png") => {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl) return;
      try {
        const { relPath } = await saveAttachment(dataUrl, ext);
        const el = editorRef.current;
        if (!el) return;
        const img = document.createElement("img");
        img.setAttribute("data-attachment", relPath);
        img.setAttribute("src", dataUrl);
        img.setAttribute("alt", "截图附件");
        img.style.width = "100%";

        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          range.insertNode(img);
          range.setStartAfter(img);
          range.collapse(true);
        } else {
          el.appendChild(img);
        }
        emitChange();
      } catch (err) {
        console.error("Failed to save image attachment:", err);
      }
    };
    reader.readAsDataURL(blob);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          const ext = item.type.split("/")[1] || "png";
          void insertImageBlob(file, ext);
        }
        return;
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop() || "png";
    void insertImageBlob(file, ext);
    e.target.value = "";
  };

  const execCmd = (cmd: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, arg);
    emitChange();
  };

  const handleInsertLink = () => {
    const raw = linkUrl.trim();
    if (!raw) return;
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const label = linkText.trim() || href;
    const el = editorRef.current;
    if (el) {
      el.focus();
      document.execCommand(
        "insertHTML",
        false,
        `<a href="${href.replace(/"/g, "&quot;")}" target="_blank" rel="noopener noreferrer">${label.replace(/</g, "&lt;")}</a>&nbsp;`
      );
      emitChange();
    }
    setLinkUrl("");
    setLinkText("");
    setShowLinkInput(false);
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === "IMG") {
      const img = target as HTMLImageElement;
      setSelectedImg(img);
      const src = img.getAttribute("src");
      if (src) {
        onPreviewImage(src, img.getAttribute("alt") || "附件截图");
      }
      return;
    }
    setSelectedImg(null);
    if (target.tagName === "A") {
      e.preventDefault();
      const href = target.getAttribute("href");
      if (href) void openExternalUrl(href);
    }
  };

  const resizeSelectedImg = (pct: string) => {
    if (!selectedImg) return;
    selectedImg.style.width = pct;
    emitChange();
  };

  const removeSelectedImg = () => {
    if (!selectedImg) return;
    selectedImg.remove();
    setSelectedImg(null);
    emitChange();
  };

  return (
    <div
      className="rounded-xl border overflow-hidden flex flex-col"
      style={{ background: "var(--sd-input-bg)", borderColor: "var(--sd-border)" }}
    >
      {/* Compact Formatting Toolbar */}
      <div
        className="px-2 py-1.5 border-b flex flex-wrap items-center justify-between gap-1 text-xs"
        style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border-subtle)" }}
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execCmd("bold");
            }}
            title="加粗"
            className="p-1.5 rounded-md hover:bg-black/5 cursor-pointer"
            style={{ color: "var(--sd-text-2)" }}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execCmd("formatBlock", "h3");
            }}
            title="小标题"
            className="p-1.5 rounded-md hover:bg-black/5 cursor-pointer"
            style={{ color: "var(--sd-text-2)" }}
          >
            <Heading3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              execCmd("insertUnorderedList");
            }}
            title="项目列表"
            className="p-1.5 rounded-md hover:bg-black/5 cursor-pointer"
            style={{ color: "var(--sd-text-2)" }}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="插入本地图片（也支持 Ctrl+V 直接粘贴截图）"
            className="p-1.5 rounded-md hover:bg-black/5 cursor-pointer"
            style={{ color: "var(--sd-text-2)" }}
          >
            <ImagePlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowLinkInput((s) => !s)}
            title="插入链接"
            className="p-1.5 rounded-md hover:bg-black/5 cursor-pointer"
            style={{ color: "var(--sd-text-2)" }}
          >
            <Link2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {selectedImg && (
          <div className="flex items-center gap-1">
            <span className="text-xs" style={{ color: "var(--sd-text-3)" }}>
              图片缩放:
            </span>
            {[
              ["小", "45%"],
              ["中", "75%"],
              ["满宽", "100%"],
            ].map(([lbl, pct]) => (
              <button
                key={lbl}
                type="button"
                onClick={() => resizeSelectedImg(pct)}
                className="px-1.5 py-0.5 rounded border text-xs cursor-pointer"
                style={{
                  borderColor: "var(--sd-border)",
                  background: "var(--sd-card)",
                  color: "var(--sd-text-2)",
                }}
              >
                {lbl}
              </button>
            ))}
            <button
              type="button"
              onClick={removeSelectedImg}
              title="删除此图片"
              className="p-1 rounded cursor-pointer"
              style={{ color: "var(--sd-danger)" }}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {showLinkInput && (
        <div
          className="px-2.5 py-2 border-b flex flex-wrap items-center gap-1.5 text-xs"
          style={{ background: "var(--sd-card)", borderColor: "var(--sd-border-subtle)" }}
        >
          <input
            type="text"
            value={linkText}
            onChange={(e) => setLinkText(e.target.value)}
            placeholder="链接名称（可选）"
            className="w-28 px-2 py-1 rounded border text-xs outline-none"
            style={{
              background: "var(--sd-input-bg)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
          <input
            type="text"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleInsertLink();
              }
            }}
            placeholder="输入网址 https://..."
            className="flex-1 min-w-[140px] px-2 py-1 rounded border text-xs outline-none"
            style={{
              background: "var(--sd-input-bg)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          />
          <button
            type="button"
            onClick={handleInsertLink}
            className="px-2.5 py-1 rounded text-white font-medium cursor-pointer"
            style={{ background: "var(--sd-cal)" }}
          >
            插入
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emitChange}
        onPaste={handlePaste}
        onClick={handleEditorClick}
        style={{ minHeight: `${minHeight}px`, color: "var(--sd-text)" }}
        className="sd-rte p-3 text-xs overflow-y-auto sd-scroll"
      />
    </div>
  );
};
