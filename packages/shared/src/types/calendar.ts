export type CalendarItemSource = "event" | "project_target" | "routine" | "issue_monitor";

export interface CalendarEvent {
  id: string;
  companyId: string;
  title: string;
  description: string | null;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  location: string | null;
  color: string | null;
  createdByUserId: string | null;
  createdByAgentId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CalendarItem {
  id: string;
  source: CalendarItemSource;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
  color: string | null;
  editable: boolean;
  eventId: string | null;
  href: string | null;
  meta: string | null;
}

export interface CalendarRangeResponse {
  from: string;
  to: string;
  items: CalendarItem[];
}
