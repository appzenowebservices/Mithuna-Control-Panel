import { and, eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { companies, companyPolicies } from "@paperclipai/db";
import type { PolicyRule, PolicyScope } from "@paperclipai/shared";
import { logger } from "../middleware/logger.js";
import { policyRulesHash } from "./policies.js";
import { ensureGovernedCreationPolicy } from "./governed-creation-policy.js";

/**
 * Default governance pack installed for every company.
 *
 * The pack is intentionally conservative: only the goal/issue creation gate and
 * harness promotion block, because both are scope-changing and already have a
 * human in the loop. Runtime drift (an agent running a model outside the
 * approved list) is recorded as a warning so it shows up in the decision audit
 * without stopping work. Operators can edit, archive, or extend every policy in
 * Company Settings -> Policy Gate, and grant time-boxed exceptions when a block
 * is intentional.
 */
export interface GovernancePolicyDefinition {
  key: string;
  title: string;
  description: string;
  category: string;
  scope: PolicyScope;
  rules: PolicyRule[];
}

const APPROVED_OPENCODE_MODELS = [
  "opencode-go/subq-savant-1.4-free",
  "opencode-go/deepseek-v4.1-flash",
];

export const GOVERNANCE_PACK: GovernancePolicyDefinition[] = [
  {
    key: "harness-promotion-gate",
    title: "No harness promotion without an evaluated gain and human approval",
    description:
      "Harness edits must beat their baseline evaluation and be promoted by a human owner or admin.",
    category: "Harness",
    scope: {
      actions: ["harness.promote"],
      resourceTypes: ["harness_edit"],
    },
    rules: [
      {
        id: "requires-eval",
        check: "requires_harness_eval",
        action: "harness.promote",
        resourceType: "harness_edit",
        params: { minGain: 0 },
        severity: "block",
        message: "Harness promotion requires a candidate score above baseline.",
      },
      {
        id: "requires-human",
        check: "requires_human_approval",
        action: "harness.promote",
        resourceType: "harness_edit",
        params: {},
        severity: "block",
        message: "A human owner/admin must approve harness promotion.",
      },
    ],
  },
  {
    key: "agent-dispatch-model-allowlist",
    title: "Agents run only company-approved models",
    description:
      "Warns (and records in the decision audit) when an agent is dispatched with a model outside the approved list. Change the list here when a new model is approved.",
    category: "Runtime",
    scope: {
      actions: ["agent.dispatch"],
      resourceTypes: ["agent"],
    },
    rules: [
      {
        id: "approved-models",
        check: "allowed_models",
        action: "agent.dispatch",
        resourceType: "agent",
        params: { models: APPROVED_OPENCODE_MODELS },
        severity: "warn",
        message:
          "This agent is running a model outside the company's approved list. Update the policy if the choice is intentional.",
      },
    ],
  },
];

async function findPolicyId(db: Db, companyId: string, key: string): Promise<string | null> {
  const row = await db
    .select({ id: companyPolicies.id })
    .from(companyPolicies)
    .where(and(eq(companyPolicies.companyId, companyId), eq(companyPolicies.key, key)))
    .then((rows) => rows[0] ?? null);
  return row?.id ?? null;
}

async function ensurePolicy(
  db: Db,
  companyId: string,
  definition: GovernancePolicyDefinition,
): Promise<{ id: string; created: boolean }> {
  const existing = await findPolicyId(db, companyId, definition.key);
  if (existing) return { id: existing, created: false };

  try {
    const [row] = await db
      .insert(companyPolicies)
      .values({
        companyId,
        key: definition.key,
        title: definition.title,
        description: definition.description,
        category: definition.category,
        status: "active",
        version: 1,
        effectiveAt: new Date(),
        scope: definition.scope,
        rules: definition.rules,
        rulesHash: policyRulesHash(definition.rules),
        createdByUserId: null,
        createdByAgentId: null,
      })
      .returning({ id: companyPolicies.id });
    if (!row) throw new Error(`governance policy "${definition.key}" insert returned no row`);
    return { id: row.id, created: true };
  } catch (err) {
    const raced = await findPolicyId(db, companyId, definition.key);
    if (raced) return { id: raced, created: false };
    throw err;
  }
}

/**
 * Idempotently install the whole default pack for one company. Safe to call on
 * every boot and on every company creation.
 */
export async function ensureGovernancePack(
  db: Db,
  companyId: string,
): Promise<{ created: number; scanned: number }> {
  let created = 0;
  const governedCreation = await ensureGovernedCreationPolicy(db, companyId);
  if (governedCreation.created) created += 1;

  for (const definition of GOVERNANCE_PACK) {
    const result = await ensurePolicy(db, companyId, definition);
    if (result.created) created += 1;
  }
  return { created, scanned: 1 + GOVERNANCE_PACK.length };
}

/** Install the default pack for every existing company. Called once at startup. */
export async function backfillGovernancePacks(
  db: Db,
): Promise<{ companies: number; created: number }> {
  const rows = await db.select({ id: companies.id }).from(companies);
  let created = 0;
  for (const row of rows) {
    const result = await ensureGovernancePack(db, row.id);
    created += result.created;
  }
  logger.info(
    { companies: rows.length, created },
    "company governance pack backfill complete",
  );
  return { companies: rows.length, created };
}
