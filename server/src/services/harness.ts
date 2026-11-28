import { createHash } from "node:crypto";
import { and, count, desc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import {
  agents,
  companySkills,
  harnessEdits,
  harnessEvalRuns,
  harnessEvalSuites,
  harnessVersions,
  teamSkills,
} from "@paperclipai/db";
import type {
  HarnessEditStatus,
  HarnessEvalMetric,
  HarnessEvalTask,
  HarnessVersionStatus,
} from "@paperclipai/shared";
import { badRequest, conflict, notFound } from "../errors.js";

const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|api[-_]?key|authorization|credential|private[-_]?key|passphrase)/i;

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Strip credential-like fields before a config is frozen into a harness
 * version. Harness history is company-readable, so it must never become a
 * shadow secrets store.
 */
export function redactHarnessConfig(value: unknown, depth = 0): unknown {
  if (depth > 12) return null;
  if (Array.isArray(value)) {
    return value.map((entry) => redactHarnessConfig(entry, depth + 1));
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        output[key] = "[redacted]";
        continue;
      }
      output[key] = redactHarnessConfig(entry, depth + 1);
    }
    return output;
  }
  return value ?? null;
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

export function hashHarnessConfig(config: Record<string, unknown>): string {
  return createHash("sha256").update(stableStringify(config)).digest("hex");
}

function resolveModel(config: Record<string, unknown>, fallback: string | null): string | null {
  const adapterConfig = asRecord(config.adapterConfig);
  const runtimeConfig = asRecord(config.runtimeConfig);
  return (
    asString(config.model) ??
    asString(adapterConfig.model) ??
    asString(adapterConfig.modelId) ??
    asString(runtimeConfig.model) ??
    fallback
  );
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function roundScore(value: number): number {
  return Math.round(clampScore(value) * 10_000) / 10_000;
}

export function scoreHarnessEval(
  metric: HarnessEvalMetric,
  tasks: HarnessEvalTask[],
  results: Array<{ taskId: string; passed?: boolean; score?: number }>,
): number {
  if (tasks.length === 0) return 0;
  const resultByTaskId = new Map(results.map((result) => [result.taskId, result]));
  const totalWeight = tasks.reduce((sum, task) => sum + (task.weight ?? 1), 0);
  if (totalWeight <= 0) return 0;

  const achieved = tasks.reduce((sum, task) => {
    const weight = task.weight ?? 1;
    const result = resultByTaskId.get(task.id);
    if (!result) return sum;
    if (metric === "pass_rate") {
      return sum + (result.passed ? weight : 0);
    }
    const score = result.score ?? (result.passed ? 1 : 0);
    return sum + clampScore(score) * weight;
  }, 0);

  return roundScore(achieved / totalWeight);
}

export function harnessService(db: Db) {
  async function getVersion(companyId: string, versionId: string) {
    return db
      .select()
      .from(harnessVersions)
      .where(and(eq(harnessVersions.companyId, companyId), eq(harnessVersions.id, versionId)))
      .then((rows) => rows[0] ?? null);
  }

  async function requireVersion(companyId: string, versionId: string) {
    const version = await getVersion(companyId, versionId);
    if (!version) throw notFound("Harness version not found");
    return version;
  }

  async function nextVersionNumber(companyId: string, harnessKey: string) {
    const row = await db
      .select({ value: sql<number>`coalesce(max(${harnessVersions.version}), 0)` })
      .from(harnessVersions)
      .where(
        and(
          eq(harnessVersions.companyId, companyId),
          eq(harnessVersions.harnessKey, harnessKey),
        ),
      )
      .then((rows) => rows[0] ?? { value: 0 });
    return Number(row.value) + 1;
  }

  async function createVersion(input: {
    companyId: string;
    agentId: string | null;
    harnessKey: string;
    name: string;
    parentVersionId: string | null;
    model: string | null;
    adapterType: string | null;
    config: Record<string, unknown>;
    status: HarnessVersionStatus;
    source: "snapshot" | "manual" | "import";
    metadata?: Record<string, unknown> | null;
    createdByUserId: string | null;
    createdByAgentId: string | null;
  }) {
    const config = asRecord(redactHarnessConfig(input.config));
    const versionNumber = await nextVersionNumber(input.companyId, input.harnessKey);
    const [version] = await db
      .insert(harnessVersions)
      .values({
        companyId: input.companyId,
        agentId: input.agentId,
        harnessKey: input.harnessKey,
        name: input.name,
        version: versionNumber,
        parentVersionId: input.parentVersionId,
        model: input.model,
        adapterType: input.adapterType,
        config,
        configHash: hashHarnessConfig(config),
        status: input.status,
        source: input.source,
        metadata: input.metadata ?? null,
        createdByUserId: input.createdByUserId,
        createdByAgentId: input.createdByAgentId,
      })
      .returning();
    return version;
  }

  async function snapshotVersion(input: {
    companyId: string;
    agentId: string;
    name?: string | null;
    model?: string | null;
    createdByUserId: string | null;
    createdByAgentId: string | null;
  }) {
    const agent = await db
      .select()
      .from(agents)
      .where(and(eq(agents.companyId, input.companyId), eq(agents.id, input.agentId)))
      .then((rows) => rows[0] ?? null);
    if (!agent) throw notFound("Agent not found in this company");

    const harnessKey = `agent:${agent.id}`;
    const adapterConfig = asRecord(agent.adapterConfig);
    const runtimeConfig = asRecord(agent.runtimeConfig);
    const skills = agent.teamId
      ? await db
          .select({
            key: companySkills.key,
            name: companySkills.name,
            trustLevel: companySkills.trustLevel,
            currentVersionId: companySkills.currentVersionId,
          })
          .from(teamSkills)
          .innerJoin(companySkills, eq(teamSkills.companySkillId, companySkills.id))
          .where(
            and(
              eq(teamSkills.companyId, input.companyId),
              eq(teamSkills.teamId, agent.teamId),
            ),
          )
      : [];

    const config = {
      agent: {
        id: agent.id,
        name: agent.name,
        role: agent.role,
        title: agent.title,
        teamId: agent.teamId,
        reportsTo: agent.reportsTo,
        capabilities: agent.capabilities,
        adapterType: agent.adapterType,
        adapterConfig,
        runtimeConfig,
        permissions: agent.permissions,
        budgetMonthlyCents: agent.budgetMonthlyCents,
      },
      instructions: {
        instructionsBundleMode: adapterConfig.instructionsBundleMode ?? null,
        instructionsRootPath: adapterConfig.instructionsRootPath ?? null,
        instructionsEntryFile: adapterConfig.instructionsEntryFile ?? null,
        instructionsFilePath: adapterConfig.instructionsFilePath ?? null,
        agentsMdPath: adapterConfig.agentsMdPath ?? null,
        promptTemplate: adapterConfig.promptTemplate ?? null,
      },
      model:
        asString(input.model) ??
        asString(adapterConfig.model) ??
        asString(adapterConfig.modelId) ??
        asString(runtimeConfig.model),
      skills,
      mcp: {
        servers:
          adapterConfig.mcpServers ??
          runtimeConfig.mcpServers ??
          adapterConfig.mcp ??
          null,
        toolInventory: adapterConfig.toolInventory ?? null,
      },
    };

    const active = await db
      .select({ id: harnessVersions.id })
      .from(harnessVersions)
      .where(
        and(
          eq(harnessVersions.companyId, input.companyId),
          eq(harnessVersions.harnessKey, harnessKey),
          eq(harnessVersions.status, "active"),
        ),
      );

    const created = await createVersion({
      companyId: input.companyId,
      agentId: agent.id,
      harnessKey,
      name: input.name?.trim() || `${agent.name} harness`,
      parentVersionId: active[0]?.id ?? null,
      model:
        asString(input.model) ??
        asString(adapterConfig.model) ??
        asString(adapterConfig.modelId) ??
        asString(runtimeConfig.model),
      adapterType: agent.adapterType,
      config,
      status: "active",
      source: "snapshot",
      metadata: { agentName: agent.name },
      createdByUserId: input.createdByUserId,
      createdByAgentId: input.createdByAgentId,
    });

    if (active.length > 0) {
      await db
        .update(harnessVersions)
        .set({ status: "superseded", updatedAt: new Date() })
        .where(
          and(
            eq(harnessVersions.companyId, input.companyId),
            eq(harnessVersions.harnessKey, harnessKey),
            ne(harnessVersions.id, created.id),
            eq(harnessVersions.status, "active"),
          ),
        );
    }

    return created;
  }

  async function createCandidate(input: {
    companyId: string;
    parentVersionId: string;
    name?: string | null;
    model?: string | null;
    config: Record<string, unknown>;
    createdByUserId: string | null;
    createdByAgentId: string | null;
  }) {
    const parent = await requireVersion(input.companyId, input.parentVersionId);
    return createVersion({
      companyId: input.companyId,
      agentId: parent.agentId,
      harnessKey: parent.harnessKey,
      name: input.name?.trim() || parent.name,
      parentVersionId: parent.id,
      model: input.model ?? resolveModel(input.config, parent.model),
      adapterType: parent.adapterType,
      config: input.config,
      status: "draft",
      source: "manual",
      metadata: { candidateOf: parent.id },
      createdByUserId: input.createdByUserId,
      createdByAgentId: input.createdByAgentId,
    });
  }

  async function listVersions(
    companyId: string,
    filters: { agentId?: string; harnessKey?: string } = {},
  ) {
    const conditions = [eq(harnessVersions.companyId, companyId)];
    if (filters.agentId) conditions.push(eq(harnessVersions.agentId, filters.agentId));
    if (filters.harnessKey) conditions.push(eq(harnessVersions.harnessKey, filters.harnessKey));
    return db
      .select()
      .from(harnessVersions)
      .where(and(...conditions))
      .orderBy(desc(harnessVersions.createdAt));
  }

  async function listEdits(
    companyId: string,
    filters: { status?: HarnessEditStatus; harnessKey?: string } = {},
  ) {
    const conditions = [eq(harnessEdits.companyId, companyId)];
    if (filters.status) conditions.push(eq(harnessEdits.status, filters.status));
    if (filters.harnessKey) conditions.push(eq(harnessEdits.harnessKey, filters.harnessKey));
    return db
      .select()
      .from(harnessEdits)
      .where(and(...conditions))
      .orderBy(desc(harnessEdits.createdAt));
  }

  async function getEdit(companyId: string, editId: string) {
    return db
      .select()
      .from(harnessEdits)
      .where(and(eq(harnessEdits.companyId, companyId), eq(harnessEdits.id, editId)))
      .then((rows) => rows[0] ?? null);
  }

  async function requireEdit(companyId: string, editId: string) {
    const edit = await getEdit(companyId, editId);
    if (!edit) throw notFound("Harness edit not found");
    return edit;
  }

  async function proposeEdit(input: {
    companyId: string;
    candidateVersionId: string;
    baselineVersionId?: string | null;
    title: string;
    rootCause: string;
    rationale: string;
    predictedOutcome: string;
    model?: string | null;
    taskContext?: string | null;
    evidence?: Record<string, unknown>;
    createdByUserId: string | null;
    createdByAgentId: string | null;
  }) {
    const candidate = await requireVersion(input.companyId, input.candidateVersionId);
    if (candidate.status !== "draft") {
      throw conflict("Only draft harness versions can be proposed as edits");
    }

    let baseline = input.baselineVersionId
      ? await requireVersion(input.companyId, input.baselineVersionId)
      : null;
    if (baseline && baseline.harnessKey !== candidate.harnessKey) {
      throw badRequest("Baseline and candidate must belong to the same harness");
    }
    if (!baseline) {
      baseline = await db
        .select()
        .from(harnessVersions)
        .where(
          and(
            eq(harnessVersions.companyId, input.companyId),
            eq(harnessVersions.harnessKey, candidate.harnessKey),
            eq(harnessVersions.status, "active"),
            ne(harnessVersions.id, candidate.id),
          ),
        )
        .orderBy(desc(harnessVersions.createdAt))
        .then((rows) => rows[0] ?? null);
    }
    if (!baseline) {
      throw conflict("An active baseline harness version is required before proposing an edit");
    }

    const [edit] = await db
      .insert(harnessEdits)
      .values({
        companyId: input.companyId,
        harnessKey: candidate.harnessKey,
        candidateVersionId: candidate.id,
        baselineVersionId: baseline.id,
        title: input.title,
        rootCause: input.rootCause,
        rationale: input.rationale,
        predictedOutcome: input.predictedOutcome,
        model: input.model ?? candidate.model,
        taskContext: input.taskContext ?? null,
        evidence: asRecord(input.evidence),
        status: "proposed",
        proposedByUserId: input.createdByUserId,
        proposedByAgentId: input.createdByAgentId,
      })
      .returning();
    return edit;
  }

  async function listSuites(companyId: string) {
    return db
      .select()
      .from(harnessEvalSuites)
      .where(eq(harnessEvalSuites.companyId, companyId))
      .orderBy(desc(harnessEvalSuites.createdAt));
  }

  async function getSuite(companyId: string, suiteId: string) {
    return db
      .select()
      .from(harnessEvalSuites)
      .where(
        and(eq(harnessEvalSuites.companyId, companyId), eq(harnessEvalSuites.id, suiteId)),
      )
      .then((rows) => rows[0] ?? null);
  }

  async function createSuite(input: {
    companyId: string;
    name: string;
    description?: string | null;
    metric: HarnessEvalMetric;
    heldOut: boolean;
    tasks: HarnessEvalTask[];
    baselineScore?: number | null;
    createdByUserId: string | null;
    createdByAgentId: string | null;
  }) {
    const taskIds = new Set<string>();
    for (const task of input.tasks) {
      if (taskIds.has(task.id)) {
        throw badRequest(`Duplicate eval task id: ${task.id}`);
      }
      taskIds.add(task.id);
    }
    const existing = await db
      .select({ id: harnessEvalSuites.id })
      .from(harnessEvalSuites)
      .where(
        and(
          eq(harnessEvalSuites.companyId, input.companyId),
          eq(harnessEvalSuites.name, input.name),
        ),
      )
      .then((rows) => rows[0] ?? null);
    if (existing) {
      throw conflict(`An evaluation suite named "${input.name}" already exists`);
    }
    const [suite] = await db
      .insert(harnessEvalSuites)
      .values({
        companyId: input.companyId,
        name: input.name,
        description: input.description ?? null,
        metric: input.metric,
        heldOut: input.heldOut,
        tasks: input.tasks,
        baselineScore: input.baselineScore ?? null,
        status: "active",
        createdByUserId: input.createdByUserId,
        createdByAgentId: input.createdByAgentId,
      })
      .returning();
    return suite;
  }

  async function listRuns(companyId: string, limit = 100) {
    return db
      .select()
      .from(harnessEvalRuns)
      .where(eq(harnessEvalRuns.companyId, companyId))
      .orderBy(desc(harnessEvalRuns.createdAt))
      .limit(limit);
  }

  async function recordEvaluation(input: {
    companyId: string;
    editId: string;
    suiteId: string;
    model?: string | null;
    results: Array<{ taskId: string; passed?: boolean; score?: number; notes?: string }>;
    summary?: string | null;
    createdByUserId: string | null;
    createdByAgentId: string | null;
  }) {
    const [edit, suite] = await Promise.all([
      requireEdit(input.companyId, input.editId),
      getSuite(input.companyId, input.suiteId),
    ]);
    if (!suite) throw notFound("Harness eval suite not found");
    if (edit.status === "promoted" || edit.status === "reverted" || edit.status === "rejected") {
      throw conflict("This harness edit is already closed");
    }
    const candidate = await requireVersion(input.companyId, edit.candidateVersionId);
    const tasks = suite.tasks as HarnessEvalTask[];
    const taskIds = new Set(tasks.map((task) => task.id));
    const unknown = input.results.map((result) => result.taskId).filter((id) => !taskIds.has(id));
    if (unknown.length > 0) {
      throw badRequest(`Evaluation results reference unknown task ids: ${unknown.join(", ")}`);
    }

    const score = scoreHarnessEval(suite.metric as HarnessEvalMetric, tasks, input.results);
    const completedAt = new Date();
    const summary =
      input.summary?.trim() ||
      `${Math.round(score * 1000) / 10}% on "${suite.name}" (${tasks.length} task${
        tasks.length === 1 ? "" : "s"
      }).`;

    const [run] = await db
      .insert(harnessEvalRuns)
      .values({
        companyId: input.companyId,
        suiteId: suite.id,
        harnessVersionId: candidate.id,
        editId: edit.id,
        model: input.model ?? candidate.model,
        status: "completed",
        score,
        taskResults: input.results,
        summary,
        startedAt: completedAt,
        completedAt,
        createdByUserId: input.createdByUserId,
        createdByAgentId: input.createdByAgentId,
      })
      .returning();

    await db
      .update(harnessEdits)
      .set({
        status: "evaluating",
        observedOutcome: summary,
        updatedAt: completedAt,
      })
      .where(eq(harnessEdits.id, edit.id));

    return run;
  }

  async function latestRunForEdit(companyId: string, editId: string) {
    return db
      .select()
      .from(harnessEvalRuns)
      .where(
        and(
          eq(harnessEvalRuns.companyId, companyId),
          eq(harnessEvalRuns.editId, editId),
          eq(harnessEvalRuns.status, "completed"),
        ),
      )
      .orderBy(desc(harnessEvalRuns.createdAt))
      .then((rows) => rows[0] ?? null);
  }

  async function baselineScoreForEdit(
    companyId: string,
    edit: typeof harnessEdits.$inferSelect,
    suiteId: string,
  ) {
    if (edit.baselineVersionId) {
      const run = await db
        .select()
        .from(harnessEvalRuns)
        .where(
          and(
            eq(harnessEvalRuns.companyId, companyId),
            eq(harnessEvalRuns.harnessVersionId, edit.baselineVersionId),
            eq(harnessEvalRuns.suiteId, suiteId),
            eq(harnessEvalRuns.status, "completed"),
          ),
        )
        .orderBy(desc(harnessEvalRuns.createdAt))
        .then((rows) => rows[0] ?? null);
      if (run?.score != null) return { score: run.score, source: "baseline_run" as const };
    }
    const suite = await getSuite(companyId, suiteId);
    if (suite?.baselineScore != null) {
      return { score: suite.baselineScore, source: "suite_baseline" as const };
    }
    return { score: null, source: "missing" as const };
  }

  async function promoteEdit(input: {
    companyId: string;
    editId: string;
    note?: string | null;
    decidedByUserId: string | null;
    decidedByAgentId: string | null;
  }) {
    const edit = await requireEdit(input.companyId, input.editId);
    if (edit.status === "promoted") throw conflict("Harness edit is already promoted");
    if (edit.status === "reverted" || edit.status === "rejected") {
      throw conflict("Closed harness edits cannot be promoted");
    }
    const latestRun = await latestRunForEdit(input.companyId, edit.id);
    if (!latestRun || latestRun.score == null) {
      throw conflict("Record a completed evaluation before promoting this edit");
    }
    const baseline = await baselineScoreForEdit(input.companyId, edit, latestRun.suiteId);
    if (baseline.score == null) {
      throw conflict(
        "A baseline score is required before promotion. Evaluate the baseline or set a suite baseline.",
      );
    }
    if (latestRun.score <= baseline.score) {
      throw conflict(
        `Candidate score ${(latestRun.score * 100).toFixed(1)}% must exceed baseline ${(
          baseline.score * 100
        ).toFixed(1)}%`,
      );
    }
    const candidateScore = latestRun.score;
    const baselineScore = baseline.score;

    const decisionAt = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(harnessVersions)
        .set({ status: "superseded", updatedAt: decisionAt })
        .where(
          and(
            eq(harnessVersions.companyId, input.companyId),
            eq(harnessVersions.harnessKey, edit.harnessKey),
            eq(harnessVersions.status, "active"),
            ne(harnessVersions.id, edit.candidateVersionId),
          ),
        );
      await tx
        .update(harnessVersions)
        .set({ status: "active", updatedAt: decisionAt })
        .where(eq(harnessVersions.id, edit.candidateVersionId));
      await tx
        .update(harnessEdits)
        .set({
          status: "promoted",
          decisionNote: input.note ?? null,
          decidedByUserId: input.decidedByUserId,
          decidedByAgentId: input.decidedByAgentId,
          decidedAt: decisionAt,
          observedOutcome:
            edit.observedOutcome ??
            `Promoted after scoring ${(candidateScore * 100).toFixed(1)}% vs baseline ${(
              baselineScore * 100
            ).toFixed(1)}%.`,
          updatedAt: decisionAt,
        })
        .where(eq(harnessEdits.id, edit.id));
    });

    return requireEdit(input.companyId, edit.id);
  }

  async function revertEdit(input: {
    companyId: string;
    editId: string;
    note?: string | null;
    decidedByUserId: string | null;
    decidedByAgentId: string | null;
  }) {
    const edit = await requireEdit(input.companyId, input.editId);
    if (edit.status === "reverted") throw conflict("Harness edit is already reverted");
    if (edit.status === "rejected") throw conflict("Rejected harness edits cannot be reverted");
    const decisionAt = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(harnessVersions)
        .set({ status: "superseded", updatedAt: decisionAt })
        .where(
          and(
            eq(harnessVersions.id, edit.candidateVersionId),
            eq(harnessVersions.status, "active"),
          ),
        );
      if (edit.baselineVersionId) {
        await tx
          .update(harnessVersions)
          .set({ status: "active", updatedAt: decisionAt })
          .where(eq(harnessVersions.id, edit.baselineVersionId));
      }
      await tx
        .update(harnessEdits)
        .set({
          status: "reverted",
          decisionNote: input.note ?? null,
          decidedByUserId: input.decidedByUserId,
          decidedByAgentId: input.decidedByAgentId,
          decidedAt: decisionAt,
          updatedAt: decisionAt,
        })
        .where(eq(harnessEdits.id, edit.id));
    });
    return requireEdit(input.companyId, edit.id);
  }

  async function rejectEdit(input: {
    companyId: string;
    editId: string;
    note?: string | null;
    decidedByUserId: string | null;
    decidedByAgentId: string | null;
  }) {
    const edit = await requireEdit(input.companyId, input.editId);
    if (edit.status === "promoted") {
      throw conflict("Promoted harness edits must be reverted, not rejected");
    }
    if (edit.status === "rejected" || edit.status === "reverted") {
      throw conflict("Harness edit is already closed");
    }
    const decisionAt = new Date();
    const [updated] = await db.transaction(async (tx) => {
      await tx
        .update(harnessVersions)
        .set({ status: "archived", updatedAt: decisionAt })
        .where(
          and(
            eq(harnessVersions.id, edit.candidateVersionId),
            eq(harnessVersions.status, "draft"),
          ),
        );
      return tx
        .update(harnessEdits)
        .set({
          status: "rejected",
          decisionNote: input.note ?? null,
          decidedByUserId: input.decidedByUserId,
          decidedByAgentId: input.decidedByAgentId,
          decidedAt: decisionAt,
          updatedAt: decisionAt,
        })
        .where(eq(harnessEdits.id, edit.id))
        .returning();
    });
    return updated;
  }

  async function getOverview(companyId: string) {
    const [versions, edits, suites, runs, runCount] = await Promise.all([
      listVersions(companyId),
      listEdits(companyId),
      listSuites(companyId),
      listRuns(companyId, 100),
      db
        .select({ value: count() })
        .from(harnessEvalRuns)
        .where(eq(harnessEvalRuns.companyId, companyId))
        .then((rows) => Number(rows[0]?.value ?? 0)),
    ]);

    const lastPromotion = edits
      .filter((edit) => edit.status === "promoted" && edit.decidedAt)
      .sort((left, right) => (right.decidedAt?.getTime() ?? 0) - (left.decidedAt?.getTime() ?? 0))[0];

    return {
      versions,
      edits,
      suites,
      runs,
      stats: {
        activeVersions: versions.filter((version) => version.status === "active").length,
        openEdits: edits.filter(
          (edit) => edit.status === "proposed" || edit.status === "evaluating",
        ).length,
        promotedEdits: edits.filter((edit) => edit.status === "promoted").length,
        totalRuns: runCount,
        lastPromotionAt: lastPromotion?.decidedAt ?? null,
      },
    };
  }

  return {
    getVersion,
    snapshotVersion,
    createCandidate,
    listVersions,
    listEdits,
    getEdit,
    proposeEdit,
    listSuites,
    getSuite,
    createSuite,
    listRuns,
    recordEvaluation,
    latestRunForEdit,
    baselineScoreForEdit,
    promoteEdit,
    revertEdit,
    rejectEdit,
    getOverview,
  };
}
