import React, { useMemo, useState } from "react";
import { Plus, Trash2, MapPin, Repeat, SlidersHorizontal, FolderKanban } from "lucide-react";
import type { CalendarEvent, HolidayItem, ProjectItem, TodoItem } from "../types";
import {
  eventMatchesDate,
  fmtLocalDate,
  formatRepeatRule,
  getMondayOfDate,
  getWeekInfo,
  getYearWeek1Monday,
  nowStr,
  parseWeeklyRuleDays,
  todayStr,
  uid,
  WEEKDAY_NAMES_SHORT,
} from "../api";
import { getLunarInfo } from "../lunar";
import { RichTextEditor } from "../components/RichTextEditor";

interface CalendarModuleProps {
  wideMode: boolean;
  events: CalendarEvent[];
  todos: TodoItem[];
  projects: ProjectItem[];
  holidays: HolidayItem[];
  week1Anchors: Record<string, string>;
  onSaveWeek1Anchors: (anchors: Record<string, string>) => Promise<void>;
  onSaveEvent: (ev: CalendarEvent) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onToggleTodoDone: (id: string) => Promise<void>;
  onOpenProject: (projectId: string) => void;
  onPreviewImage: (src: string, caption?: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onToast: (msg: string) => void;
}

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon..Sun

function getRepeatMode(rule: string): string {
  if (!rule || rule === "none") return "none";
  if (rule === "weekly" || rule.startsWith("weekly:")) return "weekly_custom";
  return rule;
}

export const CalendarModule: React.FC<CalendarModuleProps> = ({
  wideMode,
  events,
  todos,
  projects,
  holidays,
  week1Anchors,
  onSaveWeek1Anchors,
  onSaveEvent,
  onDeleteEvent,
  onToggleTodoDone,
  onOpenProject,
  onPreviewImage,
  onBusyChange,
  onToast,
}) => {
  const today = todayStr();
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [selectedDate, setSelectedDate] = useState(today);
  const [calYear, setCalYear] = useState(() => Number(today.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(() => Number(today.slice(5, 7)));
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [showWeekModal, setShowWeekModal] = useState(false);
  const [calibYear, setCalibYear] = useState<number>(() => Number(today.slice(0, 4)));
  const [calibDraft, setCalibDraft] = useState<Record<string, string>>(week1Anchors);

  React.useEffect(() => {
    onBusyChange?.(Boolean(editingEvent || showWeekModal));
    return () => onBusyChange?.(false);
  }, [editingEvent, showWeekModal, onBusyChange]);

  const holidayMap = useMemo(() => {
    const map = new Map<string, HolidayItem>();
    holidays.forEach((h) => map.set(h.date, h));
    return map;
  }, [holidays]);

  const projectMap = useMemo(() => {
    const map = new Map<string, ProjectItem>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const sortedProjectOptions = useMemo(() => {
    const order = { 进行中: 0, 已暂停: 1, 已完成: 2 };
    return [...projects].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
  }, [projects]);

  const getMarkers = (ds: string) => {
    const evs = events
      .filter((e) => eventMatchesDate(e, ds))
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const tds = todos.filter((t) => t.dueDate === ds && !t.done);
    const prjs = projects.filter(
      (p) =>
        p.deadline === ds ||
        p.updates.some((u) => u.createdAt.slice(0, 10) === ds)
    );
    return { evs, tds, prjs };
  };

  const shift = (delta: number) => {
    if (view === "month") {
      let m = calMonth + delta;
      let y = calYear;
      if (m < 1) {
        m = 12;
        y -= 1;
      } else if (m > 12) {
        m = 1;
        y += 1;
      }
      setCalYear(y);
      setCalMonth(m);
    } else {
      const d = new Date(selectedDate + "T00:00:00");
      d.setDate(d.getDate() + (view === "week" ? delta * 7 : delta));
      const next = fmtLocalDate(d);
      setSelectedDate(next);
      setCalYear(d.getFullYear());
      setCalMonth(d.getMonth() + 1);
    }
  };

  const goToday = () => {
    const t = todayStr();
    setSelectedDate(t);
    setCalYear(Number(t.slice(0, 4)));
    setCalMonth(Number(t.slice(5, 7)));
  };

  const openNewEvent = (dateStr?: string) => {
    const ts = nowStr();
    setEditingEvent({
      id: uid("ev"),
      title: "",
      date: dateStr || selectedDate,
      startTime: "09:30",
      endTime: "10:30",
      location: "",
      notesHtml: "",
      repeatRule: "none",
      projectId: "",
      done: false,
      createdAt: ts,
      updatedAt: ts,
    });
  };

  const handleSaveModal = async () => {
    if (!editingEvent) return;
    if (!editingEvent.title.trim()) {
      onToast("请输入日程标题");
      return;
    }
    await onSaveEvent({ ...editingEvent, title: editingEvent.title.trim(), updatedAt: nowStr() });
    setEditingEvent(null);
    onToast("日程已保存");
  };

  const isExistingEvent = (id: string) => events.some((e) => e.id === id);

  // Month rows (6 weeks x 7 days), each row prefixed with calibrated Week Number!
  const monthRows = useMemo(() => {
    const first = new Date(calYear, calMonth - 1, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(calYear, calMonth - 1, 1 - offset);
    const rows: {
      weekInfo: { year: number; week: number; mondayStr: string };
      days: { date: Date; ds: string; inMonth: boolean; isWeekend: boolean }[];
    }[] = [];

    for (let r = 0; r < 6; r++) {
      const days: { date: Date; ds: string; inMonth: boolean; isWeekend: boolean }[] = [];
      for (let c = 0; c < 7; c++) {
        const d = new Date(start);
        d.setDate(start.getDate() + r * 7 + c);
        const dow = d.getDay();
        days.push({
          date: d,
          ds: fmtLocalDate(d),
          inMonth: d.getMonth() + 1 === calMonth,
          isWeekend: dow === 0 || dow === 6,
        });
      }
      const weekInfo = getWeekInfo(days[0].ds, week1Anchors);
      rows.push({ weekInfo, days });
    }
    return rows;
  }, [calYear, calMonth, week1Anchors]);

  // Workweek only: Monday to Friday (5 workdays, no Saturday/Sunday!)
  const workWeekData = useMemo(() => {
    const mon = getMondayOfDate(selectedDate);
    const names = ["周一", "周二", "周三", "周四", "周五"];
    const days = names.map((label, idx) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + idx);
      return { label, d, ds: fmtLocalDate(d) };
    });
    const weekInfo = getWeekInfo(days[0].ds, week1Anchors);
    return { weekInfo, days };
  }, [selectedDate, week1Anchors]);

  const openCalibrationModal = () => {
    setCalibYear(calYear);
    setCalibDraft({ ...week1Anchors });
    setShowWeekModal(true);
  };

  const shiftCalibWeek1 = (deltaWeeks: number) => {
    const curMon = getYearWeek1Monday(calibYear, calibDraft);
    curMon.setDate(curMon.getDate() + deltaWeeks * 7);
    setCalibDraft((prev) => ({ ...prev, [String(calibYear)]: fmtLocalDate(curMon) }));
  };

  const renderProjectPill = (projectId: string) => {
    if (!projectId) return null;
    const proj = projectMap.get(projectId);
    if (!proj) return null;
    return (
      <button
        type="button"
        onClick={(ev) => {
          ev.stopPropagation();
          onOpenProject(proj.id);
        }}
        title={`点击跳转到项目「${proj.name}」`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium hover:opacity-85 cursor-pointer max-w-full"
        style={{ background: "var(--sd-tint-proj)", color: "var(--sd-proj)" }}
      >
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: proj.accent }} />
        <span className="truncate">{proj.name}</span>
      </button>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Main View Content (Top / Scrollable) */}
      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3.5">
        {view === "month" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <div className="text-base font-semibold tabular">
                  {calYear} 年 {calMonth} 月
                </div>
                {(() => {
                  const midLunar = getLunarInfo(`${calYear}-${String(calMonth).padStart(2, "0")}-15`);
                  return midLunar ? (
                    <span className="text-xs" style={{ color: "var(--sd-text-3)" }}>
                      {midLunar.ganZhiYear}({midLunar.zodiac})
                    </span>
                  ) : null;
                })()}
              </div>
              <div className="flex items-center gap-3 text-xs" style={{ color: "var(--sd-text-3)" }}>
                <span className="flex items-center gap-1">
                  <i className="w-2 h-2 rounded-full inline-block" style={{ background: "var(--sd-cal)" }} />
                  日程
                </span>
                <span className="flex items-center gap-1">
                  <i className="w-2 h-2 rounded-full inline-block" style={{ background: "var(--sd-todo)" }} />
                  待办
                </span>
                <span className="flex items-center gap-1">
                  <i className="w-2 h-2 rounded-full inline-block" style={{ background: "var(--sd-proj)" }} />
                  项目
                </span>
              </div>
            </div>

            {/* Header Row: Week Column + Mon..Sun */}
            <div
              className="grid gap-1 text-center text-xs font-medium pb-1"
              style={{
                gridTemplateColumns: "34px repeat(7, minmax(0, 1fr))",
                color: "var(--sd-text-3)",
              }}
            >
              <span>周</span>
              <span>一</span>
              <span>二</span>
              <span>三</span>
              <span>四</span>
              <span>五</span>
              <span style={{ color: "var(--sd-danger)" }}>六</span>
              <span style={{ color: "var(--sd-danger)" }}>日</span>
            </div>

            {/* 6 Week Rows with Week-Number Badge on the Left of Every Monday + Chinese Lunar */}
            <div className="space-y-1.5">
              {monthRows.map((row) => (
                <div
                  key={row.weekInfo.mondayStr}
                  className="grid gap-1"
                  style={{ gridTemplateColumns: "34px repeat(7, minmax(0, 1fr))" }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(row.weekInfo.mondayStr);
                      setView("week");
                    }}
                    title={`${row.weekInfo.year} 年第 ${row.weekInfo.week} 周（点击切至该周工作日视图）`}
                    className="rounded-lg border flex flex-col items-center justify-center text-xs font-semibold tabular cursor-pointer hover:opacity-85 transition-opacity"
                    style={{
                      background: "var(--sd-tint-cal)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-cal)",
                    }}
                  >
                    <span>W{row.weekInfo.week}</span>
                  </button>

                  {row.days.map((cell) => {
                    const hol = holidayMap.get(cell.ds);
                    const lunar = getLunarInfo(cell.ds);
                    const { evs, tds, prjs } = getMarkers(cell.ds);
                    const isToday = cell.ds === today;
                    const isSelected = cell.ds === selectedDate;
                    return (
                      <div
                        key={cell.ds}
                        title={
                          lunar
                            ? `${cell.ds} · ${lunar.fullText}${lunar.festival ? ` · ${lunar.festival}` : ""}${lunar.solarTerm ? ` · ${lunar.solarTerm}` : ""}`
                            : cell.ds
                        }
                        onClick={() => {
                          setSelectedDate(cell.ds);
                          setView("day");
                        }}
                        className="relative min-h-[72px] p-1.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between hover:opacity-95"
                        style={{
                          background: isSelected
                            ? "var(--sd-tint-cal)"
                            : cell.isWeekend
                            ? "var(--sd-weekend)"
                            : "var(--sd-card)",
                          borderColor: isToday ? "var(--sd-cal)" : "var(--sd-border)",
                          opacity: cell.inMonth ? 1 : 0.45,
                        }}
                      >
                        <div className="flex items-start justify-between gap-0.5">
                          <span
                            className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-semibold tabular shrink-0"
                            style={
                              isToday
                                ? { background: "var(--sd-cal)", color: "#fff" }
                                : { color: "var(--sd-text)" }
                            }
                          >
                            {cell.date.getDate()}
                          </span>
                          {hol && (
                            <span
                              title={hol.fullName}
                              className="px-1 py-0.5 rounded text-[10px] font-semibold leading-none shrink-0"
                              style={{
                                background:
                                  hol.kind === "rest"
                                    ? "var(--sd-tint-danger)"
                                    : "var(--sd-tint-warn)",
                                color: hol.kind === "rest" ? "var(--sd-danger)" : "var(--sd-warn)",
                              }}
                            >
                              {hol.kind === "rest" ? "休" : "班"}
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 space-y-0.5">
                          {/* Chinese Lunar / Traditional Festival / Solar Term */}
                          {lunar && (
                            <div
                              className="text-[10px] truncate leading-tight"
                              style={{
                                color: hol
                                  ? hol.kind === "rest"
                                    ? "var(--sd-danger)"
                                    : "var(--sd-warn)"
                                  : lunar.festival
                                  ? "var(--sd-danger)"
                                  : lunar.solarTerm
                                  ? "var(--sd-cal)"
                                  : "var(--sd-text-3)",
                                fontWeight: lunar.isHighlight || lunar.lunarDay === 1 ? 600 : 400,
                              }}
                            >
                              {hol ? `${hol.name}·${lunar.shortText}` : lunar.shortText}
                            </div>
                          )}

                          <div className="flex items-center gap-1 flex-wrap pt-0.5">
                            {evs.length > 0 && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ background: "var(--sd-cal)" }}
                                title={`${evs.length} 条日程`}
                              />
                            )}
                            {tds.length > 0 && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ background: "var(--sd-todo)" }}
                                title={`${tds.length} 条待办截止`}
                              />
                            )}
                            {prjs.length > 0 && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ background: "var(--sd-proj)" }}
                                title={`${prjs.length} 个项目节点`}
                              />
                            )}
                            {wideMode && evs[0] && (
                              <span
                                className="text-[11px] truncate max-w-[82px]"
                                style={{ color: "var(--sd-text-2)" }}
                              >
                                {evs[0].title}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Workweek View (Mon - Fri ONLY + Year Week Number Badge + Chinese Lunar) */}
        {view === "week" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="px-2.5 py-0.5 rounded-full text-xs font-semibold tabular"
                  style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                >
                  {workWeekData.weekInfo.year} 年 第 {workWeekData.weekInfo.week} 周 (W
                  {workWeekData.weekInfo.week})
                </span>
                <span className="text-xs tabular" style={{ color: "var(--sd-text-2)" }}>
                  {workWeekData.days[0].ds.slice(5)} 至 {workWeekData.days[4].ds.slice(5)}（工作日）
                </span>
              </div>
              <button
                type="button"
                onClick={openCalibrationModal}
                className="text-xs hover:underline cursor-pointer"
                style={{ color: "var(--sd-text-3)" }}
              >
                矫正第一周 ›
              </button>
            </div>

            {wideMode ? (
              <div className="grid grid-cols-5 gap-2.5">
                {workWeekData.days.map((day) => {
                  const hol = holidayMap.get(day.ds);
                  const lunar = getLunarInfo(day.ds);
                  const { evs, tds, prjs } = getMarkers(day.ds);
                  return (
                    <div
                      key={day.ds}
                      onClick={() => {
                        setSelectedDate(day.ds);
                        setView("day");
                      }}
                      className="min-h-[380px] rounded-xl border p-2.5 cursor-pointer flex flex-col gap-2"
                      style={{
                        background: "var(--sd-card)",
                        borderColor: day.ds === today ? "var(--sd-cal)" : "var(--sd-border)",
                      }}
                    >
                      <div
                        className="flex items-start justify-between pb-1.5 border-b"
                        style={{ borderColor: "var(--sd-border)" }}
                      >
                        <div>
                          <div className="text-xs flex items-center gap-1" style={{ color: "var(--sd-text-3)" }}>
                            <span>{day.label}</span>
                            {lunar && (
                              <span
                                style={{
                                  color: lunar.festival
                                    ? "var(--sd-danger)"
                                    : lunar.solarTerm
                                    ? "var(--sd-cal)"
                                    : "var(--sd-text-3)",
                                }}
                              >
                                {lunar.festival || lunar.solarTerm || lunar.monthDay}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-semibold tabular">{day.ds.slice(5)}</div>
                        </div>
                        {hol && (
                          <span
                            className="px-1.5 py-0.5 rounded text-xs font-semibold"
                            style={{
                              background:
                                hol.kind === "rest" ? "var(--sd-tint-danger)" : "var(--sd-tint-warn)",
                              color: hol.kind === "rest" ? "var(--sd-danger)" : "var(--sd-warn)",
                            }}
                          >
                            {hol.kind === "rest" ? "休" : "班"}
                          </span>
                        )}
                      </div>
                      <div className="space-y-1.5 flex-1">
                        {hol && (
                          <div
                            className="text-xs font-medium"
                            style={{
                              color: hol.kind === "rest" ? "var(--sd-danger)" : "var(--sd-warn)",
                            }}
                          >
                            {hol.fullName}
                          </div>
                        )}
                        {evs.map((e) => {
                          const repLabel = formatRepeatRule(e.repeatRule, e.date);
                          return (
                            <div
                              key={e.id}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setEditingEvent({ ...e });
                              }}
                              className="p-2 rounded-lg text-xs space-y-1"
                              style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                            >
                              <div className="flex items-center justify-between gap-1 tabular font-medium">
                                <span>
                                  {e.startTime}-{e.endTime}
                                </span>
                                {repLabel && (
                                  <span className="text-[10px] opacity-80 inline-flex items-center gap-0.5">
                                    <Repeat className="w-2.5 h-2.5" />
                                    {repLabel}
                                  </span>
                                )}
                              </div>
                              <div className="break-words leading-snug">{e.title}</div>
                              {e.projectId && <div>{renderProjectPill(e.projectId)}</div>}
                            </div>
                          );
                        })}
                        {tds.map((t) => (
                          <div
                            key={t.id}
                            className="p-1.5 rounded-lg text-xs break-words space-y-1"
                            style={{ background: "var(--sd-tint-todo)", color: "var(--sd-todo)" }}
                          >
                            <div>✓ {t.title}</div>
                            {t.projectId && <div>{renderProjectPill(t.projectId)}</div>}
                          </div>
                        ))}
                        {prjs.map((p) => (
                          <div
                            key={p.id}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onOpenProject(p.id);
                            }}
                            className="p-1.5 rounded-lg text-xs break-words"
                            style={{ background: "var(--sd-tint-proj)", color: "var(--sd-proj)" }}
                          >
                            ◆ {p.name}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                {workWeekData.days.map((day) => {
                  const hol = holidayMap.get(day.ds);
                  const lunar = getLunarInfo(day.ds);
                  const { evs, tds, prjs } = getMarkers(day.ds);
                  return (
                    <div
                      key={day.ds}
                      onClick={() => {
                        setSelectedDate(day.ds);
                        setView("day");
                      }}
                      className="rounded-xl border p-3 cursor-pointer"
                      style={{
                        background: "var(--sd-card)",
                        borderColor: day.ds === today ? "var(--sd-cal)" : "var(--sd-border)",
                      }}
                    >
                      <div className="flex items-center justify-between mb-1.5 gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="text-xs font-semibold tabular px-2 py-0.5 rounded-md"
                            style={
                              day.ds === today
                                ? { background: "var(--sd-cal)", color: "#fff" }
                                : { background: "var(--sd-bg)", color: "var(--sd-text)" }
                            }
                          >
                            {day.label} {day.ds.slice(5)}
                          </span>
                          {lunar && (
                            <span
                              className="text-xs"
                              style={{
                                color: lunar.festival
                                  ? "var(--sd-danger)"
                                  : lunar.solarTerm
                                  ? "var(--sd-cal)"
                                  : "var(--sd-text-3)",
                              }}
                            >
                              {lunar.monthDay}
                              {lunar.festival ? `·${lunar.festival}` : ""}
                              {lunar.solarTerm ? `·${lunar.solarTerm}` : ""}
                            </span>
                          )}
                          {hol && (
                            <span
                              className="px-2 py-0.5 rounded-full text-xs font-medium"
                              style={{
                                background:
                                  hol.kind === "rest"
                                    ? "var(--sd-tint-danger)"
                                    : "var(--sd-tint-warn)",
                                color: hol.kind === "rest" ? "var(--sd-danger)" : "var(--sd-warn)",
                              }}
                            >
                              {hol.fullName}
                            </span>
                          )}
                        </div>
                        <span className="text-xs shrink-0" style={{ color: "var(--sd-text-3)" }}>
                          {evs.length + tds.length + prjs.length || "无"} 项
                        </span>
                      </div>
                      <div className="space-y-1">
                        {evs.map((e) => {
                          const repLabel = formatRepeatRule(e.repeatRule, e.date);
                          return (
                            <div
                              key={e.id}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setEditingEvent({ ...e });
                              }}
                              className="text-xs flex items-start gap-1.5 flex-wrap"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5"
                                style={{ background: "var(--sd-cal)" }}
                              />
                              <span className="tabular font-medium shrink-0" style={{ color: "var(--sd-text-2)" }}>
                                {e.startTime}-{e.endTime}
                              </span>
                              <span className="break-words flex-1 min-w-[120px]">{e.title}</span>
                              {repLabel && (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[10px]"
                                  style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                                >
                                  {repLabel}
                                </span>
                              )}
                              {renderProjectPill(e.projectId)}
                            </div>
                          );
                        })}
                        {tds.map((t) => (
                          <div key={t.id} className="text-xs flex items-start gap-1.5 flex-wrap">
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5"
                              style={{ background: "var(--sd-todo)" }}
                            />
                            <span style={{ color: "var(--sd-todo)" }}>[待办]</span>
                            <span className="break-words flex-1 min-w-[120px]">{t.title}</span>
                            {renderProjectPill(t.projectId)}
                          </div>
                        ))}
                        {prjs.map((p) => (
                          <div
                            key={p.id}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onOpenProject(p.id);
                            }}
                            className="text-xs flex items-center gap-1.5"
                          >
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "var(--sd-proj)" }} />
                            <span style={{ color: "var(--sd-proj)" }}>[项目]</span>
                            <span className="break-words">{p.name}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === "day" && (() => {
          const hol = holidayMap.get(selectedDate);
          const lunar = getLunarInfo(selectedDate);
          const wk = getWeekInfo(selectedDate, week1Anchors);
          const { evs, prjs } = getMarkers(selectedDate);
          const dayTodos =
            selectedDate === today
              ? todos.filter((t) => t.isToday || t.dueDate === selectedDate)
              : todos.filter((t) => t.dueDate === selectedDate);

          return (
            <div className="space-y-4">
              <div
                className="rounded-xl border p-3.5 space-y-1"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                <div className="text-base font-semibold tabular flex items-center gap-2 flex-wrap">
                  <span>{selectedDate}</span>
                  <span
                    className="px-2 py-0.5 rounded-full text-xs font-medium"
                    style={{ background: "var(--sd-bg)", color: "var(--sd-text-2)" }}
                  >
                    W{wk.week}
                  </span>
                  {selectedDate === today && (
                    <span
                      className="px-2 py-0.5 rounded-full text-xs text-white font-medium"
                      style={{ background: "var(--sd-cal)" }}
                    >
                      今天
                    </span>
                  )}
                  {hol && (
                    <span
                      className="px-2 py-0.5 rounded-full text-xs font-medium"
                      style={{
                        background:
                          hol.kind === "rest" ? "var(--sd-tint-danger)" : "var(--sd-tint-warn)",
                        color: hol.kind === "rest" ? "var(--sd-danger)" : "var(--sd-warn)",
                      }}
                    >
                      {hol.fullName}
                    </span>
                  )}
                </div>
                {lunar && (
                  <div className="text-xs flex items-center gap-2 flex-wrap" style={{ color: "var(--sd-text-2)" }}>
                    <span>农历：{lunar.fullText}</span>
                    {lunar.festival && (
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[11px] font-medium"
                        style={{ background: "var(--sd-tint-danger)", color: "var(--sd-danger)" }}
                      >
                        {lunar.festival}
                      </span>
                    )}
                    {lunar.solarTerm && (
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[11px] font-medium"
                        style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                      >
                        节气 · {lunar.solarTerm}
                      </span>
                    )}
                  </div>
                )}
                <div className="text-xs" style={{ color: "var(--sd-text-3)" }}>
                  {evs.length} 条日程 · {dayTodos.length} 条待办 · {prjs.length} 个项目节点
                </div>
              </div>

              <section className="space-y-2">
                <div className="text-xs font-semibold" style={{ color: "var(--sd-text-3)" }}>
                  当日日程
                </div>
                {evs.length === 0 ? (
                  <div
                    className="rounded-xl border border-dashed p-4 text-xs text-center"
                    style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                  >
                    当天暂无日程
                  </div>
                ) : (
                  evs.map((e) => {
                    const repLabel = formatRepeatRule(e.repeatRule, e.date);
                    return (
                      <div
                        key={e.id}
                        onClick={() => setEditingEvent({ ...e })}
                        className="rounded-xl border p-3 flex items-start gap-2.5 cursor-pointer hover:opacity-95"
                        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
                      >
                        <input
                          type="checkbox"
                          checked={e.done}
                          onClick={(ev) => ev.stopPropagation()}
                          onChange={() => void onSaveEvent({ ...e, done: !e.done, updatedAt: nowStr() })}
                          className="mt-1 w-4 h-4 cursor-pointer shrink-0"
                          style={{ accentColor: "var(--sd-cal)" }}
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className={`text-sm font-medium break-words leading-snug ${e.done ? "line-through opacity-50" : ""}`}>
                            {e.title}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap text-xs" style={{ color: "var(--sd-text-3)" }}>
                            <span
                              className="tabular px-2 py-0.5 rounded-md font-medium"
                              style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                            >
                              {e.startTime} - {e.endTime}
                            </span>
                            {repLabel && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md"
                                style={{ background: "var(--sd-bg)", color: "var(--sd-cal)" }}
                              >
                                <Repeat className="w-3 h-3" />
                                {repLabel}
                              </span>
                            )}
                            {e.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" /> {e.location}
                              </span>
                            )}
                            {renderProjectPill(e.projectId)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </section>

              <section className="space-y-2">
                <div className="text-xs font-semibold" style={{ color: "var(--sd-text-3)" }}>
                  当日待办（可直接勾选）
                </div>
                {dayTodos.length === 0 ? (
                  <div
                    className="rounded-xl border p-3 text-xs text-center"
                    style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                  >
                    暂无待办事项
                  </div>
                ) : (
                  dayTodos.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-xl border px-3 py-2.5 flex items-start gap-2.5"
                      style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
                    >
                      <input
                        type="checkbox"
                        checked={t.done}
                        onChange={() => void onToggleTodoDone(t.id)}
                        className="mt-0.5 w-4 h-4 cursor-pointer shrink-0"
                        style={{ accentColor: "var(--sd-todo)" }}
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className={`text-sm break-words leading-snug ${t.done ? "line-through opacity-50" : ""}`}>
                          {t.title}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {t.rolledOver && !t.done && (
                            <span
                              className="px-2 py-0.5 rounded-full text-xs"
                              style={{ background: "var(--sd-tint-warn)", color: "var(--sd-warn)" }}
                            >
                              昨日未完成
                            </span>
                          )}
                          {renderProjectPill(t.projectId)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </section>

              {prjs.length > 0 && (
                <section className="space-y-2">
                  <div className="text-xs font-semibold" style={{ color: "var(--sd-text-3)" }}>
                    项目截止 / 更新记录
                  </div>
                  {prjs.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => onOpenProject(p.id)}
                      className="rounded-xl border px-3 py-2.5 flex items-center justify-between cursor-pointer"
                      style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
                    >
                      <span className="text-sm font-medium flex items-center gap-2 break-words min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: p.accent }} />
                        {p.name}
                      </span>
                      <span
                        className="text-xs px-2 py-0.5 rounded-full shrink-0"
                        style={{ background: "var(--sd-tint-proj)", color: "var(--sd-proj)" }}
                      >
                        {p.deadline === selectedDate ? "截止日 →" : "有更新 →"}
                      </span>
                    </div>
                  ))}
                </section>
              )}
            </div>
          );
        })()}
      </div>

      {/* Bottom Docked Category (Views) + Navigation + Add Event Bar */}
      <div
        className="shrink-0 px-3.5 py-2.5 border-t flex flex-wrap items-center justify-between gap-2"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
      >
        <div
          className="flex items-center gap-1 p-0.5 rounded-lg border"
          style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
        >
          {(
            [
              ["month", "月视图"],
              ["week", "周视图"],
              ["day", "当天视图"],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setView(k)}
              className="px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer"
              style={
                view === k
                  ? { background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }
                  : { color: "var(--sd-text-2)" }
              }
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={openCalibrationModal}
            title="手动矫正哪一周是当年第 1 周"
            className="px-2 h-7 rounded-lg border text-xs flex items-center gap-1 hover:opacity-80 cursor-pointer"
            style={{
              background: "var(--sd-bg)",
              borderColor: "var(--sd-border)",
              color: "var(--sd-text-2)",
            }}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>周别</span>
          </button>
          <button
            type="button"
            onClick={() => shift(-1)}
            className="w-7 h-7 rounded-lg border flex items-center justify-center text-xs hover:opacity-80 cursor-pointer"
            style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
          >
            ‹
          </button>
          <button
            type="button"
            onClick={goToday}
            className="px-2.5 h-7 rounded-lg border text-xs font-medium hover:opacity-80 cursor-pointer"
            style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
          >
            今天
          </button>
          <button
            type="button"
            onClick={() => shift(1)}
            className="w-7 h-7 rounded-lg border flex items-center justify-center text-xs hover:opacity-80 cursor-pointer"
            style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
          >
            ›
          </button>
          <button
            type="button"
            onClick={() => openNewEvent()}
            className="px-3 h-7 rounded-lg text-xs font-medium text-white flex items-center gap-1 hover:opacity-90 cursor-pointer"
            style={{ background: "var(--sd-cal)" }}
          >
            <Plus className="w-3.5 h-3.5" /> 新建日程
          </button>
        </div>
      </div>

      {/* Week-1 Calibration Modal */}
      {showWeekModal && (() => {
        const curW1Mon = fmtLocalDate(getYearWeek1Monday(calibYear, calibDraft));
        const previewToday = getWeekInfo(today, calibDraft);
        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowWeekModal(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
          >
            <div
              className="w-full max-w-md rounded-2xl border p-5 shadow-2xl"
              style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
            >
              <h3 className="text-base font-semibold mb-1">手动矫正周别（哪一周是第 1 周）</h3>
              <p className="text-xs mb-3.5" style={{ color: "var(--sd-text-3)" }}>
                不同公司对「第 1 周（W1）」定义不同。选择目标年份后，指定第 1 周的任意一天（自动对齐到周一）即可校准月视图与周视图的全部周别。
              </p>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium" style={{ color: "var(--sd-text-2)" }}>
                    选择年份
                  </label>
                  <select
                    value={calibYear}
                    onChange={(e) => setCalibYear(Number(e.target.value))}
                    className="px-3 py-1.5 rounded-lg border text-xs tabular"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  >
                    {[2025, 2026, 2027, 2028, 2029].map((y) => (
                      <option key={y} value={y}>
                        {y} 年
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-medium" style={{ color: "var(--sd-text-2)" }}>
                    {calibYear} 年第 1 周（W1）起始周一
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={curW1Mon}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const mon = fmtLocalDate(getMondayOfDate(e.target.value));
                        setCalibDraft((prev) => ({ ...prev, [String(calibYear)]: mon }));
                      }}
                      className="flex-1 px-3 py-1.5 rounded-lg border text-xs tabular"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => shiftCalibWeek1(-1)}
                      className="px-2.5 py-1 rounded-lg border hover:opacity-80 cursor-pointer"
                      style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
                    >
                      ◀ W1 提前一周
                    </button>
                    <button
                      type="button"
                      onClick={() => shiftCalibWeek1(1)}
                      className="px-2.5 py-1 rounded-lg border hover:opacity-80 cursor-pointer"
                      style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
                    >
                      W1 延后一周 ▶
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const copy = { ...calibDraft };
                        delete copy[String(calibYear)];
                        setCalibDraft(copy);
                      }}
                      className="px-2.5 py-1 rounded-lg border hover:opacity-80 cursor-pointer"
                      style={{ borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
                    >
                      恢复默认
                    </button>
                  </div>
                </div>

                <div
                  className="p-3 rounded-xl border tabular"
                  style={{ background: "var(--sd-tint-cal)", borderColor: "var(--sd-tab-cal-bd)", color: "var(--sd-cal)" }}
                >
                  预览结果：今天（{today}）为{" "}
                  <strong>
                    {previewToday.year} 年 第 {previewToday.week} 周（W{previewToday.week}）
                  </strong>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowWeekModal(false)}
                    className="px-3.5 py-1.5 rounded-lg border cursor-pointer"
                    style={{ borderColor: "var(--sd-border)" }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onSaveWeek1Anchors(calibDraft);
                      setShowWeekModal(false);
                      onToast("周别矫正已保存并生效");
                    }}
                    className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
                    style={{ background: "var(--sd-cal)" }}
                  >
                    保存矫正
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Event Editor Modal (With Flexible Recurring Rules + Project Link) */}
      {editingEvent && (() => {
        const repeatMode = getRepeatMode(editingEvent.repeatRule);
        const selectedWeekdays = parseWeeklyRuleDays(editingEvent.repeatRule, editingEvent.date);
        const repeatPreview = formatRepeatRule(editingEvent.repeatRule, editingEvent.date);

        const toggleWeekday = (dow: number) => {
          const exists = selectedWeekdays.includes(dow);
          let next = exists
            ? selectedWeekdays.filter((d) => d !== dow)
            : [...selectedWeekdays, dow];
          if (next.length === 0) next = [dow];
          next.sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b));
          setEditingEvent({ ...editingEvent, repeatRule: `weekly:${next.join(",")}` });
        };

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingEvent(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
          >
            <div
              className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl max-h-[88vh] overflow-y-auto sd-scroll"
              style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-semibold">
                  {isExistingEvent(editingEvent.id) ? "编辑日程" : "新建日程"}
                </h3>
                {isExistingEvent(editingEvent.id) && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteEvent(editingEvent.id);
                      setEditingEvent(null);
                      onToast("日程已删除");
                    }}
                    className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer flex items-center gap-1 text-xs"
                    style={{ color: "var(--sd-danger)" }}
                  >
                    <Trash2 className="w-3.5 h-3.5" /> 删除
                  </button>
                )}
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    标题
                  </label>
                  <textarea
                    rows={2}
                    value={editingEvent.title}
                    onChange={(e) => setEditingEvent({ ...editingEvent, title: e.target.value })}
                    placeholder="例如：每周三部门固定例会 / 需求对齐"
                    className="w-full px-3 py-2 rounded-lg border text-sm outline-none resize-y"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                      起始日期
                    </label>
                    <input
                      type="date"
                      value={editingEvent.date}
                      onChange={(e) => setEditingEvent({ ...editingEvent, date: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                      开始
                    </label>
                    <input
                      type="time"
                      value={editingEvent.startTime}
                      onChange={(e) => setEditingEvent({ ...editingEvent, startTime: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                      结束
                    </label>
                    <input
                      type="time"
                      value={editingEvent.endTime}
                      onChange={(e) => setEditingEvent({ ...editingEvent, endTime: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border text-xs tabular"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                </div>

                {/* Recurring Schedule Section */}
                <div
                  className="rounded-xl border p-3 space-y-2"
                  style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-medium flex items-center gap-1" style={{ color: "var(--sd-text-2)" }}>
                      <Repeat className="w-3.5 h-3.5" style={{ color: "var(--sd-cal)" }} />
                      重复规律（固定会议 / 周期提醒）
                    </label>
                    {repeatPreview && (
                      <span
                        className="px-2 py-0.5 rounded-full font-medium"
                        style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                      >
                        {repeatPreview}
                      </span>
                    )}
                  </div>
                  <select
                    value={repeatMode}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "weekly_custom") {
                        const d = new Date(editingEvent.date + "T00:00:00");
                        const dow = Number.isNaN(d.getTime()) ? new Date().getDay() : d.getDay();
                        setEditingEvent({ ...editingEvent, repeatRule: `weekly:${dow}` });
                      } else {
                        setEditingEvent({ ...editingEvent, repeatRule: val });
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  >
                    <option value="none">不重复（单次日程）</option>
                    <option value="daily">每天重复</option>
                    <option value="workdays">每个工作日（周一至周五）</option>
                    <option value="weekly_custom">每周固定星期（如每周三 / 每周一三五）</option>
                    <option value="biweekly">隔周（每两周同一天）</option>
                    <option value="monthly">每月同日</option>
                    <option value="yearly">每年同日</option>
                  </select>

                  {repeatMode === "weekly_custom" && (
                    <div className="space-y-1.5 pt-1">
                      <div style={{ color: "var(--sd-text-3)" }}>点选每周重复的星期（可多选）：</div>
                      <div className="grid grid-cols-7 gap-1">
                        {WEEKDAY_ORDER.map((dow) => {
                          const active = selectedWeekdays.includes(dow);
                          return (
                            <button
                              key={dow}
                              type="button"
                              onClick={() => toggleWeekday(dow)}
                              className="py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors"
                              style={
                                active
                                  ? {
                                      background: "var(--sd-cal)",
                                      borderColor: "var(--sd-cal)",
                                      color: "#fff",
                                    }
                                  : {
                                      background: "var(--sd-card)",
                                      borderColor: "var(--sd-border)",
                                      color: "var(--sd-text-2)",
                                    }
                              }
                            >
                              周{WEEKDAY_NAMES_SHORT[dow]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Location & Linked Project */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                      地点 / 会议号 / 链接
                    </label>
                    <input
                      type="text"
                      value={editingEvent.location}
                      onChange={(e) => setEditingEvent({ ...editingEvent, location: e.target.value })}
                      placeholder="可选"
                      className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium flex items-center gap-1" style={{ color: "var(--sd-text-2)" }}>
                      <FolderKanban className="w-3.5 h-3.5" style={{ color: "var(--sd-proj)" }} />
                      关联项目（可选）
                    </label>
                    <select
                      value={editingEvent.projectId || ""}
                      onChange={(e) => setEditingEvent({ ...editingEvent, projectId: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                      style={{
                        background: "var(--sd-input-bg)",
                        borderColor: "var(--sd-border)",
                        color: "var(--sd-text)",
                      }}
                    >
                      <option value="">不关联项目</option>
                      {sortedProjectOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          [{p.status}] {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    备注（支持 Ctrl+V 粘贴截图与链接）
                  </label>
                  <RichTextEditor
                    key={editingEvent.id}
                    value={editingEvent.notesHtml}
                    onChange={(html) => setEditingEvent({ ...editingEvent, notesHtml: html })}
                    minHeight={100}
                    onPreviewImage={onPreviewImage}
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="px-3.5 py-1.5 rounded-lg border cursor-pointer"
                    style={{ borderColor: "var(--sd-border)" }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveModal()}
                    className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
                    style={{ background: "var(--sd-cal)" }}
                  >
                    保存日程
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
