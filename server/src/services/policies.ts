import { createHash } from "node:crypto";
import { and, count, desc, eq, gt, isNull, lte, or } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import {
  companyPolicies,
  policyEvaluations,
  policyExceptions,
} from "@paperclipai/db";
import type {
  PolicyDecision,
  PolicyEvaluationRecord,
  PolicyEvaluationResult,
  PolicyExceptionStatus,
  PolicyFinding,
  PolicyRule,
  PolicyRuleCheck,
  PolicyScope,
  PolicySnapshot,
  PolicyStatus,
} from "@paperclipai/shared";
import { HttpError } from "../errors.js";

type PolicyRow = typeof companyPolicies.$inferSelect;
type ExceptionRow = typeof policyExceptions.$inferSelect;

export interface PolicyActor {
  actorType: "user" | "agent" | "system" | string;
  actorId: string;
  agentId?: string | null;
  runId?: string | null;
}

export interface PolicyEvaluationContext {
  agentId?: string;
  teamId?: string;
  runId?: string;
  model?: string;
  skillKeys?: string[];
  approvedArtifactKeys?: string[];
  evidence?: {
    runIds?: string[];
    issueIds?: string[];
    artifactIds?: string[];
    notes?: string[];
  };
  humanApproved?: boolean;
  approvalId?: string;
  upstreamApproved?: boolean;
  candidateScore?: number;
  baselineScore?: number;
  canonVersion?: number | string;
  estimatedCostCents?: number;
  spentMonthlyCents?: number;
  reviewerRoles?: string[];
  actualRole?: string;
  [key: string]: unknown;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim());
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function policyRulesHash(rules: PolicyRule[]): string {
  return createHash("sha256").update(stableStringify(rules)).digest("hex");
}

function scopeMatches(scope: PolicyScope, action: string, resourceType: string, context: PolicyEvaluationContext) {
  if (scope.actions?.length && !scope.actions.includes("*") && !scope.actions.includes(action)) {
    return false;
  }
  if (
    scope.resourceTypes?.length &&
    !scope.resourceTypes.includes("*") &&
    !scope.resourceTypes.includes(resourceType)
  ) {
    return false;
  }
  if (scope.agentIds?.length) {
    if (!context.agentId || !scope.agentIds.includes(context.agentId)) return false;
  }
  if (scope.teamIds?.length) {
    if (!context.teamId || !scope.teamIds.includes(context.teamId)) return false;
  }
  if (scope.skillKeys?.length) {
    const contextSkills = new Set(context.skillKeys ?? []);
    if (!scope.skillKeys.some((key) => contextSkills.has(key))) return false;
  }
  return true;
}

function ruleMatches(rule: PolicyRule, action: string, resourceType: string) {
  if (rule.action && rule.action !== "*" && rule.action !== action) return false;
  if (rule.resourceType && rule.resourceType !== "*" && rule.resourceType !== resourceType) {
    return false;
  }
  return true;
}

function defaultRuleMessage(rule: PolicyRule): string {
  switch (rule.check) {
    case "requires_human_approval":
      return "A human approval is required before this action can proceed.";
    case "requires_approved_artifact":
      return "An approved upstream artifact is required before this action can proceed.";
    case "requires_evidence":
      return "This action requires evidence linked to canon, a run, an issue, or an artifact.";
    case "requires_skill":
      return "This action requires a skill that the agent does not have.";
    case "allowed_models":
      return "This model is not allowed for this action.";
    case "max_budget":
      return "This action exceeds the allowed budget.";
    case "requires_harness_eval":
      return "This harness edit must beat its baseline evaluation before promotion.";
    case "requires_canon_version":
      return "This action requires a current project canon version.";
    case "requires_review_role":
      return "The reviewing role is not allowed to approve this action.";
    default:
      return "A company policy requires attention.";
  }
}

function evaluateRule(
  rule: PolicyRule,
  context: PolicyEvaluationContext,
): { failed: boolean; evidence: string } | null {
  const params = asRecord(rule.params);

  switch (rule.check) {
    case "requires_human_approval": {
      const approved = context.humanApproved === true || Boolean(asString(context.approvalId));
      return approved
        ? null
        : {
            failed: true,
            evidence: `actor=${String(context.actorType ?? "unknown")}; humanApproved=${String(
              context.humanApproved ?? false,
            )}`,
          };
    }

    case "requires_approved_artifact": {
      const required = asStringArray(params.artifacts ?? params.artifactKeys ?? params.keys);
      if (required.length === 0) {
        return context.upstreamApproved === true
          ? null
          : { failed: true, evidence: "upstreamApproved=false" };
      }
      const approved = new Set(context.approvedArtifactKeys ?? []);
      const missing = required.filter((key) => !approved.has(key));
      return missing.length === 0
        ? null
        : { failed: true, evidence: `Missing approved artifacts: ${missing.join(", ")}` };
    }

    case "requires_evidence": {
      const evidence = asRecord(context.evidence);
      const keys =
        asStringArray(params.keys).length > 0
          ? asStringArray(params.keys)
          : ["runIds", "issueIds", "artifactIds", "notes"];
      const present = keys.filter((key) => asStringArray(evidence[key]).length > 0);
      return present.length > 0
        ? null
        : { failed: true, evidence: `No evidence supplied for: ${keys.join(", ")}` };
    }

    case "requires_skill": {
      const required = asStringArray(params.skills ?? params.skillKeys);
      if (required.length === 0) return null;
      const available = new Set(context.skillKeys ?? []);
      const mode = asString(params.mode) === "any" ? "any" : "all";
      const satisfied =
        mode === "any"
          ? required.some((key) => available.has(key))
          : required.every((key) => available.has(key));
      if (satisfied) return null;
      const missing = required.filter((key) => !available.has(key));
      return {
        failed: true,
        evidence: `Missing skill${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`,
      };
    }

    case "allowed_models": {
      const allowed = asStringArray(params.models ?? params.modelIds);
      if (allowed.length === 0) return null;
      const model = asString(context.model);
      if (!model) return { failed: true, evidence: "No model was supplied for this action." };
      return allowed.includes(model)
        ? null
        : { failed: true, evidence: `Model "${model}" is not in: ${allowed.join(", ")}` };
    }

    case "max_budget": {
      const max = asNumber(params.maxCents ?? params.max ?? params.maxMonthlyCents);
      if (max == null) return null;
      const actual = asNumber(context.estimatedCostCents ?? context.spentMonthlyCents);
      if (actual == null) {
        return { failed: true, evidence: "No budget or cost value was supplied." };
      }
      return actual <= max
        ? null
        : { failed: true, evidence: `${actual} cents exceeds the maximum ${max} cents.` };
    }

    case "requires_harness_eval": {
      const candidate = asNumber(context.candidateScore);
      const baseline = asNumber(context.baselineScore);
      const minGain = asNumber(params.minGain) ?? 0;
      if (candidate == null || baseline == null) {
        return {
          failed: true,
          evidence: "Candidate and baseline scores are required for promotion.",
        };
      }
      return candidate > baseline + minGain
        ? null
        : {
            failed: true,
            evidence: `Candidate ${candidate} must exceed baseline ${baseline} by more than ${minGain}.`,
          };
    }

    case "requires_canon_version": {
      const required = params.version ?? params.minVersion;
      const actual = context.canonVersion;
      if (required == null) return null;
      if (actual == null || String(actual).trim() === "") {
        return { failed: true, evidence: "No canon version was supplied." };
      }
      const requiredNumber = Number(required);
      const actualNumber = Number(actual);
      if (Number.isFinite(requiredNumber) && Number.isFinite(actualNumber)) {
        return actualNumber >= requiredNumber
          ? null
          : { failed: true, evidence: `Canon v${actualNumber} is below required v${requiredNumber}.` };
      }
      return String(actual) === String(required)
        ? null
        : { failed: true, evidence: `Canon "${String(actual)}" does not match "${String(required)}".` };
    }

    case "requires_review_role": {
      const allowed = asStringArray(params.roles);
      if (allowed.length === 0) return null;
      const roles = new Set([
        ...(context.reviewerRoles ?? []),
        ...(context.actualRole ? [context.actualRole] : []),
      ]);
      return allowed.some((role) => roles.has(role))
        ? null
        : { failed: true, evidence: `Allowed review roles: ${allowed.join(", ")}` };
    }

    default:
      return null;
  }
}

export interface EvaluatePolicyInput {
  policies: Array<{
    id: string;
    key: string;
    title: string;
    version: number;
    status: PolicyStatus;
    effectiveAt: Date | null;
    scope: PolicyScope;
    rules: PolicyRule[];
    rulesHash: string;
  }>;
  action: string;
  resourceType: string;
  context: PolicyEvaluationContext;
}

export function evaluatePolicyRules(input: EvaluatePolicyInput): PolicyEvaluationResult {
  const findings: PolicyFinding[] = [];
  let evaluatedRules = 0;
  let policiesEvaluated = 0;

  for (const policy of input.policies) {
    if (policy.status !== "active") continue;
    if (policy.effectiveAt && policy.effectiveAt.getTime() > Date.now()) continue;
    if (!scopeMatches(policy.scope ?? {}, input.action, input.resourceType, input.context)) continue;
    if (!Array.isArray(policy.rules) || policy.rules.length === 0) continue;

    policiesEvaluated += 1;
    for (const rule of policy.rules) {
      if (!ruleMatches(rule, input.action, input.resourceType)) continue;
      evaluatedRules += 1;
      const result = evaluateRule(rule, input.context);
      if (!result?.failed) continue;
      findings.push({
        policyId: policy.id,
        policyKey: policy.key,
        policyTitle: policy.title,
        policyVersion: policy.version,
        ruleId: rule.id,
        ruleCheck: rule.check,
        severity: rule.severity,
        message: rule.message?.trim() || defaultRuleMessage(rule),
        evidence: result.evidence,
      });
    }
  }

  const decision: PolicyDecision = findings.some((finding) => finding.severity === "block")
    ? "block"
    : findings.length > 0
      ? "warn"
      : "allow";

  return {
    decision,
    findings,
    evaluatedRules,
    policies: policiesEvaluated,
    exceptionsUsed: [],
    note:
      evaluatedRules === 0
        ? "No active policy rules matched this action."
        : findings.length === 0
          ? "All matched policy rules passed."
          : "",
  };
}

function snapshotPolicy(policy: PolicyRow): PolicySnapshot {
  return {
    id: policy.id,
    key: policy.key,
    title: policy.title,
    version: policy.version,
    rulesHash: policy.rulesHash,
    rules: policy.rules,
  };
}

function exceptionMatches(
  exception: ExceptionRow,
  action: string,
  resourceType: string,
  resourceId: string | null,
) {
  if (exception.action !== action) return false;
  if (exception.resourceType !== resourceType) return false;
  if (exception.resourceId && exception.resourceId !== resourceId) return false;
  return true;
}

export function policyService(db: Db) {
  async function listPolicies(companyId: string, status?: PolicyStatus) {
    const conditions = [eq(companyPolicies.companyId, companyId)];
    if (status) conditions.push(eq(companyPolicies.status, status));
    return db
      .select()
      .from(companyPolicies)
      .where(and(...conditions))
      .orderBy(desc(companyPolicies.updatedAt));
  }

  async function getPolicy(companyId: string, policyId: string) {
    return db
      .select()
      .from(companyPolicies)
      .where(and(eq(companyPolicies.companyId, companyId), eq(companyPolicies.id, policyId)))
      .then((rows) => rows[0] ?? null);
  }

  async function createPolicy(input: {
    companyId: string;
    key: string;
    title: string;
    description?: string | null;
    category: string;
    scope: PolicyScope;
    rules: PolicyRule[];
    effectiveAt?: Date | null;
    ownerUserId?: string | null;
    createdByUserId: string | null;
    createdByAgentId: string | null;
  }) {
    const existing = await db
      .select({ id: companyPolicies.id })
      .from(companyPolicies)
      .where(
        and(
          eq(companyPolicies.companyId, input.companyId),
          eq(companyPolicies.key, input.key),
        ),
      )
      .then((rows) => rows[0] ?? null);
    if (existing) {
      throw new HttpError(409, `A policy with key "${input.key}" already exists`);
    }

    const [policy] = await db
      .insert(companyPolicies)
      .values({
        companyId: input.companyId,
        key: input.key,
        title: input.title,
        description: input.description ?? null,
        category: input.category,
        status: "draft",
        version: 1,
        effectiveAt: input.effectiveAt ?? null,
        ownerUserId: input.ownerUserId ?? null,
        scope: input.scope,
        rules: input.rules,
        rulesHash: policyRulesHash(input.rules),
        createdByUserId: input.createdByUserId,
        createdByAgentId: input.createdByAgentId,
      })
      .returning();
    return policy;
  }

  async function updatePolicy(input: {
    companyId: string;
    policyId: string;
    patch: {
      title?: string;
      description?: string | null;
      category?: string;
      scope?: PolicyScope;
      rules?: PolicyRule[];
      effectiveAt?: Date | null;
      ownerUserId?: string | null;
    };
  }) {
    const existing = await getPolicy(input.companyId, input.policyId);
    if (!existing) throw new HttpError(404, "Policy not found");

    const nextRules = input.patch.rules ?? existing.rules;
    const [policy] = await db
      .update(companyPolicies)
      .set({
        ...input.patch,
        rules: nextRules,
        rulesHash: policyRulesHash(nextRules),
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(companyPolicies.id, existing.id))
      .returning();
    return policy;
  }

  async function setPolicyStatus(companyId: string, policyId: string, status: PolicyStatus) {
    const existing = await getPolicy(companyId, policyId);
    if (!existing) throw new HttpError(404, "Policy not found");
    const now = new Date();
    const [policy] = await db
      .update(companyPolicies)
      .set({
        status,
        effectiveAt: status === "active" ? existing.effectiveAt ?? now : existing.effectiveAt,
        updatedAt: now,
      })
      .where(eq(companyPolicies.id, existing.id))
      .returning();
    return policy;
  }

  async function listEvaluations(companyId: string, limit = 100, decision?: PolicyDecision) {
    const conditions = [eq(policyEvaluations.companyId, companyId)];
    if (decision) conditions.push(eq(policyEvaluations.decision, decision));
    return db
      .select()
      .from(policyEvaluations)
      .where(and(...conditions))
      .orderBy(desc(policyEvaluations.createdAt))
      .limit(limit);
  }

  async function listExceptions(
    companyId: string,
    limit = 100,
    status?: PolicyExceptionStatus,
  ) {
    const conditions = [eq(policyExceptions.companyId, companyId)];
    if (status) conditions.push(eq(policyExceptions.status, status));
    return db
      .select()
      .from(policyExceptions)
      .where(and(...conditions))
      .orderBy(desc(policyExceptions.createdAt))
      .limit(limit);
  }

  async function evaluate(input: {
    companyId: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    actor: PolicyActor;
    context?: PolicyEvaluationContext;
    persist?: boolean;
    consumeExceptions?: boolean;
  }): Promise<PolicyEvaluationRecord> {
    const context = {
      ...(input.context ?? {}),
      actorType: input.actor.actorType,
      actorId: input.actor.actorId,
      ...(input.actor.agentId ? { agentId: input.context?.agentId ?? input.actor.agentId } : {}),
      ...(input.actor.runId ? { runId: input.context?.runId ?? input.actor.runId } : {}),
    } satisfies PolicyEvaluationContext;

    const now = new Date();
    const activePolicies = await db
      .select()
      .from(companyPolicies)
      .where(
        and(
          eq(companyPolicies.companyId, input.companyId),
          eq(companyPolicies.status, "active"),
          or(isNull(companyPolicies.effectiveAt), lte(companyPolicies.effectiveAt, now)),
        ),
      );

    if (activePolicies.length === 0) {
      return {
        id: null,
        companyId: input.companyId,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        decision: "allow",
        findings: [],
        evaluatedRules: 0,
        policies: 0,
        exceptionsUsed: [],
        note: "No active company policies.",
        actorType: input.actor.actorType,
        actorId: input.actor.actorId,
        agentId: input.actor.agentId ?? null,
        runId: input.actor.runId ?? null,
        contextHash: createHash("sha256").update(stableStringify(context)).digest("hex"),
        policySnapshots: [],
        createdAt: now.toISOString(),
      };
    }

    const raw = evaluatePolicyRules({
      policies: activePolicies,
      action: input.action,
      resourceType: input.resourceType,
      context,
    });

    const exceptionRows = await db
      .select()
      .from(policyExceptions)
      .where(
        and(
          eq(policyExceptions.companyId, input.companyId),
          eq(policyExceptions.status, "approved"),
          eq(policyExceptions.action, input.action),
          eq(policyExceptions.resourceType, input.resourceType),
          gt(policyExceptions.expiresAt, now),
          isNull(policyExceptions.consumedAt),
          or(
            isNull(policyExceptions.resourceId),
            eq(policyExceptions.resourceId, input.resourceId ?? ""),
          ),
        ),
      );

    const matchingExceptions = exceptionRows.filter((exception) =>
      exceptionMatches(exception, input.action, input.resourceType, input.resourceId ?? null),
    );
    const exceptionPolicyIds = new Set(matchingExceptions.map((exception) => exception.policyId));
    const suppressed = raw.findings.filter(
      (finding) => finding.severity === "block" && exceptionPolicyIds.has(finding.policyId),
    );
    const findings = raw.findings.filter((finding) => !suppressed.includes(finding));
    const decision: PolicyDecision = findings.some((finding) => finding.severity === "block")
      ? "block"
      : findings.length > 0
        ? "warn"
        : "allow";
    const exceptionsUsed = matchingExceptions.map((exception) => exception.id);

    const result: PolicyEvaluationResult = {
      ...raw,
      decision,
      findings,
      exceptionsUsed,
      note:
        suppressed.length > 0
          ? `${suppressed.length} blocked finding${suppressed.length === 1 ? "" : "s"} allowed by an approved exception.`
          : raw.note,
    };

    const policySnapshots = activePolicies.map(snapshotPolicy);
    const contextHash = createHash("sha256").update(stableStringify(context)).digest("hex");
    let id: string | null = null;

    if (input.persist !== false) {
      const [row] = await db
        .insert(policyEvaluations)
        .values({
          companyId: input.companyId,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? null,
          decision: result.decision,
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
          agentId: input.actor.agentId ?? null,
          runId: input.actor.runId ?? null,
          findings: result.findings,
          policySnapshots,
          exceptionsUsed: result.exceptionsUsed,
          rulesEvaluated: result.evaluatedRules,
          contextHash,
        })
        .returning({ id: policyEvaluations.id });
      id = row?.id ?? null;
    }

    if (input.consumeExceptions !== false && suppressed.length > 0) {
      const usedIds = new Set(
        matchingExceptions
          .filter((exception) => exceptionPolicyIds.has(exception.policyId))
          .map((exception) => exception.id),
      );
      if (usedIds.size > 0) {
        await db
          .update(policyExceptions)
          .set({ status: "consumed", consumedAt: now, updatedAt: now })
          .where(
            and(
              eq(policyExceptions.companyId, input.companyId),
              or(...[...usedIds].map((exceptionId) => eq(policyExceptions.id, exceptionId))),
            ),
          );
      }
    }

    return {
      id,
      companyId: input.companyId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      decision: result.decision,
      findings: result.findings,
      evaluatedRules: result.evaluatedRules,
      policies: result.policies,
      exceptionsUsed: result.exceptionsUsed,
      note: result.note,
      actorType: input.actor.actorType,
      actorId: input.actor.actorId,
      agentId: input.actor.agentId ?? null,
      runId: input.actor.runId ?? null,
      contextHash,
      policySnapshots,
      createdAt: now.toISOString(),
    };
  }

  async function enforce(input: {
    companyId: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    actor: PolicyActor;
    context?: PolicyEvaluationContext;
    consumeExceptions?: boolean;
  }) {
    const evaluation = await evaluate({
      ...input,
      persist: true,
      consumeExceptions: input.consumeExceptions ?? true,
    });
    if (evaluation.decision === "block") {
      const first = evaluation.findings.find((finding) => finding.severity === "block");
      throw new HttpError(
        403,
        first?.message
          ? `Blocked by policy: ${first.message}`
          : "Blocked by company policy",
        {
          evaluationId: evaluation.id,
          decision: evaluation.decision,
          findings: evaluation.findings,
          exceptionsUsed: evaluation.exceptionsUsed,
        },
      );
    }
    return evaluation;
  }

  async function createException(input: {
    companyId: string;
    policyId: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    reason: string;
    ttlHours: number;
    requestedByUserId: string | null;
  }) {
    const policy = await getPolicy(input.companyId, input.policyId);
    if (!policy) throw new HttpError(404, "Policy not found");
    const now = new Date();
    const [exception] = await db
      .insert(policyExceptions)
      .values({
        companyId: input.companyId,
        policyId: policy.id,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        reason: input.reason,
        status: "pending",
        requestedByUserId: input.requestedByUserId,
        expiresAt: new Date(now.getTime() + input.ttlHours * 60 * 60 * 1000),
      })
      .returning();
    return exception;
  }

  async function decideException(input: {
    companyId: string;
    exceptionId: string;
    decision: "approve" | "reject";
    note?: string | null;
    decidedByUserId: string | null;
  }) {
    const existing = await db
      .select()
      .from(policyExceptions)
      .where(
        and(
          eq(policyExceptions.companyId, input.companyId),
          eq(policyExceptions.id, input.exceptionId),
        ),
      )
      .then((rows) => rows[0] ?? null);
    if (!existing) throw new HttpError(404, "Policy exception not found");
    if (existing.status !== "pending") {
      throw new HttpError(409, "Policy exception is not pending");
    }
    const now = new Date();
    const [exception] = await db
      .update(policyExceptions)
      .set({
        status: input.decision === "approve" ? "approved" : "rejected",
        approvedByUserId: input.decidedByUserId,
        decisionNote: input.note ?? null,
        updatedAt: now,
        ...(input.decision === "approve"
          ? { expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000) }
          : {}),
      })
      .where(eq(policyExceptions.id, existing.id))
      .returning();
    return exception;
  }

  async function getOverview(companyId: string) {
    const [policies, evaluations, exceptions, pendingCount] = await Promise.all([
      listPolicies(companyId),
      listEvaluations(companyId, 100),
      listExceptions(companyId, 100),
      db
        .select({ value: count() })
        .from(policyExceptions)
        .where(
          and(
            eq(policyExceptions.companyId, companyId),
            eq(policyExceptions.status, "pending"),
          ),
        )
        .then((rows) => Number(rows[0]?.value ?? 0)),
    ]);

    return {
      policies,
      evaluations,
      exceptions,
      stats: {
        active: policies.filter((policy) => policy.status === "active").length,
        draft: policies.filter((policy) => policy.status === "draft").length,
        archived: policies.filter((policy) => policy.status === "archived").length,
        blocked: evaluations.filter((evaluation) => evaluation.decision === "block").length,
        warned: evaluations.filter((evaluation) => evaluation.decision === "warn").length,
        pendingExceptions: pendingCount,
      },
    };
  }

  return {
    listPolicies,
    getPolicy,
    createPolicy,
    updatePolicy,
    setPolicyStatus,
    listEvaluations,
    listExceptions,
    evaluate,
    enforce,
    createException,
    decideException,
    getOverview,
  };
}
