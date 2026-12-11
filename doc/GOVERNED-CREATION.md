# Governed Creation

Agents may not expand company scope on their own. Goal and issue creation is
gated by a company policy, and the human is part of the loop by construction.

## The gate

Each company gets a default governance pack (`server/src/services/governance-pack.ts`):

| Key | Scope | Rule | Severity |
| --- | --- | --- | --- |
| `governed-creation-approval` | `goal.create`, `issue.create` on `goal`/`issue` | `requires_human_approval` | block |
| `harness-promotion-gate` | `harness.promote` on `harness_edit` | `requires_harness_eval` + `requires_human_approval` | block |
| `agent-dispatch-model-allowlist` | `agent.dispatch` on `agent` | `allowed_models` (SubQ / DeepSeek) | warn |

Because the scopes have no `agentIds` or `teamIds`, the pack applies to **every
agent and every team in the company**. New companies get it from
`companyService.create`; existing companies get it from the startup backfill
(`backfillGovernancePacks`) before queued heartbeat runs resume.

The pack only blocks scope-changing actions. Runtime drift (an agent on an
unapproved model) is a `warn`: it is recorded in the decision audit and does
not stop the run. Every policy is visible and editable in **Company Settings →
Policy Gate**, where operators can also grant time-boxed **exceptions** when a
block is intentional.

## How approval works

1. An agent tries `POST /api/companies/{id}/goals` or `POST /api/companies/{id}/issues`.
2. The route calls `policyService.enforce(...)`. `humanApproved` is true only for
   board users, or for an agent run woken by an accepted
   `request_confirmation` / `request_checkbox_confirmation` interaction.
3. A bare heartbeat is blocked with `403 Blocked by policy: Creating a goal or
   issue requires human approval.`
4. The agent must open a `request_confirmation` interaction with the exact
   proposal, set `continuationPolicy: wake_assignee_on_accept`, and stop.
5. When the human accepts, the agent is woken with
   `interactionKind=request_confirmation` and `interactionStatus=accepted`.
   That run is human-approved and may create only the approved goal/issue.

Watchdog product-bug follow-up issues bypass the gate because they are an
internal safety path, not agent-initiated scope.

## Notifications

When an agent creates a human-decision interaction (`request_confirmation`,
`request_checkbox_confirmation`, or `ask_user_questions`), the server fans it
out automatically:

1. **Board Chat** — a `system_notice` comment is added to the standing
   `Board Operations` issue (the room Board Chat reads). It renders as a
   concierge bubble with the issue link.
2. **Connected Hermes channels** — the panel runs
   `hermes send --to <platform>` for every connected platform in
   `gateway_state.json` / `channel_directory.json` (Telegram today). Tokens stay
   in the Hermes home; the panel never stores them.

Delivery is best-effort and never blocks interaction creation. Configuration:

- `HERMES_HOME` — Hermes home (default: sibling `Mithuna-Agent`, then `~/.hermes`).
- `HERMES_CLI` — override the `hermes` binary path.
- `PAPERCLIP_PUBLIC_URL` — base URL used in the notification link.

## Everything else

High-impact actions that are not yet server-gated (hiring, budget/model
changes, production deploys, credential rotation, customer contact) are covered
by the instruction check-in in `skills/paperclip/SKILL.md` → *Governed Creation
and Human Checkpoints*. Agents must ask with `ask_user_questions` or
`request_confirmation` before doing them.

## Related

- `server/src/services/governed-creation-policy.ts` — policy seed + backfill.
- `server/src/services/governed-creation.ts` — `resolveHumanApprovalForActor`.
- `server/src/routes/goals.ts`, `server/src/routes/issues.ts` — enforcement points.
- `server/src/services/policies.ts` — policy engine (`evaluate` / `enforce`).
