import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { calendarColors, colorIdOn } from "@/lib/calendar-colors";
import { AllColors, ColorChip } from "@/components/CalendarColorControls";
import { PDF_HIDE_CLASS, exportElementToPdf, pdfFileName } from "@/lib/export-pdf";
import { exportCalendarToDocx } from "@/lib/export-docx";
import { PLANNER_COLS, labelStartsOn, runLength } from "@/lib/year-planner";
import { cityLabel, sortDay } from "@/lib/day-order";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  getDaysInMonth,
  isSameMonth,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileText,
  GripVertical,
  Plus,
} from "lucide-react";
import { DragGhost, useEventDrag } from "@/hooks/use-event-drag";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  CALENDAR_TITLE,
  CALENDAR_YEAR,
  categories,
  CATEGORY_GROUPS,
  type CategoryGroup,
  categoryById,
  categoryOn,
  colorOn,
  eventsByDate,
  seriesIdOf,
  type CalendarEvent,
} from "@/lib/events";
import {
  DENIED_MESSAGE,
  isCustomEvent,
  isMultiDay,
  isOccurrenceDeleted,
  useCustomEvents,
} from "@/lib/custom-events";
import { useEventCategories } from "@/lib/event-categories";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { LogOut, Lock } from "lucide-react";

import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import { CategoryDot, EventDetail } from "@/components/EventDetail";
import { AddEventDialog } from "@/components/AddEventDialog";
import { eventBadgeLabel, eventPreviewLabel } from "@/lib/event-presentation";
import {
  CALENDAR_VIEWS,
  canManageTeam,
  eventAudienceHint,
  isAbsence,
  isPrincipalTravel,
  teamKindOf,
  teamLabel,
  visibleIn,
  type CalendarView,
} from "@/lib/calendar-views";
import { CalendarAudienceTags } from "@/components/CalendarAudienceTags";
import { PendingApprovals } from "@/components/PendingApprovals";
import { TeamEntryDialog } from "@/components/TeamEntryDialog";
import { LeaveNotifications } from "@/components/LeaveNotifications";
import { TeamFirstName, TeamMonthGrid } from "@/components/TeamMonthGrid";
import { teamAppearance, teamDetailsHint } from "@/lib/team-presentation";
import { deleteTeamEntryFn, reviewTeamLeaveFn } from "@/lib/team-calendar.functions";

// Served from public/ so the logo works on any host, not only Lovable.
const bbLogo = { url: "/bb-logo.png" };

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const key = (d: Date) => format(d, "yyyy-MM-dd");
const isoOf = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

type ByDate = Record<string, CalendarEvent[]>;

/** Years selectable in the year view — the base year plus the next five. */
const yearOptions = Array.from({ length: 6 }, (_, i) => CALENDAR_YEAR + i);

export function CalendarDashboard() {
  const [calendarView, setCalendarView] = useState<CalendarView>("master");
  const [teamEntry, setTeamEntry] = useState<{ date: string; event: CalendarEvent | null } | null>(
    null,
  );
  const [notificationVersion, setNotificationVersion] = useState(0);
  const [cursor, setCursor] = useState(() => new Date(CALENDAR_YEAR, 0, 1));
  const [view, setView] = useState<"month" | "year">("year");
  const exportRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);

  const handleExportPdf = async () => {
    if (!exportRef.current) return;
    setExporting(true);
    try {
      exportRef.current.classList.add("calendar-pdf-export");
      await exportElementToPdf(
        exportRef.current,
        pdfFileName(cursor, view),
        view === "month" && isMobile ? "portrait" : "landscape",
      );
    } catch (err) {
      console.error(err);
      toast.error("Could not generate the PDF. Please try again.");
    } finally {
      exportRef.current?.classList.remove("calendar-pdf-export");
      setExporting(false);
    }
  };

  const handleExportDocx = async () => {
    setExporting(true);
    try {
      const year = cursor.getFullYear();
      await exportCalendarToDocx({
        title: CALENDAR_TITLE,
        year,
        byDate,
        legend: categories.filter((c) => !hidden.has(c.id)),
        logoUrl: bbLogo.url,
        fileName: pdfFileName(cursor, "year").replace(/\.pdf$/, ".docx"),
      });
    } catch (err) {
      console.error(err);
      toast.error("Could not generate the Word document. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [addDate, setAddDate] = useState<string | null>(null);
  const [editEvent, setEditEvent] = useState<{
    event: CalendarEvent;
    scope: "day" | "all";
    date: string;
  } | null>(null);
  const [scopePrompt, setScopePrompt] = useState<{
    event: CalendarEvent;
    date: string;
    action: "edit" | "delete";
  } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const isMobile = useIsMobile();
  const [announcement, setAnnouncement] = useState("");
  const [moveMode, setMoveMode] = useState<{
    event: CalendarEvent;
    from: string;
    current: string;
  } | null>(null);
  const { user, canEdit, isTeamMember, canReviewLeave } = useAuth();
  const {
    customEvents,
    deletedIds,
    addEvent,
    updateEvent,
    updateSeries,
    deleteEvent,
    deleteSeries,
    deleteOccurrence,
    restoreEvent,
    refresh,
  } = useCustomEvents(canEdit, user?.id);
  const deleteTeamEntry = useServerFn(deleteTeamEntryFn);
  const reviewLeave = useServerFn(reviewTeamLeaveFn);
  const refreshTeam = async () => {
    await refresh();
    setNotificationVersion((v) => v + 1);
  };
  const canManage = (event: CalendarEvent) =>
    teamKindOf(event)
      ? canManageTeam(event, user?.id, canEdit, isTeamMember) &&
        (calendarView === "team" || canEdit)
      : canEdit;
  const decideLeave = async (event: CalendarEvent, decision: "approved" | "declined") => {
    try {
      await reviewLeave({ data: { id: event.id, revision: event.revision ?? 1, decision } });
      await refreshTeam();
      setSelectedEvent(null);
      toast.success(`Leave ${decision}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not review leave");
    }
  };
  const pendingLeave = customEvents.filter(
    (e) => e.teamKind === "leave" && e.leaveStatus === "pending",
  );
  const { categoriesVersion, addCategory } = useEventCategories(canEdit);
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);
  const PARENT_CATEGORIES: { id: CategoryGroup; label: string }[] = [
    { id: "live", label: "BB Live Events" },
    { id: "travel", label: "Travel and Availability" },
    { id: "marketing", label: "Marketing & Launches" },
    { id: "ops", label: "Internal Operations" },
  ];
  const [newType, setNewType] = useState<{ label: string; color: string; group: CategoryGroup }>({
    label: "",
    color: "#941651",
    group: "live",
  });
  const [typeError, setTypeError] = useState<string | null>(null);

  /** Save a new event to the calendar. */
  const saveEvent = useCallback(
    async (event: CalendarEvent) => {
      const saved = await addEvent(event);
      if (!saved) throw new Error("Could not save the event.");
      toast.success("Event saved.");
    },
    [addEvent],
  );
  /** Save a repeating event: one calendar event per date. */
  const saveEvents = useCallback(
    async (list: CalendarEvent[]) => {
      let done = 0;
      for (const event of list) {
        if (!(await addEvent(event)))
          throw new Error(
            done
              ? `Saved ${done} of ${list.length} events; the rest could not be saved.`
              : "Could not save the events.",
          );
        done += 1;
      }
      toast.success(`${done} events saved.`);
    },
    [addEvent],
  );

  const submitNewType = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newType.label.trim();
    if (!label) return setTypeError("Give the event type a name.");
    if (categories.some((c) => c.label.toLowerCase() === label.toLowerCase()))
      return setTypeError("That event type already exists.");
    setTypeError(null);
    if (await addCategory(label, newType.color, newType.group)) {
      setNewType({ label: "", color: "#941651", group: "live" });
      setTypeDialogOpen(false);
    }
  };

  const allByDate = useMemo<ByDate>(() => {
    const map: ByDate = {};
    for (const [d, list] of Object.entries(eventsByDate)) {
      const visible = list.filter((e) => !isOccurrenceDeleted(deletedIds, e.id, d));
      if (visible.length) map[d] = visible;
    }
    for (const e of customEvents) {
      for (const day of eachDayOfInterval({
        start: parseISO(e.date),
        end: parseISO(e.endDate ?? e.date),
      })) {
        const d = key(day);
        if (isOccurrenceDeleted(deletedIds, e.id, d)) continue;
        map[d] = [...(map[d] ?? []), e];
      }
    }
    // Stack each day by time: multi-day and all-day events first, then morning before afternoon.
    for (const d of Object.keys(map)) map[d] = sortDay(map[d]);
    return map;
  }, [customEvents, deletedIds]);
  const byDate = useMemo<ByDate>(
    () =>
      Object.fromEntries(
        Object.entries(allByDate)
          .map(([d, list]) => [
            d,
            list.filter(
              (e) => visibleIn(e, calendarView) && !hidden.has(colorIdOn(e, d, calendarView)),
            ),
          ])
          .filter(([, list]) => list.length),
      ),
    [allByDate, calendarView, hidden],
  );
  const absences = useMemo<ByDate>(
    () =>
      calendarView === "master"
        ? Object.fromEntries(
            Object.entries(allByDate)
              .map(([d, list]) => [
                d,
                list.filter((e) => isAbsence(e) && !hidden.has(categoryOn(e, d))),
              ])
              .filter(([, list]) => list.length),
          )
        : {},
    [allByDate, calendarView, hidden],
  );
  // Dale's and Dean's travel: a black line across the days on the Master calendar, like the printed planner.
  const travelLines = useMemo<ByDate>(
    () =>
      calendarView === "master"
        ? Object.fromEntries(
            Object.entries(allByDate)
              .map(([d, list]) => [
                d,
                list.filter((e) => isPrincipalTravel(e) && !hidden.has(categoryOn(e, d))),
              ])
              .filter(([, list]) => list.length),
          )
        : {},
    [allByDate, calendarView, hidden],
  );

  const toggleCategory = (id: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const dayEvents = selectedDay
    ? [
        ...(byDate[selectedDay] ?? []),
        ...(absences[selectedDay] ?? []),
        ...(travelLines[selectedDay] ?? []),
      ]
    : [];

  const openDay = (dayKey: string) => {
    if (!byDate[dayKey]?.length && !absences[dayKey]?.length && !travelLines[dayKey]?.length) {
      // Empty day: only editors get the quick "add event" dialog.
      if (calendarView === "team" && user && isTeamMember)
        setTeamEntry({ date: dayKey, event: null });
      else if (canEdit) setAddDate(dayKey);
      return;
    }
    setSelectedDay(dayKey);
    setSelectedEvent(null);
  };

  /** Apply an edit/delete to a single occurrence or to the whole series. */
  const applyAction = (
    action: "edit" | "delete",
    event: CalendarEvent,
    date: string,
    scope: "day" | "all",
  ) => {
    if (action === "edit") {
      setEditEvent({ event, scope, date });
      return;
    }
    if (scope === "day") {
      deleteOccurrence(event.id, date);
      toast.success(
        `Removed ${format(parseISO(date), "d MMM yyyy")} only — the other days are unchanged.`,
      );
    } else {
      if (isCustomEvent(event.id)) deleteSeries(seriesIdOf(event));
      else deleteEvent(event.id);
      toast.success("Event deleted across all its days.");
    }
    setSelectedEvent(null);
    if ((byDate[date] ?? []).filter((e) => e.id !== event.id).length === 0) setSelectedDay(null);
  };

  /** Full inclusive span of an event, resolved across its linked daily rows. */
  const seriesRange = (event: CalendarEvent) => {
    const dates = customEvents
      .filter((candidate) => seriesIdOf(candidate) === seriesIdOf(event))
      .map((candidate) => candidate.date);
    if (dates.length) {
      const sorted = [...dates].sort();
      return { start: sorted[0], end: sorted[sorted.length - 1] };
    }
    return { start: event.date, end: event.endDate ?? event.date };
  };

  /** Multi-day events ask for a scope first; single-day events act immediately. */

  const requestAction = (action: "edit" | "delete", event: CalendarEvent) => {
    if (!canManage(event)) return;
    if (teamKindOf(event)) {
      if (action === "edit") setTeamEntry({ date: event.date, event });
      else if (window.confirm("Delete this team entry across all its dates?"))
        void deleteTeamEntry({ data: { id: event.id } })
          .then(async () => {
            await refreshTeam();
            setSelectedEvent(null);
            toast.success("Team entry deleted");
          })
          .catch((error: unknown) =>
            toast.error(error instanceof Error ? error.message : "Could not delete entry"),
          );
      return;
    }
    const date = selectedDay ?? event.date;
    const linkedOccurrences = customEvents.filter(
      (candidate) => seriesIdOf(candidate) === seriesIdOf(event),
    ).length;
    if (isMultiDay(event) || linkedOccurrences > 1) setScopePrompt({ event, date, action });
    else applyAction(action, event, date, "all");
  };

  /** Optimistically reschedule an event (and its whole span) to a new start day. */
  const moveEvent = useCallback(
    (event: CalendarEvent, from: string, to: string) => {
      if (from === to) return;
      if (teamKindOf(event)) return;
      // Read-only visitors: never mutate, just tell them why.
      if (!canEdit) {
        toast.error(DENIED_MESSAGE);
        setAnnouncement(DENIED_MESSAGE);
        return;
      }

      const shift = differenceInCalendarDays(parseISO(to), parseISO(from));
      const iso = (d: string, n: number) => format(addDays(parseISO(d), n), "yyyy-MM-dd");
      const moved: CalendarEvent = {
        ...event,
        date: iso(event.date, shift),
        endDate: event.endDate ? iso(event.endDate, shift) : undefined,
      };

      let revert: () => void;
      if (isCustomEvent(event.id)) {
        updateEvent(moved);
        revert = () => updateEvent(event);
      } else {
        const copy = { ...moved, id: `custom-${Date.now()}` };
        deleteEvent(event.id);
        addEvent(copy);
        moved.id = copy.id;
        revert = () => {
          deleteEvent(copy.id);
          restoreEvent(event.id);
        };
      }

      setSelectedEvent((cur) => (cur && cur.id === event.id ? moved : cur));
      setSelectedDay((cur) => (cur === from ? moved.date : cur));

      const label = format(parseISO(moved.date), "d MMMM yyyy");
      setAnnouncement(`Event moved to ${label}`);
      toast.success(`Event moved to ${label}`, {
        action: {
          label: "Undo",
          onClick: () => {
            revert();
            setSelectedEvent(null);
            setAnnouncement(`Move undone — back to ${format(parseISO(from), "d MMMM yyyy")}`);
            toast("Move undone");
          },
        },
      });
    },
    [addEvent, canEdit, deleteEvent, restoreEvent, updateEvent],
  );

  const { drag, startDrag, justDragged } = useEventDrag(moveEvent);

  /** Keyboard move mode: arrows shift the date, Enter drops, Esc cancels. */
  useEffect(() => {
    if (!moveMode) return;
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (step) {
        e.preventDefault();
        setMoveMode((m) => {
          if (!m) return m;
          const next = format(addDays(parseISO(m.current), step), "yyyy-MM-dd");
          setAnnouncement(`Move to ${format(parseISO(next), "d MMMM yyyy")}. Press Enter to drop.`);
          return { ...m, current: next };
        });
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        moveEvent(moveMode.event, moveMode.from, moveMode.current);
        setMoveMode(null);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setMoveMode(null);
        setAnnouncement("Move cancelled");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moveMode, moveEvent]);

  const startKeyboardMove = (event: CalendarEvent, from: string) => {
    if (!canEdit) {
      toast.error(DENIED_MESSAGE);
      setAnnouncement(DENIED_MESSAGE);
      return;
    }
    setMoveMode({ event, from, current: from });
    setAnnouncement(
      `Move mode for ${event.title}. Use arrow keys to choose a date, Enter to drop, Escape to cancel.`,
    );
  };

  const dropTarget = moveMode?.current ?? drag?.target ?? null;

  // Dragging is an editor-only affordance.
  const dragProps = {
    dropTarget,
    onDragStart: canEdit
      ? (e: React.PointerEvent, event: CalendarEvent, from: string) => {
          if (!teamKindOf(event)) startDrag(e, event, from);
        }
      : () => {},
    onKeyboardMove: startKeyboardMove,
    justDragged,
  };

  const goToMonth = (d: Date) => {
    setCursor(startOfMonth(d));
    setView("month");
  };

  const colors = useMemo(
    () => calendarColors(allByDate, calendarView, cursor.getFullYear()),
    [allByDate, calendarView, cursor, categoriesVersion],
  );
  const selectedViewName =
    calendarView === "master"
      ? "Master"
      : calendarView === "team"
        ? "Team"
        : CALENDAR_VIEWS.find((v) => v.id === calendarView)?.label;
  const toggleColorGroup = (ids: string[]) =>
    setHidden((previous) => {
      const next = new Set(previous);
      const on = ids.some((id) => !previous.has(id));
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <div className="mx-auto w-full max-w-[1800px] px-3 py-6 sm:px-6 sm:py-10">
      <div ref={exportRef} className="bg-background">
        <header className="grid grid-cols-1 items-center gap-3 lg:grid-cols-[1fr_auto_1fr]">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <img src={bbLogo.url} alt="Business Blueprint" className="h-7 w-auto" />
            <div className={`flex flex-wrap items-center gap-2 ${PDF_HIDE_CLASS}`}>
              <Select
                value={String(cursor.getFullYear())}
                onValueChange={(value) =>
                  setCursor((c) => new Date(Number(value), c.getMonth(), 1))
                }
              >
                <SelectTrigger className="h-9 w-[110px] rounded-full" aria-label="Select year">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {yearOptions.map((year) => (
                    <SelectItem key={year} value={String(year)}>
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-1">
                <Button
                  variant={view === "month" ? "default" : "ghost"}
                  size="sm"
                  className="rounded-full"
                  onClick={() => setView("month")}
                >
                  Month
                </Button>
                <Button
                  variant={view === "year" ? "default" : "ghost"}
                  size="sm"
                  className="rounded-full"
                  onClick={() => setView("year")}
                >
                  Year
                </Button>
              </div>
            </div>
          </div>
          <h1 className="screen-only order-first text-center font-display text-3xl font-semibold lg:order-none">
            {selectedViewName}
          </h1>
          <div className="pdf-export-only font-display text-3xl font-semibold">
            {CALENDAR_TITLE} {cursor.getFullYear()}
          </div>
          <div className={`flex flex-wrap items-center gap-2 lg:justify-end ${PDF_HIDE_CLASS}`}>
            <Select
              value={calendarView}
              onValueChange={(value) => {
                setCalendarView(value as CalendarView);
                setSelectedDay(null);
                setSelectedEvent(null);
                if (value === "team") setView("month");
              }}
            >
              <SelectTrigger className="w-[205px]" aria-label="Calendar view">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CALENDAR_VIEWS.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.label}
                    {v.id === "team" && canReviewLeave && pendingLeave.length > 0
                      ? ` (${pendingLeave.length} pending)`
                      : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {canReviewLeave && pendingLeave.length > 0 && (
              <span
                aria-label={`${pendingLeave.length} pending leave requests`}
                className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-destructive-foreground"
              >
                {pendingLeave.length}
              </span>
            )}
            {((calendarView === "team" && isTeamMember) || canEdit) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  calendarView === "team"
                    ? setTeamEntry({ date: key(cursor), event: null })
                    : setAddDate(key(cursor))
                }
              >
                <Plus className="size-4" />
                {calendarView === "team" ? "Add team entry" : "Add event"}
              </Button>
            )}
            {canReviewLeave && (
              <PendingApprovals pending={pendingLeave} userId={user?.id} onDecide={decideLeave} />
            )}
          </div>
        </header>
        {!canEdit && !(calendarView === "team" && isTeamMember) && (
          <p
            className={`mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground ${PDF_HIDE_CLASS}`}
          >
            <Lock className="size-3" /> Read-only view
          </p>
        )}
        <div
          aria-label="Most used colors"
          className={`mt-4 flex flex-wrap items-center gap-1.5 ${PDF_HIDE_CLASS}`}
        >
          {colors.slice(0, 5).map((color) => (
            <ColorChip key={color.id} color={color} hidden={hidden} onToggle={toggleCategory} />
          ))}
        </div>
        <div className={`mt-3 ${PDF_HIDE_CLASS}`}>
          <LeaveNotifications userId={user?.id} version={notificationVersion} />
        </div>

        <div className="mt-4 border-y border-border py-3 sm:py-4">
          <div className="mb-4 flex items-center justify-between gap-3 px-1">
            <h2 className="font-display text-lg font-semibold sm:text-xl">
              {view === "month" ? format(cursor, "MMMM yyyy") : format(cursor, "yyyy")}
            </h2>
            <div className={`flex items-center gap-2 ${PDF_HIDE_CLASS}`}>
              <Button
                variant="outline"
                size="icon"
                className="rounded-full"
                aria-label="Previous"
                onClick={() => setCursor((c) => addMonths(c, view === "month" ? -1 : -12))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => goToMonth(new Date())}
              >
                Today
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="rounded-full"
                aria-label="Next"
                onClick={() => setCursor((c) => addMonths(c, view === "month" ? 1 : 12))}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>

          {view === "month" ? (
            calendarView === "team" ? (
              <TeamMonthGrid
                month={cursor}
                byDate={byDate}
                onSelect={openDay}
                onSelectEvent={(e, d) => {
                  setSelectedDay(d);
                  setSelectedEvent(e);
                }}
              />
            ) : isMobile ? (
              <AgendaView
                month={cursor}
                byDate={byDate}
                absences={absences}
                travelLines={travelLines}
                onSelect={openDay}
                onSelectEvent={(e, d) => {
                  setSelectedDay(d);
                  setSelectedEvent(e);
                }}
                {...dragProps}
              />
            ) : (
              <MonthGrid
                month={cursor}
                byDate={byDate}
                absences={absences}
                travelLines={travelLines}
                onSelect={openDay}
                onSelectEvent={(e, d) => {
                  setSelectedDay(d);
                  setSelectedEvent(e);
                }}
                {...dragProps}
              />
            )
          ) : (
            <YearPlanner
              year={cursor.getFullYear()}
              byDate={byDate}
              absences={absences}
              travelLines={travelLines}
              onSelectDay={openDay}
              onSelectMonth={goToMonth}
              {...dragProps}
            />
          )}
        </div>

        <footer
          className={`mt-4 flex flex-wrap items-center justify-between gap-3 ${PDF_HIDE_CLASS}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="rounded-full" disabled={exporting}>
                  <FileDown className="size-4" /> {exporting ? "Exporting…" : "Download"}
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => void handleExportPdf()}>
                  <FileDown className="size-4" /> PDF
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void handleExportDocx()} className="items-start">
                  <FileText className="mt-0.5 size-4" />
                  <span className="flex flex-col">
                    <span>Word (.docx)</span>
                    <span className="text-xs text-muted-foreground">Opens in Apple Pages too.</span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {user && (
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <Link to="/command">Command Centre</Link>
              </Button>
            )}
            {user ? (
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={async () => {
                  await supabase.auth.signOut();
                  toast("Signed out");
                }}
              >
                <LogOut className="size-4" /> Sign out
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <Link to="/auth">Team sign in</Link>
              </Button>
            )}
          </div>
          <div
            aria-label="More colors"
            className="flex min-w-0 flex-wrap items-center justify-end gap-1.5"
          >
            {colors.slice(5, 9).map((color) => (
              <ColorChip key={color.id} color={color} hidden={hidden} onToggle={toggleCategory} />
            ))}
            <AllColors
              colors={colors}
              hidden={hidden}
              onToggle={toggleCategory}
              onShowAll={() => setHidden(new Set())}
              onToggleGroup={toggleColorGroup}
              {...(canEdit ? { onAddType: () => setTypeDialogOpen(true) } : {})}
            />
          </div>
        </footer>
        <div className="pdf-export-only mt-4 flex-wrap gap-2">
          {categories
            .filter(
              (c) =>
                !hidden.has(c.id) &&
                c.label.toLowerCase() !== "events" &&
                ![
                  "teambirthday",
                  "teamonleave",
                  "teamtravel",
                  "daletravel",
                  "deantravel",
                  "teamaway",
                ].includes(c.id),
            )
            .map((c) => (
              <span key={c.id} className="flex items-center gap-1.5 text-[11px]">
                <span
                  className="team-legend-swatch ring-1 ring-border"
                  style={{ backgroundColor: c.color }}
                />
                {c.label}
              </span>
            ))}
        </div>
      </div>

      <Dialog open={typeDialogOpen} onOpenChange={setTypeDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display">Add event type</DialogTitle>
            <DialogDescription>
              Create a new event type with its own color and assign it to a parent category so it
              displays the correct form fields.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitNewType} className="flex flex-col gap-4">
            <div className="grid gap-2">
              <Label htmlFor="typeLabel">Event type name</Label>
              <Input
                id="typeLabel"
                maxLength={60}
                value={newType.label}
                onChange={(e) => setNewType({ ...newType, label: e.target.value })}
                placeholder="Partner Roadshow"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="typeGroup">Parent Category</Label>
              <Select
                value={newType.group}
                onValueChange={(v) => setNewType({ ...newType, group: v as CategoryGroup })}
              >
                <SelectTrigger id="typeGroup">
                  <SelectValue placeholder="Choose a parent category" />
                </SelectTrigger>
                <SelectContent>
                  {PARENT_CATEGORIES.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="typeColor">Colour</Label>
              <div className="flex items-center gap-3">
                <input
                  id="typeColor"
                  type="color"
                  value={newType.color}
                  onChange={(e) => setNewType({ ...newType, color: e.target.value })}
                  className="h-9 w-14 cursor-pointer rounded-md border border-border bg-surface p-1"
                />
                <Input
                  aria-label="Hex colour"
                  value={newType.color.toUpperCase()}
                  onChange={(e) => {
                    const v = e.target.value.startsWith("#")
                      ? e.target.value
                      : `#${e.target.value}`;
                    setNewType({ ...newType, color: v });
                  }}
                  className="w-32 font-mono"
                />
              </div>
            </div>
            {typeError && <p className="text-sm text-destructive">{typeError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTypeDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!/^#[0-9a-fA-F]{6}$/.test(newType.color)}>
                Add type
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Sheet open={selectedDay !== null} onOpenChange={(o) => !o && setSelectedDay(null)}>
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="font-display text-xl">
              {selectedDay ? format(parseISO(selectedDay), "EEEE, d MMMM yyyy") : ""}
            </SheetTitle>
            <SheetDescription>
              {selectedEvent
                ? "Event details"
                : `${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"} scheduled`}
            </SheetDescription>
          </SheetHeader>

          <div className="px-4 pb-8">
            {selectedEvent ? (
              <div className="flex flex-col gap-4">
                <button
                  onClick={() => setSelectedEvent(null)}
                  className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ChevronLeft className="size-4" /> All events
                </button>
                <EventDetail
                  event={selectedEvent}
                  dateLabel={
                    selectedEvent.endDate
                      ? `${format(parseISO(selectedEvent.date), "d MMM")} – ${format(parseISO(selectedEvent.endDate), "d MMM yyyy")}`
                      : format(parseISO(selectedEvent.date), "EEEE, d MMMM yyyy")
                  }
                  showTags={calendarView === "master"}
                  onEdit={
                    canManage(selectedEvent)
                      ? () => requestAction("edit", selectedEvent)
                      : undefined
                  }
                  onDelete={
                    canManage(selectedEvent)
                      ? () => requestAction("delete", selectedEvent)
                      : undefined
                  }
                  onApprove={
                    canReviewLeave && selectedEvent.leaveStatus === "pending"
                      ? () => decideLeave(selectedEvent, "approved")
                      : undefined
                  }
                  onDecline={
                    canReviewLeave && selectedEvent.leaveStatus === "pending"
                      ? () => decideLeave(selectedEvent, "declined")
                      : undefined
                  }
                  onDateChange={
                    canEdit && !teamKindOf(selectedEvent)
                      ? (iso) => moveEvent(selectedEvent, selectedEvent.date, iso)
                      : undefined
                  }
                />
              </div>
            ) : dayEvents.length === 0 ? (
              <p className="rounded-xl bg-secondary/70 p-6 text-center text-sm text-muted-foreground">
                Nothing scheduled for this day.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                <ul className="flex flex-col gap-2">
                  {dayEvents.map((e) => (
                    <li key={e.id}>
                      <button
                        onClick={() => setSelectedEvent(e)}
                        className="w-full rounded-xl border border-border bg-surface p-4 text-left transition-colors hover:border-primary/40 hover:bg-secondary/60"
                      >
                        <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
                          <CategoryDot category={e.category} />
                          {categoryById[e.category]?.label}
                        </div>
                        <p className="mt-1 font-medium leading-snug">
                          {teamKindOf(e) ? teamLabel(e) : e.title}
                        </p>
                        {e.leaveStatus && (
                          <p className="mt-1 text-xs font-semibold capitalize">{e.leaveStatus}</p>
                        )}
                        {calendarView === "master" && <CalendarAudienceTags event={e} />}
                        <p className="mt-1 text-sm text-muted-foreground">{eventPreviewLabel(e)}</p>
                      </button>
                    </li>
                  ))}
                </ul>
                {(canEdit || (calendarView === "team" && isTeamMember)) && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      if (!selectedDay) return;
                      if (calendarView === "team") setTeamEntry({ date: selectedDay, event: null });
                      else setAddDate(selectedDay);
                    }}
                  >
                    <Plus className="size-4" /> Add event
                  </Button>
                )}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
      {teamEntry && user && (
        <TeamEntryDialog
          key={`${teamEntry.event?.id ?? "new"}-${teamEntry.date}`}
          date={teamEntry.date}
          event={teamEntry.event}
          rangeEnd={teamEntry.event ? seriesRange(teamEntry.event).end : undefined}
          admin={canEdit}
          userId={user.id}
          userName={String(user.user_metadata?.["full_name"] || user.email?.split("@")[0] || "")}
          onClose={() => setTeamEntry(null)}
          onSaved={refreshTeam}
        />
      )}

      <AddEventDialog
        date={addDate}
        open={addDate !== null}
        onOpenChange={(o) => !o && setAddDate(null)}
        onSave={async (event) => {
          // The save must resolve before the dialog closes; a throw here keeps
          // the modal open with the data.
          await saveEvent(event);
          setSelectedDay(event.date);
          setSelectedEvent(null);
        }}
        onSaveMany={async (list) => {
          await saveEvents(list);
          setSelectedDay(list[0]?.date ?? null);
          setSelectedEvent(null);
        }}
      />

      <AddEventDialog
        date={editEvent ? seriesRange(editEvent.event).start : null}
        rangeEnd={editEvent ? seriesRange(editEvent.event).end : null}
        event={editEvent?.event ?? null}
        open={editEvent !== null}
        onOpenChange={(o) => !o && setEditEvent(null)}
        onSave={async (updated) => {
          if (!editEvent) return;
          const { event: original, scope, date } = editEvent;
          if (scope === "day") {
            const single: CalendarEvent = {
              ...updated,
              id: `custom-${Date.now()}`,
              date: updated.date || date,
              endDate: undefined,
              dayCategories: undefined,
            };
            if (!(await addEvent(single))) throw new Error("Could not save event changes.");
            if (!(await deleteOccurrence(original.id, date)))
              throw new Error("Could not replace this occurrence.");
            setSelectedEvent(single);
            toast.success(
              `Updated ${format(parseISO(date), "d MMM")} only — other days unchanged.`,
            );
          } else {
            // "All days": rebuild the whole series to exactly match the chosen date range.
            const series: CalendarEvent = {
              ...updated,
              dayCategories:
                updated.category === original.category &&
                updated.date === original.date &&
                updated.endDate === original.endDate
                  ? original.dayCategories
                  : undefined,
            };
            if (isCustomEvent(original.id)) {
              const baseId = original.id.split("--")[0];
              const seriesId = seriesIdOf(original);
              const replacement = { ...series, id: baseId, seriesId };
              // Save the replacement first so a refused write cannot erase the original.
              if (!(await addEvent(replacement))) throw new Error("Could not save event changes.");
              const replacementIds = new Set(
                eachDayOfInterval({
                  start: parseISO(replacement.date),
                  end: parseISO(replacement.endDate ?? replacement.date),
                }).map((day) =>
                  replacement.endDate && replacement.endDate > replacement.date
                    ? `${baseId}--${key(day)}`
                    : baseId,
                ),
              );
              for (const old of customEvents.filter(
                (candidate) =>
                  seriesIdOf(candidate) === seriesId && !replacementIds.has(candidate.id),
              )) {
                if (!(await deleteEvent(old.id)))
                  throw new Error("Could not remove the old occurrence.");
              }
              setSelectedEvent({
                ...replacement,
                id: replacement.endDate ? `${baseId}--${replacement.date}` : baseId,
                date: replacement.date,
                endDate: undefined,
                dayCategories: undefined,
              });
            } else {
              const replacement = {
                ...series,
                id: `custom-${crypto.randomUUID()}`,
                seriesId: `series-${crypto.randomUUID()}`,
              };
              if (!(await addEvent(replacement))) throw new Error("Could not save event changes.");
              if (!(await deleteEvent(original.id)))
                throw new Error("Could not replace the original event.");
              setSelectedEvent({
                ...replacement,
                id: replacement.endDate ? `${replacement.id}--${replacement.date}` : replacement.id,
                date: replacement.date,
                endDate: undefined,
                dayCategories: undefined,
              });
            }
            toast.success("All days in this event were updated.");
          }

          setEditEvent(null);
        }}
      />

      <Dialog open={scopePrompt !== null} onOpenChange={(o) => !o && setScopePrompt(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">
              {scopePrompt?.action === "delete" ? "Delete event" : "Edit event"}
            </DialogTitle>
            <DialogDescription>
              This event runs across multiple days. What would you like to change?
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button
              variant="outline"
              className="w-full justify-start"
              onClick={() => {
                if (!scopePrompt) return;
                applyAction(scopePrompt.action, scopePrompt.event, scopePrompt.date, "day");
                setScopePrompt(null);
              }}
            >
              Only this day
              {scopePrompt ? ` (${format(parseISO(scopePrompt.date), "d MMM yyyy")})` : ""}
            </Button>
            <Button
              variant="outline"
              className="w-full justify-start"
              onClick={() => {
                if (!scopePrompt) return;
                applyAction(scopePrompt.action, scopePrompt.event, scopePrompt.date, "all");
                setScopePrompt(null);
              }}
            >
              All days in this event
            </Button>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setScopePrompt(null)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DragGhost drag={drag} />

      {moveMode && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[90] flex justify-center px-4">
          <div className="rounded-full border border-primary/40 bg-surface px-4 py-2 text-xs font-medium shadow-lg">
            Move mode — arrows to change date ·{" "}
            {format(parseISO(moveMode.current), "EEE d MMM yyyy")} · Enter to drop, Esc to cancel
          </div>
        </div>
      )}

      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}

interface DragProps {
  absences: ByDate;
  /** Dale's and Dean's travel (Master calendar only). */
  travelLines?: ByDate;
  dropTarget: string | null;
  onDragStart: (e: React.PointerEvent, event: CalendarEvent, from: string) => void;
  onKeyboardMove: (event: CalendarEvent, from: string) => void;
  justDragged: () => boolean;
}

/** Mobile-friendly agenda: one card per day that has events. */
function AgendaView({
  month,
  byDate,
  absences,
  travelLines = {},
  onSelect,
  onSelectEvent,
  dropTarget,
  onDragStart,
  onKeyboardMove,
  justDragged,
}: {
  month: Date;
  byDate: ByDate;
  onSelect: (k: string) => void;
  onSelectEvent: (e: CalendarEvent, date: string) => void;
} & DragProps) {
  const days = eachDayOfInterval({ start: startOfMonth(month), end: endOfMonth(month) }).filter(
    (d) =>
      (byDate[key(d)] ?? []).length > 0 ||
      (absences[key(d)] ?? []).length > 0 ||
      (travelLines[key(d)] ?? []).length > 0,
  );

  if (days.length === 0) {
    return (
      <p className="rounded-xl bg-secondary/70 p-6 text-center text-sm text-muted-foreground">
        Nothing scheduled this month.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {days.map((day) => {
        const k = key(day);
        const list = byDate[k] ?? [];
        return (
          <li key={k}>
            <div
              role="button"
              tabIndex={0}
              data-drop-date={k}
              onClick={() => onSelect(k)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter") onSelect(k);
              }}
              className={`flex w-full gap-3 rounded-xl border bg-surface p-3 text-left transition-colors hover:border-primary/40 ${
                dropTarget === k
                  ? "border-primary bg-primary/10 ring-2 ring-primary/50"
                  : isToday(day)
                    ? "border-primary"
                    : "border-border/70"
              }`}
            >
              <span
                title={[...(absences[k] ?? []), ...(travelLines[k] ?? [])]
                  .map(teamLabel)
                  .join(" · ")}
                className={`relative flex w-11 shrink-0 flex-col items-center rounded-lg bg-secondary py-1.5 ${absences[k]?.length ? "absence-circle" : ""}`}
              >
                {travelLines[k]?.length ? (
                  <PrincipalTravelMark className="inset-x-2" bottom="bottom-1" />
                ) : null}
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {format(day, "EEE")}
                </span>
                <span className="font-display text-lg font-semibold leading-tight">
                  {format(day, "d")}
                </span>
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                {list.map((e) => (
                  <span
                    key={e.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${e.title}. Press Enter for move mode.`}
                    title={eventAudienceHint(e)}
                    style={{ touchAction: "none" }}
                    onPointerDown={(ev) => onDragStart(ev, e, k)}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      if (justDragged()) return;
                      onSelectEvent(e, k);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter" || ev.key === " ") {
                        ev.preventDefault();
                        ev.stopPropagation();
                        onKeyboardMove(e, k);
                      }
                    }}
                    className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-md ${e.leaveStatus === "pending" ? "team-pending p-2" : e.leaveStatus === "declined" ? "team-declined p-2" : ""}`}
                  >
                    <span
                      className="mt-1 inline-block size-2.5 shrink-0 rounded-full ring-1 ring-border"
                      style={{ backgroundColor: colorOn(e, k) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium leading-snug">
                        {teamKindOf(e) ? teamLabel(e) : e.title}
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {eventPreviewLabel(e)}
                      </span>
                      {e.leaveStatus && (
                        <span className="block text-xs capitalize">{e.leaveStatus}</span>
                      )}
                    </span>
                  </span>
                ))}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function MonthGrid({
  month,
  byDate,
  absences,
  travelLines = {},
  onSelect,
  onSelectEvent,
  dropTarget,
  onDragStart,
  onKeyboardMove,
  justDragged,
}: {
  month: Date;
  byDate: ByDate;
  onSelect: (k: string) => void;
  onSelectEvent: (e: CalendarEvent, date: string) => void;
} & DragProps) {
  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });

  return (
    <div>
      <div className="grid grid-cols-7 gap-1 pb-2">
        {WEEKDAYS.map((d) => (
          <div
            key={d}
            className="text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            <span className="hidden sm:inline">{d}</span>
            <span className="sm:hidden">{d[0]}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {days.map((day) => {
          const k = key(day);
          const list = byDate[k] ?? [];
          const outside = !isSameMonth(day, month);
          const isTarget = dropTarget === k;
          return (
            <div
              key={k}
              role="button"
              tabIndex={0}
              data-drop-date={k}
              onClick={() => onSelect(k)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter") onSelect(k);
              }}
              className={`group relative flex min-h-16 cursor-pointer flex-col items-start gap-1 rounded-xl border p-1.5 text-left transition-all sm:min-h-24 sm:p-2 ${
                isTarget
                  ? "border-primary bg-primary/10 ring-2 ring-primary/60"
                  : outside
                    ? "border-transparent text-muted-foreground/50"
                    : "border-border/70 bg-surface hover:-translate-y-0.5 hover:border-primary/40"
              }`}
            >
              {travelLines[k]?.length ? (
                <PrincipalTravelMark className="inset-x-2 sm:inset-x-3" />
              ) : null}
              <span
                title={[...(absences[k] ?? []), ...(travelLines[k] ?? [])]
                  .map(teamLabel)
                  .join(" · ")}
                className={`grid size-6 place-items-center rounded-full text-xs font-semibold sm:text-sm ${
                  isToday(day) ? "bg-primary text-primary-foreground" : ""
                } ${absences[k]?.length ? "absence-circle" : ""}`}
              >
                {format(day, "d")}
              </span>
              <div className="flex w-full flex-col gap-0.5">
                {list.slice(0, 3).map((e) => {
                  const cat = categoryById[categoryOn(e, k)];
                  return (
                    <span key={e.id} className="block min-w-0">
                      <span
                        key={e.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`${e.title} on ${format(day, "d MMMM yyyy")}. Press Enter to move.`}
                        style={{
                          touchAction: "none",
                          backgroundColor:
                            e.leaveStatus === "pending" || e.leaveStatus === "declined"
                              ? undefined
                              : colorOn(e, k),
                          color:
                            e.leaveStatus === "pending" || e.leaveStatus === "declined"
                              ? undefined
                              : cat?.text === "dark"
                                ? "#111111"
                                : "#FFFFFF",
                        }}
                        onPointerDown={(ev) => onDragStart(ev, e, k)}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          if (justDragged()) return;
                          onSelectEvent(e, k);
                        }}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" || ev.key === " ") {
                            ev.preventDefault();
                            ev.stopPropagation();
                            onKeyboardMove(e, k);
                          }
                        }}
                        title={eventAudienceHint(e)}
                        className={`block w-full cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap rounded px-1 py-0.5 text-[10px] font-medium leading-tight ring-1 ring-border transition-shadow hover:ring-2 hover:ring-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:text-[11px] ${e.leaveStatus === "pending" ? "team-pending" : e.leaveStatus === "declined" ? "team-declined" : ""}`}
                      >
                        {teamKindOf(e) ? teamLabel(e) : eventBadgeLabel(e)}
                        {e.leaveStatus ? ` · ${e.leaveStatus}` : ""}
                      </span>
                    </span>
                  );
                })}
                {list.length > 3 && (
                  <button
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelect(k);
                    }}
                    className="w-full rounded px-1 text-left text-[10px] font-medium text-muted-foreground hover:text-primary sm:text-[11px]"
                  >
                    +{list.length - 3} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const COLS = PLANNER_COLS;

/** The most events on any day an event's label spans (in this month row). */
function busiest(
  e: CalendarEvent,
  byDate: ByDate,
  year: number,
  month: number,
  day: number,
  total: number,
) {
  const run = runLength(e, byDate, year, month, day, total);
  let most = 1;
  for (let d = day; d < day + run; d++)
    most = Math.max(most, (byDate[isoOf(year, month, d)] ?? []).length);
  return most;
}

/** Wall-planner style annual view: one row per month, days aligned by weekday. */
function YearPlanner({
  year,
  byDate,
  absences,
  travelLines = {},
  onSelectDay,
  onSelectMonth,
  dropTarget,
  onDragStart,
  onKeyboardMove,
  justDragged,
}: {
  year: number;
  byDate: ByDate;
  onSelectDay: (k: string) => void;
  onSelectMonth: (d: Date) => void;
} & DragProps) {
  const headerWeekdays = Array.from({ length: COLS }, (_, i) => WEEKDAYS[i % 7]);

  return (
    <div className="-mx-1 overflow-x-auto pb-2">
      <div className="min-w-[1500px] px-1">
        {/* weekday header */}
        <div
          className="grid items-center border-b border-border pb-1"
          style={{ gridTemplateColumns: `56px repeat(${COLS}, minmax(0, 1fr))` }}
        >
          <div />
          {headerWeekdays.map((w, i) => (
            <div
              key={i}
              className="text-center text-[9px] font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {w}
            </div>
          ))}
        </div>

        {Array.from({ length: 12 }, (_, m) => {
          const first = new Date(year, m, 1);
          const offset = (first.getDay() + 6) % 7; // Monday = 0
          const total = getDaysInMonth(first);

          return (
            <div
              key={m}
              className="grid items-stretch border-b border-border/60"
              style={{ gridTemplateColumns: `56px repeat(${COLS}, minmax(0, 1fr))` }}
            >
              <button
                onClick={() => onSelectMonth(first)}
                className="flex items-center justify-start bg-secondary/60 px-2 text-[11px] font-bold uppercase tracking-wider text-primary transition-colors hover:bg-secondary"
              >
                {format(first, "MMM")}
              </button>

              {Array.from({ length: COLS }, (_, col) => {
                const day = col - offset + 1;
                if (day < 1 || day > total) {
                  return <div key={col} className="min-h-16 bg-muted/30" />;
                }
                const k = isoOf(year, m, day);
                const list = byDate[k] ?? [];
                const primary = list[0];
                const primaryCat = primary
                  ? (categoryById[categoryOn(primary, k)] ?? categoryById[primary.category])
                  : undefined;

                const today = isToday(new Date(year, m, day));
                const isTarget = dropTarget === k;

                return (
                  <div
                    key={col}
                    role="button"
                    tabIndex={0}
                    data-drop-date={k}
                    onPointerDown={(ev) => primary && onDragStart(ev, primary, k)}
                    onClick={() => {
                      if (justDragged()) return;
                      onSelectDay(k);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter") {
                        ev.preventDefault();
                        onSelectDay(k);
                      } else if (ev.key === " " && primary) {
                        ev.preventDefault();
                        onKeyboardMove(primary, k);
                      }
                    }}
                    title={[
                      ...list.map((e) =>
                        teamKindOf(e) ? teamDetailsHint(e) : eventAudienceHint(e),
                      ),
                      ...(absences[k] ?? []).map(teamLabel),
                      ...(travelLines[k] ?? []).map(teamLabel),
                    ].join(" · ")}
                    style={{
                      ...(primary ? { touchAction: "none" as const } : {}),
                      // Room for every band's label when a day is busy.
                      ...(list.length > 3 ? { minHeight: 16 + list.length * 14 } : {}),
                    }}
                    className={`relative flex min-h-16 flex-col border-l border-border/50 text-left align-top transition-colors first:border-l-0 hover:bg-secondary/70 ${
                      primary ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                    } ${
                      isTarget
                        ? "z-20 ring-2 ring-inset ring-primary"
                        : today
                          ? "ring-1 ring-inset ring-foreground"
                          : ""
                    }`}
                  >
                    {/* equal-height colour split across the whole cell, each
                        event's label kept inside its own colour band */}
                    <span className="pointer-events-none absolute inset-0 flex flex-col">
                      {list.map((e, i) => {
                        const cat = categoryById[categoryOn(e, k)] ?? categoryById[e.category];
                        const starts = teamKindOf(e)
                          ? day === 1 ||
                            !(byDate[isoOf(year, m, day - 1)] ?? []).some(
                              (other) => seriesIdOf(other) === seriesIdOf(e),
                            )
                          : labelStartsOn(e, byDate, year, m, day);
                        const city = !starts ? cityLabel(e) : null;
                        const ink = teamKindOf(e)
                          ? "inherit"
                          : cat?.text === "light"
                            ? "oklch(0.99 0 0)"
                            : "oklch(0.22 0.03 220)";
                        return (
                          <span
                            key={e.id}
                            // The first band also sits behind the day number, so it gets that extra height
                            // and every band keeps room for its own label.
                            className={`${i === 0 ? "pt-4" : "relative"} block flex-1 ${teamKindOf(e) ? teamAppearance(e) : ""}`}
                            style={{ backgroundColor: teamKindOf(e) ? undefined : colorOn(e, k) }}
                          >
                            {starts && (
                              <span
                                className="pointer-events-none absolute bottom-0 left-0 z-10 flex items-center justify-center overflow-hidden whitespace-nowrap px-0.5 text-[8px] font-semibold uppercase leading-[10px] tracking-wide"
                                style={{
                                  ...(i === 0
                                    ? // The first band is measured against the whole cell: below the day number, and as
                                      // tall as this event's band on the busiest day it covers, so the label stays
                                      // inside its colour on every day.
                                      {
                                        top: "1rem",
                                        bottom: "auto",
                                        height: `calc((100% - 1rem) / ${busiest(e, byDate, year, m, day, total)})`,
                                        width: `calc(${runLength(e, byDate, year, m, day, total)} * (100% + 1px))`,
                                      }
                                    : {
                                        top: 0,
                                        width: `calc(${runLength(e, byDate, year, m, day, total)} * 100%)`,
                                      }),
                                  color: ink,
                                }}
                              >
                                {/* centred over the event's days, cut off with "…" rather than spilling out */}
                                <span
                                  className={`block w-full overflow-hidden text-ellipsis whitespace-nowrap text-center ${teamKindOf(e) ? "normal-case" : ""}`}
                                >
                                  {teamKindOf(e) ? <TeamFirstName event={e} /> : e.short}
                                </span>
                              </span>
                            )}
                            {city && (
                              <span
                                className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center justify-center overflow-hidden px-px text-[8px] font-semibold leading-[10px]"
                                style={
                                  i === 0
                                    ? {
                                        top: "1rem",
                                        bottom: "auto",
                                        height: `calc((100% - 1rem) / ${list.length})`,
                                        color: ink,
                                      }
                                    : { top: 0, color: ink }
                                }
                              >
                                <span className="block w-full overflow-hidden text-ellipsis whitespace-nowrap text-center">
                                  {city}
                                </span>
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </span>

                    {travelLines[k]?.length ? (
                      <PrincipalTravelMark className="-left-px right-0" />
                    ) : null}

                    {isTarget && (
                      <span className="pointer-events-none absolute inset-0 bg-primary/25" />
                    )}

                    <span
                      className="relative z-10 block h-4 w-full shrink-0 text-center text-[10px] font-semibold leading-4"
                      style={{
                        color:
                          primary && teamKindOf(primary)
                            ? teamKindOf(primary) === "travel"
                              ? "var(--team-light-text)"
                              : "var(--team-dark-text)"
                            : primaryCat?.text === "light"
                              ? "oklch(0.99 0 0)"
                              : "oklch(0.22 0.03 220)",
                        textShadow: primaryCat
                          ? primaryCat.text === "light"
                            ? "0 1px 2px rgba(0,0,0,0.45)"
                            : "0 1px 2px rgba(255,255,255,0.55)"
                          : undefined,
                      }}
                    >
                      <span
                        className={`inline-flex size-4 items-center justify-center ${absences[k]?.length ? "absence-circle-on-color" : ""}`}
                      >
                        {day}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---- Dale's and Dean's travel ----
/** A thin dark strip along the bottom of each day Dale or Dean is away (Master calendar). Whole pixels, so it
 *  draws the same thickness everywhere, and it sits below the event colours instead of crossing them. */
function PrincipalTravelMark({
  className = "",
  bottom = "bottom-0",
}: {
  className?: string;
  bottom?: string;
}) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute z-20 h-[2px] bg-foreground ${bottom} ${className}`}
    />
  );
}
