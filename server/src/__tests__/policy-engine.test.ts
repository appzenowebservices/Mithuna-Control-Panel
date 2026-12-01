import { describe, expect, it } from "vitest";
import type { PolicyRule, PolicyScope } from "@paperclipai/shared";
import { evaluatePolicyRules } from "../services/policies.js";

function policy(overrides: Partial<{
  id: string;
  key: string;
  title: string;
  version: number;
  status: "draft" | "active" | "archived";
  effectiveAt: Date | null;
  scope: PolicyScope;
  rules: PolicyRule[];
  rulesHash: string;
}> = {}) {
  return {
    id: "policy-1",
    key: "grounding",
    title: "Grounding",
    version: 1,
    status: "active" as const,
    effectiveAt: null,
    scope: {},
    rules: [],
    rulesHash: "hash",
    ...overrides,
  };
}

function rule(overrides: Partial<PolicyRule> = {}): PolicyRule {
  return {
    id: "rule-1",
    check: "requires_human_approval",
    params: {},
    severity: "block",
    message: "Human approval required",
    ...overrides,
  };
}

describe("evaluatePolicyRules", () => {
  it("allows when no rule matches", () => {
    const result = evaluatePolicyRules({
      policies: [policy({ rules: [rule({ action: "harness.promote" })] })],
      action: "agent.dispatch",
      resourceType: "agent",
      context: {},
    });
    expect(result.decision).toBe("allow");
    expect(result.evaluatedRules).toBe(0);
  });

  it("blocks an agent without human approval", () => {
    const result = evaluatePolicyRules({
      policies: [policy({ rules: [rule()] })],
      action: "agent.dispatch",
      resourceType: "agent",
      context: { actorType: "agent", humanApproved: false },
    });
    expect(result.decision).toBe("block");
    expect(result.findings[0]?.ruleCheck).toBe("requires_human_approval");
  });

  it("allows an explicit human approval", () => {
    const result = evaluatePolicyRules({
      policies: [policy({ rules: [rule()] })],
      action: "agent.dispatch",
      resourceType: "agent",
      context: { actorType: "user", humanApproved: true },
    });
    expect(result.decision).toBe("allow");
    expect(result.evaluatedRules).toBe(1);
  });

  it("returns warn without blocking", () => {
    const result = evaluatePolicyRules({
      policies: [
        policy({
          rules: [
            rule({
              check: "requires_evidence",
              params: { keys: ["runIds"] },
              severity: "warn",
              message: "Be careful",
            }),
          ],
        }),
      ],
      action: "artifact.transition",
      resourceType: "document",
      context: { humanApproved: true },
    });
    expect(result.decision).toBe("warn");
    expect(result.findings[0]?.severity).toBe("warn");
  });

  it("enforces scope by action and agent", () => {
    const scoped = policy({
      scope: { actions: ["agent.dispatch"], agentIds: ["agent-1"] },
      rules: [rule()],
    });
    expect(
      evaluatePolicyRules({
        policies: [scoped],
        action: "agent.dispatch",
        resourceType: "agent",
        context: { agentId: "agent-1" },
      }).decision,
    ).toBe("block");
    expect(
      evaluatePolicyRules({
        policies: [scoped],
        action: "agent.dispatch",
        resourceType: "agent",
        context: { agentId: "agent-2" },
      }).decision,
    ).toBe("allow");
    expect(
      evaluatePolicyRules({
        policies: [scoped],
        action: "harness.promote",
        resourceType: "harness_edit",
        context: { agentId: "agent-1" },
      }).decision,
    ).toBe("allow");
  });

  it("checks required skills", () => {
    const result = evaluatePolicyRules({
      policies: [
        policy({
          rules: [
            rule({
              check: "requires_skill",
              params: { skills: ["screenwriting", "creative-direction"] },
              severity: "block",
            }),
          ],
        }),
      ],
      action: "agent.dispatch",
      resourceType: "agent",
      context: { humanApproved: true, skillKeys: ["screenwriting"] },
    });
    expect(result.decision).toBe("block");
    expect(result.findings[0]?.evidence).toContain("creative-direction");
  });

  it("checks allowed models", () => {
    const result = evaluatePolicyRules({
      policies: [
        policy({
          rules: [
            rule({
              check: "allowed_models",
              params: { models: ["claude-sonnet"] },
              severity: "block",
            }),
          ],
        }),
      ],
      action: "agent.dispatch",
      resourceType: "agent",
      context: { humanApproved: true, model: "gpt-5.2" },
    });
    expect(result.decision).toBe("block");
    expect(result.findings[0]?.evidence).toContain("gpt-5.2");
  });

  it("requires a harness score strictly above baseline", () => {
    const base = policy({
      rules: [
        rule({
          check: "requires_harness_eval",
          params: { minGain: 0 },
          severity: "block",
        }),
      ],
    });
    expect(
      evaluatePolicyRules({
        policies: [base],
        action: "harness.promote",
        resourceType: "harness_edit",
        context: { candidateScore: 0.7, baselineScore: 0.7 },
      }).decision,
    ).toBe("block");
    expect(
      evaluatePolicyRules({
        policies: [base],
        action: "harness.promote",
        resourceType: "harness_edit",
        context: { candidateScore: 0.8, baselineScore: 0.7 },
      }).decision,
    ).toBe("allow");
  });
});
