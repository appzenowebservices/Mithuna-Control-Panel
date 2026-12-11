import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import {
  agentMemberships,
  agents,
  authUsers,
  companies,
  companyMemberships,
  projectMemberships,
  projects,
  teamMemberships,
  teams,
} from "@paperclipai/db";
import type { ProjectPeopleResponse, ProjectPerson } from "@paperclipai/shared";
import { conflict, notFound } from "../errors.js";
import { logger } from "../middleware/logger.js";
import { sendTeamAssignmentEmail } from "./welcome-email.js";

export function projectPeopleService(db: Db) {
  async function projectOrThrow(companyId: string, projectId: string) {
    const project = await db
      .select({
        id: projects.id,
        companyId: projects.companyId,
        name: projects.name,
        teamId: projects.teamId,
      })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.companyId, companyId)))
      .then((rows) => rows[0] ?? null);
    if (!project) throw notFound("Project not found");
    return project;
  }

  async function list(companyId: string, projectId: string): Promise<ProjectPeopleResponse> {
    const project = await projectOrThrow(companyId, projectId);

    const [directRows, teamRows, companyRows] = await Promise.all([
      db
        .select({ userId: projectMemberships.userId })
        .from(projectMemberships)
        .where(
          and(
            eq(projectMemberships.companyId, companyId),
            eq(projectMemberships.projectId, projectId),
            eq(projectMemberships.state, "joined"),
          ),
        ),
      project.teamId
        ? db
            .select({
              userId: teamMemberships.principalId,
              teamRole: teamMemberships.membershipRole,
            })
            .from(teamMemberships)
            .where(
              and(
                eq(teamMemberships.teamId, project.teamId),
                eq(teamMemberships.principalType, "user"),
                eq(teamMemberships.status, "active"),
              ),
            )
        : Promise.resolve([]),
      db
        .select({
          userId: companyMemberships.principalId,
          companyRole: companyMemberships.membershipRole,
        })
        .from(companyMemberships)
        .where(
          and(
            eq(companyMemberships.companyId, companyId),
            eq(companyMemberships.principalType, "user"),
            eq(companyMemberships.status, "active"),
          ),
        ),
    ]);

    const directIds = new Set(directRows.map((row) => row.userId));
    const teamRoleById = new Map(teamRows.map((row) => [row.userId, row.teamRole]));
    const companyRoleById = new Map(companyRows.map((row) => [row.userId, row.companyRole]));
    const userIds = [...new Set([...directIds, ...teamRoleById.keys()])];
    if (userIds.length === 0) return { members: [], canManage: false };

    const [users, agentRows] = await Promise.all([
      db
        .select({
          id: authUsers.id,
          name: authUsers.name,
          email: authUsers.email,
          image: authUsers.image,
        })
        .from(authUsers)
        .where(inArray(authUsers.id, userIds)),
      db
        .select({
          userId: agentMemberships.userId,
          agentId: agentMemberships.agentId,
          agentName: agents.name,
          agentIcon: agents.icon,
        })
        .from(agentMemberships)
        .innerJoin(agents, eq(agents.id, agentMemberships.agentId))
        .where(
          and(
            eq(agentMemberships.companyId, companyId),
            eq(agentMemberships.state, "joined"),
            inArray(agentMemberships.userId, userIds),
          ),
        ),
    ]);

    const agentsByUser = new Map<string, ProjectPerson["agents"]>();
    for (const row of agentRows) {
      const list = agentsByUser.get(row.userId) ?? [];
      list.push({ id: row.agentId, name: row.agentName, icon: row.agentIcon });
      agentsByUser.set(row.userId, list);
    }
    const userById = new Map(users.map((user) => [user.id, user]));

    const members = userIds
      .map((userId) => {
        const user = userById.get(userId);
        if (!user) return null;
        const sources: ProjectPerson["sources"] = [];
        if (directIds.has(userId)) sources.push("direct");
        if (teamRoleById.has(userId)) sources.push("team");
        return {
          userId,
          name: user.name,
          email: user.email,
          image: user.image,
          companyRole: companyRoleById.get(userId) ?? null,
          teamRole: teamRoleById.get(userId) ?? null,
          sources,
          agents: agentsByUser.get(userId) ?? [],
        } satisfies ProjectPerson;
      })
      .filter((member): member is ProjectPerson => member !== null)
      .sort((left, right) => left.name.localeCompare(right.name));

    return { members, canManage: false };
  }

  async function assignAgents(
    companyId: string,
    projectTeamId: string | null,
    userId: string,
    requestedAgentIds: string[],
  ) {
    const teamAgents = projectTeamId
      ? await db
          .select({ id: agents.id, name: agents.name, status: agents.status })
          .from(agents)
          .where(and(eq(agents.companyId, companyId), eq(agents.teamId, projectTeamId)))
      : [];
    const assignable = teamAgents.filter(
      (agent) => agent.status !== "terminated" && agent.status !== "pending_approval",
    );
    const requested = new Set(requestedAgentIds);
    const assigned =
      requestedAgentIds.length > 0
        ? assignable.filter((agent) => requested.has(agent.id))
        : assignable;
    const now = new Date();
    for (const agent of assigned) {
      await db
        .insert(agentMemberships)
        .values({
          companyId,
          agentId: agent.id,
          userId,
          state: "joined",
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            agentMemberships.companyId,
            agentMemberships.userId,
            agentMemberships.agentId,
          ],
          set: { state: "joined", updatedAt: now },
        });
    }
    return assigned;
  }

  async function add(
    companyId: string,
    projectId: string,
    input: { email: string; agentIds: string[] },
  ) {
    const project = await projectOrThrow(companyId, projectId);
    const email = input.email.trim().toLowerCase();
    const user = await db
      .select({ id: authUsers.id, name: authUsers.name, email: authUsers.email })
      .from(authUsers)
      .where(sql`lower(${authUsers.email}) = ${email}`)
      .then((rows) => rows[0] ?? null);
    if (!user) throw notFound("No account exists for that email. Ask them to sign up first.");

    const companyMember = await db
      .select({ id: companyMemberships.id })
      .from(companyMemberships)
      .where(
        and(
          eq(companyMemberships.companyId, companyId),
          eq(companyMemberships.principalType, "user"),
          eq(companyMemberships.principalId, user.id),
          eq(companyMemberships.status, "active"),
        ),
      )
      .then((rows) => rows[0] ?? null);
    if (!companyMember) throw conflict("That user is not an active member of this company.");

    const now = new Date();
    await db
      .insert(projectMemberships)
      .values({
        companyId,
        projectId,
        userId: user.id,
        state: "joined",
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          projectMemberships.companyId,
          projectMemberships.userId,
          projectMemberships.projectId,
        ],
        set: { state: "joined", updatedAt: now },
      });

    const assignedAgents = await assignAgents(
      companyId,
      project.teamId,
      user.id,
      input.agentIds,
    );

    const [company, team] = await Promise.all([
      db
        .select({ name: companies.name })
        .from(companies)
        .where(eq(companies.id, companyId))
        .then((rows) => rows[0] ?? null),
      project.teamId
        ? db
            .select({ name: teams.name })
            .from(teams)
            .where(eq(teams.id, project.teamId))
            .then((rows) => rows[0] ?? null)
        : Promise.resolve(null),
    ]);

    void sendTeamAssignmentEmail(
      {
        email: user.email,
        name: user.name,
        companyName: company?.name ?? null,
        teamName: team?.name ?? "Company-wide",
        projectNames: [project.name],
        agentNames: assignedAgents.map((agent) => agent.name),
        membershipRole: "Project member",
      },
      logger,
    ).catch(() => {});

    return { userId: user.id };
  }

  async function remove(companyId: string, projectId: string, userId: string) {
    const project = await projectOrThrow(companyId, projectId);
    await db
      .delete(projectMemberships)
      .where(
        and(
          eq(projectMemberships.companyId, companyId),
          eq(projectMemberships.projectId, projectId),
          eq(projectMemberships.userId, userId),
        ),
      );
    const remainsViaTeam = project.teamId
      ? Boolean(
          await db
            .select({ id: teamMemberships.id })
            .from(teamMemberships)
            .where(
              and(
                eq(teamMemberships.teamId, project.teamId),
                eq(teamMemberships.principalType, "user"),
                eq(teamMemberships.principalId, userId),
                eq(teamMemberships.status, "active"),
              ),
            )
            .then((rows) => rows[0] ?? null),
        )
      : false;
    return { remainsViaTeam };
  }

  return { list, add, remove };
}
