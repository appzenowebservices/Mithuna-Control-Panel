import {
  type AnyPgColumn,
  pgTable,
  uuid,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { agents } from "./agents.js";
import { companies } from "./companies.js";

/**
 * Self-Improvement Memory (SIM) persistence.
 *
 * These tables deliberately live beside the agent configuration tables rather
 * than inside them. A harness version is an immutable snapshot of the things
 * that shape an agent's behaviour (instructions, skills, tools, MCP config,
 * model). An edit is the auditable "why" behind moving from one version to
 * another. Evaluation runs are evidence, never opinions stored in a prompt.
 */
export const harnessVersions = pgTable(
  "harness_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    harnessKey: text("harness_key").notNull(),
    name: text("name").notNull(),
    version: integer("version").notNull(),
    parentVersionId: uuid("parent_version_id").references((): AnyPgColumn => harnessVersions.id, {
      onDelete: "set null",
    }),
    model: text("model"),
    adapterType: text("adapter_type"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    configHash: text("config_hash").notNull(),
    status: text("status").notNull().default("draft"),
    source: text("source").notNull().default("manual"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdByUserId: text("created_by_user_id"),
    createdByAgentId: uuid("created_by_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyKeyVersionUniqueIdx: uniqueIndex("harness_versions_company_key_version_idx").on(
      table.companyId,
      table.harnessKey,
      table.version,
    ),
    companyKeyStatusIdx: index("harness_versions_company_key_status_idx").on(
      table.companyId,
      table.harnessKey,
      table.status,
    ),
    companyAgentCreatedIdx: index("harness_versions_company_agent_created_idx").on(
      table.companyId,
      table.agentId,
      table.createdAt,
    ),
    parentIdx: index("harness_versions_parent_idx").on(table.parentVersionId),
  }),
);

export const harnessEdits = pgTable(
  "harness_edits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    harnessKey: text("harness_key").notNull(),
    candidateVersionId: uuid("candidate_version_id")
      .notNull()
      .references(() => harnessVersions.id, { onDelete: "cascade" }),
    baselineVersionId: uuid("baseline_version_id").references(() => harnessVersions.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    rootCause: text("root_cause").notNull(),
    rationale: text("rationale").notNull(),
    predictedOutcome: text("predicted_outcome").notNull(),
    observedOutcome: text("observed_outcome"),
    model: text("model"),
    taskContext: text("task_context"),
    evidence: jsonb("evidence")
      .$type<{
        runIds?: string[];
        issueIds?: string[];
        artifactIds?: string[];
        notes?: string[];
      }>()
      .notNull()
      .default({}),
    status: text("status").notNull().default("proposed"),
    decisionNote: text("decision_note"),
    proposedByUserId: text("proposed_by_user_id"),
    proposedByAgentId: uuid("proposed_by_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    decidedByUserId: text("decided_by_user_id"),
    decidedByAgentId: uuid("decided_by_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyStatusCreatedIdx: index("harness_edits_company_status_created_idx").on(
      table.companyId,
      table.status,
      table.createdAt,
    ),
    companyHarnessCreatedIdx: index("harness_edits_company_harness_created_idx").on(
      table.companyId,
      table.harnessKey,
      table.createdAt,
    ),
    candidateIdx: index("harness_edits_candidate_idx").on(table.candidateVersionId),
    baselineIdx: index("harness_edits_baseline_idx").on(table.baselineVersionId),
  }),
);

export const harnessEvalSuites = pgTable(
  "harness_eval_suites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    metric: text("metric").notNull().default("pass_rate"),
    heldOut: boolean("held_out").notNull().default(true),
    tasks: jsonb("tasks")
      .$type<Array<{ id: string; name?: string; prompt: string; weight?: number }>>()
      .notNull()
      .default([]),
    baselineScore: real("baseline_score"),
    status: text("status").notNull().default("active"),
    createdByUserId: text("created_by_user_id"),
    createdByAgentId: uuid("created_by_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyStatusIdx: index("harness_eval_suites_company_status_idx").on(
      table.companyId,
      table.status,
    ),
    companyNameUniqueIdx: uniqueIndex("harness_eval_suites_company_name_idx").on(
      table.companyId,
      table.name,
    ),
  }),
);

export const harnessEvalRuns = pgTable(
  "harness_eval_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    suiteId: uuid("suite_id")
      .notNull()
      .references(() => harnessEvalSuites.id, { onDelete: "cascade" }),
    harnessVersionId: uuid("harness_version_id")
      .notNull()
      .references(() => harnessVersions.id, { onDelete: "cascade" }),
    editId: uuid("edit_id").references(() => harnessEdits.id, { onDelete: "set null" }),
    model: text("model"),
    status: text("status").notNull().default("completed"),
    score: real("score"),
    taskResults: jsonb("task_results")
      .$type<
        Array<{
          taskId: string;
          passed?: boolean;
          score?: number;
          notes?: string;
        }>
      >()
      .notNull()
      .default([]),
    summary: text("summary"),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id"),
    createdByAgentId: uuid("created_by_agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companySuiteCreatedIdx: index("harness_eval_runs_company_suite_created_idx").on(
      table.companyId,
      table.suiteId,
      table.createdAt,
    ),
    companyVersionCreatedIdx: index("harness_eval_runs_company_version_created_idx").on(
      table.companyId,
      table.harnessVersionId,
      table.createdAt,
    ),
    editCreatedIdx: index("harness_eval_runs_edit_created_idx").on(table.editId, table.createdAt),
  }),
);
