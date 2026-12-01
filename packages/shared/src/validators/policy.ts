import { z } from "zod";
import {
  POLICY_EXCEPTION_STATUSES,
  POLICY_RULE_CHECKS,
  POLICY_SEVERITIES,
  POLICY_STATUSES,
} from "../types/policy.js";

const stringListSchema = z.array(z.string().trim().min(1).max(160)).max(100).optional().default([]);

export const policyScopeSchema = z.object({
  actions: stringListSchema,
  resourceTypes: stringListSchema,
  agentIds: z.array(z.string().uuid()).max(100).optional().default([]),
  teamIds: z.array(z.string().uuid()).max(100).optional().default([]),
  skillKeys: stringListSchema,
});

export const policyRuleSchema = z.object({
  id: z.string().trim().min(1).max(120),
  action: z.string().trim().min(1).max(160).optional().nullable(),
  resourceType: z.string().trim().min(1).max(120).optional().nullable(),
  check: z.enum(POLICY_RULE_CHECKS),
  params: z.record(z.string(), z.unknown()).optional().default({}),
  severity: z.enum(POLICY_SEVERITIES).optional().default("warn"),
  message: z.string().trim().max(1200).optional().nullable(),
});

export const createCompanyPolicySchema = z.object({
  key: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "Use lowercase letters, numbers, dots, dashes, or underscores"),
  title: z.string().trim().min(1).max(240),
  description: z.string().trim().max(4000).optional().nullable(),
  category: z.string().trim().max(120).optional().default("General"),
  scope: policyScopeSchema.optional(),
  rules: z.array(policyRuleSchema).max(100).optional().default([]),
  effectiveAt: z.coerce.date().optional().nullable(),
  ownerUserId: z.string().trim().max(240).optional().nullable(),
});

export const updateCompanyPolicySchema = z
  .object({
    title: z.string().trim().min(1).max(240).optional(),
    description: z.string().trim().max(4000).optional().nullable(),
    category: z.string().trim().max(120).optional(),
    scope: policyScopeSchema.optional(),
    rules: z.array(policyRuleSchema).max(100).optional(),
    effectiveAt: z.coerce.date().optional().nullable(),
    ownerUserId: z.string().trim().max(240).optional().nullable(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const evaluatePolicyRequestSchema = z.object({
  action: z.string().trim().min(1).max(160),
  resourceType: z.string().trim().min(1).max(120),
  resourceId: z.string().trim().max(300).optional().nullable(),
  context: z.record(z.string(), z.unknown()).optional().default({}),
  persist: z.boolean().optional().default(true),
});

export const createPolicyExceptionSchema = z.object({
  policyId: z.string().uuid(),
  action: z.string().trim().min(1).max(160),
  resourceType: z.string().trim().min(1).max(120),
  resourceId: z.string().trim().max(300).optional().nullable(),
  reason: z.string().trim().min(1).max(4000),
  ttlHours: z.number().int().min(1).max(720).optional().default(24),
});

export const policyExceptionDecisionSchema = z.object({
  note: z.string().trim().max(4000).optional().nullable(),
});

export const listPoliciesQuerySchema = z.object({
  status: z.enum(POLICY_STATUSES).optional(),
});

export const listPolicyEvaluationsQuerySchema = z.object({
  decision: z.enum(["allow", "warn", "block"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(100),
});

export const listPolicyExceptionsQuerySchema = z.object({
  status: z.enum(POLICY_EXCEPTION_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(100),
});

export type PolicyScopeInput = z.infer<typeof policyScopeSchema>;
export type PolicyRuleInput = z.infer<typeof policyRuleSchema>;
export type CreateCompanyPolicy = z.infer<typeof createCompanyPolicySchema>;
export type UpdateCompanyPolicy = z.infer<typeof updateCompanyPolicySchema>;
export type EvaluatePolicyRequest = z.infer<typeof evaluatePolicyRequestSchema>;
export type CreatePolicyException = z.infer<typeof createPolicyExceptionSchema>;
export type PolicyExceptionDecision = z.infer<typeof policyExceptionDecisionSchema>;
export type ListPoliciesQuery = z.infer<typeof listPoliciesQuerySchema>;
export type ListPolicyEvaluationsQuery = z.infer<typeof listPolicyEvaluationsQuerySchema>;
export type ListPolicyExceptionsQuery = z.infer<typeof listPolicyExceptionsQuerySchema>;
