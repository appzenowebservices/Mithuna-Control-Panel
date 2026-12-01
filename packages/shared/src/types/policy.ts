export const POLICY_RULE_CHECKS = [
  "requires_human_approval",
  "requires_approved_artifact",
  "requires_evidence",
  "requires_skill",
  "allowed_models",
  "max_budget",
  "requires_harness_eval",
  "requires_canon_version",
  "requires_review_role",
] as const;
export type PolicyRuleCheck = (typeof POLICY_RULE_CHECKS)[number];

export const POLICY_SEVERITIES = ["block", "warn", "info"] as const;
export type PolicySeverity = (typeof POLICY_SEVERITIES)[number];

export const POLICY_STATUSES = ["draft", "active", "archived"] as const;
export type PolicyStatus = (typeof POLICY_STATUSES)[number];

export const POLICY_DECISIONS = ["allow", "warn", "block"] as const;
export type PolicyDecision = (typeof POLICY_DECISIONS)[number];

export const POLICY_EXCEPTION_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "consumed",
  "expired",
] as const;
export type PolicyExceptionStatus = (typeof POLICY_EXCEPTION_STATUSES)[number];

export interface PolicyScope {
  actions?: string[];
  resourceTypes?: string[];
  agentIds?: string[];
  teamIds?: string[];
  skillKeys?: string[];
}

export interface PolicyRule {
  id: string;
  action?: string | null;
  resourceType?: string | null;
  check: PolicyRuleCheck;
  params: Record<string, unknown>;
  severity: PolicySeverity;
  message?: string | null;
}

export interface PolicyFinding {
  policyId: string;
  policyKey: string;
  policyTitle: string;
  policyVersion: number;
  ruleId: string;
  ruleCheck: PolicyRuleCheck;
  severity: PolicySeverity;
  message: string;
  evidence: string;
}

export interface PolicySnapshot {
  id: string;
  key: string;
  title: string;
  version: number;
  rulesHash: string;
  rules: PolicyRule[];
}

export interface PolicyEvaluationResult {
  decision: PolicyDecision;
  findings: PolicyFinding[];
  evaluatedRules: number;
  policies: number;
  exceptionsUsed: string[];
  note: string;
}

export interface PolicyEvaluationRecord extends PolicyEvaluationResult {
  id: string | null;
  companyId: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  actorType: string;
  actorId: string;
  agentId: string | null;
  runId: string | null;
  contextHash: string;
  policySnapshots: PolicySnapshot[];
  createdAt: string;
}

export interface CompanyPolicy {
  id: string;
  companyId: string;
  key: string;
  title: string;
  description: string | null;
  category: string;
  status: PolicyStatus;
  version: number;
  effectiveAt: string | null;
  ownerUserId: string | null;
  scope: PolicyScope;
  rules: PolicyRule[];
  rulesHash: string;
  createdByUserId: string | null;
  createdByAgentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyException {
  id: string;
  companyId: string;
  policyId: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  reason: string;
  status: PolicyExceptionStatus;
  requestedByUserId: string | null;
  approvedByUserId: string | null;
  decisionNote: string | null;
  expiresAt: string | null;
  consumedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyOverview {
  policies: CompanyPolicy[];
  evaluations: PolicyEvaluationRecord[];
  exceptions: PolicyException[];
  stats: {
    active: number;
    draft: number;
    archived: number;
    blocked: number;
    warned: number;
    pendingExceptions: number;
  };
}
