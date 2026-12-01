export const TEAM_MEMBERSHIP_ROLES = ["lead", "member", "viewer"] as const;
export type TeamMembershipRole = (typeof TEAM_MEMBERSHIP_ROLES)[number];

export interface TeamMemberAgent {
  id: string;
  name: string;
}

export interface TeamMember {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: TeamMembershipRole;
  agents: TeamMemberAgent[];
  createdAt: Date;
}

export interface Team {
  id: string;
  companyId: string;
  name: string;
  description: string | null;
  leadAgentId: string | null;
  color: string | null;
  metadata: Record<string, unknown> | null;
  createdByKind?: "human" | "ai" | "system" | null;
  createdByActorId?: string | null;
  createdByModel?: string | null;
  createdBySource?: string | null;
  createdAt: Date;
  updatedAt: Date;
  agentCount?: number;
}