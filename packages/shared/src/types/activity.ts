export interface ActivityEvent {
  id: string;
  companyId: string;
  actorType: "agent" | "user" | "system" | "plugin";
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  agentId: string | null;
  runId: string | null;
  details: Record<string, unknown> | null;
  /** Resolved display name for the actor (agent/user), when available. */
  actorName?: string | null;
  /** Human/AI/system authorship of the action. */
  actorKind?: "human" | "ai" | "system";
  /** Model used by an AI actor, when recorded. */
  actorModel?: string | null;
  createdAt: Date;
}
