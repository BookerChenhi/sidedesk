import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  Globe,
  ImagePlus,
  Loader2,
  Pencil,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  AiChatMessage,
  AiConfig,
  AiOpModule,
  AiOperation,
  CalendarEvent,
  HolidayItem,
  MemoItem,
  ProjectItem,
  QuickCategory,
  QuickItem,
  TodoItem,
} from "../types";
import {
  getAiConfig,
  getWeekInfo,
  nowStr,
  openExternalUrl,
  saveAiConfig,
  sendAiChat,
  testAiConnection,
  testTavilySearch,
  todayStr,
  uid,
  weekdayStr,
} from "../api";

interface AiModuleProps {
  events: CalendarEvent[];
  todos: TodoItem[];
  projects: ProjectItem[];
  memos: MemoItem[];
  quickItems: QuickItem[];
  holidays: HolidayItem[];
  week1Anchors: Record<string, string>;
  onSaveEvent: (ev: CalendarEvent) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onSaveTodo: (todo: TodoItem) => Promise<void>;
  onDeleteTodo: (id: string) => Promise<void>;
  onSaveProject: (proj: ProjectItem) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onAddProjectUpdate: (
    projectId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string,
    customTime?: string
  ) => Promise<void>;
  onEditProjectUpdate: (
    projectId: string,
    updateId: string,
    content: string,
    deadlineChange: string,
    imagesJson: string,
    customTime?: string
  ) => Promise<void>;
  onDeleteProjectUpdate: (projectId: string, updateId: string) => Promise<void>;
  onSaveMemo: (memo: MemoItem) => Promise<void>;
  onDeleteMemo: (id: string) => Promise<void>;
  onSaveQuickItem: (item: QuickItem) => Promise<void>;
  onDeleteQuickItem: (id: string) => Promise<void>;
  onApplyAiSetting: (patch: Record<string, unknown>) => Promise<void>;
  onPreviewImage: (src: string, caption?: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onToast: (msg: string) => void;
}

const API_PRESETS = [
  {
    name: "OpenRouter (Nemotron)",
    url: "https://openrouter.ai/api/v1",
    model: "nvidia/nemotron-3-super-120b-a12b:free",
    vision: false,
  },
  { name: "DeepSeek", url: "https://api.deepseek.com/v1", model: "deepseek-chat", vision: false },
  {
    name: "通义千问",
    url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-vl-max",
    vision: true,
  },
  {
    name: "硅基流动",
    url: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-VL-72B-Instruct",
    vision: true,
  },
  {
    name: "OpenAI",
    url: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    vision: true,
  },
  {
    name: "Ollama 本地",
    url: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:7b",
    vision: false,
  },
];

const MODULE_LABELS: Record<AiOpModule, string> = {
  event: "日程",
  todo: "待办",
  project: "项目",
  project_update: "项目更新",
  project_info: "项目信息",
  project_summary: "总结&备注",
  quick: "快捷入口",
  setting: "软件设置",
  memo: "备忘",
};

function stripHtml(html: string): string {
  const div = document.createElement("div");
  div.innerHTML = html || "";
  return (div.textContent || div.innerText || "").replace(/\s+/g, " ").trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");
}

function parseAiJsonResponse(raw: string): {
  answer: string;
  factSummary: string;
  clarification: string;
  operations: AiOperation[];
} {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidates.unshift(fenceMatch[1].trim());
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const cand of candidates) {
    try {
      const obj = JSON.parse(cand);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        const rawOps = Array.isArray(obj.operations) ? obj.operations : [];
        const operations: AiOperation[] = rawOps
          .filter((op: unknown) => op && typeof op === "object")
          .map((op: Record<string, unknown>) => {
            const action =
              op.action === "create" || op.action === "update" || op.action === "delete"
                ? op.action
                : "create";
            const mod = (
              [
                "event",
                "todo",
                "project",
                "project_update",
                "project_info",
                "project_summary",
                "quick",
                "setting",
                "memo",
              ].includes(String(op.module))
                ? String(op.module)
                : "todo"
            ) as AiOpModule;
            return {
              opId: uid("op"),
              action,
              module: mod,
              targetId: String(op.targetId || ""),
              targetName: String(op.targetName || ""),
              beforeSummary: String(op.beforeSummary || ""),
              afterSummary: String(op.afterSummary || ""),
              impactScope: String(op.impactScope || ""),
              needsStrongConfirm: Boolean(op.needsStrongConfirm) || action === "delete",
              payload:
                op.payload && typeof op.payload === "object"
                  ? (op.payload as Record<string, unknown>)
                  : {},
              selected: true,
              status: "pending" as const,
            };
          });
        return {
          answer: String(obj.answer || (operations.length > 0 ? "已为您识别出以下操作计划，请预览并确认后执行：" : raw)),
          factSummary: String(obj.factSummary || ""),
          clarification: String(obj.clarification || ""),
          operations,
        };
      }
    } catch {
      // try next candidate
    }
  }

  return {
    answer: raw,
    factSummary: "",
    clarification: "",
    operations: [],
  };
}

export const AiModule: React.FC<AiModuleProps> = ({
  events,
  todos,
  projects,
  memos,
  quickItems,
  holidays,
  week1Anchors,
  onSaveEvent,
  onDeleteEvent,
  onSaveTodo,
  onDeleteTodo,
  onSaveProject,
  onDeleteProject,
  onAddProjectUpdate,
  onEditProjectUpdate,
  onDeleteProjectUpdate,
  onSaveMemo,
  onDeleteMemo,
  onSaveQuickItem,
  onDeleteQuickItem,
  onApplyAiSetting,
  onPreviewImage,
  onBusyChange,
  onToast,
}) => {
  const [config, setConfig] = useState<AiConfig>({
    apiUrl: "https://openrouter.ai/api/v1",
    apiKey: "",
    model: "nvidia/nemotron-3-super-120b-a12b:free",
    tavilyApiKey: "",
    supportsVision: false,
    enableWebSearch: true,
    enableLocalQuery: true,
  });
  const [configDraft, setConfigDraft] = useState<AiConfig>(config);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showTavilyKey, setShowTavilyKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingTavily, setTestingTavily] = useState(false);
  const [tavilyTestResult, setTavilyTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  const [useWeb, setUseWeb] = useState(true);
  const [useLocal, setUseLocal] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [editingOp, setEditingOp] = useState<{ msgId: string; op: AiOperation } | null>(null);

  // Quick confirm modal after an AI answer (convert answer to todo / event / project update / memo)
  const [quickSaveModal, setQuickSaveModal] = useState<{
    kind: "todo" | "event" | "project_update" | "project_summary" | "memo";
    title: string;
    content: string;
    date: string;
    startTime: string;
    endTime: string;
    projectId: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void getAiConfig().then((cfg) => {
      setConfig(cfg);
      setConfigDraft(cfg);
      setUseWeb(cfg.enableWebSearch);
      setUseLocal(cfg.enableLocalQuery);
    });
  }, []);

  // Protect window from auto-collapsing when user has unsent input, open modals, or pending AI operations!
  useEffect(() => {
    const hasPendingOps = messages.some((m) =>
      m.operations?.some((op) => op.status === "pending")
    );
    const busy =
      showConfigModal ||
      Boolean(editingOp) ||
      Boolean(quickSaveModal) ||
      sending ||
      prompt.trim().length > 0 ||
      pendingImages.length > 0 ||
      hasPendingOps;
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [
    showConfigModal,
    editingOp,
    quickSaveModal,
    sending,
    prompt,
    pendingImages,
    messages,
    onBusyChange,
  ]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  // Build filtered local context for grounded AI answers & accurate targetId matching
  const buildLocalContext = (queryText: string): string => {
    const today = todayStr();
    const q = queryText.toLowerCase();
    const weekInfo = getWeekInfo(today, week1Anchors);

    const upcomingHolidays = holidays
      .filter((h) => h.date >= today)
      .slice(0, 12)
      .map((h) => `- ${h.date} [${h.kind === "rest" ? "放假" : "调休上班"}] ${h.fullName || h.name}`);

    const relevantEvents = events
      .filter((e) => e.date >= today || (q && e.title.toLowerCase().includes(q)))
      .slice(0, 25)
      .map(
        (e) =>
          `- [id:${e.id}] ${e.date} ${e.startTime}-${e.endTime} ${e.title}${e.location ? ` (${e.location})` : ""}${e.repeatRule !== "none" ? ` [重复:${e.repeatRule}]` : ""} [${e.done ? "已完成" : "未完成"}]`
      );

    const activeTodos = todos
      .filter((t) => !t.done)
      .slice(0, 35)
      .map(
        (t) =>
          `- [id:${t.id}] (${t.isToday ? "今日待办" : "长期待办"}${t.important ? "/重要" : ""}${t.dueDate ? `/截止:${t.dueDate}` : ""}) ${t.title}`
      );

    const recentDoneTodos = todos
      .filter((t) => t.done)
      .slice(0, 10)
      .map((t) => `- [id:${t.id}] (已完成) ${t.title}`);

    const projLines = projects.slice(0, 20).map((p) => {
      const info = stripHtml(p.infoHtml).slice(0, 160);
      const summary = stripHtml(p.summaryHtml).slice(0, 160);
      const recentUpds = p.updates
        .slice(0, 4)
        .map((u) => `    * [updateId:${u.id}] ${u.createdAt}: ${stripHtml(u.content).slice(0, 120)}`)
        .join("\n");
      return `- [projectId:${p.id}] ${p.name} | 状态:${p.status}${p.pinned ? " | 置顶" : ""} | 截止:${p.deadline || "无"}\n  项目信息:${info || "无"}\n  总结备注:${summary || "无"}${recentUpds ? `\n  最近更新:\n${recentUpds}` : ""}`;
    });

    const quickLines = quickItems
      .slice(0, 25)
      .map(
        (item) =>
          `- [id:${item.id}] (${item.category}/${item.colorId}) ${item.name} -> ${item.target.replace(/\n/g, "\\n").slice(0, 100)}`
      );

    const memoLines = memos
      .slice(0, 12)
      .map((m) => `- [id:${m.id}] ${m.title}: ${stripHtml(m.contentHtml).slice(0, 100)}`);

    return [
      `【当前周别】今天 ${today}（${weekdayStr()}），按当前日历周别设置为 ${weekInfo.year} 年第 ${weekInfo.week} 周（W${weekInfo.week}，本周一 ${weekInfo.mondayStr}）`,
      upcomingHolidays.length > 0 ? `【近期法定节假日/调休】\n${upcomingHolidays.join("\n")}` : "",
      `【日程 (${relevantEvents.length})】\n${relevantEvents.join("\n") || "无"}`,
      `【未完成待办 (${activeTodos.length})】\n${activeTodos.join("\n") || "无"}`,
      `【近期已完成待办 (${recentDoneTodos.length})】\n${recentDoneTodos.join("\n") || "无"}`,
      `【项目记录 (${projLines.length})】\n${projLines.join("\n") || "无"}`,
      `【快捷入口 (${quickLines.length})】\n${quickLines.join("\n") || "无"}`,
      memoLines.length > 0 ? `【历史备忘 (${memoLines.length})】\n${memoLines.join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  };

  const readImageFiles = async (files: Blob[]) => {
    const added: string[] = [];
    for (const f of files) {
      await new Promise<void>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || "");
          if (dataUrl.startsWith("data:image/")) added.push(dataUrl);
          resolve();
        };
        reader.readAsDataURL(f);
      });
    }
    if (added.length > 0) {
      setPendingImages((prev) => [...prev, ...added]);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const blobs: Blob[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const f = items[i].getAsFile();
        if (f) blobs.push(f);
      }
    }
    if (blobs.length > 0) {
      e.preventDefault();
      void readImageFiles(blobs);
    }
  };

  const handleSend = async (retryText?: string, retryImages?: string[]) => {
    const textToSend = (retryText !== undefined ? retryText : prompt).trim();
    const imgsToSend = retryImages !== undefined ? retryImages : pendingImages;
    if (!textToSend && imgsToSend.length === 0) return;

    if (!config.apiKey.trim()) {
      onToast("请先在右上角「API 设置」填写 API Key");
      setShowConfigModal(true);
      return;
    }

    if (imgsToSend.length > 0 && !config.supportsVision) {
      onToast("当前模型未开启图片识别，请在 API 设置更换视觉模型，或改为粘贴文字");
      return;
    }

    setSending(true);
    const userMsg: AiChatMessage = {
      id: uid("msg"),
      role: "user",
      text: textToSend || `（发送了 ${imgsToSend.length} 张图片进行识别）`,
      images: imgsToSend.length > 0 ? [...imgsToSend] : undefined,
      timestamp: nowStr().slice(11),
    };

    const history = messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.text }));

    setMessages((prev) => [...prev, userMsg]);

    try {
      const resp = await sendAiChat({
        prompt: textToSend,
        images: imgsToSend,
        history,
        localContext: useLocal ? buildLocalContext(textToSend) : "",
        useWebSearch: useWeb,
        todayDate: todayStr(),
        weekday: weekdayStr(),
      });

      const parsed = parseAiJsonResponse(resp.rawContent);

      // Enrich operations with duplicate-name check if targetId is missing on update/delete
      const enrichedOps = parsed.operations.map((op) => {
        if ((op.action === "update" || op.action === "delete") && !op.targetId && op.targetName) {
          if (op.module === "event") {
            const matches = events.filter((e) => e.title.includes(op.targetName));
            if (matches.length === 1) return { ...op, targetId: matches[0].id };
            if (matches.length > 1) return { ...op, needsStrongConfirm: true };
          } else if (op.module === "todo") {
            const matches = todos.filter((t) => t.title.includes(op.targetName));
            if (matches.length === 1) return { ...op, targetId: matches[0].id };
            if (matches.length > 1) return { ...op, needsStrongConfirm: true };
          } else if (op.module === "project") {
            const matches = projects.filter((p) => p.name.includes(op.targetName));
            if (matches.length === 1) return { ...op, targetId: matches[0].id };
            if (matches.length > 1) return { ...op, needsStrongConfirm: true };
          } else if (op.module === "quick") {
            const matches = quickItems.filter((item) => item.name.includes(op.targetName));
            if (matches.length === 1) return { ...op, targetId: matches[0].id };
            if (matches.length > 1) return { ...op, needsStrongConfirm: true };
          }
        }
        return op;
      });

      const assistantMsg: AiChatMessage = {
        id: uid("msg"),
        role: "assistant",
        text: parsed.answer,
        factSummary: parsed.factSummary,
        clarification: parsed.clarification,
        usedWebSearch: resp.usedWebSearch,
        webSearchProvider: resp.webSearchProvider,
        webSearchError: resp.webSearchError,
        sources: resp.sources,
        operations: enrichedOps,
        timestamp: nowStr().slice(11),
      };

      setMessages((prev) => [...prev, assistantMsg]);
      // Clear composer ONLY after successful send!
      if (retryText === undefined) {
        setPrompt("");
        setPendingImages([]);
      }
    } catch (err) {
      const errStr = String(err);
      // Preserve user's input & images in composer on failure so they can retry effortlessly!
      setMessages((prev) => [
        ...prev,
        {
          id: uid("msg"),
          role: "assistant",
          text: "",
          error: errStr,
          timestamp: nowStr().slice(11),
        },
      ]);
      onToast("AI 请求失败，已保留你的输入内容");
    } finally {
      setSending(false);
    }
  };

  // Resolve target options when an update/delete matches multiple or missing targetId
  const getCandidateTargets = (op: AiOperation): { id: string; label: string }[] => {
    if (op.module === "event") {
      return events.map((e) => ({ id: e.id, label: `${e.date} ${e.startTime} ${e.title}` }));
    }
    if (op.module === "todo") {
      return todos.map((t) => ({ id: t.id, label: `${t.isToday ? "[今日]" : "[长期]"} ${t.title}` }));
    }
    if (
      op.module === "project" ||
      op.module === "project_update" ||
      op.module === "project_info" ||
      op.module === "project_summary"
    ) {
      return projects.map((p) => ({ id: p.id, label: `[${p.status}] ${p.name}` }));
    }
    if (op.module === "quick") {
      return quickItems.map((q) => ({ id: q.id, label: `[${q.category}] ${q.name}` }));
    }
    if (op.module === "memo") {
      return memos.map((m) => ({ id: m.id, label: m.title }));
    }
    return [];
  };

  const executeSingleOp = async (op: AiOperation): Promise<void> => {
    const p = op.payload || {};
    const ts = nowStr();
    const today = todayStr();

    if (op.module === "event") {
      const validRepeat = ["none", "daily", "weekly", "monthly", "yearly"].includes(
        String(p.repeatRule)
      )
        ? (String(p.repeatRule) as CalendarEvent["repeatRule"])
        : undefined;

      if (op.action === "delete") {
        const target =
          events.find((e) => e.id === op.targetId) ||
          events.find((e) => op.targetName && e.title === op.targetName);
        if (!target) throw new Error(`未找到要删除的日程「${op.targetName}」，请先在下方下拉框选择`);
        await onDeleteEvent(target.id);
        return;
      }
      if (op.action === "update") {
        const existing =
          events.find((e) => e.id === op.targetId) ||
          events.find((e) => op.targetName && e.title === op.targetName);
        if (!existing) throw new Error(`未找到要修改的日程「${op.targetName}」，请先在下方选择目标`);
        await onSaveEvent({
          ...existing,
          title: String(p.title ?? existing.title),
          date: String(p.date ?? existing.date),
          startTime: String(p.startTime ?? existing.startTime),
          endTime: String(p.endTime ?? existing.endTime),
          location: String(p.location ?? existing.location),
          repeatRule: validRepeat ?? existing.repeatRule,
          notesHtml:
            p.notes !== undefined ? escapeHtml(String(p.notes)) : existing.notesHtml,
          done: typeof p.done === "boolean" ? p.done : existing.done,
          updatedAt: ts,
        });
        return;
      }
      // create
      await onSaveEvent({
        id: uid("ev"),
        title: String(p.title || op.targetName || op.afterSummary || "新建日程"),
        date: String(p.date || today),
        startTime: String(p.startTime || "14:00"),
        endTime: String(p.endTime || "15:00"),
        location: String(p.location || ""),
        notesHtml: p.notes ? escapeHtml(String(p.notes)) : "",
        repeatRule: validRepeat ?? "none",
        done: Boolean(p.done),
        createdAt: ts,
        updatedAt: ts,
      });
      return;
    }

    if (op.module === "todo") {
      if (op.action === "delete") {
        const target =
          todos.find((t) => t.id === op.targetId) ||
          todos.find((t) => op.targetName && t.title === op.targetName);
        if (!target) throw new Error(`未找到要删除的待办「${op.targetName}」，请先选择目标`);
        await onDeleteTodo(target.id);
        return;
      }
      if (op.action === "update") {
        const existing =
          todos.find((t) => t.id === op.targetId) ||
          todos.find((t) => op.targetName && t.title === op.targetName);
        if (!existing) throw new Error(`未找到要修改的待办「${op.targetName}」，请先选择目标`);
        const nextDone = typeof p.done === "boolean" ? p.done : existing.done;
        const nextToday = typeof p.isToday === "boolean" ? p.isToday : existing.isToday;
        await onSaveTodo({
          ...existing,
          title: String(p.title ?? existing.title),
          isToday: nextToday,
          todayDate: nextToday ? today : "",
          done: nextDone,
          completedAt: nextDone ? existing.completedAt || ts : null,
          important: typeof p.important === "boolean" ? p.important : existing.important,
          dueDate: p.dueDate !== undefined ? String(p.dueDate) : existing.dueDate,
          notesHtml:
            p.notes !== undefined ? escapeHtml(String(p.notes)) : existing.notesHtml,
        });
        return;
      }
      const isToday = p.isToday !== false;
      await onSaveTodo({
        id: uid("todo"),
        title: String(p.title || op.targetName || op.afterSummary || "新建待办"),
        isToday,
        done: Boolean(p.done),
        important: Boolean(p.important),
        dueDate: String(p.dueDate || (isToday ? today : "")),
        rolledOver: false,
        todayDate: isToday ? today : "",
        notesHtml: p.notes ? escapeHtml(String(p.notes)) : "",
        createdAt: ts,
        completedAt: p.done ? ts : null,
        sortOrder: 0,
      });
      return;
    }

    if (op.module === "project") {
      const validStatus = ["进行中", "已完成", "已暂停"].includes(String(p.status))
        ? (String(p.status) as ProjectItem["status"])
        : undefined;

      if (op.action === "delete") {
        const target =
          projects.find((x) => x.id === (String(p.projectId || "") || op.targetId)) ||
          projects.find((x) => op.targetName && x.name === op.targetName);
        if (!target) throw new Error(`未找到要删除的项目「${op.targetName}」，请先在下方选择目标`);
        await onDeleteProject(target.id);
        return;
      }
      if (op.action === "update") {
        const existing =
          projects.find((x) => x.id === (String(p.projectId || "") || op.targetId)) ||
          projects.find(
            (x) =>
              (p.projectName && x.name.includes(String(p.projectName))) ||
              (op.targetName && x.name.includes(op.targetName))
          );
        if (!existing) throw new Error(`未找到要修改的项目「${op.targetName}」，请先选择目标`);
        await onSaveProject({
          ...existing,
          name: String(p.name ?? existing.name),
          status: validStatus ?? existing.status,
          deadline: p.deadline !== undefined ? String(p.deadline) : existing.deadline,
          pinned: typeof p.pinned === "boolean" ? p.pinned : existing.pinned,
          accent: p.accent ? String(p.accent) : existing.accent,
          updatedAt: ts,
        });
        return;
      }
      // create project
      await onSaveProject({
        id: uid("proj"),
        name: String(p.name || p.title || op.targetName || op.afterSummary || "新建项目"),
        status: validStatus ?? "进行中",
        pinned: Boolean(p.pinned),
        accent: String(p.accent || "#2D8894"),
        deadline: String(p.deadline || ""),
        infoHtml: p.info ? escapeHtml(String(p.info)) : "",
        summaryHtml: p.summary ? escapeHtml(String(p.summary)) : "",
        createdAt: ts,
        updatedAt: ts,
        sortOrder: projects.length,
        updates: [],
      });
      return;
    }

    if (op.module === "project_update") {
      const projId = String(p.projectId || op.targetId || "");
      const proj =
        projects.find((x) => x.id === projId) ||
        projects.find(
          (x) =>
            (p.projectName && x.name.includes(String(p.projectName))) ||
            (op.targetName && x.name.includes(op.targetName))
        );
      if (!proj) throw new Error(`未找到对应项目，请在预览卡片中选择目标项目`);

      const customTime =
        p.createdAt && String(p.createdAt).trim() ? String(p.createdAt).trim() : undefined;

      if (op.action === "delete") {
        const updId = String(p.updateId || "");
        const targetUpd = proj.updates.find((u) => u.id === updId) || proj.updates[0];
        if (!targetUpd) throw new Error("未找到要删除的更新记录");
        await onDeleteProjectUpdate(proj.id, targetUpd.id);
        return;
      }
      if (op.action === "update") {
        const updId = String(p.updateId || "");
        const targetUpd = proj.updates.find((u) => u.id === updId) || proj.updates[0];
        if (!targetUpd) throw new Error("未找到要修改的更新记录");
        await onEditProjectUpdate(
          proj.id,
          targetUpd.id,
          String(p.content || op.afterSummary || targetUpd.content),
          String(p.deadlineChange ?? targetUpd.deadlineChange),
          targetUpd.imagesJson || "[]",
          customTime
        );
        return;
      }
      await onAddProjectUpdate(
        proj.id,
        String(p.content || op.afterSummary || ""),
        String(p.deadlineChange || ""),
        "[]",
        customTime
      );
      return;
    }

    if (op.module === "project_info" || op.module === "project_summary") {
      const projId = String(p.projectId || op.targetId || "");
      const proj =
        projects.find((x) => x.id === projId) ||
        projects.find(
          (x) =>
            (p.projectName && x.name.includes(String(p.projectName))) ||
            (op.targetName && x.name.includes(op.targetName))
        );
      if (!proj) throw new Error("未找到对应项目，请先在卡片中选择目标项目");

      const field = op.module === "project_info" ? "infoHtml" : "summaryHtml";
      const cur = proj[field] || "";
      const content = String(p.content || op.afterSummary || "");
      const mode = String(p.mode || (op.action === "delete" ? "remove_text" : "append"));

      let nextHtml = cur;
      if (mode === "replace") {
        nextHtml = escapeHtml(content);
      } else if (mode === "remove_text") {
        nextHtml = content ? cur.split(content).join("") : "";
      } else {
        nextHtml = cur ? `${cur}<p>${escapeHtml(content)}</p>` : `<p>${escapeHtml(content)}</p>`;
      }
      await onSaveProject({ ...proj, [field]: nextHtml, updatedAt: ts });
      return;
    }

    if (op.module === "quick") {
      const validColor = ["blue", "green", "teal", "purple", "amber", "rose"].includes(
        String(p.colorId)
      )
        ? String(p.colorId)
        : undefined;

      if (op.action === "delete") {
        const target =
          quickItems.find((q) => q.id === op.targetId) ||
          quickItems.find((q) => op.targetName && q.name === op.targetName);
        if (!target) throw new Error("未找到要删除的快捷入口");
        await onDeleteQuickItem(target.id);
        return;
      }
      if (op.action === "update") {
        const existing =
          quickItems.find((q) => q.id === op.targetId) ||
          quickItems.find((q) => op.targetName && q.name === op.targetName);
        if (!existing) throw new Error("未找到要修改的快捷入口");
        await onSaveQuickItem({
          ...existing,
          name: String(p.name ?? existing.name),
          category: (p.category as QuickCategory) || existing.category,
          target: String(p.target ?? existing.target),
          badge: String(p.badge ?? existing.badge),
          colorId: validColor ?? existing.colorId,
        });
        return;
      }
      const name = String(p.name || op.targetName || "新快捷入口");
      await onSaveQuickItem({
        id: uid("quick"),
        name,
        category: (["软件", "文件夹", "网址", "命令/常用语"].includes(String(p.category))
          ? String(p.category)
          : "网址") as QuickCategory,
        target: String(p.target || op.afterSummary || ""),
        badge: String(p.badge || name.slice(0, 2)),
        colorId: validColor ?? "amber",
        shortcut: "",
        sortOrder: quickItems.length,
      });
      return;
    }

    if (op.module === "setting") {
      await onApplyAiSetting(p);
      return;
    }

    if (op.module === "memo") {
      if (op.action === "delete") {
        const target =
          memos.find((m) => m.id === op.targetId) ||
          memos.find((m) => op.targetName && m.title === op.targetName);
        if (!target) throw new Error("未找到要删除的备忘");
        await onDeleteMemo(target.id);
        return;
      }
      if (op.action === "update") {
        const existing =
          memos.find((m) => m.id === op.targetId) ||
          memos.find((m) => op.targetName && m.title === op.targetName);
        if (!existing) throw new Error("未找到要修改的备忘");
        await onSaveMemo({
          ...existing,
          title: String(p.title ?? existing.title),
          contentHtml:
            p.content !== undefined ? escapeHtml(String(p.content)) : existing.contentHtml,
          updatedAt: ts,
        });
        return;
      }
      await onSaveMemo({
        id: uid("memo"),
        title: String(p.title || op.targetName || "AI 备忘"),
        contentHtml: escapeHtml(String(p.content || op.afterSummary || "")),
        pinned: false,
        accent: "#7561AC",
        createdAt: ts,
        updatedAt: ts,
      });
    }
  };

  const executeOpsForMessage = async (msgId: string, onlySelected: boolean) => {
    const msg = messages.find((m) => m.id === msgId);
    if (!msg || !msg.operations) return;

    const toRun = msg.operations.filter(
      (op) => op.status !== "executed" && (!onlySelected || op.selected)
    );
    if (toRun.length === 0) {
      onToast("请先勾选至少一项待确认操作");
      return;
    }

    let okCount = 0;
    let failCount = 0;

    const updatedOps = [...msg.operations];
    for (let i = 0; i < updatedOps.length; i++) {
      const op = updatedOps[i];
      if (op.status === "executed") continue;
      if (onlySelected && !op.selected) continue;
      try {
        await executeSingleOp(op);
        updatedOps[i] = { ...op, status: "executed", errorMsg: undefined };
        okCount += 1;
      } catch (err) {
        updatedOps[i] = { ...op, status: "failed", errorMsg: String(err) };
        failCount += 1;
      }
    }

    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, operations: updatedOps } : m))
    );

    if (failCount === 0) {
      onToast(`已确认并执行 ${okCount} 项操作 ✓`);
    } else {
      onToast(`已执行 ${okCount} 项，${failCount} 项失败（可修正后重试）`);
    }
  };

  const updateOpInMsg = (msgId: string, opId: string, patch: Partial<AiOperation>) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.operations
          ? {
              ...m,
              operations: m.operations.map((op) =>
                op.opId === opId ? { ...op, ...patch } : op
              ),
            }
          : m
      )
    );
  };

  const removeOpInMsg = (msgId: string, opId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.operations
          ? { ...m, operations: m.operations.filter((op) => op.opId !== opId) }
          : m
      )
    );
  };

  const cancelAllOpsInMsg = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.operations
          ? { ...m, operations: m.operations.filter((op) => op.status === "executed") }
          : m
      )
    );
    onToast("已取消全部待确认操作");
  };

  const handleSaveConfig = async () => {
    await saveAiConfig(configDraft);
    setConfig(configDraft);
    setUseWeb(configDraft.enableWebSearch);
    setUseLocal(configDraft.enableLocalQuery);
    setShowConfigModal(false);
    setTestResult(null);
    setTavilyTestResult(null);
    onToast("AI 配置已保存（所有 API Key 仅保存在本机，不随备份导出）");
  };

  const handleTestConn = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testAiConnection(configDraft);
    setTestResult({ ok: res.ok, message: res.message });
    setTesting(false);
  };

  const handleTestTavily = async () => {
    setTestingTavily(true);
    setTavilyTestResult(null);
    const res = await testTavilySearch(configDraft.tavilyApiKey);
    setTavilyTestResult({ ok: res.ok, message: res.message });
    setTestingTavily(false);
  };

  const handleConfirmQuickSave = async () => {
    if (!quickSaveModal) return;
    const ts = nowStr();
    if (quickSaveModal.kind === "todo") {
      await onSaveTodo({
        id: uid("todo"),
        title: quickSaveModal.title.trim() || "AI 生成待办",
        isToday: true,
        done: false,
        important: false,
        dueDate: quickSaveModal.date || todayStr(),
        rolledOver: false,
        todayDate: todayStr(),
        notesHtml: escapeHtml(quickSaveModal.content),
        createdAt: ts,
        completedAt: null,
        sortOrder: 0,
      });
      onToast("已确认转为今日待办 ✓");
    } else if (quickSaveModal.kind === "event") {
      await onSaveEvent({
        id: uid("ev"),
        title: quickSaveModal.title.trim() || "AI 生成日程",
        date: quickSaveModal.date || todayStr(),
        startTime: quickSaveModal.startTime || "14:00",
        endTime: quickSaveModal.endTime || "15:00",
        location: "",
        notesHtml: escapeHtml(quickSaveModal.content),
        repeatRule: "none",
        done: false,
        createdAt: ts,
        updatedAt: ts,
      });
      onToast("已确认转为日程 ✓");
    } else if (quickSaveModal.kind === "project_update") {
      if (!quickSaveModal.projectId) {
        onToast("请选择目标项目");
        return;
      }
      await onAddProjectUpdate(quickSaveModal.projectId, quickSaveModal.content, "", "[]");
      onToast("已确认保存为项目更新 ✓");
    } else if (quickSaveModal.kind === "project_summary") {
      const proj = projects.find((p) => p.id === quickSaveModal.projectId);
      if (!proj) {
        onToast("请选择目标项目");
        return;
      }
      const next = proj.summaryHtml
        ? `${proj.summaryHtml}<p>${escapeHtml(quickSaveModal.content)}</p>`
        : `<p>${escapeHtml(quickSaveModal.content)}</p>`;
      await onSaveProject({ ...proj, summaryHtml: next, updatedAt: ts });
      onToast("已追加到项目「总结&备注」✓");
    } else if (quickSaveModal.kind === "memo") {
      await onSaveMemo({
        id: uid("memo"),
        title: quickSaveModal.title.trim() || "AI 整理记录",
        contentHtml: escapeHtml(quickSaveModal.content),
        pinned: false,
        accent: "#7561AC",
        createdAt: ts,
        updatedAt: ts,
      });
      onToast("已保存为本地备忘（可随时让 AI 检索）✓");
    }
    setQuickSaveModal(null);
  };

  const actionStyle = (action: AiOperation["action"]) => {
    if (action === "delete")
      return { label: "删除", bg: "var(--sd-tint-danger)", color: "var(--sd-danger)", bd: "var(--sd-danger)" };
    if (action === "update")
      return { label: "修改", bg: "var(--sd-tint-cal)", color: "var(--sd-cal)", bd: "var(--sd-cal)" };
    return { label: "新增", bg: "var(--sd-tint-todo)", color: "var(--sd-todo)", bd: "var(--sd-todo)" };
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Top Controls Bar */}
      <div
        className="shrink-0 px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{ borderColor: "var(--sd-border)" }}
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setUseLocal((v) => !v)}
            className="px-2.5 py-1 rounded-full border font-medium flex items-center gap-1 cursor-pointer transition-colors"
            style={
              useLocal
                ? { background: "var(--sd-tint-memo)", borderColor: "var(--sd-memo)", color: "var(--sd-memo)" }
                : { background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }
            }
          >
            <Database className="w-3.5 h-3.5" /> 本地数据
          </button>
          <button
            type="button"
            onClick={() => setUseWeb((v) => !v)}
            title={
              config.tavilyApiKey.trim()
                ? "已配置 Tavily Search API（basic 模式，1 credit/次）"
                : "未配置 Tavily Key，将使用公开搜索（可在 API 设置中配置 Tavily）"
            }
            className="px-2.5 py-1 rounded-full border font-medium flex items-center gap-1 cursor-pointer transition-colors"
            style={
              useWeb
                ? { background: "var(--sd-tint-cal)", borderColor: "var(--sd-cal)", color: "var(--sd-cal)" }
                : { background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }
            }
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{config.tavilyApiKey.trim() ? "联网 (Tavily)" : "联网查询"}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="px-2 py-1 rounded-lg border hover:opacity-80 cursor-pointer"
              style={{ borderColor: "var(--sd-border)", background: "var(--sd-card)", color: "var(--sd-text-3)" }}
            >
              清空
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setConfigDraft(config);
              setTestResult(null);
              setTavilyTestResult(null);
              setShowConfigModal(true);
            }}
            className="px-2.5 py-1 rounded-lg border font-medium flex items-center gap-1 hover:opacity-85 cursor-pointer"
            style={{
              borderColor: config.apiKey ? "var(--sd-border)" : "var(--sd-warn)",
              background: config.apiKey ? "var(--sd-card)" : "var(--sd-tint-warn)",
              color: config.apiKey ? "var(--sd-text-2)" : "var(--sd-warn)",
            }}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{config.apiKey ? "API 设置" : "先配置 API"}</span>
          </button>
        </div>
      </div>

      {/* Chat & Operation Preview Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3.5 space-y-3.5">
        {messages.length === 0 ? (
          <div className="space-y-3 pt-2">
            <div
              className="rounded-2xl border p-4 space-y-2 text-xs"
              style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
            >
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="w-4 h-4" style={{ color: "var(--sd-memo)" }} />
                <span>AI 工作助手（安全预览 · 确认后才执行）</span>
              </div>
              <p className="leading-relaxed" style={{ color: "var(--sd-text-2)" }}>
                可直接粘贴聊天记录、按 <kbd className="px-1 py-0.5 rounded border">Ctrl+V</kbd> 粘贴多张截图或输入指令。AI 会先生成「新增 / 修改 / 删除」预览卡片，经你勾选确认后才会写入本地数据。
              </p>
              <div className="grid grid-cols-1 gap-1.5 pt-1">
                {[
                  "我今天有什么安排和未完成待办？",
                  "把明天下午 2 点部门周会改成 3 点，并加一条发会议纪要的今日待办",
                  "帮我看看当前各项目的截止日期和最近一次更新",
                  "2027 年春节法定放假和调休安排是什么？",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setPrompt(sample)}
                    className="text-left px-3 py-2 rounded-xl border hover:opacity-85 cursor-pointer transition-colors"
                    style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
                  >
                    “{sample}”
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="space-y-2">
              {msg.role === "user" ? (
                <div className="flex justify-end">
                  <div
                    className="max-w-[90%] rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-xs space-y-2 border select-text"
                    style={{
                      background: "var(--sd-tint-memo)",
                      borderColor: "var(--sd-tab-memo-bd)",
                      color: "var(--sd-text)",
                    }}
                  >
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
                    {msg.images && msg.images.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.images.map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt={`上传图 ${i + 1}`}
                            onClick={() => onPreviewImage(src, `已发送图片 ${i + 1}`)}
                            className="w-16 h-16 object-cover rounded-lg border cursor-zoom-in"
                            style={{ borderColor: "var(--sd-border)" }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  className="rounded-2xl border p-3.5 space-y-3 text-xs select-text"
                  style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
                >
                  {/* Error State with Retry */}
                  {msg.error ? (
                    <div className="space-y-2">
                      <div
                        className="p-2.5 rounded-xl border flex items-start gap-2"
                        style={{
                          background: "var(--sd-tint-danger)",
                          borderColor: "var(--sd-danger)",
                          color: "var(--sd-danger)",
                        }}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="flex-1 break-words">{msg.error}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSend()}
                          className="px-2.5 py-1 rounded-lg border flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> 重试
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowConfigModal(true)}
                          className="px-2.5 py-1 rounded-lg border cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
                        >
                          检查 API 设置
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Web Search Indicator & Sources */}
                      {msg.usedWebSearch && (
                        <div
                          className="rounded-xl border p-2.5 space-y-1.5"
                          style={{ background: "var(--sd-tint-cal)", borderColor: "var(--sd-tab-cal-bd)" }}
                        >
                          <div className="font-semibold flex items-center gap-1.5" style={{ color: "var(--sd-cal)" }}>
                            <Globe className="w-3.5 h-3.5" />
                            <span>
                              已使用联网查询（
                              {msg.webSearchProvider === "tavily" ? "Tavily 搜索" : "公开搜索"} ·
                              参考来源）
                            </span>
                          </div>
                          {msg.factSummary && (
                            <div className="leading-relaxed" style={{ color: "var(--sd-text-2)" }}>
                              <strong>事实摘要：</strong>
                              {msg.factSummary}
                            </div>
                          )}
                          {msg.sources && msg.sources.length > 0 && (
                            <div className="space-y-1 pt-0.5">
                              {msg.sources.map((s, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => void openExternalUrl(s.url)}
                                  className="w-full text-left flex items-center gap-1.5 hover:underline cursor-pointer truncate"
                                  style={{ color: "var(--sd-cal)" }}
                                >
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    [{idx + 1}] {s.title}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {msg.webSearchError && (
                        <div
                          className="px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2"
                          style={{
                            background: "var(--sd-tint-warn)",
                            borderColor: "var(--sd-warn)",
                            color: "var(--sd-warn)",
                          }}
                        >
                          <span>联网查询提示：{msg.webSearchError}</span>
                        </div>
                      )}

                      {/* Model Summary / Answer */}
                      <div className="space-y-1">
                        {msg.usedWebSearch && (
                          <div className="font-semibold" style={{ color: "var(--sd-text-3)" }}>
                            AI 整理总结：
                          </div>
                        )}
                        <div className="whitespace-pre-wrap leading-relaxed text-sm" style={{ color: "var(--sd-text)" }}>
                          {msg.text}
                        </div>
                      </div>

                      {/* Ambiguous target clarification prompt */}
                      {msg.clarification && (
                        <div
                          className="p-2.5 rounded-xl border"
                          style={{
                            background: "var(--sd-tint-warn)",
                            borderColor: "var(--sd-warn)",
                            color: "var(--sd-warn)",
                          }}
                        >
                          <strong>需补充确认：</strong>
                          {msg.clarification}
                        </div>
                      )}

                      {/* Structured Operation Preview Cards */}
                      {msg.operations && msg.operations.length > 0 && (
                        <div className="space-y-2.5 pt-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold" style={{ color: "var(--sd-text-2)" }}>
                              操作预览（勾选并确认后才会执行）
                            </span>
                            <span style={{ color: "var(--sd-text-3)" }}>
                              共 {msg.operations.length} 项
                            </span>
                          </div>

                          {msg.operations.map((op) => {
                            const st = actionStyle(op.action);
                            const isDelete = op.action === "delete";
                            const candidates = getCandidateTargets(op);
                            const needsPicker =
                              op.status !== "executed" &&
                              op.module !== "setting" &&
                              ((op.action !== "create" && !op.targetId) ||
                                ((op.module === "project_update" ||
                                  op.module === "project_info" ||
                                  op.module === "project_summary") &&
                                  !projects.some((p) => p.id === (op.payload?.projectId || op.targetId))));

                            return (
                              <div
                                key={op.opId}
                                className="rounded-xl border p-3 space-y-2"
                                style={{
                                  background:
                                    op.status === "executed"
                                      ? "var(--sd-bg)"
                                      : isDelete
                                      ? "var(--sd-tint-danger)"
                                      : "var(--sd-bg)",
                                  borderColor:
                                    op.status === "executed"
                                      ? "var(--sd-border)"
                                      : isDelete
                                      ? "var(--sd-danger)"
                                      : "var(--sd-border)",
                                  opacity: op.status === "executed" ? 0.72 : 1,
                                }}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                    {op.status !== "executed" ? (
                                      <input
                                        type="checkbox"
                                        checked={op.selected}
                                        onChange={(e) =>
                                          updateOpInMsg(msg.id, op.opId, {
                                            selected: e.target.checked,
                                          })
                                        }
                                        className="w-4 h-4 cursor-pointer"
                                        style={{ accentColor: st.color }}
                                      />
                                    ) : (
                                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "var(--sd-todo)" }} />
                                    )}
                                    <span
                                      className="px-2 py-0.5 rounded-md font-semibold"
                                      style={{ background: st.bg, color: st.color }}
                                    >
                                      {st.label}
                                      {MODULE_LABELS[op.module]}
                                    </span>
                                    <span className="font-semibold truncate">{op.targetName}</span>
                                    {op.needsStrongConfirm && op.status !== "executed" && (
                                      <span
                                        className="px-1.5 py-0.5 rounded-full text-xs font-medium inline-flex items-center gap-0.5"
                                        style={{ background: "var(--sd-tint-danger)", color: "var(--sd-danger)" }}
                                      >
                                        <AlertTriangle className="w-3 h-3" /> 重点确认
                                      </span>
                                    )}
                                  </div>

                                  {op.status !== "executed" && (
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setEditingOp({ msgId: msg.id, op: { ...op } })}
                                        title="修改 AI 生成的内容"
                                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                                        style={{ color: "var(--sd-text-2)" }}
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => removeOpInMsg(msg.id, op.opId)}
                                        title="移除此条操作"
                                        className="p-1 rounded hover:bg-black/5 cursor-pointer"
                                        style={{ color: "var(--sd-danger)" }}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <div className="space-y-1 pl-5 leading-relaxed">
                                  {op.beforeSummary && (
                                    <div style={{ color: isDelete ? "var(--sd-danger)" : "var(--sd-text-2)" }}>
                                      <strong>{isDelete ? "将删除原内容：" : "修改前："}</strong>
                                      {op.beforeSummary}
                                    </div>
                                  )}
                                  {op.afterSummary && (
                                    <div style={{ color: "var(--sd-text)" }}>
                                      <strong>{op.action === "create" ? "新增内容：" : "修改后："}</strong>
                                      {op.afterSummary}
                                    </div>
                                  )}
                                  {op.impactScope && (
                                    <div style={{ color: "var(--sd-text-3)" }}>
                                      影响范围：{op.impactScope}
                                    </div>
                                  )}

                                  {needsPicker && candidates.length > 0 && (
                                    <div className="pt-1 flex items-center gap-2">
                                      <span style={{ color: "var(--sd-warn)" }}>指定目标：</span>
                                      <select
                                        value={op.targetId}
                                        onChange={(e) =>
                                          updateOpInMsg(msg.id, op.opId, {
                                            targetId: e.target.value,
                                            payload: { ...op.payload, projectId: e.target.value },
                                          })
                                        }
                                        className="flex-1 px-2 py-1 rounded border text-xs"
                                        style={{
                                          background: "var(--sd-card)",
                                          borderColor: "var(--sd-warn)",
                                          color: "var(--sd-text)",
                                        }}
                                      >
                                        <option value="">-- 请选择具体目标 --</option>
                                        {candidates.map((c) => (
                                          <option key={c.id} value={c.id}>
                                            {c.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  )}

                                  {op.status === "executed" && (
                                    <div className="font-medium" style={{ color: "var(--sd-todo)" }}>
                                      状态：已确认并执行
                                    </div>
                                  )}
                                  {op.status === "failed" && op.errorMsg && (
                                    <div style={{ color: "var(--sd-danger)" }}>
                                      执行失败：{op.errorMsg}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          {/* Batch Confirmation Bar */}
                          {msg.operations.some((op) => op.status !== "executed") && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => void executeOpsForMessage(msg.id, true)}
                                className="px-3 py-1.5 rounded-lg text-white font-medium flex items-center gap-1 cursor-pointer hover:opacity-90"
                                style={{ background: "var(--sd-memo)" }}
                              >
                                <Check className="w-3.5 h-3.5" />
                                确认执行选中项 (
                                {msg.operations.filter((o) => o.selected && o.status !== "executed").length})
                              </button>
                              <button
                                type="button"
                                onClick={() => void executeOpsForMessage(msg.id, false)}
                                className="px-3 py-1.5 rounded-lg border font-medium cursor-pointer hover:opacity-85"
                                style={{
                                  borderColor: "var(--sd-memo)",
                                  background: "var(--sd-tint-memo)",
                                  color: "var(--sd-memo)",
                                }}
                              >
                                全部确认执行
                              </button>
                              <button
                                type="button"
                                onClick={() => cancelAllOpsInMsg(msg.id)}
                                className="px-2.5 py-1.5 rounded-lg border cursor-pointer hover:opacity-80"
                                style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                              >
                                取消全部
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Post-Answer Quick Actions (Require Confirmation!) */}
                      <div
                        className="pt-2 border-t flex flex-wrap items-center gap-1.5"
                        style={{ borderColor: "var(--sd-border-subtle)" }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(msg.text);
                            onToast("已复制回答");
                          }}
                          className="px-2 py-1 rounded-md border flex items-center gap-1 hover:opacity-80 cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
                        >
                          <Copy className="w-3 h-3" /> 复制回答
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setQuickSaveModal({
                              kind: "todo",
                              title: msg.text.split("\n")[0].slice(0, 40),
                              content: msg.text,
                              date: todayStr(),
                              startTime: "14:00",
                              endTime: "15:00",
                              projectId: projects[0]?.id || "",
                            })
                          }
                          className="px-2 py-1 rounded-md border flex items-center gap-1 hover:opacity-80 cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", color: "var(--sd-todo)" }}
                        >
                          <CheckSquare className="w-3 h-3" /> 转待办
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setQuickSaveModal({
                              kind: "event",
                              title: msg.text.split("\n")[0].slice(0, 40),
                              content: msg.text,
                              date: todayStr(),
                              startTime: "14:00",
                              endTime: "15:00",
                              projectId: projects[0]?.id || "",
                            })
                          }
                          className="px-2 py-1 rounded-md border flex items-center gap-1 hover:opacity-80 cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", color: "var(--sd-cal)" }}
                        >
                          <CalendarPlus className="w-3 h-3" /> 转日程
                        </button>
                        {projects.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setQuickSaveModal({
                                kind: "project_update",
                                title: "",
                                content: msg.text,
                                date: todayStr(),
                                startTime: "14:00",
                                endTime: "15:00",
                                projectId: projects[0].id,
                              })
                            }
                            className="px-2 py-1 rounded-md border flex items-center gap-1 hover:opacity-80 cursor-pointer"
                            style={{ borderColor: "var(--sd-border)", color: "var(--sd-proj)" }}
                          >
                            <FolderPlus className="w-3 h-3" /> 存为项目更新
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setQuickSaveModal({
                              kind: projects.length > 0 ? "project_summary" : "memo",
                              title: msg.text.split("\n")[0].slice(0, 40),
                              content: msg.text,
                              date: todayStr(),
                              startTime: "14:00",
                              endTime: "15:00",
                              projectId: projects[0]?.id || "",
                            })
                          }
                          className="px-2 py-1 rounded-md border flex items-center gap-1 hover:opacity-80 cursor-pointer"
                          style={{ borderColor: "var(--sd-border)", color: "var(--sd-memo)" }}
                        >
                          存为备注
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          ))
        )}

        {sending && (
          <div
            className="rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text-2)" }}
          >
            <Loader2 className="w-4 h-4 animate-spin" style={{ color: "var(--sd-memo)" }} />
            <span>正在分析内容并生成操作预览…</span>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Multimodal Input Composer */}
      <div
        className="shrink-0 p-3 border-t space-y-2"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
      >
        {pendingImages.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            {pendingImages.map((src, idx) => (
              <div key={idx} className="relative group">
                <img
                  src={src}
                  alt={`待识别图 ${idx + 1}`}
                  onClick={() => onPreviewImage(src, `待发送图片 ${idx + 1}`)}
                  className="w-14 h-14 object-cover rounded-lg border cursor-zoom-in"
                  style={{ borderColor: "var(--sd-border)" }}
                />
                <button
                  type="button"
                  onClick={() => setPendingImages((prev) => prev.filter((_, i) => i !== idx))}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full text-white flex items-center justify-center text-xs cursor-pointer"
                  style={{ background: "var(--sd-danger)" }}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <div className="flex-1 flex flex-col gap-1.5">
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="输入指令、粘贴聊天记录，或 Ctrl+V 粘贴多张截图…（Enter 发送，Shift+Enter 换行）"
              className="w-full px-3 py-2 rounded-xl border text-xs leading-relaxed outline-none resize-none"
              style={{
                background: "var(--sd-input-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text)",
              }}
            />
          </div>

          <div className="flex flex-col gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="上传一张或多张图片"
              className="w-9 h-8 rounded-xl border flex items-center justify-center hover:opacity-80 cursor-pointer"
              style={{
                background: "var(--sd-bg)",
                borderColor: "var(--sd-border)",
                color: "var(--sd-text-2)",
              }}
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={sending || (!prompt.trim() && pendingImages.length === 0)}
              onClick={() => void handleSend()}
              title="发送给 AI（Enter 发送，Shift+Enter 换行）"
              className="w-9 h-8 rounded-xl text-white flex items-center justify-center disabled:opacity-45 cursor-pointer hover:opacity-90"
              style={{ background: "var(--sd-memo)" }}
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            if (files.length) void readImageFiles(files);
            e.target.value = "";
          }}
        />
      </div>

      {/* API Settings Modal */}
      {showConfigModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConfigModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
        >
          <div
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl max-h-[90vh] overflow-y-auto sd-scroll"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
          >
            <h3 className="text-base font-semibold mb-1">AI 助手 API 设置</h3>
            <p className="text-xs mb-3" style={{ color: "var(--sd-text-3)" }}>
              兼容所有 OpenAI 格式接口，并支持独立接入 Tavily 联网搜索。所有 Key 仅保存在本机，绝不写入备份包、源码或日志。
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1.5 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  常用厂商快捷填充
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {API_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() =>
                        setConfigDraft((prev) => ({
                          ...prev,
                          apiUrl: preset.url,
                          model: preset.model,
                          supportsVision: preset.vision,
                        }))
                      }
                      className="px-2 py-1 rounded-lg border hover:opacity-80 cursor-pointer"
                      style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  模型 API 地址（Base URL）
                </label>
                <input
                  type="text"
                  value={configDraft.apiUrl}
                  onChange={(e) => setConfigDraft({ ...configDraft, apiUrl: e.target.value })}
                  placeholder="https://openrouter.ai/api/v1"
                  className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
                  style={{
                    background: "var(--sd-input-bg)",
                    borderColor: "var(--sd-border)",
                    color: "var(--sd-text)",
                  }}
                />
              </div>

              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  模型 API Key（仅存本机）
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type={showApiKey ? "text" : "password"}
                    value={configDraft.apiKey}
                    onChange={(e) => setConfigDraft({ ...configDraft, apiKey: e.target.value })}
                    placeholder="sk-or-v1-... / sk-..."
                    className="flex-1 px-3 py-2 rounded-lg border text-xs outline-none"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((s) => !s)}
                    className="p-2 rounded-lg border cursor-pointer"
                    style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
                  >
                    {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  模型名称
                </label>
                <input
                  type="text"
                  value={configDraft.model}
                  onChange={(e) => setConfigDraft({ ...configDraft, model: e.target.value })}
                  placeholder="例如：nvidia/nemotron-3-super-120b-a12b:free / deepseek-chat"
                  className="w-full px-3 py-2 rounded-lg border text-xs outline-none"
                  style={{
                    background: "var(--sd-input-bg)",
                    borderColor: "var(--sd-border)",
                    color: "var(--sd-text)",
                  }}
                />
              </div>

              {/* Independent Tavily Web Search API Section */}
              <div
                className="rounded-xl border p-3 space-y-2"
                style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium flex items-center gap-1.5" style={{ color: "var(--sd-cal)" }}>
                    <Globe className="w-3.5 h-3.5" />
                    Tavily 联网搜索 API Key（独立可选）
                  </label>
                  <button
                    type="button"
                    disabled={testingTavily}
                    onClick={() => void handleTestTavily()}
                    className="px-2 py-1 rounded-lg border font-medium flex items-center gap-1 cursor-pointer hover:opacity-85 disabled:opacity-50"
                    style={{
                      borderColor: "var(--sd-cal)",
                      background: "var(--sd-tint-cal)",
                      color: "var(--sd-cal)",
                    }}
                  >
                    {testingTavily && <Loader2 className="w-3 h-3 animate-spin" />}
                    测试 Tavily
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type={showTavilyKey ? "text" : "password"}
                    value={configDraft.tavilyApiKey}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, tavilyApiKey: e.target.value })
                    }
                    placeholder="tvly-dev-...（留空则使用默认公开搜索）"
                    className="flex-1 px-3 py-1.5 rounded-lg border text-xs outline-none"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowTavilyKey((s) => !s)}
                    className="p-1.5 rounded-lg border cursor-pointer"
                    style={{ borderColor: "var(--sd-border)", background: "var(--sd-card)" }}
                  >
                    {showTavilyKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--sd-text-3)" }}>
                  为无内置联网能力的模型补齐实时搜索。已锁定 <code>basic</code> 模式（每次仅扣 1 credit，绝不开启{" "}
                  <code>auto_parameters</code>）；若搜索失败将自动降级为模型直接回答。
                </p>
                {tavilyTestResult && (
                  <div
                    className="px-2.5 py-1.5 rounded-lg border text-[11px]"
                    style={{
                      background: tavilyTestResult.ok ? "var(--sd-tint-todo)" : "var(--sd-tint-danger)",
                      borderColor: tavilyTestResult.ok ? "var(--sd-todo)" : "var(--sd-danger)",
                      color: tavilyTestResult.ok ? "var(--sd-todo)" : "var(--sd-danger)",
                    }}
                  >
                    {tavilyTestResult.message}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center justify-between cursor-pointer">
                  <span>当前模型支持图片识别（视觉能力）</span>
                  <input
                    type="checkbox"
                    checked={configDraft.supportsVision}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, supportsVision: e.target.checked })
                    }
                    style={{ accentColor: "var(--sd-memo)" }}
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>默认开启联网查询</span>
                  <input
                    type="checkbox"
                    checked={configDraft.enableWebSearch}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, enableWebSearch: e.target.checked })
                    }
                    style={{ accentColor: "var(--sd-cal)" }}
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>默认开启本地数据查询</span>
                  <input
                    type="checkbox"
                    checked={configDraft.enableLocalQuery}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, enableLocalQuery: e.target.checked })
                    }
                    style={{ accentColor: "var(--sd-memo)" }}
                  />
                </label>
              </div>

              {testResult && (
                <div
                  className="px-3 py-2 rounded-lg border"
                  style={{
                    background: testResult.ok ? "var(--sd-tint-todo)" : "var(--sd-tint-danger)",
                    borderColor: testResult.ok ? "var(--sd-todo)" : "var(--sd-danger)",
                    color: testResult.ok ? "var(--sd-todo)" : "var(--sd-danger)",
                  }}
                >
                  {testResult.message}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTestConn()}
                  className="px-3 py-1.5 rounded-lg border font-medium flex items-center gap-1.5 cursor-pointer hover:opacity-85 disabled:opacity-50"
                  style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
                >
                  {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  测试模型连接
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowConfigModal(false)}
                    className="px-3 py-1.5 rounded-lg border cursor-pointer"
                    style={{ borderColor: "var(--sd-border)" }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveConfig()}
                    className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
                    style={{ background: "var(--sd-memo)" }}
                  >
                    保存配置
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Single AI Operation Modal */}
      {editingOp && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingOp(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
        >
          <div
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
          >
            <h3 className="text-base font-semibold mb-3">
              修改操作预览（{MODULE_LABELS[editingOp.op.module]}）
            </h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  操作对象名称
                </label>
                <input
                  type="text"
                  value={editingOp.op.targetName}
                  onChange={(e) =>
                    setEditingOp({
                      ...editingOp,
                      op: {
                        ...editingOp.op,
                        targetName: e.target.value,
                        payload: {
                          ...editingOp.op.payload,
                          title: e.target.value,
                          name: e.target.value,
                        },
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border text-sm"
                  style={{
                    background: "var(--sd-input-bg)",
                    borderColor: "var(--sd-border)",
                    color: "var(--sd-text)",
                  }}
                />
              </div>

              {(editingOp.op.module === "event" || editingOp.op.module === "todo") && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                      日期
                    </label>
                    <input
                      type="date"
                      value={String(
                        editingOp.op.payload.date || editingOp.op.payload.dueDate || ""
                      )}
                      onChange={(e) =>
                        setEditingOp({
                          ...editingOp,
                          op: {
                            ...editingOp.op,
                            payload: {
                              ...editingOp.op.payload,
                              date: e.target.value,
                              dueDate: e.target.value,
                            },
                          },
                        })
                      }
                      className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                  {editingOp.op.module === "event" && (
                    <>
                      <div>
                        <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                          开始
                        </label>
                        <input
                          type="time"
                          value={String(editingOp.op.payload.startTime || "14:00")}
                          onChange={(e) =>
                            setEditingOp({
                              ...editingOp,
                              op: {
                                ...editingOp.op,
                                payload: { ...editingOp.op.payload, startTime: e.target.value },
                              },
                            })
                          }
                          className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                          style={{
                            background: "var(--sd-input-bg)",
                            borderColor: "var(--sd-border)",
                            color: "var(--sd-text)",
                          }}
                        />
                      </div>
                      <div>
                        <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                          结束
                        </label>
                        <input
                          type="time"
                          value={String(editingOp.op.payload.endTime || "15:00")}
                          onChange={(e) =>
                            setEditingOp({
                              ...editingOp,
                              op: {
                                ...editingOp.op,
                                payload: { ...editingOp.op.payload, endTime: e.target.value },
                              },
                            })
                          }
                          className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                          style={{
                            background: "var(--sd-input-bg)",
                            borderColor: "var(--sd-border)",
                            color: "var(--sd-text)",
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              {editingOp.op.module === "project" && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                      项目状态
                    </label>
                    <select
                      value={String(editingOp.op.payload.status || "进行中")}
                      onChange={(e) =>
                        setEditingOp({
                          ...editingOp,
                          op: {
                            ...editingOp.op,
                            payload: { ...editingOp.op.payload, status: e.target.value },
                          },
                        })
                      }
                      className="w-full px-2 py-1.5 rounded-lg border text-xs"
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
                    <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                      截止日期
                    </label>
                    <input
                      type="date"
                      value={String(editingOp.op.payload.deadline || "")}
                      onChange={(e) =>
                        setEditingOp({
                          ...editingOp,
                          op: {
                            ...editingOp.op,
                            payload: { ...editingOp.op.payload, deadline: e.target.value },
                          },
                        })
                      }
                      className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                </div>
              )}

              {editingOp.op.module === "project_update" && (
                <div>
                  <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                    更新时间（留空自动填当前时间，格式 YYYY-MM-DD HH:MM）
                  </label>
                  <input
                    type="text"
                    value={String(editingOp.op.payload.createdAt || "")}
                    onChange={(e) =>
                      setEditingOp({
                        ...editingOp,
                        op: {
                          ...editingOp.op,
                          payload: { ...editingOp.op.payload, createdAt: e.target.value },
                        },
                      })
                    }
                    placeholder="例如：2026-12-29 14:30"
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs tabular"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                </div>
              )}

              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  内容 / 备注摘要
                </label>
                <textarea
                  rows={3}
                  value={String(
                    editingOp.op.payload.content ??
                      editingOp.op.payload.notes ??
                      editingOp.op.afterSummary
                  )}
                  onChange={(e) =>
                    setEditingOp({
                      ...editingOp,
                      op: {
                        ...editingOp.op,
                        afterSummary: e.target.value,
                        payload: {
                          ...editingOp.op.payload,
                          content: e.target.value,
                          notes: e.target.value,
                        },
                      },
                    })
                  }
                  className="w-full p-2.5 rounded-lg border text-xs"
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
                  onClick={() => setEditingOp(null)}
                  className="px-3 py-1.5 rounded-lg border cursor-pointer"
                  style={{ borderColor: "var(--sd-border)" }}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateOpInMsg(editingOp.msgId, editingOp.op.opId, editingOp.op);
                    setEditingOp(null);
                    onToast("已修改操作预览");
                  }}
                  className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer"
                  style={{ background: "var(--sd-memo)" }}
                >
                  保存修改
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Save Confirmation Modal for AI Answers */}
      {quickSaveModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickSaveModal(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
        >
          <div
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
          >
            <h3 className="text-base font-semibold mb-3">
              确认保存为
              {quickSaveModal.kind === "todo"
                ? "今日待办"
                : quickSaveModal.kind === "event"
                ? "日程"
                : quickSaveModal.kind === "project_update"
                ? "项目更新"
                : quickSaveModal.kind === "project_summary"
                ? "项目总结&备注"
                : "本地备忘"}
            </h3>

            <div className="space-y-3 text-xs">
              {(quickSaveModal.kind === "todo" ||
                quickSaveModal.kind === "event" ||
                quickSaveModal.kind === "memo") && (
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    标题
                  </label>
                  <input
                    type="text"
                    value={quickSaveModal.title}
                    onChange={(e) => setQuickSaveModal({ ...quickSaveModal, title: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border text-sm"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                </div>
              )}

              {(quickSaveModal.kind === "project_update" ||
                quickSaveModal.kind === "project_summary") && (
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    选择目标项目
                  </label>
                  <select
                    value={quickSaveModal.projectId}
                    onChange={(e) =>
                      setQuickSaveModal({ ...quickSaveModal, projectId: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border text-sm"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(quickSaveModal.kind === "todo" || quickSaveModal.kind === "event") && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                      日期
                    </label>
                    <input
                      type="date"
                      value={quickSaveModal.date}
                      onChange={(e) => setQuickSaveModal({ ...quickSaveModal, date: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                  {quickSaveModal.kind === "event" && (
                    <>
                      <div>
                        <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                          开始
                        </label>
                        <input
                          type="time"
                          value={quickSaveModal.startTime}
                          onChange={(e) =>
                            setQuickSaveModal({ ...quickSaveModal, startTime: e.target.value })
                          }
                          className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                          style={{
                            background: "var(--sd-input-bg)",
                            borderColor: "var(--sd-border)",
                            color: "var(--sd-text)",
                          }}
                        />
                      </div>
                      <div>
                        <label className="block mb-1" style={{ color: "var(--sd-text-2)" }}>
                          结束
                        </label>
                        <input
                          type="time"
                          value={quickSaveModal.endTime}
                          onChange={(e) =>
                            setQuickSaveModal({ ...quickSaveModal, endTime: e.target.value })
                          }
                          className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                          style={{
                            background: "var(--sd-input-bg)",
                            borderColor: "var(--sd-border)",
                            color: "var(--sd-text)",
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  内容（可编辑确认）
                </label>
                <textarea
                  rows={4}
                  value={quickSaveModal.content}
                  onChange={(e) => setQuickSaveModal({ ...quickSaveModal, content: e.target.value })}
                  className="w-full p-2.5 rounded-lg border text-xs"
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
                  onClick={() => setQuickSaveModal(null)}
                  className="px-3.5 py-1.5 rounded-lg border cursor-pointer"
                  style={{ borderColor: "var(--sd-border)" }}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmQuickSave()}
                  className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer"
                  style={{ background: "var(--sd-memo)" }}
                >
                  确认保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
