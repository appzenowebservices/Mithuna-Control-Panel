import { describe, expect, it } from "vitest";
import type { Db } from "@paperclipai/db";
import {
  isAcceptedHumanApprovalContext,
  resolveHumanApprovalForActor,
} from "../services/governed-creation.js";
import {
  GOVERNED_CREATION_RULES,
  GOVERNED_CREATION_SCOPE,
} from "../services/governed-creation-policy.js";
import { GOVERNANCE_PACK } from "../services/governance-pack.js";
import { evaluatePolicyRules } from "../services/policies.js";

function fakeDb(run: { agentId: string; contextSnapshot: unknown } | null): Db {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          then: (cb: (rows: unknown[]) => unknown) => Promise.resolve(cb(run ? [run] : [])),
        }),
      }),
    }),
  } as unknown as Db;
}

const policy = {
  id: "policy-1",
  key: "governed-creation-approval",
  title: "Human approval for goals and issues",
  version: 1,
  status: "active" as const,
  effectiveAt: null,
  scope: GOVERNED_CREATION_SCOPE,
  rules: GOVERNED_CREATION_RULES,
  rulesHash: "hash",
};

describe("isAcceptedHumanApprovalContext", () => {
  it("accepts only accepted confirmation interactions", () => {
    expect(
      isAcceptedHumanApprovalContext({
        interactionKind: "request_confirmation",
        interactionStatus: "accepted",
      }),
    ).toBe(true);
    expect(
      isAcceptedHumanApprovalContext({
        interactionKind: "request_checkbox_confirmation",
        interactionStatus: "accepted",
      }),
    ).toBe(true);
    expect(
      isAcceptedHumanApprovalContext({
        interactionKind: "request_confirmation",
        interactionStatus: "pending",
      }),
    ).toBe(false);
    expect(
      isAcceptedHumanApprovalContext({
        interactionKind: "ask_user_questions",
        interactionStatus: "accepted",
      }),
    ).toBe(false);
    expect(isAcceptedHumanApprovalContext(null)).toBe(false);
  });
});

describe("resolveHumanApprovalForActor", () => {
  it("treats board users as human-approved", async () => {
    await expect(
      resolveHumanApprovalForActor(fakeDb(null), {
        actorType: "user",
        agentId: null,
        runId: null,
      }),
    ).resolves.toBe(true);
  });

  it("blocks an agent heartbeat with no accepted confirmation", async () => {
    await expect(
      resolveHumanApprovalForActor(
        fakeDb({ agentId: "agent-1", contextSnapshot: { issueId: "issue-1" } }),
        { actorType: "agent", agentId: "agent-1", runId: "run-1" },
      ),
    ).resolves.toBe(false);
  });

  it("allows an agent run woken by an accepted confirmation", async () => {
    await expect(
      resolveHumanApprovalForActor(
        fakeDb({
          agentId: "agent-1",
          contextSnapshot: {
            interactionKind: "request_confirmation",
            interactionStatus: "accepted",
          },
        }),
        { actorType: "agent", agentId: "agent-1", runId: "run-1" },
      ),
    ).resolves.toBe(true);
  });

  it("rejects a run that belongs to a different agent", async () => {
    await expect(
      resolveHumanApprovalForActor(
        fakeDb({
          agentId: "agent-2",
          contextSnapshot: {
            interactionKind: "request_confirmation",
            interactionStatus: "accepted",
          },
        }),
        { actorType: "agent", agentId: "agent-1", runId: "run-1" },
      ),
    ).resolves.toBe(false);
  });
});

describe("governed creation policy", () => {
  it("blocks agent goal/issue creation without human approval", () => {
    for (const [action, resourceType] of [
      ["goal.create", "goal"],
      ["issue.create", "issue"],
    ] as const) {
      const result = evaluatePolicyRules({
        policies: [policy],
        action,
        resourceType,
        context: { actorType: "agent", humanApproved: false },
      });
      expect(result.decision).toBe("block");
      expect(result.findings[0]?.ruleCheck).toBe("requires_human_approval");
    }
  });

  it("allows human-approved goal/issue creation", () => {
    const result = evaluatePolicyRules({
      policies: [policy],
      action: "issue.create",
      resourceType: "issue",
      context: { actorType: "agent", humanApproved: true },
    });
    expect(result.decision).toBe("allow");
  });

  it("does not gate unrelated actions", () => {
    const result = evaluatePolicyRules({
      policies: [policy],
      action: "agent.dispatch",
      resourceType: "agent",
      context: { humanApproved: false },
    });
    expect(result.decision).toBe("allow");
    expect(result.evaluatedRules).toBe(0);
  });
});

function packPolicy(key: string) {
  const definition = GOVERNANCE_PACK.find((entry) => entry.key === key);
  if (!definition) throw new Error(`missing governance policy ${key}`);
  return {
    id: definition.key,
    key: definition.key,
    title: definition.title,
    version: 1,
    status: "active" as const,
    effectiveAt: null,
    scope: definition.scope,
    rules: definition.rules,
    rulesHash: "hash",
  };
}

describe("default governance pack", () => {
  it("ships the harness promotion gate and model allow-list", () => {
    const keys = GOVERNANCE_PACK.map((entry) => entry.key);
    expect(keys).toContain("harness-promotion-gate");
    expect(keys).toContain("agent-dispatch-model-allowlist");
  });

  it("blocks a harness promotion that does not beat baseline", () => {
    const result = evaluatePolicyRules({
      policies: [packPolicy("harness-promotion-gate")],
      action: "harness.promote",
      resourceType: "harness_edit",
      context: {
        humanApproved: true,
        candidateScore: 0.7,
        baselineScore: 0.7,
      },
    });
    expect(result.decision).toBe("block");
    expect(result.findings.map((finding) => finding.ruleCheck)).toContain("requires_harness_eval");
  });

  it("allows a harness promotion that beats baseline with human approval", () => {
    const result = evaluatePolicyRules({
      policies: [packPolicy("harness-promotion-gate")],
      action: "harness.promote",
      resourceType: "harness_edit",
      context: {
        humanApproved: true,
        candidateScore: 0.9,
        baselineScore: 0.7,
      },
    });
    expect(result.decision).toBe("allow");
  });

  it("warns but does not block an unapproved model at dispatch", () => {
    const result = evaluatePolicyRules({
      policies: [packPolicy("agent-dispatch-model-allowlist")],
      action: "agent.dispatch",
      resourceType: "agent",
      context: { model: "some-other/model" },
    });
    expect(result.decision).toBe("warn");
    expect(result.findings[0]?.ruleCheck).toBe("allowed_models");
  });

  it("allows an approved model at dispatch", () => {
    const result = evaluatePolicyRules({
      policies: [packPolicy("agent-dispatch-model-allowlist")],
      action: "agent.dispatch",
      resourceType: "agent",
      context: { model: "opencode-go/subq-savant-1.4-free" },
    });
    expect(result.decision).toBe("allow");
  });
});
