import { eq } from "drizzle-orm";
import type { Request } from "express";
import type { Db } from "@paperclipai/db";
import {
  agents,
  companies,
  entityContributors,
  heartbeatRuns,
  projects,
  teams,
} from "@paperclipai/db";

/**
 * Human and AI creation share one provenance model:
 *
 *   kind:   "human" | "ai" | "system"
 *   source: "ui" | "api" | "agent" | "import" | "system"
 *
 * `ai` actors carry the agent id, the API key id when known, and the model
 * used by the run, so an entity created by an LLM is attributable and can be
 * shown next to human authors in the UI.
 */
export type CreationKind = "human" | "ai" | "system";
export type CreationSource = "ui" | "api" | "agent" | "import" | "system";

export interface CreationActor {
  kind: CreationKind;
  actorType: "user" | "agent" | "system";
  actorId: string;
  userId: string | null;
  agentId: string | null;
  agentKeyId: string | null;
  runId: string | null;
  model: string | null;
  source: CreationSource;
}

export type CreationEntityType = "company" | "team" | "agent" | "project";

const VALID_SOURCES = new Set<CreationSource>(["ui", "api", "agent", "import", "system"]);

function headerValue(req: Request, name: string): string | null {
  const value = typeof req.get === "function" ? req.get(name) : undefined;
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Optional explicit source. Clients (UI, CLI, MCP tools) may send
 * `x-paperclip-creation-source`; otherwise board sessions default to `ui`
 * and agent keys default to `agent`.
 */
export function creationSourceFromRequest(req: Request): CreationSource {
  const override = headerValue(req, "x-paperclip-creation-source")?.toLowerCase() as
    | CreationSource
    | undefined;
  if (override && VALID_SOURCES.has(override)) return override;
  if (req.actor.type === "agent") return "agent";
  if (req.actor.type === "board") {
    return req.actor.source === "local_implicit" ? "system" : "ui";
  }
  return "system";
}

export function creationActorFromRequest(req: Request, modelHint?: string | null): CreationActor {
  const source = creationSourceFromRequest(req);
  const model = headerValue(req, "x-paperclip-ai-model") ?? modelHint?.trim() ?? null;

  if (req.actor.type === "agent") {
    const agentId = req.actor.agentId ?? null;
    return {
      kind: "ai",
      actorType: "agent",
      actorId: agentId ?? "unknown-agent",
      userId: null,
      agentId,
      agentKeyId: req.actor.keyId ?? null,
      runId: req.actor.runId ?? null,
      model,
      source: source === "system" ? "agent" : source,
    };
  }

  if (req.actor.type === "board") {
    // Instance admins may attribute a board-session creation to an AI agent
    // (e.g. the operator agent acting on the human's behalf). The ledger still
    // records the human's session as the actor and the agent as the author.
    const aiAgentId = headerValue(req, "x-paperclip-ai-agent-id");
    const canAttributeAi = req.actor.isInstanceAdmin || req.actor.source === "local_implicit";
    if (aiAgentId && canAttributeAi) {
      return {
        kind: "ai",
        actorType: "agent",
        actorId: aiAgentId,
        userId: req.actor.userId ?? null,
        agentId: aiAgentId,
        agentKeyId: req.actor.keyId ?? null,
        runId: req.actor.runId ?? null,
        model,
        source: source === "ui" ? "agent" : source,
      };
    }
    return {
      kind: "human",
      actorType: "user",
      actorId: req.actor.userId ?? "board",
      userId: req.actor.userId ?? null,
      agentId: null,
      agentKeyId: null,
      runId: req.actor.runId ?? null,
      model: null,
      source,
    };
  }

  return {
    kind: "system",
    actorType: "system",
    actorId: "system",
    userId: null,
    agentId: null,
    agentKeyId: null,
    runId: null,
    model: null,
    source: "system",
  };
}

/** Activity-log details shared by every governed creation. */
export function creationActivityDetails(actor: CreationActor, extra?: Record<string, unknown>) {
  return {
    ...extra,
    createdByKind: actor.kind,
    createdByActorId: actor.actorId,
    createdBySource: actor.source,
    ...(actor.model ? { createdByModel: actor.model } : {}),
    ...(actor.agentId ? { agentId: actor.agentId } : {}),
    ...(actor.agentKeyId ? { agentKeyId: actor.agentKeyId } : {}),
  };
}

/**
 * Stamp the `created_by_*` columns on the created row. Kept in one place so
 * UI, API, and AI-agent creation write exactly the same provenance shape.
 */
export async function applyCreationProvenance(
  db: Db,
  input: {
    entityType: CreationEntityType;
    entityId: string;
    actor: CreationActor;
    actorName?: string | null;
  },
) {
  const stamp = {
    createdByKind: input.actor.kind,
    createdByActorId: input.actor.kind === "human"
      ? (input.actor.userId ?? input.actor.actorId)
      : input.actor.actorId,
    createdByModel: input.actor.model,
    createdBySource: input.actor.source,
  };

  if (input.entityType === "company") {
    await db.update(companies).set(stamp).where(eq(companies.id, input.entityId));
    return;
  }
  if (input.entityType === "team") {
    await db.update(teams).set(stamp).where(eq(teams.id, input.entityId));
    return;
  }
  if (input.entityType === "project") {
    await db.update(projects).set(stamp).where(eq(projects.id, input.entityId));
    return;
  }
  await db.update(agents).set(stamp).where(eq(agents.id, input.entityId));
}

/**
 * Append an author row to the collaboration ledger. Idempotent: replaying the
 * same creation (retry, import) does not duplicate the contributor.
 */
export async function recordEntityContributor(
  db: Db,
  input: {
    companyId: string;
    entityType: CreationEntityType;
    entityId: string;
    actor: CreationActor;
    role?: "author" | "collaborator" | "reviewer";
    metadata?: Record<string, unknown>;
  },
) {
  const contributorId = input.actor.kind === "human"
    ? (input.actor.userId ?? input.actor.actorId)
    : input.actor.actorId;

  await db
    .insert(entityContributors)
    .values({
      companyId: input.companyId,
      entityType: input.entityType,
      entityId: input.entityId,
      contributorType: input.actor.kind,
      contributorId,
      agentId: input.actor.agentId,
      agentKeyId: input.actor.agentKeyId,
      model: input.actor.model,
      source: input.actor.source,
      role: input.role ?? "author",
      metadata: input.metadata ?? null,
    })
    .onConflictDoNothing();
}

/**
 * True when the run was woken by an accepted confirmation interaction, i.e.
 * the human already approved the proposal this run is about to execute.
 * Kept pure so the policy gate can be unit tested without a database.
 */
export function isAcceptedHumanApprovalContext(contextSnapshot: unknown): boolean {
  if (!contextSnapshot || typeof contextSnapshot !== "object" || Array.isArray(contextSnapshot)) {
    return false;
  }
  const context = contextSnapshot as Record<string, unknown>;
  const kind = typeof context.interactionKind === "string" ? context.interactionKind.trim() : "";
  const status = typeof context.interactionStatus === "string" ? context.interactionStatus.trim() : "";
  if (status !== "accepted") return false;
  return kind === "request_confirmation" || kind === "request_checkbox_confirmation";
}

/**
 * Resolve whether the current actor counts as human-approved for a governed
 * action (goal/issue creation).
 *
 * - Board users are the human, so they always pass.
 * - Agents pass only when their current run was woken by an accepted
 *   confirmation interaction. A bare heartbeat has no accepted approval, so it
 *   is blocked and must ask the human first.
 */
export async function resolveHumanApprovalForActor(
  db: Db,
  actor: {
    actorType: "user" | "agent";
    agentId: string | null;
    runId: string | null;
  },
): Promise<boolean> {
  if (actor.actorType !== "agent") return true;
  if (!actor.runId) return false;

  const run = await db
    .select({
      agentId: heartbeatRuns.agentId,
      contextSnapshot: heartbeatRuns.contextSnapshot,
    })
    .from(heartbeatRuns)
    .where(eq(heartbeatRuns.id, actor.runId))
    .then((rows) => rows[0] ?? null);
  if (!run) return false;
  if (actor.agentId && run.agentId !== actor.agentId) return false;
  return isAcceptedHumanApprovalContext(run.contextSnapshot);
}

/**
 * One call used by every creation route: stamps the row and records the
 * contributor. Returns the contributor payload so callers can echo it.
 */
export async function recordGovernedCreation(
  db: Db,
  input: {
    companyId: string;
    entityType: CreationEntityType;
    entityId: string;
    actor: CreationActor;
    metadata?: Record<string, unknown>;
  },
) {
  await applyCreationProvenance(db, {
    entityType: input.entityType,
    entityId: input.entityId,
    actor: input.actor,
  });
  await recordEntityContributor(db, {
    companyId: input.companyId,
    entityType: input.entityType,
    entityId: input.entityId,
    actor: input.actor,
    metadata: input.metadata,
  });
}
