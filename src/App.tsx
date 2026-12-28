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
  isTauri,
  loadAllData,
  nowStr,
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
import { MemosModule } from "./modules/MemosModule";
import { QuickModule } from "./modules/QuickModule";

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [dataDir, setDataDir] = useState("");
  const [dockMode, setDockMode] = useState<DockMode>("docked");
  const [activeModule, setActiveModule] = useState<ModuleId>("projects");
  const [wideMode, setWideMode] = useState(false);
  const [alwaysOnTop, setAlwaysOnTopState] = useState(true);
  const [autoHideEnabled, setAutoHideEnabled] = useState(false);
  const [autoRollover, setAutoRollover] = useState(true);
  const [dockYRatio, setDockYRatio] = useState(0.5);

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
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastDateRef = useRef<string>(todayStr());

  // Refs for Tauri event callbacks
  const dockModeRef = useRef<DockMode>(dockMode);
  const wideModeRef = useRef<boolean>(wideMode);
  const dockYRef = useRef<number>(dockYRatio);
  const alwaysOnTopRef = useRef<boolean>(alwaysOnTop);
  dockModeRef.current = dockMode;
  wideModeRef.current = wideMode;
  dockYRef.current = dockYRatio;
  alwaysOnTopRef.current = alwaysOnTop;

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
    setIsDark(savedTheme === "custom" ? applyCustomBgTheme(savedHex) : applyPresetTheme(savedTheme));

    const savedTop = s.alwaysOnTop !== "false";
    const savedAutoHide = s.autoHideEnabled === "true";
    const savedRollover = s.autoRollover !== "false";
    const savedWide = s.wideMode === "true";
    const savedY = Math.min(0.9, Math.max(0.1, Number(s.dockYRatio || "0.5") || 0.5));
    const savedMod = (s.activeModule as ModuleId) || "projects";

    setAlwaysOnTopState(savedTop);
    setAutoHideEnabled(savedAutoHide);
    setAutoRollover(savedRollover);
    setWideMode(savedWide);
    setDockYRatio(savedY);
    setActiveModule(savedMod);
    setLoaded(true);

    // Always boot into fixed right-edge vertical dock (expands ONLY on click)
    const initialMode: DockMode = savedAutoHide ? "hidden" : "docked";
    setDockMode(initialMode);
    await setWindowMode(initialMode, savedWide ? 920 : 560, savedY);
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const applyDockMode = useCallback(async (nextMode: DockMode, nextWide?: boolean, nextY?: number) => {
    const w = (nextWide ?? wideModeRef.current) ? 920 : 560;
    const y = nextY ?? dockYRef.current;
    setDockMode(nextMode);
    await setWindowMode(nextMode, w, y);
  }, []);

  const handleToggleAlwaysOnTop = useCallback(async () => {
    const next = !alwaysOnTopRef.current;
    setAlwaysOnTopState(next);
    await setAlwaysOnTop(next);
    showToast(next ? "📌 已开启窗口置顶（始终在最前面）" : "已关闭窗口置顶（普通窗口层级）");
  }, [showToast]);

  // Listen to Tauri global shortcut (Alt+Q) and Tray events
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten1: (() => void) | undefined;
    let unlisten2: (() => void) | undefined;
    let unlisten3: (() => void) | undefined;

    const toggleExpand = () => {
      if (dockModeRef.current === "expanded") {
        void applyDockMode("docked");
      } else {
        void applyDockMode("expanded");
      }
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

    return () => {
      unlisten1?.();
      unlisten2?.();
      unlisten3?.();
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
      // Clicking currently active tab collapses cleanly back to fixed vertical dock
      void applyDockMode("docked");
      return;
    }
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

  const handleToggleWidth = () => {
    const next = !wideMode;
    setWideMode(next);
    void saveSetting("wideMode", String(next));
    void applyDockMode("expanded", next);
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
      // Strictly slide out vertical dock ONLY; never auto-expand full module!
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

  const handleAddProjectUpdate = async (
    projectId: string,
    content: string,
    deadlineChange: string
  ) => {
    const upd = await addProjectUpdate(uid("upd"), projectId, content, deadlineChange);
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          deadline: deadlineChange || p.deadline,
          updatedAt: upd.createdAt,
          updates: [upd, ...p.updates],
        };
      })
    );
  };

  const handleEditProjectUpdate = async (
    projectId: string,
    updateId: string,
    content: string,
    deadlineChange: string
  ) => {
    await editProjectUpdate(updateId, content, deadlineChange);
    const ts = nowStr();
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        return {
          ...p,
          updates: p.updates.map((u) =>
            u.id === updateId
              ? { ...u, content, deadlineChange, updatedAt: ts }
              : u
          ),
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

  const handleConvertMemoToTodo = async (memo: MemoItem) => {
    const item: TodoItem = {
      id: uid("todo"),
      title: memo.title || "来自备忘的待办",
      isToday: true,
      done: false,
      important: false,
      dueDate: todayStr(),
      rolledOver: false,
      todayDate: todayStr(),
      notesHtml: memo.contentHtml,
      createdAt: nowStr(),
      completedAt: null,
      sortOrder: 0,
    };
    await handleSaveTodo(item);
    showToast("已转为「今日待办」✓");
  };

  const handleConvertMemoToEvent = async (memo: MemoItem) => {
    const ts = nowStr();
    const ev: CalendarEvent = {
      id: uid("ev"),
      title: memo.title || "来自备忘的日程",
      date: todayStr(),
      startTime: "10:00",
      endTime: "11:00",
      location: "",
      notesHtml: memo.contentHtml,
      repeatRule: "none",
      done: false,
      createdAt: ts,
      updatedAt: ts,
    };
    await handleSaveEvent(ev);
    showToast("已转为今日日程 ✓");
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

  // State 3: Expanded Full Horizontal Module Panel + Right Vertical Rail
  const currentMod = MODULE_DEFS.find((m) => m.id === activeModule) || MODULE_DEFS[0];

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
        {/* Main Horizontal Module Workspace */}
        <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
          <header
            className="shrink-0 px-4 py-2.5 border-b flex items-center justify-between gap-2"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: currentMod.tintVar, color: currentMod.colorVar }}
              >
                <currentMod.Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-semibold leading-tight truncate">
                  {currentMod.fullTitle}
                </h1>
                <p className="text-xs truncate" style={{ color: "var(--sd-text-3)" }}>
                  {currentMod.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                <span>{alwaysOnTop ? "已置顶" : "未置顶"}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowThemeModal(true)}
                title="切换 6 组护眼背景配色 / 自选背景色"
                className="w-8 h-8 rounded-lg border flex items-center justify-center hover:opacity-85 cursor-pointer"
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
                onClick={handleToggleWidth}
                title="切换标准侧栏宽度 / 宽屏工作宽度"
                className="px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 hover:opacity-85 cursor-pointer"
                style={{
                  borderColor: "var(--sd-border)",
                  background: "var(--sd-bg)",
                  color: "var(--sd-text-2)",
                }}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>{wideMode ? "标准宽" : "宽屏"}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                title="设置与数据备份"
                className="w-8 h-8 rounded-lg border flex items-center justify-center hover:opacity-85 cursor-pointer"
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
                className="w-8 h-8 rounded-lg border flex items-center justify-center hover:opacity-85 cursor-pointer"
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
              onSaveEvent={handleSaveEvent}
              onDeleteEvent={handleDeleteEvent}
              onToggleTodoDone={handleToggleTodoDoneById}
              onOpenProject={(pid) => {
                setActiveProjectId(pid);
                setActiveModule("projects");
              }}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
              onToast={showToast}
            />
          )}

          {activeModule === "todo" && (
            <TodoModule
              wideMode={wideMode}
              todos={todos}
              autoRollover={autoRollover}
              onToggleAutoRollover={handleToggleAutoRollover}
              onSaveTodo={handleSaveTodo}
              onDeleteTodo={handleDeleteTodo}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
              onToast={showToast}
            />
          )}

          {activeModule === "projects" && (
            <ProjectsModule
              wideMode={wideMode}
              projects={projects}
              activeProjectId={activeProjectId}
              onSelectProject={setActiveProjectId}
              onSaveProject={handleSaveProject}
              onDeleteProject={handleDeleteProject}
              onAddUpdate={handleAddProjectUpdate}
              onEditUpdate={handleEditProjectUpdate}
              onDeleteUpdate={handleDeleteProjectUpdate}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
              onToast={showToast}
            />
          )}

          {activeModule === "memos" && (
            <MemosModule
              wideMode={wideMode}
              memos={memos}
              onSaveMemo={handleSaveMemo}
              onDeleteMemo={handleDeleteMemo}
              onConvertToTodo={handleConvertMemoToTodo}
              onConvertToEvent={handleConvertMemoToEvent}
              onPreviewImage={(src, caption) => setLightbox({ src, caption })}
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
        autoHideEnabled={autoHideEnabled}
        autoRollover={autoRollover}
        onToggleAlwaysOnTop={() => void handleToggleAlwaysOnTop()}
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
