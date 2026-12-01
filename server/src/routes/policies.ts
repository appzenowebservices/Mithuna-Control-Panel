import { Router, type Request } from "express";
import type { Db } from "@paperclipai/db";
import {
  createCompanyPolicySchema,
  createPolicyExceptionSchema,
  evaluatePolicyRequestSchema,
  listPoliciesQuerySchema,
  listPolicyEvaluationsQuerySchema,
  listPolicyExceptionsQuerySchema,
  policyExceptionDecisionSchema,
  updateCompanyPolicySchema,
} from "@paperclipai/shared";
import { forbidden } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { accessService, logActivity, policyService } from "../services/index.js";
import { assertCompanyAccess, getActorInfo } from "./authz.js";

export function policyRoutes(db: Db) {
  const router = Router();
  const policies = policyService(db);
  const access = accessService(db);

  async function assertPolicyAdmin(req: Request, companyId: string, action: string) {
    assertCompanyAccess(req, companyId);
    if (req.actor.type === "agent") {
      throw forbidden(`Only a human company owner or admin can ${action}`);
    }
    if (req.actor.source === "local_implicit" || req.actor.isInstanceAdmin) return;
    const allowed = await access.canUser(
      companyId,
      req.actor.userId,
      "users:manage_permissions",
    );
    if (!allowed) {
      throw forbidden(`Company owner or admin approval is required to ${action}`);
    }
  }

  router.get("/companies/:companyId/policies/overview", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await policies.getOverview(companyId));
  });

  router.get("/companies/:companyId/policies", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const query = listPoliciesQuerySchema.parse(req.query);
    res.json(await policies.listPolicies(companyId, query.status));
  });

  router.post(
    "/companies/:companyId/policies",
    validate(createCompanyPolicySchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      await assertPolicyAdmin(req, companyId, "create company policies");
      const actor = getActorInfo(req);
      const policy = await policies.createPolicy({
        companyId,
        key: req.body.key,
        title: req.body.title,
        description: req.body.description ?? null,
        category: req.body.category,
        scope: req.body.scope ?? {},
        rules: req.body.rules ?? [],
        effectiveAt: req.body.effectiveAt ?? null,
        ownerUserId: req.body.ownerUserId ?? null,
        createdByUserId: actor.actorType === "user" ? actor.actorId : null,
        createdByAgentId: actor.agentId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "policy.created",
        entityType: "company_policy",
        entityId: policy.id,
        details: { key: policy.key, title: policy.title, version: policy.version },
      });
      res.status(201).json(policy);
    },
  );

  router.get("/companies/:companyId/policies/evaluations", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const query = listPolicyEvaluationsQuerySchema.parse(req.query);
    res.json(await policies.listEvaluations(companyId, query.limit, query.decision));
  });

  router.post(
    "/companies/:companyId/policies/evaluate",
    validate(evaluatePolicyRequestSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      const actor = getActorInfo(req);
      const evaluation = await policies.evaluate({
        companyId,
        action: req.body.action,
        resourceType: req.body.resourceType,
        resourceId: req.body.resourceId ?? null,
        actor: {
          actorType: actor.actorType,
          actorId: actor.actorId,
          agentId: actor.agentId,
          runId: actor.runId,
        },
        context: req.body.context ?? {},
        persist: req.body.persist,
        consumeExceptions: false,
      });
      res.json(evaluation);
    },
  );

  router.get("/companies/:companyId/policies/exceptions", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const query = listPolicyExceptionsQuerySchema.parse(req.query);
    res.json(await policies.listExceptions(companyId, query.limit, query.status));
  });

  router.post(
    "/companies/:companyId/policies/exceptions",
    validate(createPolicyExceptionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      assertCompanyAccess(req, companyId);
      if (req.actor.type === "agent") {
        throw forbidden("Only a human company member can request a policy exception");
      }
      const actor = getActorInfo(req);
      const exception = await policies.createException({
        companyId,
        policyId: req.body.policyId,
        action: req.body.action,
        resourceType: req.body.resourceType,
        resourceId: req.body.resourceId ?? null,
        reason: req.body.reason,
        ttlHours: req.body.ttlHours,
        requestedByUserId: actor.actorId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "policy.exception_requested",
        entityType: "policy_exception",
        entityId: exception.id,
        details: {
          policyId: exception.policyId,
          action: exception.action,
          resourceType: exception.resourceType,
          resourceId: exception.resourceId,
        },
      });
      res.status(201).json(exception);
    },
  );

  router.post(
    "/companies/:companyId/policies/exceptions/:exceptionId/approve",
    validate(policyExceptionDecisionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const exceptionId = req.params.exceptionId as string;
      await assertPolicyAdmin(req, companyId, "approve policy exceptions");
      const actor = getActorInfo(req);
      const exception = await policies.decideException({
        companyId,
        exceptionId,
        decision: "approve",
        note: req.body.note ?? null,
        decidedByUserId: actor.actorId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "policy.exception_approved",
        entityType: "policy_exception",
        entityId: exception.id,
        details: { policyId: exception.policyId, expiresAt: exception.expiresAt },
      });
      res.json(exception);
    },
  );

  router.post(
    "/companies/:companyId/policies/exceptions/:exceptionId/reject",
    validate(policyExceptionDecisionSchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const exceptionId = req.params.exceptionId as string;
      await assertPolicyAdmin(req, companyId, "reject policy exceptions");
      const actor = getActorInfo(req);
      const exception = await policies.decideException({
        companyId,
        exceptionId,
        decision: "reject",
        note: req.body.note ?? null,
        decidedByUserId: actor.actorId,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "policy.exception_rejected",
        entityType: "policy_exception",
        entityId: exception.id,
        details: { policyId: exception.policyId },
      });
      res.json(exception);
    },
  );

  router.get("/companies/:companyId/policies/:policyId", async (req, res) => {
    const companyId = req.params.companyId as string;
    const policyId = req.params.policyId as string;
    assertCompanyAccess(req, companyId);
    const policy = await policies.getPolicy(companyId, policyId);
    if (!policy) {
      res.status(404).json({ error: "Policy not found" });
      return;
    }
    res.json(policy);
  });

  router.patch(
    "/companies/:companyId/policies/:policyId",
    validate(updateCompanyPolicySchema),
    async (req, res) => {
      const companyId = req.params.companyId as string;
      const policyId = req.params.policyId as string;
      await assertPolicyAdmin(req, companyId, "update company policies");
      const actor = getActorInfo(req);
      const policy = await policies.updatePolicy({
        companyId,
        policyId,
        patch: req.body,
      });
      await logActivity(db, {
        companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "policy.updated",
        entityType: "company_policy",
        entityId: policy.id,
        details: { key: policy.key, version: policy.version },
      });
      res.json(policy);
    },
  );

  router.post("/companies/:companyId/policies/:policyId/activate", async (req, res) => {
    const companyId = req.params.companyId as string;
    const policyId = req.params.policyId as string;
    await assertPolicyAdmin(req, companyId, "activate company policies");
    const actor = getActorInfo(req);
    const policy = await policies.setPolicyStatus(companyId, policyId, "active");
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      runId: actor.runId,
      action: "policy.activated",
      entityType: "company_policy",
      entityId: policy.id,
      details: { key: policy.key, version: policy.version },
    });
    res.json(policy);
  });

  router.post("/companies/:companyId/policies/:policyId/archive", async (req, res) => {
    const companyId = req.params.companyId as string;
    const policyId = req.params.policyId as string;
    await assertPolicyAdmin(req, companyId, "archive company policies");
    const actor = getActorInfo(req);
    const policy = await policies.setPolicyStatus(companyId, policyId, "archived");
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      runId: actor.runId,
      action: "policy.archived",
      entityType: "company_policy",
      entityId: policy.id,
      details: { key: policy.key, version: policy.version },
    });
    res.json(policy);
  });

  return router;
}
