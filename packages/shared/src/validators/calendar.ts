import { z } from "zod";

const calendarEventFields = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional().nullable(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().optional().nullable(),
  allDay: z.boolean().optional().default(false),
  location: z.string().trim().max(300).optional().nullable(),
  color: z.string().trim().max(32).optional().nullable(),
});

function validateRange(
  value: { startsAt?: string; endsAt?: string | null },
  ctx: z.RefinementCtx,
) {
  if (!value.startsAt || !value.endsAt) return;
  if (new Date(value.endsAt).getTime() < new Date(value.startsAt).getTime()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "End time must be after start time",
      path: ["endsAt"],
    });
  }
}

export const createCalendarEventSchema = calendarEventFields.superRefine(validateRange);
export const updateCalendarEventSchema = calendarEventFields.partial().superRefine(validateRange);

export const listCalendarQuerySchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
});

export type CreateCalendarEvent = z.infer<typeof createCalendarEventSchema>;
export type UpdateCalendarEvent = z.infer<typeof updateCalendarEventSchema>;
export type ListCalendarQuery = z.infer<typeof listCalendarQuerySchema>;
