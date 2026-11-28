import { pgTable, uuid, text, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { teams } from "./teams.js";

/**
 * Human (and future agent) membership in a team/department.
 *
 * Company membership says "this person can enter the company". A team
 * membership says "this person belongs to this department and can operate its
 * agents". The two are deliberately separate: a company member should not be
 * able to operate every department's agents just because they are in the
 * company.
 */
export const teamMemberships = pgTable(
  "team_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    principalType: text("principal_type").notNull().default("user"),
    principalId: text("principal_id").notNull(),
    membershipRole: text("membership_role").notNull().default("member"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    teamPrincipalUniqueIdx: uniqueIndex("team_memberships_team_principal_unique_idx").on(
      table.teamId,
      table.principalType,
      table.principalId,
    ),
    principalStatusIdx: index("team_memberships_principal_status_idx").on(
      table.principalType,
      table.principalId,
      table.status,
    ),
    teamStatusIdx: index("team_memberships_team_status_idx").on(table.teamId, table.status),
  }),
);
