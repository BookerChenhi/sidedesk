import React, { useMemo, useState } from "react";
import { Plus, Trash2, MapPin, Repeat, SlidersHorizontal } from "lucide-react";
import type { CalendarEvent, HolidayItem, ProjectItem, TodoItem } from "../types";
import {
  eventMatchesDate,
  fmtLocalDate,
  getMondayOfDate,
  getWeekInfo,
  getYearWeek1Monday,
  nowStr,
  todayStr,
  uid,
} from "../api";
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

  // Month rows (6 weeks x 7 days), each row prefixed with its calibrated Week Number!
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

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Top Toolbar */}
      <div
        className="shrink-0 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b"
        style={{ borderColor: "var(--sd-border)" }}
      >
        <div
          className="flex items-center gap-1 p-0.5 rounded-lg border"
          style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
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

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={openCalibrationModal}
            title="手动矫正哪一周是当年第 1 周"
            className="px-2 h-7 rounded-lg border text-xs flex items-center gap-1 hover:opacity-80 cursor-pointer"
            style={{
              background: "var(--sd-card)",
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
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
          >
            ‹
          </button>
          <button
            type="button"
            onClick={goToday}
            className="px-2.5 h-7 rounded-lg border text-xs font-medium hover:opacity-80 cursor-pointer"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
          >
            今天
          </button>
          <button
            type="button"
            onClick={() => shift(1)}
            className="w-7 h-7 rounded-lg border flex items-center justify-center text-xs hover:opacity-80 cursor-pointer"
            style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
          >
            ›
          </button>
          <button
            type="button"
            onClick={() => openNewEvent()}
            className="px-2.5 h-7 rounded-lg text-xs font-medium text-white flex items-center gap-1 hover:opacity-90 cursor-pointer"
            style={{ background: "var(--sd-cal)" }}
          >
            <Plus className="w-3.5 h-3.5" /> 日程
          </button>
        </div>
      </div>

      {/* Main View Content */}
      <div className="flex-1 min-h-0 overflow-y-auto sd-scroll p-3.5">
        {view === "month" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-base font-semibold tabular">
                {calYear} 年 {calMonth} 月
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

            {/* 6 Week Rows with Week-Number Badge on the Left of Every Monday */}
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
                    const { evs, tds, prjs } = getMarkers(cell.ds);
                    const isToday = cell.ds === today;
                    const isSelected = cell.ds === selectedDate;
                    return (
                      <div
                        key={cell.ds}
                        onClick={() => {
                          setSelectedDate(cell.ds);
                          setView("day");
                        }}
                        className="relative min-h-[68px] p-1.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between hover:opacity-95"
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
                        <div className="flex items-start justify-between">
                          <span
                            className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold tabular"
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
                              className="px-1 py-0.5 rounded text-xs font-semibold leading-none"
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
                        <div className="mt-1 space-y-0.5">
                          {hol && (
                            <div
                              className="text-xs truncate leading-tight"
                              style={{
                                color: hol.kind === "rest" ? "var(--sd-danger)" : "var(--sd-warn)",
                              }}
                            >
                              {hol.name}
                            </div>
                          )}
                          <div className="flex items-center gap-1 flex-wrap pt-0.5">
                            {evs.length > 0 && (
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: "var(--sd-cal)" }}
                                title={`${evs.length} 条日程`}
                              />
                            )}
                            {tds.length > 0 && (
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: "var(--sd-todo)" }}
                                title={`${tds.length} 条待办截止`}
                              />
                            )}
                            {prjs.length > 0 && (
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: "var(--sd-proj)" }}
                                title={`${prjs.length} 个项目节点`}
                              />
                            )}
                            {wideMode && evs[0] && (
                              <span
                                className="text-xs truncate max-w-[82px]"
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

        {/* Workweek View (Mon - Fri ONLY + Year Week Number Badge) */}
        {view === "week" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="px-2.5 py-0.5 rounded-full text-xs font-semibold tabular"
                  style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                >
                  {workWeekData.weekInfo.year} 年 第 {workWeekData.weekInfo.week} 周 (W{workWeekData.weekInfo.week})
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
                        className="flex items-center justify-between pb-1.5 border-b"
                        style={{ borderColor: "var(--sd-border)" }}
                      >
                        <div>
                          <div className="text-xs" style={{ color: "var(--sd-text-3)" }}>
                            {day.label}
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
                        {evs.map((e) => (
                          <div
                            key={e.id}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setEditingEvent({ ...e });
                            }}
                            className="p-2 rounded-lg text-xs"
                            style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                          >
                            <div className="tabular font-medium">
                              {e.startTime}-{e.endTime}
                            </div>
                            <div className="break-words">{e.title}</div>
                          </div>
                        ))}
                        {tds.map((t) => (
                          <div
                            key={t.id}
                            className="p-1.5 rounded-lg text-xs break-words"
                            style={{ background: "var(--sd-tint-todo)", color: "var(--sd-todo)" }}
                          >
                            ✓ {t.title}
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
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2">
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
                        <span className="text-xs" style={{ color: "var(--sd-text-3)" }}>
                          {evs.length + tds.length + prjs.length || "无"} 项
                        </span>
                      </div>
                      <div className="space-y-1">
                        {evs.map((e) => (
                          <div key={e.id} className="text-xs flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "var(--sd-cal)" }} />
                            <span className="tabular font-medium shrink-0" style={{ color: "var(--sd-text-2)" }}>
                              {e.startTime}-{e.endTime}
                            </span>
                            <span className="truncate">{e.title}</span>
                          </div>
                        ))}
                        {tds.map((t) => (
                          <div key={t.id} className="text-xs flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "var(--sd-todo)" }} />
                            <span style={{ color: "var(--sd-todo)" }}>[待办]</span>
                            <span className="truncate">{t.title}</span>
                          </div>
                        ))}
                        {prjs.map((p) => (
                          <div key={p.id} className="text-xs flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "var(--sd-proj)" }} />
                            <span style={{ color: "var(--sd-proj)" }}>[项目]</span>
                            <span className="truncate">{p.name}</span>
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
          const wk = getWeekInfo(selectedDate, week1Anchors);
          const { evs, prjs } = getMarkers(selectedDate);
          const dayTodos =
            selectedDate === today
              ? todos.filter((t) => t.isToday || t.dueDate === selectedDate)
              : todos.filter((t) => t.dueDate === selectedDate);

          return (
            <div className="space-y-4">
              <div
                className="rounded-xl border p-3.5 flex items-center justify-between gap-2"
                style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
              >
                <div>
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
                  <div className="text-xs mt-0.5" style={{ color: "var(--sd-text-3)" }}>
                    {evs.length} 条日程 · {dayTodos.length} 条待办 · {prjs.length} 个项目节点
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openNewEvent(selectedDate)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-white shrink-0 cursor-pointer hover:opacity-90"
                  style={{ background: "var(--sd-cal)" }}
                >
                  ＋ 新建日程
                </button>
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
                  evs.map((e) => (
                    <div
                      key={e.id}
                      onClick={() => setEditingEvent({ ...e })}
                      className="rounded-xl border p-3 flex items-start gap-3 cursor-pointer hover:opacity-95"
                      style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
                    >
                      <input
                        type="checkbox"
                        checked={e.done}
                        onClick={(ev) => ev.stopPropagation()}
                        onChange={() => void onSaveEvent({ ...e, done: !e.done, updatedAt: nowStr() })}
                        className="mt-1 w-4 h-4 cursor-pointer"
                        style={{ accentColor: "var(--sd-cal)" }}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-medium ${e.done ? "line-through opacity-50" : ""}`}>
                            {e.title}
                          </span>
                          <span
                            className="text-xs tabular px-2 py-0.5 rounded-md shrink-0"
                            style={{ background: "var(--sd-tint-cal)", color: "var(--sd-cal)" }}
                          >
                            {e.startTime} - {e.endTime}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 mt-1 text-xs" style={{ color: "var(--sd-text-3)" }}>
                          {e.location && (
                            <span className="flex items-center gap-1">
                              <MapPin className="w-3 h-3" /> {e.location}
                            </span>
                          )}
                          {e.repeatRule !== "none" && (
                            <span className="flex items-center gap-1">
                              <Repeat className="w-3 h-3" />
                              {e.repeatRule === "daily"
                                ? "每天"
                                : e.repeatRule === "weekly"
                                ? "每周"
                                : e.repeatRule === "monthly"
                                ? "每月"
                                : "每年"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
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
                      className="rounded-xl border px-3 py-2.5 flex items-center gap-2.5"
                      style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)" }}
                    >
                      <input
                        type="checkbox"
                        checked={t.done}
                        onChange={() => void onToggleTodoDone(t.id)}
                        className="w-4 h-4 cursor-pointer"
                        style={{ accentColor: "var(--sd-todo)" }}
                      />
                      <span className={`text-sm flex-1 truncate ${t.done ? "line-through opacity-50" : ""}`}>
                        {t.title}
                      </span>
                      {t.rolledOver && !t.done && (
                        <span
                          className="px-2 py-0.5 rounded-full text-xs"
                          style={{ background: "var(--sd-tint-warn)", color: "var(--sd-warn)" }}
                        >
                          昨日未完成
                        </span>
                      )}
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
                      <span className="text-sm font-medium flex items-center gap-2 truncate">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: "var(--sd-proj)" }} />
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
                  预览结果：今天（{today}）为 <strong>{previewToday.year} 年 第 {previewToday.week} 周（W{previewToday.week}）</strong>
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

      {/* Event Editor Modal */}
      {editingEvent && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingEvent(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
        >
          <div
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl max-h-[88vh] overflow-y-auto sd-scroll"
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
                <input
                  type="text"
                  value={editingEvent.title}
                  onChange={(e) => setEditingEvent({ ...editingEvent, title: e.target.value })}
                  placeholder="例如：部门例会 / 需求对齐"
                  className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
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
                    日期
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

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    地点 / 链接（可选）
                  </label>
                  <input
                    type="text"
                    value={editingEvent.location}
                    onChange={(e) => setEditingEvent({ ...editingEvent, location: e.target.value })}
                    placeholder="会议室或链接"
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  />
                </div>
                <div>
                  <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                    重复规则
                  </label>
                  <select
                    value={editingEvent.repeatRule}
                    onChange={(e) =>
                      setEditingEvent({
                        ...editingEvent,
                        repeatRule: e.target.value as CalendarEvent["repeatRule"],
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                    style={{
                      background: "var(--sd-input-bg)",
                      borderColor: "var(--sd-border)",
                      color: "var(--sd-text)",
                    }}
                  >
                    <option value="none">不重复</option>
                    <option value="daily">每天</option>
                    <option value="weekly">每周</option>
                    <option value="monthly">每月</option>
                    <option value="yearly">每年</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block mb-1 font-medium" style={{ color: "var(--sd-text-2)" }}>
                  备注（支持文字、粘贴截图与链接）
                </label>
                <RichTextEditor
                  value={editingEvent.notesHtml}
                  onChange={(html) => setEditingEvent({ ...editingEvent, notesHtml: html })}
                  minHeight={96}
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
      )}
    </div>
  );
};
