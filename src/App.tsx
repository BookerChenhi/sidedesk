import React, { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeftRight, ChevronsRight, Palette, Pin, PinOff, Settings } from "lucide-react";
import type {
  AppSnapshot,
  CalendarEvent,
  DockMode,
  MemoItem,
  ModuleId,
  ProjectItem,
  QuickItem,
  TodoItem,
  WidthPreset,
} from "./types";
import {
  addProjectUpdate,
  deleteEvent,
  deleteMemo,
  deleteProject,
  deleteProjectUpdate,
  deleteQuickItem,
  deleteTodo,
  editProjectUpdate,
  fmtLocalDate,
  getMondayOfDate,
  isTauri,
  loadAllData,
  nowStr,
  reorderProjects,
  reorderQuickItems,
  runDailyRollover,
  saveSetting,
  setAlwaysOnTop,
  setWindowMode,
  todayStr,
  uid,
  upsertEvent,
  upsertMemo,
  upsertProject,
  upsertQuickItem,
  upsertTodo,
} from "./api";
import { applyCustomBgTheme, applyPresetTheme } from "./themes";
import { MODULE_DEFS, SideDock } from "./components/SideDock";
import { Lightbox } from "./components/Lightbox";
import { ThemeModal } from "./components/ThemeModal";
import { SettingsModal } from "./components/SettingsModal";
import { CalendarModule } from "./modules/CalendarModule";
import { TodoModule } from "./modules/TodoModule";
import { ProjectsModule } from "./modules/ProjectsModule";
import { AiModule } from "./modules/AiModule";
import { QuickModule } from "./modules/QuickModule";

const WIDTH_PRESETS: Record<WidthPreset, { px: number; label: string; next: WidthPreset }> = {
  narrow: { px: 390, label: "窄栏", next: "standard" },
  standard: { px: 560, label: "标准", next: "wide" },
  wide: { px: 920, label: "宽屏", next: "narrow" },
};

function presetFromWidth(w: number): WidthPreset {
  if (w <= 440) return "narrow";
  if (w >= 760) return "wide";
  return "standard";
}

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [dataDir, setDataDir] = useState("");
  const [dockMode, setDockMode] = useState<DockMode>("docked");
  const [activeModule, setActiveModule] = useState<ModuleId>("todo");
  const [panelWidth, setPanelWidth] = useState<number>(560);
  const [alwaysOnTop, setAlwaysOnTopState] = useState(true);
  const [clickOutsideCollapse, setClickOutsideCollapse] = useState(true);
  const [autoHideEnabled, setAutoHideEnabled] = useState(false);
  const [autoRollover, setAutoRollover] = useState(true);
  const [dockYRatio, setDockYRatio] = useState(0.5);
  const [projectSort, setProjectSort] = useState<"manual" | "updated" | "deadline" | "created">(
    "manual"
  );
  const [week1Anchors, setWeek1Anchors] = useState<Record<string, string>>({});

  const [themeId, setThemeId] = useState("paper");
  const [customBgHex, setCustomBgHex] = useState("#F0F4F2");
  const [isDark, setIsDark] = useState(false);

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [memos, setMemos] = useState<MemoItem[]>([]);
  const [quickItems, setQuickItems] = useState<QuickItem[]>([]);
  const [holidays, setHolidays] = useState<AppSnapshot["holidays"]>([]);

  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string } | null>(null);
  const [moduleBusy, setModuleBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const lastExpandAtRef = useRef<number>(0);
  const lastDateRef = useRef<string>(todayStr());

  // Refs for Tauri event callbacks
  const dockModeRef = useRef<DockMode>(dockMode);
  const panelWidthRef = useRef<number>(panelWidth);
  const dockYRef = useRef<number>(dockYRatio);
  const alwaysOnTopRef = useRef<boolean>(alwaysOnTop);
  const clickOutsideRef = useRef<boolean>(clickOutsideCollapse);
  const autoHideRef = useRef<boolean>(autoHideEnabled);
  const collapseBlockedRef = useRef<boolean>(false);

  dockModeRef.current = dockMode;
  panelWidthRef.current = panelWidth;
  dockYRef.current = dockYRatio;
  alwaysOnTopRef.current = alwaysOnTop;
  clickOutsideRef.current = clickOutsideCollapse;
  autoHideRef.current = autoHideEnabled;
  collapseBlockedRef.current = Boolean(
    showThemeModal || showSettingsModal || lightbox || moduleBusy
  );

  const widthPreset: WidthPreset = presetFromWidth(panelWidth);
  const wideMode = widthPreset === "wide";

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const hydrate = useCallback(async () => {
    const snap = await loadAllData();
    setDataDir(snap.dataDir);
    setEvents(snap.events);
    setTodos(snap.todos);
    setProjects(snap.projects);
    setMemos(snap.memos);
    setQuickItems(snap.quickItems);
    setHolidays(snap.holidays);

    const s = snap.settings;
    const savedTheme = s.themeId || "paper";
    const savedHex = s.customBgHex || "#F0F4F2";
    setThemeId(savedTheme);
    setCustomBgHex(savedHex);
    setIsDark(
      savedTheme === "custom" ? applyCustomBgTheme(savedHex) : applyPresetTheme(savedTheme)
    );

    const savedTop = s.alwaysOnTop !== "false";
    const savedClickOutside = s.clickOutsideCollapse !== "false";
    const savedAutoHide = s.autoHideEnabled === "true";
    const savedRollover = s.autoRollover !== "false";
    const parsedWidth = Number(s.panelWidth || (s.wideMode === "true" ? "920" : "560")) || 560;
    const clampedWidth = Math.min(1100, Math.max(360, parsedWidth));
    const savedY = Math.min(0.9, Math.max(0.1, Number(s.dockYRatio || "0.5") || 0.5));
    const rawMod = s.activeModule || "todo";
    const savedMod: ModuleId =
      rawMod === "calendar" ||
      rawMod === "todo" ||
      rawMod === "projects" ||
      rawMod === "ai" ||
      rawMod === "quick"
        ? rawMod
        : rawMod === "memos"
        ? "ai"
        : "todo";
    const rawSort = s.projectSort || "manual";
    const savedSort =
      rawSort === "manual" ||
      rawSort === "updated" ||
      rawSort === "deadline" ||
      rawSort === "created"
        ? rawSort
        : "manual";

    let parsedAnchors: Record<string, string> = {};
    if (s.week1Anchors) {
      try {
        const obj = JSON.parse(s.week1Anchors);
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          parsedAnchors = obj as Record<string, string>;
        }
      } catch {
        parsedAnchors = {};
      }
    }

    setAlwaysOnTopState(savedTop);
    setClickOutsideCollapse(savedClickOutside);
    setAutoHideEnabled(savedAutoHide);
    setAutoRollover(savedRollover);
    setPanelWidth(clampedWidth);
    setDockYRatio(savedY);
    setActiveModule(savedMod);
    setProjectSort(savedSort);
    setWeek1Anchors(parsedAnchors);
    setLoaded(true);

    // Always boot into fixed right-edge vertical dock (expands ONLY on click)
    const initialMode: DockMode = savedAutoHide ? "hidden" : "docked";
    setDockMode(initialMode);
    await setWindowMode(initialMode, clampedWidth, savedY);
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const applyDockMode = useCallback(
    async (nextMode: DockMode, nextWidth?: number, nextY?: number) => {
      const w = nextWidth ?? panelWidthRef.current;
      const y = nextY ?? dockYRef.current;
      if (nextMode === "expanded") {
        lastExpandAtRef.current = Date.now();
      }
      setDockMode(nextMode);
      await setWindowMode(nextMode, w, y);
    },
    []
  );

  const handleToggleAlwaysOnTop = useCallback(async () => {
    const next = !alwaysOnTopRef.current;
    setAlwaysOnTopState(next);
    await setAlwaysOnTop(next);
    showToast(next ? "📌 已开启窗口置顶（始终在最前面）" : "已关闭窗口置顶（普通窗口层级）");
  }, [showToast]);

  // Listen to Tauri global shortcut (Alt+Q), Tray events, and window-blur (click outside to collapse)
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten1: (() => void) | undefined;
    let unlisten2: (() => void) | undefined;
    let unlisten3: (() => void) | undefined;
    let unlisten4: (() => void) | undefined;

    const toggleExpand = () => {
      if (dockModeRef.current === "expanded") {
        void applyDockMode(autoHideRef.current ? "hidden" : "docked");
      } else {
        void applyDockMode("expanded");
      }
    };

    const handleWindowBlur = () => {
      if (!clickOutsideRef.current) return;
      if (dockModeRef.current !== "expanded") return;
      if (Date.now() - lastExpandAtRef.current < 400) return;

      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = window.setTimeout(() => {
        if (!clickOutsideRef.current || dockModeRef.current !== "expanded") return;
        if (collapseBlockedRef.current) return;

        // Protect active inputs / textareas / contenteditable so typing isn't accidentally collapsed
        const ae = document.activeElement as HTMLElement | null;
        if (
          ae &&
          (ae.tagName === "INPUT" ||
            ae.tagName === "TEXTAREA" ||
            ae.tagName === "SELECT" ||
            ae.isContentEditable)
        ) {
          return;
        }

        void applyDockMode("docked");
      }, 130);
    };

    void listen("shortcut-toggle", toggleExpand).then((fn) => {
      unlisten1 = fn;
    });
    void listen("tray-toggle", toggleExpand).then((fn) => {
      unlisten2 = fn;
    });
    void listen("tray-toggle-pin", () => {
      void handleToggleAlwaysOnTop();
    }).then((fn) => {
      unlisten3 = fn;
    });
    void listen("window-blur", handleWindowBlur).then((fn) => {
      unlisten4 = fn;
    });

    return () => {
      unlisten1?.();
      unlisten2?.();
      unlisten3?.();
      unlisten4?.();
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
    };
  }, [applyDockMode, handleToggleAlwaysOnTop]);

  // Check midnight date change every minute for automatic today-todo rollover
  useEffect(() => {
    const timer = window.setInterval(async () => {
      const cur = todayStr();
      if (cur !== lastDateRef.current) {
        lastDateRef.current = cur;
        const moved = await runDailyRollover();
        if (moved > 0) {
          await hydrate();
          showToast(`已将 ${moved} 条昨日未完成待办移至今日`);
        }
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [hydrate, showToast]);

  // Keyboard Alt+Q fallback inside window
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "q" || e.key === "Q")) {
        e.preventDefault();
        if (dockModeRef.current === "expanded") void applyDockMode("docked");
        else void applyDockMode("expanded");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [applyDockMode]);

  const handleTabClick = (mod: ModuleId) => {
    if (dockMode === "expanded" && activeModule === mod) {
      void applyDockMode("docked");
      return;
    }
    setModuleBusy(false);
    setActiveModule(mod);
    void saveSetting("activeModule", mod);
    if (dockMode !== "expanded") {
      void applyDockMode("expanded");
    }
  };

  const handleNudgeY = (delta: number) => {
    const nextY = Math.min(0.88, Math.max(0.12, Number((dockYRatio + delta).toFixed(2))));
    setDockYRatio(nextY);
    void saveSetting("dockYRatio", String(nextY));
    void setWindowMode("docked", undefined, nextY);
  };

  const handleCycleWidth = () => {
    const nextPreset = WIDTH_PRESETS[widthPreset].next;
    const nextPx = WIDTH_PRESETS[nextPreset].px;
    setPanelWidth(nextPx);
    void saveSetting("panelWidth", String(nextPx));
    void applyDockMode("expanded", nextPx);
    showToast(`已切换为${WIDTH_PRESETS[nextPreset].label}模式（${nextPx}px）`);
  };

  // Drag left edge of expanded panel to customize width smoothly & persist!
  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.screenX;
    const startW = panelWidthRef.current;
    let latestW = startW;

    const onMove = (ev: MouseEvent) => {
      const delta = startX - ev.screenX;
      latestW = Math.round(Math.min(1100, Math.max(360, startW + delta)));
      setPanelWidth(latestW);
      void setWindowMode("expanded", latestW, dockYRef.current);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      void saveSetting("panelWidth", String(latestW));
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleSelectPresetTheme = (id: string) => {
    setThemeId(id);
    setIsDark(applyPresetTheme(id));
    void saveSetting("themeId", id);
  };

  const handleSelectCustomBg = (hex: string) => {
    setThemeId("custom");
    setCustomBgHex(hex);
    setIsDark(applyCustomBgTheme(hex));
    void saveSetting("themeId", "custom");
    void saveSetting("customBgHex", hex);
  };

  const handleToggleClickOutside = (enabled: boolean) => {
    setClickOutsideCollapse(enabled);
    void saveSetting("clickOutsideCollapse", String(enabled));
    showToast(enabled ? "已开启「点击外部自动收起」" : "已关闭「点击外部自动收起」");
  };

  const handleToggleAutoHide = (enabled: boolean) => {
    setAutoHideEnabled(enabled);
    void saveSetting("autoHideEnabled", String(enabled));
    showToast(enabled ? "已开启贴边自动隐藏（收起后缩成细线）" : "已设为固定常驻右侧竖条");
  };

  const handleToggleAutoRollover = (enabled: boolean) => {
    setAutoRollover(enabled);
    void saveSetting("autoRollover", String(enabled));
    showToast(enabled ? "已开启未完成今日待办自动移到明天" : "已关闭自动结转");
  };

  const handleChangeProjectSort = (sort: "manual" | "updated" | "deadline" | "created") => {
    setProjectSort(sort);
    void saveSetting("projectSort", sort);
  };

  const handleDockMouseLeave = () => {
    if (autoHideEnabled && dockMode === "docked") {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => {
        if (dockModeRef.current === "docked") {
          void applyDockMode("hidden");
        }
      }, 450);
    }
  };

  const handleEdgeMouseEnter = () => {
    if (dockMode === "hidden") {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      void applyDockMode("docked");
    }
  };

  // --- Data mutation handlers ---
  const handleSaveEvent = async (ev: CalendarEvent) => {
    await upsertEvent(ev);
    setEvents((prev) => {
      const exists = prev.some((x) => x.id === ev.id);
      return exists ? prev.map((x) => (x.id === ev.id ? ev : x)) : [...prev, ev];
    });
  };

  const handleDeleteEvent = async (id: string) => {
    await deleteEvent(id);
    setEvents((prev) => prev.filter((x) => x.id !== id));
  };

  const handleSaveTodo = async (todo: TodoItem) => {
    await upsertTodo(todo);
    setTodos((prev) => {
      const exists = prev.some((x) => x.id === todo.id);
      return exists ? prev.map((x) => (x.id === todo.id ? todo : x)) : [todo, ...prev];
    });
  };

  const handleDeleteTodo = async (id: string) => {
    await deleteTodo(id);
    setTodos((prev) => prev.filter((x) => x.id !== id));
  };

  const handleToggleTodoDoneById = async (id: string) => {
    const t = todos.find((x) => x.id === id);
    if (!t) return;
    const nextDone = !t.done;
    await handleSaveTodo({
      ...t,
      done: nextDone,
      completedAt: nextDone ? nowStr() : null,
      rolledOver: nextDone ? false : t.rolledOver,
    });
  };

  const handleSaveProject = async (proj: ProjectItem) => {
    await upsertProject(proj);
    setProjects((prev) => {
      const exists = prev.some((x) => x.id === proj.id);
      return exists ? prev.map((x) => (x.id === proj.id ? proj : x)) : [proj, ...prev];
    });
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProject(id);
    setProjects((prev) => prev.filter((x) => x.id !== id));
  };

  const handleReorderProjects = async (ids: string[]) => {
    await reorderProjects(ids);
    const map = new Map(projects.map((p) => [p.id, p]));
    setProjects(
      ids
        .map((id, idx) => {
          const item = map.get(id);
          return item ? { ...item, sortOrder: idx } : null;
        })
        .filter((x): x is ProjectItem => x !== null)
    );
  };

  const handleSaveWeek1Anchors = async (next: Record<string, string>) => {
    setWeek1Anchors(next);
    await saveSetting("week1Anchors", JSON.stringify(next));
  };

  const handleApplyAiSetting = async (patch: Record<string, unknown>) => {
    if (typeof patch.themeId === "string" && patch.themeId.trim()) {
      const id = patch.themeId.trim();
      setThemeId(id);
      setIsDark(applyPresetTheme(id));
      await saveSetting("themeId", id);
    }
    if (typeof patch.alwaysOnTop === "boolean") {
      setAlwaysOnTopState(patch.alwaysOnTop);
      await setAlwaysOnTop(patch.alwaysOnTop);
    }
    if (typeof patch.clickOutsideCollapse === "boolean") {
      setClickOutsideCollapse(patch.clickOutsideCollapse);
      await saveSetting("clickOutsideCollapse", String(patch.clickOutsideCollapse));
    }
    if (
      typeof patch.week1AnchorYear === "string" &&
      typeof patch.week1AnchorDate === "string" &&
      /^\d{4}$/.test(patch.week1AnchorYear.trim()) &&
      /^\d{4}-\d{2}-\d{2}$/.test(patch.week1AnchorDate.trim())
    ) {
      const normalizedMon = fmtLocalDate(getMondayOfDate(patch.week1AnchorDate.trim()));
      const next = { ...week1Anchors, [patch.week1AnchorYear.trim()]: normalizedMon };
      await handleSaveWeek1Anchors(next);
    }
  };

  const handleAddProjectUpdate = async (
    projectId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string,
    customTime?: string
  ) => {
    const upd = await addProjectUpdate(
      uid("upd"),
      projectId,
      content,
      deadlineChange,
      imagesJson,
      customTime
    );
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const nextUpdates = [upd, ...p.updates].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        return {
          ...p,
          deadline: deadlineChange || p.deadline,
          updatedAt: nextUpdates[0]?.createdAt || upd.createdAt,
          updates: nextUpdates,
        };
      })
    );
  };

  const handleEditProjectUpdate = async (
    projectId: string,
    updateId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string,
    customTime?: string
  ) => {
    await editProjectUpdate(updateId, content, deadlineChange, imagesJson, customTime);
    const ts = nowStr();
    const trimmedCustom = customTime?.trim();
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const nextUpdates = p.updates
          .map((u) =>
            u.id === updateId
              ? {
                  ...u,
                  content,
                  deadlineChange,
                  imagesJson,
                  createdAt: trimmedCustom ? trimmedCustom : u.createdAt,
                  updatedAt: ts,
                }
              : u
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return {
          ...p,
          deadline: deadlineChange || p.deadline,
          updates: nextUpdates,
        };
      })
    );
  };

  const handleDeleteProjectUpdate = async (projectId: string, updateId: string) => {
    await deleteProjectUpdate(updateId);
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? { ...p, updates: p.updates.filter((u) => u.id !== updateId) }
          : p
      )
    );
  };

  const handleSaveMemo = async (memo: MemoItem) => {
    await upsertMemo(memo);
    setMemos((prev) => {
      const exists = prev.some((x) => x.id === memo.id);
      return exists ? prev.map((x) => (x.id === memo.id ? memo : x)) : [memo, ...prev];
    });
  };

  const handleDeleteMemo = async (id: string) => {
    await deleteMemo(id);
    setMemos((prev) => prev.filter((x) => x.id !== id));
  };

  const handleSaveQuickItem = async (item: QuickItem) => {
    await upsertQuickItem(item);
    setQuickItems((prev) => {
      const exists = prev.some((x) => x.id === item.id);
      return exists ? prev.map((x) => (x.id === item.id ? item : x)) : [...prev, item];
    });
  };

  const handleDeleteQuickItem = async (id: string) => {
    await deleteQuickItem(id);
    setQuickItems((prev) => prev.filter((x) => x.id !== id));
  };

  const handleReorderQuick = async (ids: string[]) => {
    await reorderQuickItems(ids);
    const map = new Map(quickItems.map((x) => [x.id, x]));
    setQuickItems(
      ids
        .map((id, idx) => {
          const item = map.get(id);
          return item ? { ...item, sortOrder: idx } : null;
        })
        .filter((x): x is QuickItem => x !== null)
    );
  };

  if (!loaded) {
    return null;
  }

  // State 1: Optional Auto-Hide Thin Right-Edge Breathing Pill
  if (dockMode === "hidden") {
    return (
      <div
        onMouseEnter={handleEdgeMouseEnter}
        className="w-full h-full flex items-center justify-end cursor-pointer"
        title="移入显示侧边入口（不会自动展开大面板）"
      >
        <div
          className="w-2 h-32 rounded-l-full shadow-md"
          style={{
            background:
              "linear-gradient(180deg, #487BB8 0%, #4E934A 25%, #2D8894 50%, #7561AC 75%, #CC7E32 100%)",
            opacity: 0.85,
          }}
        />
      </div>
    );
  }

  // State 2 (Default): Fixed Right-Edge Clearly Colored 5-Tab Vertical Dock
  if (dockMode === "docked") {
    return (
      <div onMouseLeave={handleDockMouseLeave} className="w-full h-full">
        <SideDock
          expanded={false}
          activeModule={activeModule}
          onTabClick={handleTabClick}
          onNudgeY={handleNudgeY}
        />
      </div>
    );
  }

  // State 3: Expanded Full Horizontal Module Panel + Draggable Left Resize Handle + Right Vertical Rail
  const currentMod = MODULE_DEFS.find((m) => m.id === activeModule) || MODULE_DEFS[0];
  const isNarrow = widthPreset === "narrow";

  return (
    <div className="w-full h-full p-1">
      <div
        className="w-full h-full rounded-2xl border overflow-hidden flex flex-row"
        style={{
          background: "var(--sd-bg)",
          borderColor: "var(--sd-border)",
          boxShadow: "var(--sd-shadow)",
          color: "var(--sd-text)",
        }}
      >
        {/* Left Drag Resize Handle */}
        <div
          onMouseDown={handleStartResize}
          title="按住左右拖动调整面板宽度（自动记忆）"
          className="w-1.5 h-full cursor-ew-resize shrink-0 flex items-center justify-center group hover:bg-black/5 transition-colors"
        >
          <div
            className="w-0.5 h-12 rounded-full opacity-0 group-hover:opacity-70 transition-opacity"
            style={{ background: "var(--sd-proj)" }}
          />
        </div>

        {/* Main Horizontal Module Workspace */}
        <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
          <header
            className={`shrink-0 ${isNarrow ? "px-3 py-2" : "px-4 py-2.5"} border-b flex items-center justify-between gap-2`}
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: currentMod.tintVar, color: currentMod.colorVar }}
              >
                <currentMod.Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-semibold leading-tight truncate">
                  {currentMod.fullTitle}
                </h1>
                {!isNarrow && (
                  <p className="text-xs truncate" style={{ color: "var(--sd-text-3)" }}>
                    {currentMod.subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleToggleAlwaysOnTop()}
                title="窗口置顶开关：开启后始终固定在所有软件最前面"
                className="px-2 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 transition-colors hover:opacity-85 cursor-pointer"
                style={
                  alwaysOnTop
                    ? {
                        background: "var(--sd-tint-proj)",
                        borderColor: "var(--sd-proj)",
                        color: "var(--sd-proj)",
                      }
                    : {
                        background: "var(--sd-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text-3)",
                      }
                }
              >
                {alwaysOnTop ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                {!isNarrow && <span>{alwaysOnTop ? "已置顶" : "未置顶"}</span>}
              </button>

              <button
                type="button"
                onClick={() => setShowThemeModal(true)}
                title="切换 6 组护眼背景配色 / 自选背景色"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border flex items-center justify-center hover:opacity-85 cursor-pointer"
                style={{
                  borderColor: "var(--sd-border)",
                  background: "var(--sd-bg)",
                  color: "var(--sd-text-2)",
                }}
              >
                <Palette className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleCycleWidth}
                title={`当前：${WIDTH_PRESETS[widthPreset].label}（${panelWidth}px），点击循环切换 窄栏 / 标准 / 宽屏`}
                className="px-2 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 hover:opacity-85 cursor-pointer"
                style={{
                  borderColor: "var(--sd-border)",
                  background: "var(--sd-bg)",
                  color: "var(--sd-text-2)",
                }}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>{WIDTH_PRESETS[widthPreset].label}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                title="设置与数据备份"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border flex items-center justify-center hover:opacity-85 cursor-pointer"
                style={{
                  borderColor: "var(--sd-border)",
                  background: "var(--sd-bg)",
                  color: "var(--sd-text-2)",
                }}
              >
                <Settings className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void applyDockMode("docked")}
                title="收起到右侧固定竖条 (Alt+Q)"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border flex items-center justify-center hover:opacity-85 cursor-pointer"
                style={{
                  borderColor: "var(--sd-border)",
                  background: "var(--sd-bg)",
                  color: "var(--sd-text-2)",
                }}
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Active Module */}
          {activeModule === "calendar" && (
            <CalendarModule
              wideMode={wideMode}
              events={events}
              todos={todos}
              projects={projects}
              holidays={holidays}
              week1Anchors={week1Anchors}
              onSaveWeek1Anchors={handleSaveWeek1Anchors}
              onSaveEvent={handleSaveEvent}
              onDeleteEvent={handleDeleteEvent}
              onToggleTodoDone={handleToggleTodoDoneById}
              onOpenProject={(pid) => {
                setActiveProjectId(pid);
                setActiveModule("projects");
              }}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
              onBusyChange={setModuleBusy}
              onToast={showToast}
            />
          )}

          {activeModule === "todo" && (
            <TodoModule
              wideMode={wideMode}
              events={events}
              todos={todos}
              autoRollover={autoRollover}
              onToggleAutoRollover={handleToggleAutoRollover}
              onSaveEvent={handleSaveEvent}
              onDeleteEvent={handleDeleteEvent}
              onSaveTodo={handleSaveTodo}
              onDeleteTodo={handleDeleteTodo}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
              onToast={showToast}
            />
          )}

          {activeModule === "projects" && (
            <ProjectsModule
              wideMode={wideMode}
              widthPreset={widthPreset}
              projects={projects}
              projectSort={projectSort}
              activeProjectId={activeProjectId}
              onChangeSort={handleChangeProjectSort}
              onSelectProject={setActiveProjectId}
              onSaveProject={handleSaveProject}
              onDeleteProject={handleDeleteProject}
              onReorderProjects={handleReorderProjects}
              onAddUpdate={handleAddProjectUpdate}
              onEditUpdate={handleEditProjectUpdate}
              onDeleteUpdate={handleDeleteProjectUpdate}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
              onBusyChange={setModuleBusy}
              onToast={showToast}
            />
          )}

          {activeModule === "ai" && (
            <AiModule
              events={events}
              todos={todos}
              projects={projects}
              memos={memos}
              quickItems={quickItems}
              holidays={holidays}
              week1Anchors={week1Anchors}
              onSaveEvent={handleSaveEvent}
              onDeleteEvent={handleDeleteEvent}
              onSaveTodo={handleSaveTodo}
              onDeleteTodo={handleDeleteTodo}
              onSaveProject={handleSaveProject}
              onDeleteProject={handleDeleteProject}
              onAddProjectUpdate={handleAddProjectUpdate}
              onEditProjectUpdate={handleEditProjectUpdate}
              onDeleteProjectUpdate={handleDeleteProjectUpdate}
              onSaveMemo={handleSaveMemo}
              onDeleteMemo={handleDeleteMemo}
              onSaveQuickItem={handleSaveQuickItem}
              onDeleteQuickItem={handleDeleteQuickItem}
              onApplyAiSetting={handleApplyAiSetting}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
              onBusyChange={setModuleBusy}
              onToast={showToast}
            />
          )}

          {activeModule === "quick" && (
            <QuickModule
              wideMode={wideMode}
              isDark={isDark}
              items={quickItems}
              onSaveItem={handleSaveQuickItem}
              onDeleteItem={handleDeleteQuickItem}
              onReorderItems={handleReorderQuick}
              onBusyChange={setModuleBusy}
              onToast={showToast}
            />
          )}
        </div>

        {/* Right Integrated Vertical Colored Rail */}
        <SideDock
          expanded={true}
          activeModule={activeModule}
          onTabClick={handleTabClick}
          onCollapse={() => void applyDockMode("docked")}
        />
      </div>

      {/* Modals & Overlays */}
      <ThemeModal
        open={showThemeModal}
        themeId={themeId}
        customBgHex={customBgHex}
        onSelectPreset={handleSelectPresetTheme}
        onSelectCustom={handleSelectCustomBg}
        onClose={() => setShowThemeModal(false)}
      />

      <SettingsModal
        open={showSettingsModal}
        dataDir={dataDir}
        alwaysOnTop={alwaysOnTop}
        clickOutsideCollapse={clickOutsideCollapse}
        autoHideEnabled={autoHideEnabled}
        autoRollover={autoRollover}
        onToggleAlwaysOnTop={() => void handleToggleAlwaysOnTop()}
        onToggleClickOutsideCollapse={handleToggleClickOutside}
        onToggleAutoHide={handleToggleAutoHide}
        onToggleAutoRollover={handleToggleAutoRollover}
        onOpenTheme={() => setShowThemeModal(true)}
        onReloadData={hydrate}
        onToast={showToast}
        onClose={() => setShowSettingsModal(false)}
      />

      <Lightbox
        src={lightbox?.src || null}
        caption={lightbox?.caption}
        onClose={() => setLightbox(null)}
      />

      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div
            className="px-4 py-2 rounded-full text-xs font-medium shadow-lg border flex items-center gap-2"
            style={{
              background: "var(--sd-card)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text)",
            }}
          >
            <span className="w-2 h-2 rounded-full" style={{ background: "var(--sd-todo)" }} />
            <span>{toast}</span>
          </div>
        </div>
      )}
    </div>
  );
}
