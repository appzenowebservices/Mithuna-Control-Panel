import type { Request } from "express";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import {
  agentMemberships,
  agents,
  projectMemberships,
  projects,
  teamMemberships,
} from "@paperclipai/db";

export type BoardResourceScope = {
  scoped: boolean;
  userId: string | null;
  projectIds: ReadonlySet<string>;
  agentIds: ReadonlySet<string>;
  teamIds: ReadonlySet<string>;
  teamRoles: ReadonlyMap<string, string>;
};

const EMPTY_SCOPE: BoardResourceScope = {
  scoped: false,
  userId: null,
  projectIds: new Set(),
  agentIds: new Set(),
  teamIds: new Set(),
  teamRoles: new Map(),
};

const scopeCache = new WeakMap<object, Map<string, Promise<BoardResourceScope>>>();

type BoardScopeActor = {
  type: "board" | "agent" | "none";
  userId?: string | null;
  source?: string;
  isInstanceAdmin?: boolean;
};

export function boardMembershipRole(req: Request, companyId: string): string | null {
  if (req.actor.type !== "board") return null;
  return (
    req.actor.memberships?.find((membership) => membership.companyId === companyId)?.membershipRole ??
    null
  );
}

/**
 * Scoped board sessions are human users who signed in to a company but are not
 * owners/admins. They only see projects/agents/teams explicitly assigned to
 * them. Board API keys, the local implicit board, instance admins, and cloud
 * tenant actors keep their existing company-wide behavior.
 */
export function isScopedBoardActor(
  actor: BoardScopeActor,
  membershipRole: string | null | undefined,
): boolean {
  if (actor.type !== "board") return false;
  if (actor.source !== "session") return false;
  if (actor.isInstanceAdmin) return false;
  return membershipRole !== "owner" && membershipRole !== "admin";
}

export function isScopedBoardSession(req: Request, companyId: string): boolean {
  return isScopedBoardActor(req.actor, boardMembershipRole(req, companyId));
}

export async function getBoardResourceScope(
  db: Db,
  req: Request,
  companyId: string,
): Promise<BoardResourceScope> {
  return getBoardResourceScopeForActor(db, req.actor, companyId, boardMembershipRole(req, companyId));
}

export async function getBoardResourceScopeForActor(
  db: Db,
  actor: BoardScopeActor,
  companyId: string,
  membershipRole: string | null | undefined,
): Promise<BoardResourceScope> {
  if (!isScopedBoardActor(actor, membershipRole)) return EMPTY_SCOPE;
  const userId = actor.userId;
  if (!userId) return EMPTY_SCOPE;

  const actorKey = actor as object;
  let perActor = scopeCache.get(actorKey);
  if (!perActor) {
    perActor = new Map();
    scopeCache.set(actorKey, perActor);
  }
  const cached = perActor.get(companyId);
  if (cached) return cached;

  const promise = (async () => {
    const [teamRows, projectRows, agentRows] = await Promise.all([
      db
        .select({ teamId: teamMemberships.teamId, role: teamMemberships.membershipRole })
        .from(teamMemberships)
        .where(
          and(
            eq(teamMemberships.principalType, "user"),
            eq(teamMemberships.principalId, userId),
            eq(teamMemberships.status, "active"),
          ),
        ),
      db
        .select({ projectId: projectMemberships.projectId })
        .from(projectMemberships)
        .where(
          and(
            eq(projectMemberships.companyId, companyId),
            eq(projectMemberships.userId, userId),
            eq(projectMemberships.state, "joined"),
          ),
        ),
      db
        .select({ agentId: agentMemberships.agentId })
        .from(agentMemberships)
        .where(
          and(
            eq(agentMemberships.companyId, companyId),
            eq(agentMemberships.userId, userId),
            eq(agentMemberships.state, "joined"),
          ),
        ),
    ]);

    const teamRoles = new Map(teamRows.map((row) => [row.teamId, row.role]));
    const teamIds = new Set(teamRows.map((row) => row.teamId));
    const explicitProjectIds = projectRows.map((row) => row.projectId);
    if (explicitProjectIds.length > 0) {
      const explicitProjects = await db
        .select({ teamId: projects.teamId })
        .from(projects)
        .where(
          and(
            eq(projects.companyId, companyId),
            inArray(projects.id, explicitProjectIds),
          ),
        );
      for (const project of explicitProjects) {
        if (project.teamId) teamIds.add(project.teamId);
      }
    }
    const teamIdList = [...teamIds];

    const [teamProjects, teamAgents] = await Promise.all([
      teamIdList.length > 0
        ? db
            .select({ id: projects.id })
            .from(projects)
            .where(and(eq(projects.companyId, companyId), inArray(projects.teamId, teamIdList)))
        : Promise.resolve([]),
      teamIdList.length > 0
        ? db
            .select({ id: agents.id, status: agents.status })
            .from(agents)
            .where(and(eq(agents.companyId, companyId), inArray(agents.teamId, teamIdList)))
        : Promise.resolve([]),
    ]);

    const projectIds = new Set(projectRows.map((row) => row.projectId));
    for (const project of teamProjects) projectIds.add(project.id);

    const agentIds = new Set(agentRows.map((row) => row.agentId));
    for (const agent of teamAgents) {
      if (agent.status !== "terminated" && agent.status !== "pending_approval") {
        agentIds.add(agent.id);
      }
    }

    return {
      scoped: true,
      userId,
      projectIds,
      agentIds,
      teamIds,
      teamRoles,
    } satisfies BoardResourceScope;
  })();

  perActor.set(companyId, promise);
  return promise;
}

export function scopeAllowsProject(scope: BoardResourceScope, projectId: string | null | undefined) {
  if (!scope.scoped) return true;
  return Boolean(projectId && scope.projectIds.has(projectId));
}

export function scopeAllowsAgent(scope: BoardResourceScope, agentId: string | null | undefined) {
  if (!scope.scoped) return true;
  return Boolean(agentId && scope.agentIds.has(agentId));
}

export function scopeAllowsTeam(scope: BoardResourceScope, teamId: string | null | undefined) {
  if (!scope.scoped) return true;
  return Boolean(teamId && scope.teamIds.has(teamId));
}
