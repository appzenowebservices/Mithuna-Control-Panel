import { Router } from "express";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { agents, authUsers, issues } from "@paperclipai/db";
import { normalizeIssueIdentifier } from "@paperclipai/shared";
import { validate } from "../middleware/validate.js";
import { activityService, normalizeActivityLimit } from "../services/activity.js";
import { assertAuthenticated, assertBoard, assertCompanyAccess } from "./authz.js";
import { accessService, heartbeatService, issueService } from "../services/index.js";
import { getBoardResourceScope } from "../services/resource-scope.js";
import { sanitizeRecord } from "../redaction.js";

const createActivitySchema = z.object({
  actorType: z.enum(["agent", "user", "system", "plugin"]).optional().default("system"),
  actorId: z.string().min(1),
  action: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  agentId: z.string().uuid().optional().nullable(),
  details: z.record(z.unknown()).optional().nullable(),
});

export function activityRoutes(db: Db) {
  const router = Router();
  const svc = activityService(db);
  const access = accessService(db);
  const heartbeat = heartbeatService(db);
  const issueSvc = issueService(db);

  async function assertCompanyScopeReadAllowed(req: Parameters<typeof assertCompanyAccess>[0], res: any, companyId: string) {
    const decision = await access.decide({
      actor: req.actor,
      action: "company_scope:read",
      resource: { type: "company", companyId },
    });
    if (decision.allowed) return true;
    res.status(403).json({ error: "Activity is outside this actor's authorization boundary" });
    return false;
  }

  async function assertIssueReadAllowed(req: Parameters<typeof assertCompanyAccess>[0], res: any, issue: {
    id: string;
    companyId: string;
    projectId: string | null;
    parentId: string | null;
    assigneeAgentId: string | null;
    assigneeUserId: string | null;
    status: string;
  }) {
    const decision = await access.decide({
      actor: req.actor,
      action: "issue:read",
      resource: {
        type: "issue",
        companyId: issue.companyId,
        issueId: issue.id,
        projectId: issue.projectId,
        parentIssueId: issue.parentId,
        assigneeAgentId: issue.assigneeAgentId,
        assigneeUserId: issue.assigneeUserId,
        status: issue.status,
      },
    });
    if (decision.allowed) return true;
    res.status(403).json({ error: "Issue activity is outside this actor's authorization boundary" });
    return false;
  }

  async function resolveIssueByRef(rawId: string) {
    const identifier = normalizeIssueIdentifier(rawId);
    if (identifier) {
      return issueSvc.getByIdentifier(identifier);
    }
    return issueSvc.getById(rawId);
  }

  router.get("/companies/:companyId/activity", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const scope =
      req.actor.type === "board" && req.actor.source === "session"
        ? await getBoardResourceScope(db, req, companyId)
        : null;
    if (!scope?.scoped && !(await assertCompanyScopeReadAllowed(req, res, companyId))) return;

    const filters = {
      companyId,
      agentId: req.query.agentId as string | undefined,
      entityType: req.query.entityType as string | undefined,
      entityId: req.query.entityId as string | undefined,
      limit: normalizeActivityLimit(Number(req.query.limit)),
    };
    const result = await svc.list(filters);
    let events = Array.isArray(result) ? result : [];
    if (scope?.scoped) {
      const projectIds = [...scope.projectIds];
      const issueIds = projectIds.length
        ? await db
            .select({ id: issues.id })
            .from(issues)
            .where(and(eq(issues.companyId, companyId), inArray(issues.projectId, projectIds)))
            .then((rows) => new Set(rows.map((row) => row.id)))
        : new Set<string>();
      events = events.filter((event) => {
        if (event.entityType === "project") return scope.projectIds.has(event.entityId);
        if (event.entityType === "agent") return scope.agentIds.has(event.entityId);
        if (event.entityType === "team") return scope.teamIds.has(event.entityId);
        if (event.entityType === "issue") return issueIds.has(event.entityId);
        return false;
      });
    }
    const agentActorIds = Array.from(
      new Set(events.filter((event) => event.actorType === "agent").map((event) => event.actorId)),
    );
    const userActorIds = Array.from(
      new Set(events.filter((event) => event.actorType === "user").map((event) => event.actorId)),
    );
    const [agentRows, userRows] = await Promise.all([
      agentActorIds.length
        ? db
            .select({ id: agents.id, name: agents.name, companyId: agents.companyId })
            .from(agents)
            .where(inArray(agents.id, agentActorIds))
        : Promise.resolve([]),
      userActorIds.length
        ? db
            .select({ id: authUsers.id, name: authUsers.name, email: authUsers.email })
            .from(authUsers)
            .where(inArray(authUsers.id, userActorIds))
        : Promise.resolve([]),
    ]);
    const agentById = new Map(agentRows.map((row) => [row.id, row]));
    const userById = new Map(userRows.map((row) => [row.id, row]));
    const enriched = events.map((event) => {
      const details = (event.details ?? {}) as Record<string, unknown>;
      const createdByKind = typeof details.createdByKind === "string" ? details.createdByKind : null;
      const actorKind =
        createdByKind === "ai" || createdByKind === "human" || createdByKind === "system"
          ? createdByKind
          : event.actorType === "agent"
            ? "ai"
            : event.actorType === "user"
              ? "human"
              : "system";
      const actorName =
        event.actorType === "agent"
          ? (agentById.get(event.actorId)?.name ?? null)
          : event.actorType === "user"
            ? (userById.get(event.actorId)?.name ?? null)
            : null;
      const actorModel =
        typeof details.createdByModel === "string" ? details.createdByModel : null;
      return { ...event, actorName, actorKind, actorModel };
    });
    res.json(enriched);
  });

  router.post("/companies/:companyId/activity", validate(createActivitySchema), async (req, res) => {
    assertBoard(req);
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const event = await svc.create({
      companyId,
      ...req.body,
      details: req.body.details ? sanitizeRecord(req.body.details) : null,
    });
    res.status(201).json(event);
  });

  router.get("/issues/:id/activity", async (req, res) => {
    const rawId = req.params.id as string;
    const issue = await resolveIssueByRef(rawId);
    if (!issue) {
      res.status(404).json({ error: "Issue not found" });
      return;
    }
    assertCompanyAccess(req, issue.companyId);
    if (!(await assertIssueReadAllowed(req, res, issue))) return;
    const result = await svc.forIssue(issue.id);
    res.json(result);
  });

  router.get("/issues/:id/runs", async (req, res) => {
    const rawId = req.params.id as string;
    const issue = await resolveIssueByRef(rawId);
    if (!issue) {
      res.status(404).json({ error: "Issue not found" });
      return;
    }
    assertCompanyAccess(req, issue.companyId);
    if (!(await assertIssueReadAllowed(req, res, issue))) return;
    const result = await svc.runsForIssue(issue.companyId, issue.id);
    res.json(result);
  });

  router.get("/heartbeat-runs/:runId/issues", async (req, res) => {
    assertAuthenticated(req);
    const runId = req.params.runId as string;
    const run = await heartbeat.getRun(runId);
    if (!run) {
      res.json([]);
      return;
    }
    assertCompanyAccess(req, run.companyId);
    if (!(await assertCompanyScopeReadAllowed(req, res, run.companyId))) return;
    const result = await svc.issuesForRun(runId);
    res.json(result);
  });

  return router;
}
