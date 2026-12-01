import { pgTable, uuid, text, timestamp, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { companies } from "./companies.js";
import { agents } from "./agents.js";

/**
 * Provenance / collaboration ledger.
 *
 * Every entity can have one or more contributors. Human board users and AI
 * agents are recorded the same way, so "who made this?" stays answerable for
 * companies, teams, agents, and (later) issues/documents/skills.
 *
 * `contributor_type`:
 *   - "human"  -> contributor_id is the auth user id
 *   - "ai"     -> contributor_id is the agent id, plus agent_key_id when known
 *   - "system" -> contributor_id is a service/seed identifier
 */
export const entityContributors = pgTable(
  "entity_contributors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    contributorType: text("contributor_type").notNull(),
    contributorId: text("contributor_id").notNull(),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    agentKeyId: text("agent_key_id"),
    model: text("model"),
    source: text("source").notNull().default("api"),
    role: text("role").notNull().default("author"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    entityIdx: index("entity_contributors_entity_idx").on(
      table.companyId,
      table.entityType,
      table.entityId,
    ),
    contributorIdx: index("entity_contributors_contributor_idx").on(
      table.contributorType,
      table.contributorId,
    ),
    uniqueContributionIdx: uniqueIndex("entity_contributors_unique_idx").on(
      table.companyId,
      table.entityType,
      table.entityId,
      table.contributorType,
      table.contributorId,
      table.role,
    ),
  }),
);
