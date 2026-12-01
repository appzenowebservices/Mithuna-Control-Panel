import { pgTable, uuid, text, timestamp, jsonb } from "drizzle-orm/pg-core";
import { companies } from "./companies.js";

export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  leadAgentId: uuid("lead_agent_id").references((): AnyPgColumn => agents.id),
  color: text("color"),
  metadata: jsonb("metadata"),
  // Provenance: who/what created this team (human board user, AI agent, system).
  createdByKind: text("created_by_kind"),
  createdByActorId: text("created_by_actor_id"),
  createdByModel: text("created_by_model"),
  createdBySource: text("created_by_source"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { agents } from "./agents.js";