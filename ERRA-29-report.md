# ERRA-29 — Cheap model lane fails on dispatch (fix report)

Date: 2026-11-15
Branch: `fix/erra-29-cheap-model-profile-availability` (commit `0784f1f`)
Base: `e7d8909`
Status: patch + regression tests ready, board review requested. Nothing merged,
deployed, or restarted.

## Acknowledging the thread

Latest comment (11:30Z, agent) reported the v1 adapter-level patch (commit
`957be18`, branch `fix/erra-29-cheap-model-fallback`) and asked the board to
review/unarchive. The system comment before it (11:22Z) explained the `blocked`
state: terminal-run recovery had no live execution path (run cancelled because
the company was archived). This heartbeat answers that by delivering the
consolidated fix rather than a second plan.

## Root cause (confirmed on the running control plane)

`packages/adapters/opencode-local/src/index.ts:64`

```ts
export const DEFAULT_OPENCODE_CHEAP_MODEL = "openai/gpt-5.1-codex-mini";
```

`buildOpenCodeModelProfiles()` uses that default unless
`PAPERCLIP_OPENCODE_CHEAP_MODEL` / `PAPERCLIP_OPENCODE_SMALL_MODEL` is set.
Neither is set on this deployment, whose OpenCode provider is `opencode-go`
(no `openai/*` model at all). Every `modelProfile: "cheap"` dispatch therefore
died in the adapter preflight before the agent started.

Evidence from `C:\Users\pc\.paperclip\instances\default\logs\server.log` during
this heartbeat (16:13 local window, 22+ occurrences, 11+ distinct run ids,
several failures inside the same second):

```
ERROR: heartbeat execution failed {"runId":"28e78357-..."}
  Error: Configured OpenCode model is unavailable: openai/gpt-5.1-codex-mini.
  Available models: opencode-go/beam-free, opencode-go/claude-haiku-5-5,
  opencode-go/deepseek-v4-pro, opencode-go/deepseek-v4.1-flash,
  opencode-go/gemini-4-argon, opencode-go/glm-5.2, opencode-go/glm-5.3,
  opencode-go/glm-5.3-flash, opencode-go/gpt-5.6-luna, opencode-go/gpt-6-luna,
  opencode-go/grok-4.7, opencode-go/hy3, ...
      at ensureOpenCodeModelConfiguredAndAvailable (opencode-local/src/server/models.ts:214)
      at async Object.execute (opencode-local/src/server/execute.ts:348)
      at async executeRun (server/src/services/heartbeat.ts:9775)
```

Because the cheap lane is how status-only recovery wakes and productivity
reviews come back, each retry burned a run and failed again — a retry storm with
zero work done.

## Fix (v2, this branch)

One decision point in `server/src/services/heartbeat.ts`, before dispatch:

- New `resolveModelProfileModelAvailability()` — when a profile that came from
  the adapter's **hardcoded default** (`configSource: "adapter_default"`) names
  a model that is not in the catalog the deployment actually serves, drop the
  profile: `applied = null`, `adapterConfig = null`,
  `fallbackReason = "adapter_profile_model_unavailable"`.
- New `resolveRunModelProfileApplication()` — composition used by the run path
  (`resolveModelProfileApplication` → availability check).
- The run then merges to the agent's primary `adapterConfig.model`, so the wake
  starts instead of dying. The degradation is recorded in
  `context.paperclipModelProfile` / run `resultJson` and logged once per dispatch
  as a WARN with company/agent/run ids.
- Explicit operator configuration (`configSource: "agent_runtime"`, i.e.
  `runtimeConfig.modelProfiles.cheap.adapterConfig.model`) is **not** rewritten,
  so a real misconfiguration still fails loudly with the adapter's
  "available models" list.
- Discovery is best-effort: if model listing throws or returns an empty catalog
  the profile is left untouched — no adapter loses its budget lane because
  discovery hiccuped.

Why pre-dispatch (v2) instead of the v1 adapter-level retry: it prevents the
doomed model from being passed at all (so no
`Configured OpenCode model is unavailable` is ever raised for a new run), it is
adapter-agnostic (the same hardcoded-default hazard exists in other adapters),
and it needs no change to the adapter/run-metadata contract.

Tradeoff, stated plainly: this converts a hard failure into a *cost*
degradation — a cheap lane that cannot be served runs on the primary model until
someone points it at a served model. That is deliberate: a dispatch that cannot
start is worse than an expensive one, and `fallbackReason` keeps it visible.
To restore an actual cheap lane on this deployment, set
`PAPERCLIP_OPENCODE_CHEAP_MODEL=opencode-go/glm-5.3-flash` (config only, takes
effect at the next board-approved restart).

## Tests

Command:

```
pnpm vitest run server/src/__tests__/heartbeat-model-profile.test.ts
```

Result (with the fix): **10 passed (1 file)**.

Coverage added in `server/src/__tests__/heartbeat-model-profile.test.ts`
(`model profile model availability`, 5 cases):

1. opencode `cheap` profile + the deployment's real `opencode-go/*` catalog →
   profile dropped, merged config falls back to the primary model.
2. Same profile + catalog that serves `openai/gpt-5.1-codex-mini` → profile
   applied unchanged (no false degradation).
3. Discovery throws / returns an empty catalog → profile untouched.
4. Profile with no `model` override → discovery not even called.
5. Explicitly configured unserved model (`configSource: "agent_runtime"`) →
   left in place, fails loudly by design.

Red/green evidence: with the availability step temporarily bypassed, case 1
failed with
`"adapterConfig": { "model": "openai/gpt-5.1-codex-mini", "variant": "low" }, "applied": "cheap"`
— i.e. the exact config the production preflight rejected. With the step in
place the suite is green (log: `ERRA-29-vitest.log`).

Related verification (same command batch):
`recovery-classifiers`, `model-profile-hint`, `adapter-registry`,
`adapter-models`, `opencode-local-adapter` → all passed (54 passed / 20 skipped
across the batch). `server/src/__tests__/issue-recovery-actions.test.ts` fails
to bootstrap its embedded Postgres (`CREATE TABLE "company_skill_comments"`),
identically with and without this patch — that is the pre-existing ERRA-25
migration defect, not this change.

Typecheck: `pnpm --filter @paperclipai/server typecheck` → clean.

## What was NOT done (guardrails)

- No rebuild, no restart of the running control plane; the code change is inert
  until the board restarts it.
- No merge, no deploy, no tag, no push.
- No change outside the hire/model-profile path: two files, +245/−3.
- The v1 adapter-level branch was not modified; it is preserved as
  `archive/erra-29-adapter-level-attempt` (commit `957be18`).

## Decision requested

Board: review the v2 diff on
`fix/erra-29-cheap-model-profile-availability` (patch artifact
`ERRA-29-cheap-lane-dispatch-fallback.patch`), and pick v2 over v1. If v2 is
accepted, the follow-up ops action in the restart window is the
`PAPERCLIP_OPENCODE_CHEAP_MODEL` setting so the budget lane stays cheap.
