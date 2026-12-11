import { z } from "zod";
import { TEAM_MEMBERSHIP_ROLES } from "../types/team.js";

export const addTeamMemberSchema = z.object({
  email: z.string().email(),
  membershipRole: z.enum(TEAM_MEMBERSHIP_ROLES).default("member"),
  agentIds: z.array(z.string().uuid()).optional().default([]),
});

export type AddTeamMember = z.infer<typeof addTeamMemberSchema>;

export const createTeamSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).optional().nullable(),
  leadAgentId: z.string().uuid().optional().nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
  metadata: z.record(z.unknown()).optional(),
  /** Also create the team's first project in the same request. */
  createProject: z.boolean().optional(),
});

export const updateTeamSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).optional().nullable(),
  leadAgentId: z.string().uuid().optional().nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
  metadata: z.record(z.unknown()).optional(),
});

export type CreateTeam = z.infer<typeof createTeamSchema>;
export type UpdateTeam = z.infer<typeof updateTeamSchema>;