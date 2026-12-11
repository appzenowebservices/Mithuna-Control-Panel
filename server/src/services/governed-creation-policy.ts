import { and, eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { companies, companyPolicies } from "@paperclipai/db";
import type { PolicyRule, PolicyScope } from "@paperclipai/shared";
import { logger } from "../middleware/logger.js";
import { policyRulesHash } from "./policies.js";

/**
 * Deterministic gate that keeps AI agents from expanding scope on their own.
 *
 * Agents may only create goals and issues after a human has approved the
 * exact proposal. The approval is delivered through an accepted
 * `request_confirmation` / `request_checkbox_confirmation` interaction, which
 * wakes the agent with `interactionStatus: "accepted"` in the run context.
 * Humans (board users) always pass.
 *
 * The policy is seeded per company so the gate cannot be forgotten at runtime:
 * `companyService.create` installs it, and startup backfills every existing
 * company before queued heartbeat runs resume.
 */
export const GOVERNED_CREATION_POLICY_KEY = "governed-creation-approval";

export const GOVERNED_CREATION_ACTIONS = ["goal.create", "issue.create"] as const;

export const GOVERNED_CREATION_RULES: PolicyRule[] = [
  {
    id: "goal-issue-human-approval",
    check: "requires_human_approval",
    params: {},
    severity: "block",
    message:
      "Creating a goal or issue requires human approval. Do not retry blindly: open a `request_confirmation` issue-thread interaction that states the exact proposed goal/issue (title, description, parent, goal), set `continuationPolicy` to `wake_assignee_on_accept`, then stop and wait for the human.",
  },
];

export const GOVERNED_CREATION_SCOPE: PolicyScope = {
  actions: [...GOVERNED_CREATION_ACTIONS],
  resourceTypes: ["goal", "issue"],
};

async function findPolicyId(db: Db, companyId: string): Promise<string | null> {
  const row = await db
    .select({ id: companyPolicies.id })
    .from(companyPolicies)
    .where(
      and(
        eq(companyPolicies.companyId, companyId),
        eq(companyPolicies.key, GOVERNED_CREATION_POLICY_KEY),
      ),
    )
    .then((rows) => rows[0] ?? null);
  return row?.id ?? null;
}

/**
 * Idempotently install the governed-creation policy for one company. Safe to
 * call on every boot and on every company creation.
 */
export async function ensureGovernedCreationPolicy(
  db: Db,
  companyId: string,
): Promise<{ id: string; created: boolean }> {
  const existing = await findPolicyId(db, companyId);
  if (existing) return { id: existing, created: false };

  try {
    const [row] = await db
      .insert(companyPolicies)
      .values({
        companyId,
        key: GOVERNED_CREATION_POLICY_KEY,
        title: "Human approval for goals and issues",
        description:
          "AI agents must get a human-approved confirmation before creating a goal or an issue.",
        category: "Governance",
        status: "active",
        version: 1,
        effectiveAt: new Date(),
        scope: GOVERNED_CREATION_SCOPE,
        rules: GOVERNED_CREATION_RULES,
        rulesHash: policyRulesHash(GOVERNED_CREATION_RULES),
        createdByUserId: null,
        createdByAgentId: null,
      })
      .returning({ id: companyPolicies.id });
    if (!row) throw new Error("governed creation policy insert returned no row");
    return { id: row.id, created: true };
  } catch (err) {
    // Another boot/request won the unique (company_id, key) race; reuse it.
    const raced = await findPolicyId(db, companyId);
    if (raced) return { id: raced, created: false };
    throw err;
  }
}

/** Install the gate for every existing company. Called once at startup. */
export async function backfillGovernedCreationPolicies(
  db: Db,
): Promise<{ scanned: number; created: number }> {
  const rows = await db.select({ id: companies.id }).from(companies);
  let created = 0;
  for (const row of rows) {
    const result = await ensureGovernedCreationPolicy(db, row.id);
    if (result.created) created += 1;
  }
  logger.info(
    { scanned: rows.length, created },
    "governed creation policy backfill complete",
  );
  return { scanned: rows.length, created };
}
