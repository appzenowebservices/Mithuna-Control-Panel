import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import {
  agents,
  agentMemberships,
  authUsers,
  companies,
  companyMemberships,
  projectMemberships,
  projects as projectsTable,
  teamMemberships,
  teams as teamsTable,
} from "@paperclipai/db";
import type { TeamMember, TeamMembershipRole } from "@paperclipai/shared";
import { conflict, notFound } from "../errors.js";
import { logger } from "../middleware/logger.js";
import { sendTeamAssignmentEmail } from "./welcome-email.js";

type TeamRow = typeof teamsTable.$inferSelect;

export function teamService(db: Db) {
  return {
    async listByCompany(companyId: string): Promise<(typeof teamsTable.$inferSelect)[]> {
      const rows = await db
        .select({
          id: teamsTable.id,
          companyId: teamsTable.companyId,
          name: teamsTable.name,
          description: teamsTable.description,
          leadAgentId: teamsTable.leadAgentId,
          color: teamsTable.color,
          metadata: teamsTable.metadata,
          createdByKind: teamsTable.createdByKind,
          createdByActorId: teamsTable.createdByActorId,
          createdByModel: teamsTable.createdByModel,
          createdBySource: teamsTable.createdBySource,
          createdAt: teamsTable.createdAt,
          updatedAt: teamsTable.updatedAt,
          agentCount: db
            .select({ count: count(agents.id).as("count") })
            .from(agents)
            .where(and(eq(agents.companyId, companyId), eq(agents.teamId, teamsTable.id)))
            .as("agent_count"),
        })
        .from(teamsTable)
        .where(eq(teamsTable.companyId, companyId))
        .orderBy(teamsTable.name);
      return rows.map((row) => ({
        ...row,
        agentCount: Number(row.agentCount),
      }));
    },

async getById(id: string): Promise<TeamRow | null> {
       return db.select()
         .from(teamsTable)
         .where(eq(teamsTable.id, id))
         .then((rows) => rows[0] ?? null);
     },

     async listAgentsByTeam(companyId: string, teamId: string) {
       const team = await db
         .select()
         .from(teamsTable)
         .where(eq(teamsTable.id, teamId))
         .then((rows) => rows[0] ?? null);
       if (!team || team.companyId !== companyId) {
         return [];
       }
        return db
          .select()
          .from(agents)
          .where(and(eq(agents.companyId, companyId), eq(agents.teamId, teamId)));
      },

      async listProjectsByTeam(companyId: string, teamId: string) {
        const team = await db
          .select()
          .from(teamsTable)
          .where(eq(teamsTable.id, teamId))
          .then((rows) => rows[0] ?? null);
        if (!team || team.companyId !== companyId) {
          return [];
        }
        return db
          .select({
            id: projectsTable.id,
            companyId: projectsTable.companyId,
            teamId: projectsTable.teamId,
            name: projectsTable.name,
            description: projectsTable.description,
            status: projectsTable.status,
            color: projectsTable.color,
            icon: projectsTable.icon,
            goalId: projectsTable.goalId,
            createdAt: projectsTable.createdAt,
            updatedAt: projectsTable.updatedAt,
          })
          .from(projectsTable)
          .where(and(eq(projectsTable.companyId, companyId), eq(projectsTable.teamId, teamId)))
          .orderBy(projectsTable.createdAt);
      },

      async listMembers(companyId: string, teamId: string): Promise<TeamMember[]> {
        const team = await db
          .select({ id: teamsTable.id, companyId: teamsTable.companyId })
          .from(teamsTable)
          .where(eq(teamsTable.id, teamId))
          .then((rows) => rows[0] ?? null);
        if (!team || team.companyId !== companyId) return [];

        const members = await db
          .select({
            membershipId: teamMemberships.id,
            userId: authUsers.id,
            name: authUsers.name,
            email: authUsers.email,
            image: authUsers.image,
            role: teamMemberships.membershipRole,
            createdAt: teamMemberships.createdAt,
          })
          .from(teamMemberships)
          .innerJoin(authUsers, eq(authUsers.id, teamMemberships.principalId))
          .where(
            and(
              eq(teamMemberships.teamId, teamId),
              eq(teamMemberships.principalType, "user"),
              eq(teamMemberships.status, "active"),
            ),
          )
          .orderBy(authUsers.name);

        if (members.length === 0) return [];

        const teamAgents = await db
          .select({ id: agents.id, name: agents.name })
          .from(agents)
          .where(and(eq(agents.companyId, companyId), eq(agents.teamId, teamId)));
        const agentById = new Map(teamAgents.map((agent) => [agent.id, agent]));

        const operating = await db
          .select({
            userId: agentMemberships.userId,
            agentId: agentMemberships.agentId,
          })
          .from(agentMemberships)
          .where(
            and(
              eq(agentMemberships.companyId, companyId),
              eq(agentMemberships.state, "joined"),
              inArray(agentMemberships.userId, members.map((member) => member.userId)),
              inArray(
                agentMemberships.agentId,
                teamAgents.length > 0 ? teamAgents.map((agent) => agent.id) : ["00000000-0000-0000-0000-000000000000"],
              ),
            ),
          );

        const agentsByUser = new Map<string, TeamMember["agents"]>();
        for (const row of operating) {
          const agent = agentById.get(row.agentId);
          if (!agent) continue;
          const list = agentsByUser.get(row.userId) ?? [];
          list.push({ id: agent.id, name: agent.name });
          agentsByUser.set(row.userId, list);
        }

        return members.map((member) => ({
          membershipId: member.membershipId,
          userId: member.userId,
          name: member.name,
          email: member.email,
          image: member.image ?? null,
          role: (member.role || "member") as TeamMembershipRole,
          agents: agentsByUser.get(member.userId) ?? [],
          createdAt: member.createdAt,
        }));
      },

      async addMember(input: {
        companyId: string;
        teamId: string;
        email: string;
        membershipRole: TeamMembershipRole;
        agentIds: string[];
      }): Promise<TeamMember> {
        const team = await db
          .select({ id: teamsTable.id, companyId: teamsTable.companyId, name: teamsTable.name })
          .from(teamsTable)
          .where(eq(teamsTable.id, input.teamId))
          .then((rows) => rows[0] ?? null);
        if (!team || team.companyId !== input.companyId) {
          throw notFound("Team not found");
        }

        const email = input.email.trim().toLowerCase();
        const user = await db
          .select({ id: authUsers.id, name: authUsers.name, email: authUsers.email })
          .from(authUsers)
          .where(sql`lower(${authUsers.email}) = ${email}`)
          .then((rows) => rows[0] ?? null);
        if (!user) {
          throw notFound("No account exists for that email. Ask them to sign up first.");
        }

        const companyMember = await db
          .select({ id: companyMemberships.id })
          .from(companyMemberships)
          .where(
            and(
              eq(companyMemberships.companyId, input.companyId),
              eq(companyMemberships.principalType, "user"),
              eq(companyMemberships.principalId, user.id),
              eq(companyMemberships.status, "active"),
            ),
          )
          .then((rows) => rows[0] ?? null);
        if (!companyMember) {
          throw conflict("That user is not an active member of this company.");
        }

        const now = new Date();
        const existingMembership = await db
          .select({ id: teamMemberships.id })
          .from(teamMemberships)
          .where(
            and(
              eq(teamMemberships.teamId, input.teamId),
              eq(teamMemberships.principalType, "user"),
              eq(teamMemberships.principalId, user.id),
            ),
          )
          .then((rows) => rows[0] ?? null);

        await db
          .insert(teamMemberships)
          .values({
            teamId: input.teamId,
            principalType: "user",
            principalId: user.id,
            membershipRole: input.membershipRole,
            status: "active",
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [
              teamMemberships.teamId,
              teamMemberships.principalType,
              teamMemberships.principalId,
            ],
            set: {
              membershipRole: input.membershipRole,
              status: "active",
              updatedAt: now,
            },
          });

        const teamProjects = await db
          .select({ id: projectsTable.id, name: projectsTable.name })
          .from(projectsTable)
          .where(
            and(
              eq(projectsTable.companyId, input.companyId),
              eq(projectsTable.teamId, input.teamId),
            ),
          );

        for (const project of teamProjects) {
          await db
            .insert(projectMemberships)
            .values({
              companyId: input.companyId,
              projectId: project.id,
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
        }

        const teamAgents = await db
          .select({ id: agents.id, name: agents.name, status: agents.status })
          .from(agents)
          .where(and(eq(agents.companyId, input.companyId), eq(agents.teamId, input.teamId)));
        const assignableAgents = teamAgents.filter(
          (agent) => agent.status !== "terminated" && agent.status !== "pending_approval",
        );
        const requestedAgentIds = new Set(input.agentIds);
        const assignedAgents =
          input.agentIds.length > 0
            ? assignableAgents.filter((agent) => requestedAgentIds.has(agent.id))
            : assignableAgents;

        for (const agent of assignedAgents) {
          await db
            .insert(agentMemberships)
            .values({
              companyId: input.companyId,
              agentId: agent.id,
              userId: user.id,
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

        if (!existingMembership) {
          const company = await db
            .select({ name: companies.name })
            .from(companies)
            .where(eq(companies.id, input.companyId))
            .then((rows) => rows[0] ?? null);
          void sendTeamAssignmentEmail(
            {
              email: user.email,
              name: user.name,
              companyName: company?.name ?? null,
              teamName: team.name,
              projectNames: teamProjects.map((project) => project.name),
              agentNames: assignedAgents.map((agent) => agent.name),
              membershipRole: input.membershipRole,
            },
            logger,
          ).catch(() => {});
        }

        const members = await this.listMembers(input.companyId, input.teamId);
        const member = members.find((row) => row.userId === user.id);
        if (!member) throw conflict("Could not add team member");
        return member;
      },

      async removeMember(companyId: string, teamId: string, userId: string): Promise<void> {
        const team = await db
          .select({ id: teamsTable.id, companyId: teamsTable.companyId })
          .from(teamsTable)
          .where(eq(teamsTable.id, teamId))
          .then((rows) => rows[0] ?? null);
        if (!team || team.companyId !== companyId) {
          throw notFound("Team not found");
        }

        const teamAgentIds = await db
          .select({ id: agents.id })
          .from(agents)
          .where(and(eq(agents.companyId, companyId), eq(agents.teamId, teamId)))
          .then((rows) => rows.map((row) => row.id));

        if (teamAgentIds.length > 0) {
          await db
            .delete(agentMemberships)
            .where(
              and(
                eq(agentMemberships.companyId, companyId),
                eq(agentMemberships.userId, userId),
                inArray(agentMemberships.agentId, teamAgentIds),
              ),
            );
        }

        const teamProjectIds = await db
          .select({ id: projectsTable.id })
          .from(projectsTable)
          .where(
            and(
              eq(projectsTable.companyId, companyId),
              eq(projectsTable.teamId, teamId),
            ),
          )
          .then((rows) => rows.map((row) => row.id));

        if (teamProjectIds.length > 0) {
          await db
            .delete(projectMemberships)
            .where(
              and(
                eq(projectMemberships.companyId, companyId),
                eq(projectMemberships.userId, userId),
                inArray(projectMemberships.projectId, teamProjectIds),
              ),
            );
        }

        await db
          .delete(teamMemberships)
          .where(
            and(
              eq(teamMemberships.teamId, teamId),
              eq(teamMemberships.principalType, "user"),
              eq(teamMemberships.principalId, userId),
            ),
          );
      },

    async create(data: {
      companyId: string;
      name: string;
      description: string | null;
      leadAgentId: string | null;
      color: string | null;
      metadata: Record<string, unknown>;
    }): Promise<TeamRow> {
      const [team] = await db.insert(teamsTable)
        .values({
          id: crypto.randomUUID(),
          companyId: data.companyId,
          name: data.name,
          description: data.description,
          leadAgentId: data.leadAgentId,
          color: data.color,
          metadata: data.metadata,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .returning();
      return team;
    },

    async update(id: string, data: {
      name?: string;
      description?: string | null;
      leadAgentId?: string | null;
      color?: string | null;
      metadata?: Record<string, unknown>;
    }): Promise<TeamRow> {
      const update: Record<string, unknown> = { updatedAt: new Date() };
      if (data.name !== undefined) update.name = data.name;
      if (data.description !== undefined) update.description = data.description;
      if (data.leadAgentId !== undefined) update.leadAgentId = data.leadAgentId;
      if (data.color !== undefined) update.color = data.color;
      if (data.metadata !== undefined) update.metadata = data.metadata;

      const [team] = await db.update(teamsTable)
        .set(update as Partial<TeamRow>)
        .where(eq(teamsTable.id, id))
        .returning();
      return team;
    },

    async delete(id: string): Promise<void> {
      await db.delete(teamsTable)
        .where(eq(teamsTable.id, id));
    },
  };
}