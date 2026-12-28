import React from "react";
import { BG_THEMES } from "../themes";

interface ThemeModalProps {
  open: boolean;
  themeId: string;
  customBgHex: string;
  onSelectPreset: (id: string) => void;
  onSelectCustom: (hex: string) => void;
  onClose: () => void;
}

export const ThemeModal: React.FC<ThemeModalProps> = ({
  open,
  themeId,
  customBgHex,
  onSelectPreset,
  onSelectCustom,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
      >
        <h3 className="text-base font-semibold mb-1">背景配色方案</h3>
        <p className="text-xs mb-3.5" style={{ color: "var(--sd-text-3)" }}>
          精选 6 组护眼柔和配色，也可以在下方自由选择你喜欢的背景色（重启自动记忆）。
        </p>

        <div className="grid grid-cols-2 gap-2.5 text-xs mb-4">
          {BG_THEMES.map((t) => {
            const active = themeId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectPreset(t.id)}
                className="p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer hover:opacity-90"
                style={{
                  background: t.bg,
                  color: t.text,
                  borderColor: active ? "var(--sd-proj)" : t.border,
                  boxShadow: active ? "0 0 0 2px var(--sd-proj)" : "none",
                }}
              >
                <div
                  className="w-8 h-8 rounded-lg border shrink-0 flex items-center justify-center text-xs font-bold"
                  style={{ background: t.card, borderColor: t.border, color: t.text }}
                >
                  {active ? "✓" : "Aa"}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold truncate">{t.name}</div>
                  <div className="text-xs truncate opacity-75">{t.desc.split("·")[0]}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div
          className="p-3 rounded-xl border flex items-center justify-between gap-3 text-xs"
          style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
        >
          <div>
            <div className="font-medium" style={{ color: "var(--sd-text)" }}>
              自定义背景色
            </div>
            <div style={{ color: "var(--sd-text-3)" }}>点击右侧色块任选背景色，文字对比度自动适配</div>
          </div>
          <input
            type="color"
            value={customBgHex}
            onChange={(e) => onSelectCustom(e.target.value)}
            className="w-9 h-8 rounded-lg border cursor-pointer bg-transparent"
            style={{ borderColor: "var(--sd-border)" }}
          />
        </div>

        <div className="flex justify-end pt-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-white font-medium text-xs cursor-pointer hover:opacity-90"
            style={{ background: "var(--sd-proj)" }}
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
