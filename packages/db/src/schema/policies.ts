import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  PolicyDecision,
  PolicyExceptionStatus,
  PolicyFinding,
  PolicyRule,
  PolicyScope,
  PolicySeverity,
  PolicySnapshot,
  PolicyStatus,
} from "@paperclipai/shared";
import { agents } from "./agents.js";
import { companies } from "./companies.js";

/**
 * Company-scoped policy gate. Policies are deterministic rules evaluated
 * server-side before high-risk actions; the LLM is never the final judge.
 */
export const companyPolicies = pgTable(
  "company_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    category: text("category").notNull().default("General"),
    status: text("status").$type<PolicyStatus>().notNull().default("draft"),
    version: integer("version").notNull().default(1),
    effectiveAt: timestamp("effective_at", { withTimezone: true }),
    ownerUserId: text("owner_user_id"),
    scope: jsonb("scope").$type<PolicyScope>().notNull().default({}),
    rules: jsonb("rules").$type<PolicyRule[]>().notNull().default([]),
    rulesHash: text("rules_hash").notNull().default(""),
    createdByUserId: text("created_by_user_id"),
    createdByAgentId: uuid("created_by_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyKeyUniqueIdx: uniqueIndex("company_policies_company_key_idx").on(
      table.companyId,
      table.key,
    ),
    companyStatusIdx: index("company_policies_company_status_idx").on(
      table.companyId,
      table.status,
    ),
    companyCategoryIdx: index("company_policies_company_category_idx").on(
      table.companyId,
      table.category,
    ),
  }),
);

export const policyEvaluations = pgTable(
  "policy_evaluations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    decision: text("decision").$type<PolicyDecision>().notNull(),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id").notNull(),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    runId: uuid("run_id"),
    findings: jsonb("findings").$type<PolicyFinding[]>().notNull().default([]),
    policySnapshots: jsonb("policy_snapshots").$type<PolicySnapshot[]>().notNull().default([]),
    exceptionsUsed: jsonb("exceptions_used").$type<string[]>().notNull().default([]),
    rulesEvaluated: integer("rules_evaluated").notNull().default(0),
    contextHash: text("context_hash").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyCreatedIdx: index("policy_evaluations_company_created_idx").on(
      table.companyId,
      table.createdAt,
    ),
    companyDecisionCreatedIdx: index("policy_evaluations_company_decision_created_idx").on(
      table.companyId,
      table.decision,
      table.createdAt,
    ),
    companyResourceIdx: index("policy_evaluations_company_resource_idx").on(
      table.companyId,
      table.resourceType,
      table.resourceId,
    ),
    agentCreatedIdx: index("policy_evaluations_agent_created_idx").on(
      table.agentId,
      table.createdAt,
    ),
  }),
);

export const policyExceptions = pgTable(
  "policy_exceptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    policyId: uuid("policy_id")
      .notNull()
      .references(() => companyPolicies.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    reason: text("reason").notNull(),
    status: text("status").$type<PolicyExceptionStatus>().notNull().default("pending"),
    requestedByUserId: text("requested_by_user_id"),
    approvedByUserId: text("approved_by_user_id"),
    decisionNote: text("decision_note"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyStatusCreatedIdx: index("policy_exceptions_company_status_created_idx").on(
      table.companyId,
      table.status,
      table.createdAt,
    ),
    companyResourceIdx: index("policy_exceptions_company_resource_idx").on(
      table.companyId,
      table.action,
      table.resourceType,
      table.resourceId,
    ),
    policyIdx: index("policy_exceptions_policy_idx").on(table.policyId),
  }),
);
