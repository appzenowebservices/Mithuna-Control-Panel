import { Router } from "express";
import type { Db } from "@paperclipai/db";
import { addTeamMemberSchema, createTeamSchema, updateTeamSchema } from "@paperclipai/shared";
import { validate } from "../middleware/validate.js";
import { agentService, logActivity, projectService } from "../services/index.js";
import {
  getBoardResourceScope,
  isScopedBoardSession,
  scopeAllowsTeam,
} from "../services/resource-scope.js";
import { badRequest, conflict, forbidden } from "../errors.js";
import {
  creationActivityDetails,
  creationActorFromRequest,
  recordGovernedCreation,
} from "../services/governed-creation.js";
import { teamService } from "../services/teams.js";
import { assertCompanyAccess, getActorInfo } from "./authz.js";

export function teamRoutes(db: Db) {
  const router = Router();
  const teams = teamService(db);
  const projects = projectService(db);
  const agents = agentService(db);

  async function canManageTeam(
    req: import("express").Request,
    companyId: string,
    teamId: string,
  ) {
    if (!isScopedBoardSession(req, companyId)) return true;
    const scope = await getBoardResourceScope(db, req, companyId);
    return scope.teamRoles.get(teamId) === "lead";
  }

  async function assertTeamLead(companyId: string, leadAgentId: string | null | undefined) {
    if (!leadAgentId) return;
    const agent = await agents.getById(leadAgentId);
    if (!agent || agent.companyId !== companyId) {
      throw conflict("Lead agent does not belong to this company");
    }
    if (agent.status === "terminated" || agent.status === "pending_approval") {
      throw badRequest("Lead agent must be an active member of the company");
    }
  }

  router.param("teamId", async (req, res, next, teamId) => {
    if (req.actor.type !== "board" || req.actor.source !== "session") return next();
    const team = await teams.getById(teamId);
    if (!team) return next();
    const scope = await getBoardResourceScope(db, req, team.companyId);
    if (scope.scoped && !scopeAllowsTeam(scope, team.id)) {
      res.status(403).json({
        error:
          "Team is outside your assigned teams. Ask a company admin to add you to this team.",
      });
      return;
    }
    next();
  });

  router.get("/companies/:companyId/teams", async (req, res) => {
    const companyId = req.params.companyId as string;
    await assertCompanyAccess(req, companyId);
    const list = await teams.listByCompany(companyId);
    const scope =
      req.actor.type === "board" && req.actor.source === "session"
        ? await getBoardResourceScope(db, req, companyId)
        : null;
    res.json(scope?.scoped ? list.filter((team) => scopeAllowsTeam(scope, team.id)) : list);
  });

  router.post("/companies/:companyId/teams", validate(createTeamSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    await assertCompanyAccess(req, companyId);
    if (isScopedBoardSession(req, companyId)) {
      throw forbidden("Only company owners or admins can create teams.");
    }
    const { name, description, leadAgentId, color, metadata, createProject } = req.body;
    await assertTeamLead(companyId, leadAgentId);
    const team = await teams.create({
      companyId,
      name,
      description: description ?? null,
      leadAgentId: leadAgentId ?? null,
      color: color ?? null,
      metadata: metadata ?? {},
    });
    const creationActor = creationActorFromRequest(req);
    await logActivity(db, {
      companyId,
      actorType: creationActor.actorType,
      actorId: creationActor.actorId,
      agentId: creationActor.agentId,
      runId: creationActor.runId,
      action: "team.created",
      entityType: "team",
      entityId: team.id,
      details: creationActivityDetails(creationActor, { name: team.name }),
    });
    await recordGovernedCreation(db, {
      companyId,
      entityType: "team",
      entityId: team.id,
      actor: creationActor,
    });

    if (createProject) {
      try {
        const project = await projects.create(companyId, {
          name: team.name,
          description: team.description,
          status: "backlog",
          teamId: team.id,
          leadAgentId: team.leadAgentId,
          color: team.color,
        });
        await logActivity(db, {
          companyId,
          actorType: creationActor.actorType,
          actorId: creationActor.actorId,
          agentId: creationActor.agentId,
          runId: creationActor.runId,
          action: "project.created",
          entityType: "project",
          entityId: project.id,
          details: creationActivityDetails(creationActor, {
            name: project.name,
            teamId: team.id,
            leadAgentId: team.leadAgentId,
            source: "team.create",
          }),
        });
        await recordGovernedCreation(db, {
          companyId,
          entityType: "project",
          entityId: project.id,
          actor: creationActor,
          metadata: { createdWithTeam: true },
        });
      } catch (error) {
        await teams.delete(team.id).catch(() => undefined);
        throw error;
      }
    }

    res.status(201).json((await teams.getById(team.id)) ?? team);
  });

  router.get("/companies/:companyId/teams/:teamId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const teamId = req.params.teamId as string;
    await assertCompanyAccess(req, companyId);
    const team = await teams.getById(teamId);
    if (!team || team.companyId !== companyId) {
      return res.status(404).json({ error: "Team not found" });
    }
    res.json(team);
  });

  router.get("/companies/:companyId/teams/:teamId/agents", async (req, res) => {
    const companyId = req.params.companyId as string;
    const teamId = req.params.teamId as string;
    await assertCompanyAccess(req, companyId);
    const agents = await teams.listAgentsByTeam(companyId, teamId);
    res.json(agents);
  });

  router.get("/companies/:companyId/teams/:teamId/projects", async (req, res) => {
    const companyId = req.params.companyId as string;
    const teamId = req.params.teamId as string;
    await assertCompanyAccess(req, companyId);
    const projects = await teams.listProjectsByTeam(companyId, teamId);
    res.json(projects);
  });

  router.get("/companies/:companyId/teams/:teamId/members", async (req, res) => {
    const companyId = req.params.companyId as string;
    const teamId = req.params.teamId as string;
    await assertCompanyAccess(req, companyId);
    res.json(await teams.listMembers(companyId, teamId));
  });

  router.post(
    "/companies/:companyId/teams/:teamId/members",
    validate(addTeamMemberSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const teamId = req.params.teamId as string;
      await assertCompanyAccess(req, companyId);
      if (!(await canManageTeam(req, companyId, teamId))) {
        throw forbidden("Only company owners/admins or this team's lead can add members.");
      }
      const member = await teams.addMember({
        companyId,
        teamId,
        email: req.body.email,
        membershipRole: req.body.membershipRole,
        agentIds: req.body.agentIds,
      });
      const actor = getActorInfo(req);
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "team.member_added",
        entityType: "team",
        entityId: teamId,
        details: {
          userId: member.userId,
          role: member.role,
          agentIds: member.agents.map((agent) => agent.id),
        },
      });
      res.status(201).json(member);
    },
  );

  router.delete("/companies/:companyId/teams/:teamId/members/:userId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const teamId = req.params.teamId as string;
    const userId = req.params.userId as string;
    await assertCompanyAccess(req, companyId);
    if (!(await canManageTeam(req, companyId, teamId))) {
      throw forbidden("Only company owners/admins or this team's lead can remove members.");
    }
    await teams.removeMember(companyId, teamId, userId);
    const actor = getActorInfo(req);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      runId: actor.runId,
      action: "team.member_removed",
      entityType: "team",
      entityId: teamId,
      details: { userId },
    });
    res.status(204).send();
  });

  router.patch("/companies/:companyId/teams/:teamId", validate(updateTeamSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    const teamId = req.params.teamId as string;
    await assertCompanyAccess(req, companyId);
    const team = await teams.getById(teamId);
    if (!team || team.companyId !== companyId) {
      return res.status(404).json({ error: "Team not found" });
    }
    if (!(await canManageTeam(req, companyId, teamId))) {
      throw forbidden("Only company owners/admins or this team's lead can edit the team.");
    }
    const { name, description, leadAgentId, color, metadata } = req.body;
    await assertTeamLead(companyId, leadAgentId);
    const updated = await teams.update(teamId, {
      name,
      description: description ?? null,
      leadAgentId: leadAgentId ?? null,
      color: color ?? null,
      metadata,
    });
    res.json(updated);
  });

  router.delete("/companies/:companyId/teams/:teamId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const teamId = req.params.teamId as string;
    await assertCompanyAccess(req, companyId);
    const team = await teams.getById(teamId);
    if (!team || team.companyId !== companyId) {
      return res.status(404).json({ error: "Team not found" });
    }
    if (isScopedBoardSession(req, companyId)) {
      throw forbidden("Only company owners or admins can delete teams.");
    }
    await teams.delete(teamId);
    res.status(204).send();
  });

  return router;
}