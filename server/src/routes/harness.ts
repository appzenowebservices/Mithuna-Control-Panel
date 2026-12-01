import { Router, type Request } from "express";
import type { Db } from "@paperclipai/db";
import {
  createHarnessEvalSuiteSchema,
  createHarnessVersionSchema,
  harnessEditDecisionSchema,
  listHarnessEditsQuerySchema,
  listHarnessVersionsQuerySchema,
  proposeHarnessEditSchema,
  recordHarnessEvaluationSchema,
  snapshotHarnessVersionSchema,
} from "@paperclipai/shared";
import { forbidden } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { accessService, harnessService, logActivity, policyService } from "../services/index.js";
import { assertCompanyAccess, getActorInfo } from "./authz.js";

export function harnessRoutes(db: Db) {
  const router = Router();
  const harness = harnessService(db);
  const access = accessService(db);
  const policies = policyService(db);

  function actorInfo(req: Request) {
    return getActorInfo(req);
  }

  /**
   * Promotion is a company-owner/admin decision. Agents and ordinary company
   * members may propose and evaluate, but they cannot make their own untested
   * (or self-graded) harness edit live.
   */
  async function assertHarnessOwnerOrAdmin(
    req: Request,
    companyId: string,
    actionDescription: string,
  ) {
    assertCompanyAccess(req, companyId);
    if (req.actor.type === "agent") {
      throw forbidden(
        `Only a human company owner or admin can ${actionDescription}`,
      );
    }
    if (req.actor.source === "local_implicit" || req.actor.isInstanceAdmin) return;
    const allowed = await access.canUser(
      companyId,
      req.actor.userId,
      "users:manage_permissions",
    );
    if (!allowed) {
      throw forbidden(
        `Company owner or admin approval is required to ${actionDescription}`,
      );
    }
  }

  async function assertCanDecideHarnessEdit(req: Request, companyId: string) {
    await assertHarnessOwnerOrAdmin(
      req,
      companyId,
      "promote or revert a harness edit",
    );
  }

  router.get("/companies/:companyId/harness/overview", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await harness.getOverview(companyId));
  });

  router.get("/companies/:companyId/harness/versions", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const query = listHarnessVersionsQuerySchema.parse(req.query);
    res.json(await harness.listVersions(companyId, query));
  });

  router.get("/companies/:companyId/harness/versions/:versionId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const versionId = req.params.versionId as string;
    assertCompanyAccess(req, companyId);
    const version = await harness.getVersion(companyId, versionId);
    if (!version) {
      res.status(404).json({ error: "Harness version not found" });
      return;
    }
    res.json(version);
  });

  router.post(
    "/companies/:companyId/harness/versions/snapshot",
    validate(snapshotHarnessVersionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      const actor = actorInfo(req);
      const version = await harness.snapshotVersion({
        companyId,
        agentId: req.body.agentId,
        name: req.body.name ?? null,
        model: req.body.model ?? null,
        createdByUserId: actor.actorType === "user" ? actor.actorId : null,
        createdByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.version_snapshotted",
        entityType: "harness_version",
        entityId: version.id,
        details: {
          agentId: version.agentId,
          harnessKey: version.harnessKey,
          version: version.version,
          configHash: version.configHash,
        },
      });
      res.status(201).json(version);
    },
  );

  router.post(
    "/companies/:companyId/harness/versions",
    validate(createHarnessVersionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      const actor = actorInfo(req);
      const version = await harness.createCandidate({
        companyId,
        parentVersionId: req.body.parentVersionId,
        name: req.body.name ?? null,
        model: req.body.model ?? null,
        config: req.body.config,
        createdByUserId: actor.actorType === "user" ? actor.actorId : null,
        createdByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.version_created",
        entityType: "harness_version",
        entityId: version.id,
        details: {
          parentVersionId: req.body.parentVersionId,
          harnessKey: version.harnessKey,
          version: version.version,
        },
      });
      res.status(201).json(version);
    },
  );

  router.get("/companies/:companyId/harness/edits", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const query = listHarnessEditsQuerySchema.parse(req.query);
    res.json(await harness.listEdits(companyId, query));
  });

  router.get("/companies/:companyId/harness/edits/:editId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const editId = req.params.editId as string;
    assertCompanyAccess(req, companyId);
    const edit = await harness.getEdit(companyId, editId);
    if (!edit) {
      res.status(404).json({ error: "Harness edit not found" });
      return;
    }
    const [runs, baseline] = await Promise.all([
      harness.latestRunForEdit(companyId, editId),
      edit.baselineVersionId
        ? harness.getVersion(companyId, edit.baselineVersionId)
        : Promise.resolve(null),
    ]);
    const baselineScore = runs
      ? await harness.baselineScoreForEdit(companyId, edit, runs.suiteId)
      : null;
    res.json({ edit, latestRun: runs, baselineVersion: baseline, baselineScore });
  });

  router.post(
    "/companies/:companyId/harness/edits",
    validate(proposeHarnessEditSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      const actor = actorInfo(req);
      const edit = await harness.proposeEdit({
        companyId,
        candidateVersionId: req.body.candidateVersionId,
        baselineVersionId: req.body.baselineVersionId ?? null,
        title: req.body.title,
        rootCause: req.body.rootCause,
        rationale: req.body.rationale,
        predictedOutcome: req.body.predictedOutcome,
        model: req.body.model ?? null,
        taskContext: req.body.taskContext ?? null,
        evidence: req.body.evidence ?? {},
        createdByUserId: actor.actorType === "user" ? actor.actorId : null,
        createdByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.edit_proposed",
        entityType: "harness_edit",
        entityId: edit.id,
        details: {
          harnessKey: edit.harnessKey,
          candidateVersionId: edit.candidateVersionId,
          baselineVersionId: edit.baselineVersionId,
        },
      });
      res.status(201).json(edit);
    },
  );

  router.post(
    "/companies/:companyId/harness/edits/:editId/evaluate",
    validate(recordHarnessEvaluationSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const editId = req.params.editId as string;
      assertCompanyAccess(req, companyId);
      const actor = actorInfo(req);
      const run = await harness.recordEvaluation({
        companyId,
        editId,
        suiteId: req.body.suiteId,
        model: req.body.model ?? null,
        results: req.body.results,
        summary: req.body.summary ?? null,
        createdByUserId: actor.actorType === "user" ? actor.actorId : null,
        createdByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.edit_evaluated",
        entityType: "harness_edit",
        entityId: editId,
        details: {
          runId: run.id,
          suiteId: run.suiteId,
          score: run.score,
          model: run.model,
        },
      });
      res.status(201).json(run);
    },
  );

  router.post(
    "/companies/:companyId/harness/edits/:editId/promote",
    validate(harnessEditDecisionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const editId = req.params.editId as string;
      await assertCanDecideHarnessEdit(req, companyId);
      const actor = actorInfo(req);
      const editRow = await harness.getEdit(companyId, editId);
      if (!editRow) {
        res.status(404).json({ error: "Harness edit not found" });
        return;
      }
      const latestRun = await harness.latestRunForEdit(companyId, editId);
      const baselineScore = latestRun
        ? await harness.baselineScoreForEdit(companyId, editRow, latestRun.suiteId)
        : null;
      await policies.enforce({
        companyId,
        action: "harness.promote",
        resourceType: "harness_edit",
        resourceId: editId,
        actor: {
          actorType: actor.actorType,
          actorId: actor.actorId,
          agentId: actor.agentId,
          runId: actor.runId,
        },
        context: {
          humanApproved: actor.actorType === "user",
          harnessKey: editRow.harnessKey,
          candidateVersionId: editRow.candidateVersionId,
          baselineVersionId: editRow.baselineVersionId,
          candidateScore: latestRun?.score ?? undefined,
          baselineScore: baselineScore?.score ?? undefined,
        },
      });
      const edit = await harness.promoteEdit({
        companyId,
        editId,
        note: req.body.note ?? null,
        decidedByUserId: actor.actorType === "user" ? actor.actorId : null,
        decidedByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.edit_promoted",
        entityType: "harness_edit",
        entityId: edit.id,
        details: { harnessKey: edit.harnessKey, candidateVersionId: edit.candidateVersionId },
      });
      res.json(edit);
    },
  );

  router.post(
    "/companies/:companyId/harness/edits/:editId/revert",
    validate(harnessEditDecisionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const editId = req.params.editId as string;
      await assertCanDecideHarnessEdit(req, companyId);
      const actor = actorInfo(req);
      const edit = await harness.revertEdit({
        companyId,
        editId,
        note: req.body.note ?? null,
        decidedByUserId: actor.actorType === "user" ? actor.actorId : null,
        decidedByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.edit_reverted",
        entityType: "harness_edit",
        entityId: edit.id,
        details: { harnessKey: edit.harnessKey },
      });
      res.json(edit);
    },
  );

  router.post(
    "/companies/:companyId/harness/edits/:editId/reject",
    validate(harnessEditDecisionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const editId = req.params.editId as string;
      await assertCanDecideHarnessEdit(req, companyId);
      const actor = actorInfo(req);
      const edit = await harness.rejectEdit({
        companyId,
        editId,
        note: req.body.note ?? null,
        decidedByUserId: actor.actorType === "user" ? actor.actorId : null,
        decidedByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.edit_rejected",
        entityType: "harness_edit",
        entityId: edit.id,
        details: { harnessKey: edit.harnessKey },
      });
      res.json(edit);
    },
  );

  router.get("/companies/:companyId/harness/suites", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await harness.listSuites(companyId));
  });

  router.get("/companies/:companyId/harness/suites/:suiteId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const suiteId = req.params.suiteId as string;
    assertCompanyAccess(req, companyId);
    const suite = await harness.getSuite(companyId, suiteId);
    if (!suite) {
      res.status(404).json({ error: "Harness eval suite not found" });
      return;
    }
    res.json(suite);
  });

  router.post(
    "/companies/:companyId/harness/suites",
    validate(createHarnessEvalSuiteSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      await assertHarnessOwnerOrAdmin(req, companyId, "manage evaluation suites");
      const actor = actorInfo(req);
      const suite = await harness.createSuite({
        companyId,
        name: req.body.name,
        description: req.body.description ?? null,
        metric: req.body.metric,
        heldOut: req.body.heldOut,
        tasks: req.body.tasks,
        baselineScore: req.body.baselineScore ?? null,
        createdByUserId: actor.actorType === "user" ? actor.actorId : null,
        createdByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "harness.suite_created",
        entityType: "harness_eval_suite",
        entityId: suite.id,
        details: { metric: suite.metric, taskCount: suite.tasks.length },
      });
      res.status(201).json(suite);
    },
  );

  router.get("/companies/:companyId/harness/runs", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await harness.listRuns(companyId));
  });

  return router;
}
