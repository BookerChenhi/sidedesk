import React from "react";
import {
  Calendar,
  CheckCircle2,
  FolderKanban,
  StickyNote,
  Zap,
  ChevronUp,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import type { ModuleId } from "../types";

export interface ModuleDef {
  id: ModuleId;
  key: "cal" | "todo" | "proj" | "memo" | "quick";
  name: string;
  lines: string[];
  fullTitle: string;
  subtitle: string;
  colorVar: string;
  tintVar: string;
  Icon: React.FC<{ className?: string }>;
}

export const MODULE_DEFS: ModuleDef[] = [
  {
    id: "calendar",
    key: "cal",
    name: "日历",
    lines: ["日", "历"],
    fullTitle: "日历",
    subtitle: "农历 · 规律日程 · 工作日周视图 · 周别矫正",
    colorVar: "var(--sd-cal)",
    tintVar: "var(--sd-tint-cal)",
    Icon: Calendar,
  },
  {
    id: "todo",
    key: "todo",
    name: "待办",
    lines: ["待", "办"],
    fullTitle: "今日与待办",
    subtitle: "今日日程与待办共享 · 关联项目 · 完整显示",
    colorVar: "var(--sd-todo)",
    tintVar: "var(--sd-tint-todo)",
    Icon: CheckCircle2,
  },
  {
    id: "projects",
    key: "proj",
    name: "项目",
    lines: ["项", "目"],
    fullTitle: "项目记录",
    subtitle: "拖拽排序 · 关联日程待办 · 富文本时间轴",
    colorVar: "var(--sd-proj)",
    tintVar: "var(--sd-tint-proj)",
    Icon: FolderKanban,
  },
  {
    id: "memos",
    key: "memo",
    name: "备忘",
    lines: ["备", "忘"],
    fullTitle: "备忘笔记",
    subtitle: "随时记录灵感与截图 · 一键转待办/日程/导出",
    colorVar: "var(--sd-memo)",
    tintVar: "var(--sd-tint-memo)",
    Icon: StickyNote,
  },
  {
    id: "quick",
    key: "quick",
    name: "快捷",
    lines: ["快", "捷"],
    fullTitle: "快捷入口",
    subtitle: "自由新增、编辑、删除 · 一键打开或复制",
    colorVar: "var(--sd-quick)",
    tintVar: "var(--sd-tint-quick)",
    Icon: Zap,
  },
];

interface SideDockProps {
  expanded: boolean;
  activeModule: ModuleId;
  onTabClick: (id: ModuleId) => void;
  onCollapse?: () => void;
  onNudgeY?: (delta: number) => void;
}

export const SideDock: React.FC<SideDockProps> = ({
  expanded,
  activeModule,
  onTabClick,
  onCollapse,
  onNudgeY,
}) => {
  const tabs = MODULE_DEFS.map((m) => {
    const isActive = expanded && activeModule === m.id;
    return (
      <button
        key={m.id}
        type="button"
        onClick={() => onTabClick(m.id)}
        title={isActive ? "再次点击收起面板" : `点击打开「${m.fullTitle}」`}
        style={
          {
            "--tab-color": m.colorVar,
            "--tab-bg": `var(--sd-tab-${m.key}-bg)`,
            "--tab-hover": `var(--sd-tab-${m.key}-hover)`,
            "--tab-bd": `var(--sd-tab-${m.key}-bd)`,
            "--tab-ink": `var(--sd-tab-${m.key}-ink)`,
          } as React.CSSProperties
        }
        className={`sd-dock-tab ${isActive ? "active" : ""} w-full py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 cursor-pointer`}
      >
        <span className="tab-icon" style={{ color: "var(--tab-ink)" }}>
          <m.Icon className="w-4 h-4" />
        </span>
        <span className="text-xs font-semibold flex flex-col items-center leading-tight">
          {m.lines.map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </span>
      </button>
    );
  });

  if (expanded) {
    return (
      <aside
        className="w-[54px] shrink-0 border-l py-3 px-1.5 flex flex-col items-center justify-between"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
      >
        <div className="flex flex-col gap-1.5 w-full">{tabs}</div>
        <button
          type="button"
          onClick={onCollapse}
          title="收起到右侧固定竖条 (Alt+Q)"
          className="w-9 h-9 rounded-xl flex items-center justify-center transition-opacity hover:opacity-75 cursor-pointer"
          style={{ color: "var(--sd-text-3)" }}
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </aside>
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center p-1">
      <nav
        aria-label="侧边固定功能入口"
        className="w-[52px] py-1.5 px-1.5 rounded-2xl border flex flex-col gap-1.5"
        style={{
          background: "var(--sd-dock)",
          borderColor: "var(--sd-dock-border)",
          boxShadow: "var(--sd-dock-shadow)",
        }}
      >
        {onNudgeY && (
          <div className="flex items-center justify-between px-0.5 opacity-45 hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => onNudgeY(-0.08)}
              title="向上微调停靠位置"
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              style={{ color: "var(--sd-text-3)" }}
            >
              <ChevronUp className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onNudgeY(0.08)}
              title="向下微调停靠位置"
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              style={{ color: "var(--sd-text-3)" }}
            >
              <ChevronDown className="w-3 h-3" />
            </button>
          </div>
        )}
        {tabs}
      </nav>
    </div>
  );
};
