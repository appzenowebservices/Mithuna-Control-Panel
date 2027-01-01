import { Router } from "express";
import { and, asc, eq, gte, isNull, lte, or } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import {
  calendarEvents,
  issues,
  projects,
  routineTriggers,
  routines,
} from "@paperclipai/db";
import {
  createCalendarEventSchema,
  listCalendarQuerySchema,
  updateCalendarEventSchema,
  type CalendarItem,
  type CalendarRangeResponse,
} from "@paperclipai/shared";
import { notFound, unprocessable } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { logActivity } from "../services/index.js";
import { assertCompanyAccess, getActorInfo } from "./authz.js";

function parseEventDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw unprocessable("Invalid date");
  return parsed;
}

function sortByStart(items: CalendarItem[]): CalendarItem[] {
  return items.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
}

export function calendarRoutes(db: Db) {
  const router = Router();

  async function findEvent(companyId: string, eventId: string) {
    const event = await db
      .select()
      .from(calendarEvents)
      .where(and(eq(calendarEvents.companyId, companyId), eq(calendarEvents.id, eventId)))
      .then((rows) => rows[0] ?? null);
    if (!event) throw notFound("Calendar event not found");
    return event;
  }

  router.get("/companies/:companyId/calendar", async (req, res) => {
    const companyId = req.params.companyId as string;
    await assertCompanyAccess(req, companyId);
    const query = listCalendarQuerySchema.parse(req.query);
    const from = new Date(query.from);
    const to = new Date(query.to);
    const fromDate = query.from.slice(0, 10);
    const toDate = query.to.slice(0, 10);

    const [events, targetProjects, scheduledTasks, monitorIssues] = await Promise.all([
      db
        .select()
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.companyId, companyId),
            lte(calendarEvents.startsAt, to),
            or(
              isNull(calendarEvents.endsAt),
              gte(calendarEvents.endsAt, from),
              gte(calendarEvents.startsAt, from),
            ),
          ),
        )
        .orderBy(asc(calendarEvents.startsAt)),
      db
        .select({
          id: projects.id,
          name: projects.name,
          description: projects.description,
          targetDate: projects.targetDate,
          color: projects.color,
        })
        .from(projects)
        .where(
          and(
            eq(projects.companyId, companyId),
            isNull(projects.archivedAt),
            gte(projects.targetDate, fromDate),
            lte(projects.targetDate, toDate),
          ),
        ),
      db
        .select({
          triggerId: routineTriggers.id,
          routineId: routines.id,
          title: routines.title,
          description: routines.description,
          nextRunAt: routineTriggers.nextRunAt,
          timezone: routineTriggers.timezone,
          cronExpression: routineTriggers.cronExpression,
        })
        .from(routineTriggers)
        .innerJoin(routines, eq(routines.id, routineTriggers.routineId))
        .where(
          and(
            eq(routineTriggers.companyId, companyId),
            eq(routineTriggers.enabled, true),
            eq(routines.status, "active"),
            gte(routineTriggers.nextRunAt, from),
            lte(routineTriggers.nextRunAt, to),
          ),
        ),
      db
        .select({
          id: issues.id,
          identifier: issues.identifier,
          title: issues.title,
          status: issues.status,
          monitorNextCheckAt: issues.monitorNextCheckAt,
        })
        .from(issues)
        .where(
          and(
            eq(issues.companyId, companyId),
            isNull(issues.hiddenAt),
            gte(issues.monitorNextCheckAt, from),
            lte(issues.monitorNextCheckAt, to),
          ),
        ),
    ]);

    const items: CalendarItem[] = [
      ...events.map((event) => ({
        id: `event:${event.id}`,
        source: "event" as const,
        title: event.title,
        description: event.description,
        startsAt: event.startsAt.toISOString(),
        endsAt: event.endsAt?.toISOString() ?? null,
        allDay: event.allDay,
        location: event.location,
        color: event.color,
        editable: true,
        eventId: event.id,
        href: null,
        meta: event.location,
      })),
      ...targetProjects.map((project) => ({
        id: `project-target:${project.id}`,
        source: "project_target" as const,
        title: project.name,
        description: project.description,
        startsAt: `${project.targetDate}T00:00:00.000Z`,
        endsAt: null,
        allDay: true,
        location: null,
        color: project.color,
        editable: false,
        eventId: null,
        href: `/projects/${project.id}`,
        meta: "Project target",
      })),
      ...scheduledTasks
        .filter((trigger) => trigger.nextRunAt)
        .map((trigger) => ({
          id: `routine:${trigger.triggerId}`,
          source: "routine" as const,
          title: trigger.title,
          description: trigger.description,
          startsAt: trigger.nextRunAt!.toISOString(),
          endsAt: null,
          allDay: false,
          location: null,
          color: null,
          editable: false,
          eventId: null,
          href: `/routines/${trigger.routineId}`,
          meta: trigger.cronExpression ? `Routine · ${trigger.cronExpression}` : "Routine",
        })),
      ...monitorIssues
        .filter((issue) => issue.monitorNextCheckAt)
        .map((issue) => ({
          id: `monitor:${issue.id}`,
          source: "issue_monitor" as const,
          title: issue.title,
          description: null,
          startsAt: issue.monitorNextCheckAt!.toISOString(),
          endsAt: null,
          allDay: false,
          location: null,
          color: null,
          editable: false,
          eventId: null,
          href: `/issues/${issue.identifier ?? issue.id}`,
          meta: `Monitor check · ${issue.status}`,
        })),
    ];

    const payload: CalendarRangeResponse = {
      from: query.from,
      to: query.to,
      items: sortByStart(items),
    };
    res.json(payload);
  });

  router.post(
    "/companies/:companyId/calendar/events",
    validate(createCalendarEventSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      await assertCompanyAccess(req, companyId);
      const startsAt = parseEventDate(req.body.startsAt);
      const endsAt = parseEventDate(req.body.endsAt ?? null);
      if (!startsAt) throw unprocessable("Start time is required");
      if (endsAt && endsAt.getTime() < startsAt.getTime()) {
        throw unprocessable("End time must be after start time");
      }
      const actor = getActorInfo(req);
      const [event] = await db
        .insert(calendarEvents)
        .values({
          companyId,
          title: req.body.title,
          description: req.body.description ?? null,
          startsAt,
          endsAt,
          allDay: req.body.allDay ?? false,
          location: req.body.location ?? null,
          color: req.body.color ?? null,
          createdByUserId: actor.actorType === "user" ? actor.actorId : null,
          createdByAgentId: actor.agentId ?? null,
        })
        .returning();
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "calendar_event.created",
        entityType: "calendar_event",
        entityId: event.id,
        details: { title: event.title, startsAt: event.startsAt.toISOString() },
      });
      res.status(201).json(event);
    },
  );

  router.patch(
    "/companies/:companyId/calendar/events/:eventId",
    validate(updateCalendarEventSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const eventId = req.params.eventId as string;
      await assertCompanyAccess(req, companyId);
      const existing = await findEvent(companyId, eventId);
      const nextStartsAt =
        req.body.startsAt !== undefined ? parseEventDate(req.body.startsAt) : existing.startsAt;
      const nextEndsAt =
        req.body.endsAt !== undefined ? parseEventDate(req.body.endsAt) : existing.endsAt;
      if (!nextStartsAt) throw unprocessable("Start time is required");
      if (nextEndsAt && nextEndsAt.getTime() < nextStartsAt.getTime()) {
        throw unprocessable("End time must be after start time");
      }
      const actor = getActorInfo(req);
      const [event] = await db
        .update(calendarEvents)
        .set({
          ...(req.body.title !== undefined ? { title: req.body.title } : {}),
          ...(req.body.description !== undefined ? { description: req.body.description } : {}),
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
          ...(req.body.allDay !== undefined ? { allDay: req.body.allDay } : {}),
          ...(req.body.location !== undefined ? { location: req.body.location } : {}),
          ...(req.body.color !== undefined ? { color: req.body.color } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(calendarEvents.companyId, companyId), eq(calendarEvents.id, eventId)))
        .returning();
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "calendar_event.updated",
        entityType: "calendar_event",
        entityId: eventId,
        details: { title: event.title },
      });
      res.json(event);
    },
  );

  router.delete("/companies/:companyId/calendar/events/:eventId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const eventId = req.params.eventId as string;
    await assertCompanyAccess(req, companyId);
    const existing = await findEvent(companyId, eventId);
    await db
      .delete(calendarEvents)
      .where(and(eq(calendarEvents.companyId, companyId), eq(calendarEvents.id, eventId)));
    const actor = getActorInfo(req);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      runId: actor.runId,
      action: "calendar_event.deleted",
      entityType: "calendar_event",
      entityId: eventId,
      details: { title: existing.title },
    });
    res.json({ ok: true });
  });

  return router;
}
