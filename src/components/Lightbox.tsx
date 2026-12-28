import React, { useEffect, useState } from "react";
import { ZoomIn, ZoomOut, RotateCcw, X } from "lucide-react";

interface LightboxProps {
  src: string | null;
  caption?: string;
  onClose: () => void;
}

export const Lightbox: React.FC<LightboxProps> = ({ src, caption, onClose }) => {
  const [scale, setScale] = useState(1);

  useEffect(() => {
    setScale(1);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [src, onClose]);

  if (!src) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/72 backdrop-blur-sm p-5"
    >
      <div className="w-full max-w-3xl flex items-center justify-between text-white mb-2.5 text-xs">
        <span className="font-medium truncate">{caption || "图片预览"}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, s - 0.25))}
            className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 flex items-center gap-1 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" /> 缩小
          </button>
          <button
            type="button"
            onClick={() => setScale(1)}
            className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> 100%
          </button>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.5, s + 0.25))}
            className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 flex items-center gap-1 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" /> 放大
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> 关闭
          </button>
        </div>
      </div>
      <div className="overflow-auto max-w-[92vw] max-h-[82vh] rounded-xl border border-white/15 bg-white p-2 shadow-2xl">
        <img
          src={src}
          alt={caption || "图片预览"}
          style={{ transform: `scale(${scale})`, maxWidth: "780px", width: "100%" }}
          className="transition-transform duration-150 origin-top-left rounded-lg"
        />
      </div>
    </div>
  );
};
