import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CalendarItem, CalendarItemSource } from "@paperclipai/shared";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";
import { Link } from "@/lib/router";
import { calendarApi, type CalendarEventInput } from "@/api/calendar";
import { useCompany } from "@/context/CompanyContext";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useToastActions } from "@/context/ToastContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GlassCard } from "@/components/design-system";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const COLOR_PRESETS = [
  { label: "Brand", value: "#c2410c" },
  { label: "Blue", value: "#2563eb" },
  { label: "Violet", value: "#7c3aed" },
  { label: "Emerald", value: "#047857" },
  { label: "Amber", value: "#b45309" },
  { label: "Rose", value: "#e11d48" },
  { label: "Slate", value: "#475569" },
];

const SOURCE_LABELS: Record<CalendarItemSource, string> = {
  event: "Event",
  project_target: "Project target",
  routine: "Routine",
  issue_monitor: "Monitor check",
};

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function startOfWeekGrid(date: Date) {
  const first = startOfMonth(date);
  const gridStart = new Date(first);
  gridStart.setDate(first.getDate() - first.getDay());
  gridStart.setHours(0, 0, 0, 0);
  return gridStart;
}

function localDateKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function itemDateKey(item: CalendarItem) {
  if (item.allDay) return item.startsAt.slice(0, 10);
  return localDateKey(new Date(item.startsAt));
}

function toLocalDateTimeInput(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function fromLocalDateTimeInput(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function fromAllDayInput(value: string) {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function itemAccent(item: CalendarItem) {
  if (item.color) return item.color;
  switch (item.source) {
    case "project_target":
      return "#2563eb";
    case "routine":
      return "#0e7490";
    case "issue_monitor":
      return "#b45309";
    default:
      return "#c2410c";
  }
}

type EventFormState = {
  title: string;
  description: string;
  allDay: boolean;
  startValue: string;
  endValue: string;
  location: string;
  color: string;
};

function emptyForm(dateKey: string): EventFormState {
  return {
    title: "",
    description: "",
    allDay: false,
    startValue: `${dateKey}T09:00`,
    endValue: `${dateKey}T10:00`,
    location: "",
    color: COLOR_PRESETS[0].value,
  };
}

export function CalendarPage() {
  const { selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();

  const [viewDate, setViewDate] = useState(() => startOfMonth(new Date()));
  const [selectedDateKey, setSelectedDateKey] = useState(() => localDateKey(new Date()));
  const [formOpen, setFormOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [form, setForm] = useState<EventFormState>(() => emptyForm(localDateKey(new Date())));

  useEffect(() => {
    setBreadcrumbs([{ label: "Calendar" }]);
  }, [setBreadcrumbs]);

  const gridStart = useMemo(() => startOfWeekGrid(viewDate), [viewDate]);
  const gridEndExclusive = useMemo(() => {
    const end = new Date(gridStart);
    end.setDate(gridStart.getDate() + 42);
    return end;
  }, [gridStart]);

  const days = useMemo(() => {
    const out: Date[] = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      out.push(d);
    }
    return out;
  }, [gridStart]);

  const fromIso = gridStart.toISOString();
  const toIso = new Date(gridEndExclusive.getTime() - 1).toISOString();

  const rangeQuery = useQuery({
    queryKey: ["calendar", selectedCompanyId, fromIso, toIso],
    queryFn: () => calendarApi.range(selectedCompanyId!, fromIso, toIso),
    enabled: Boolean(selectedCompanyId),
  });

  const items = rangeQuery.data?.items ?? [];
  const itemsByDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) {
      const key = itemDateKey(item);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [items]);

  const selectedItems = itemsByDay.get(selectedDateKey) ?? [];
  const selectedDate = useMemo(() => {
    const [y, m, d] = selectedDateKey.split("-").map(Number);
    return new Date(y, (m ?? 1) - 1, d ?? 1);
  }, [selectedDateKey]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["calendar", selectedCompanyId] });

  const createEvent = useMutation({
    mutationFn: (payload: CalendarEventInput) => calendarApi.create(selectedCompanyId!, payload),
    onSuccess: async () => {
      await invalidate();
      pushToast({ title: "Event added", tone: "success" });
    },
    onError: (err: Error) => pushToast({ title: err.message, tone: "error" }),
  });

  const updateEvent = useMutation({
    mutationFn: ({ eventId, payload }: { eventId: string; payload: Partial<CalendarEventInput> }) =>
      calendarApi.update(selectedCompanyId!, eventId, payload),
    onSuccess: async () => {
      await invalidate();
      pushToast({ title: "Event updated", tone: "success" });
    },
    onError: (err: Error) => pushToast({ title: err.message, tone: "error" }),
  });

  const deleteEvent = useMutation({
    mutationFn: (eventId: string) => calendarApi.remove(selectedCompanyId!, eventId),
    onSuccess: async () => {
      await invalidate();
      pushToast({ title: "Event deleted", tone: "success" });
    },
    onError: (err: Error) => pushToast({ title: err.message, tone: "error" }),
  });

  function openCreate(dateKey = selectedDateKey) {
    setEditingEventId(null);
    setForm(emptyForm(dateKey));
    setFormOpen(true);
  }

  function openEdit(item: CalendarItem) {
    if (!item.eventId) return;
    const starts = new Date(item.startsAt);
    const ends = item.endsAt ? new Date(item.endsAt) : null;
    setEditingEventId(item.eventId);
    setForm({
      title: item.title,
      description: item.description ?? "",
      allDay: item.allDay,
      startValue: item.allDay ? item.startsAt.slice(0, 10) : toLocalDateTimeInput(starts),
      endValue: ends
        ? item.allDay
          ? ends.toISOString().slice(0, 10)
          : toLocalDateTimeInput(ends)
        : "",
      location: item.location ?? "",
      color: item.color ?? COLOR_PRESETS[0].value,
    });
    setFormOpen(true);
  }

  function goToToday() {
    const today = new Date();
    setViewDate(startOfMonth(today));
    setSelectedDateKey(localDateKey(today));
  }

  const saving = createEvent.isPending || updateEvent.isPending;

  function submitForm() {
    if (!form.title.trim()) {
      pushToast({ title: "Title is required", tone: "error" });
      return;
    }
    const startsAt = form.allDay
      ? fromAllDayInput(form.startValue.slice(0, 10))
      : fromLocalDateTimeInput(form.startValue);
    if (!startsAt) {
      pushToast({ title: "Start date/time is required", tone: "error" });
      return;
    }
    const endsAt = form.endValue
      ? form.allDay
        ? fromAllDayInput(form.endValue.slice(0, 10))
        : fromLocalDateTimeInput(form.endValue)
      : null;
    if (endsAt && new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
      pushToast({ title: "End time must be after start time", tone: "error" });
      return;
    }
    const payload: CalendarEventInput = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      startsAt,
      endsAt,
      allDay: form.allDay,
      location: form.location.trim() || null,
      color: form.color || null,
    };
    if (editingEventId) {
      updateEvent.mutate(
        { eventId: editingEventId, payload },
        { onSuccess: () => setFormOpen(false) },
      );
    } else {
      const targetDayKey = form.allDay
        ? form.startValue.slice(0, 10)
        : localDateKey(new Date(form.startValue));
      createEvent.mutate(payload, {
        onSuccess: () => {
          setFormOpen(false);
          setSelectedDateKey(targetDayKey);
        },
      });
    }
  }

  function handleDelete() {
    if (!editingEventId) return;
    if (!window.confirm("Delete this calendar event?")) return;
    deleteEvent.mutate(editingEventId, {
      onSuccess: () => setFormOpen(false),
    });
  }

  const monthLabel = viewDate.toLocaleDateString([], { month: "long", year: "numeric" });
  const todayKey = localDateKey(new Date());

  if (!selectedCompanyId) {
    return <p className="text-sm text-muted-foreground">Select a company to view its calendar.</p>;
  }

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
            <CalendarDays className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-foreground">Calendar</h1>
            <p className="text-sm text-muted-foreground">
              Company events, project targets, routines, and monitor checks.
            </p>
          </div>
        </div>
        <Button className="rounded-full px-4 font-bold shadow-sm" onClick={() => openCreate()}>
          <Plus className="mr-1.5 h-4 w-4" /> New event
        </Button>
      </div>

      <GlassCard className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 bg-muted/30 px-4 py-3">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full bg-card font-bold"
              onClick={goToToday}
            >
              Today
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full"
              aria-label="Previous month"
              onClick={() => setViewDate((d) => addMonths(d, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-full"
              aria-label="Next month"
              onClick={() => setViewDate((d) => addMonths(d, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <h2 className="ml-1 text-lg font-black tracking-tight">{monthLabel}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-primary" /> Event
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-blue-600" /> Target
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-cyan-700" /> Routine
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-700" /> Monitor
            </span>
          </div>
        </div>

        {rangeQuery.isError ? (
          <div className="p-6 text-sm text-destructive">
            Failed to load calendar: {(rangeQuery.error as Error).message}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-7 border-b border-border/60 bg-card text-center text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              {WEEKDAYS.map((day) => (
                <div key={day} className="py-2">
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 bg-card">
              {days.map((day) => {
                const key = localDateKey(day);
                const inMonth = day.getMonth() === viewDate.getMonth();
                const isToday = key === todayKey;
                const isSelected = key === selectedDateKey;
                const dayItems = itemsByDay.get(key) ?? [];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedDateKey(key)}
                    className={cn(
                      "min-h-[84px] border-b border-r border-border/50 p-1.5 text-left align-top transition-colors last:border-r-0 sm:min-h-[110px] sm:p-2",
                      inMonth ? "bg-card hover:bg-muted/40" : "bg-muted/20 text-muted-foreground",
                      isSelected && "bg-primary/5 ring-1 ring-inset ring-primary/50",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "flex h-6 w-6 items-center justify-center rounded-full text-xs font-black tabular-nums",
                          isToday
                            ? "bg-primary text-primary-foreground"
                            : inMonth
                              ? "text-foreground"
                              : "text-muted-foreground/70",
                        )}
                      >
                        {day.getDate()}
                      </span>
                    </div>
                    <div className="mt-1 space-y-1">
                      {dayItems.slice(0, 3).map((item) => (
                        <span
                          key={item.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (item.editable) openEdit(item);
                            else setSelectedDateKey(key);
                          }}
                          title={item.title}
                          className="flex items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white"
                          style={{ backgroundColor: itemAccent(item) }}
                        >
                          {!item.allDay && (
                            <span className="hidden shrink-0 opacity-80 sm:inline">
                              {formatTime(item.startsAt)}
                            </span>
                          )}
                          <span className="truncate">{item.title}</span>
                        </span>
                      ))}
                      {dayItems.length > 3 && (
                        <span className="block px-1 text-[10px] font-bold text-muted-foreground">
                          +{dayItems.length - 3} more
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </GlassCard>

      <GlassCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-black tracking-tight">
              {selectedDate.toLocaleDateString([], {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </h3>
            <p className="text-xs font-medium text-muted-foreground">
              {selectedItems.length} {selectedItems.length === 1 ? "item" : "items"} scheduled
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full font-bold"
            onClick={() => openCreate(selectedDateKey)}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Add on this day
          </Button>
        </div>

        {selectedItems.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-border/70 px-4 py-6 text-center text-sm text-muted-foreground">
            Nothing scheduled on this day.
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            {selectedItems.map((item) => {
              const accent = itemAccent(item);
              const body = (
                <div className="flex items-start gap-3">
                  <span
                    className="mt-1 h-9 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: accent }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-foreground">{item.title}</span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white"
                        style={{ backgroundColor: accent }}
                      >
                        {SOURCE_LABELS[item.source]}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs font-medium text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {item.allDay
                          ? "All day"
                          : item.endsAt
                            ? `${formatTime(item.startsAt)} – ${formatTime(item.endsAt)}`
                            : formatTime(item.startsAt)}
                      </span>
                      {item.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" /> {item.location}
                        </span>
                      )}
                      {item.meta && item.meta !== item.location && <span>{item.meta}</span>}
                    </div>
                    {item.description && (
                      <p className="mt-1.5 whitespace-pre-wrap text-xs text-muted-foreground">
                        {item.description}
                      </p>
                    )}
                  </div>
                </div>
              );
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-background/50 px-3 py-2.5"
                >
                  {item.editable ? (
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => openEdit(item)}
                    >
                      {body}
                    </button>
                  ) : item.href ? (
                    <Link to={item.href} className="min-w-0 flex-1 no-underline">
                      {body}
                    </Link>
                  ) : (
                    <div className="min-w-0 flex-1">{body}</div>
                  )}
                  {item.editable && item.eventId && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button size="sm" variant="outline" className="rounded-full" onClick={() => openEdit(item)}>
                        Edit
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 rounded-full text-muted-foreground hover:text-destructive"
                        aria-label={`Delete ${item.title}`}
                        onClick={() => {
                          if (window.confirm("Delete this calendar event?")) {
                            deleteEvent.mutate(item.eventId!);
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditingEventId(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl border-border bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-black">
              {editingEventId ? "Edit event" : "New calendar event"}
            </DialogTitle>
            <DialogDescription>
              Add a meeting, launch, or reminder to the company calendar.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted-foreground" htmlFor="calendar-title">
                Title
              </label>
              <Input
                id="calendar-title"
                value={form.title}
                onChange={(event) => setForm((f) => ({ ...f, title: event.target.value }))}
                placeholder="e.g. Launch review"
                autoFocus
              />
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={form.allDay}
                onChange={(event) => setForm((f) => ({ ...f, allDay: event.target.checked }))}
                className="h-4 w-4"
              />
              All day
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted-foreground" htmlFor="calendar-start">
                  Starts
                </label>
                <Input
                  id="calendar-start"
                  type={form.allDay ? "date" : "datetime-local"}
                  value={form.startValue}
                  onChange={(event) => setForm((f) => ({ ...f, startValue: event.target.value }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted-foreground" htmlFor="calendar-end">
                  Ends (optional)
                </label>
                <Input
                  id="calendar-end"
                  type={form.allDay ? "date" : "datetime-local"}
                  value={form.endValue}
                  onChange={(event) => setForm((f) => ({ ...f, endValue: event.target.value }))}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted-foreground" htmlFor="calendar-location">
                Location (optional)
              </label>
              <Input
                id="calendar-location"
                value={form.location}
                onChange={(event) => setForm((f) => ({ ...f, location: event.target.value }))}
                placeholder="Zoom, HQ, warehouse…"
              />
            </div>
            <div>
              <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Color
              </span>
              <div className="flex flex-wrap gap-2">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    aria-label={preset.label}
                    title={preset.label}
                    onClick={() => setForm((f) => ({ ...f, color: preset.value }))}
                    className={cn(
                      "h-7 w-7 rounded-full border-2 transition-transform",
                      form.color === preset.value
                        ? "scale-110 border-foreground ring-2 ring-foreground/20"
                        : "border-transparent",
                    )}
                    style={{ backgroundColor: preset.value }}
                  />
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-muted-foreground" htmlFor="calendar-description">
                Notes (optional)
              </label>
              <Textarea
                id="calendar-description"
                value={form.description}
                onChange={(event) => setForm((f) => ({ ...f, description: event.target.value }))}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            {editingEventId ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={handleDelete}
                disabled={deleteEvent.isPending}
              >
                <Trash2 className="mr-1.5 h-4 w-4" /> Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={submitForm} disabled={saving}>
                {saving ? "Saving…" : editingEventId ? "Save changes" : "Add event"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
