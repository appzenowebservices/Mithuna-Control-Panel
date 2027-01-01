import type { CalendarEvent, CalendarRangeResponse } from "@paperclipai/shared";
import { api } from "./client";

export interface CalendarEventInput {
  title: string;
  description?: string | null;
  startsAt: string;
  endsAt?: string | null;
  allDay?: boolean;
  location?: string | null;
  color?: string | null;
}

export const calendarApi = {
  range: (companyId: string, from: string, to: string) =>
    api.get<CalendarRangeResponse>(
      `/companies/${encodeURIComponent(companyId)}/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  create: (companyId: string, data: CalendarEventInput) =>
    api.post<CalendarEvent>(`/companies/${encodeURIComponent(companyId)}/calendar/events`, data),
  update: (companyId: string, eventId: string, data: Partial<CalendarEventInput>) =>
    api.patch<CalendarEvent>(
      `/companies/${encodeURIComponent(companyId)}/calendar/events/${encodeURIComponent(eventId)}`,
      data,
    ),
  remove: (companyId: string, eventId: string) =>
    api.delete<{ ok: boolean }>(
      `/companies/${encodeURIComponent(companyId)}/calendar/events/${encodeURIComponent(eventId)}`,
    ),
};
