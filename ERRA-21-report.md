## ERRA-21: branch green, ready for board diff review

> **Delivery note (not part of the issue comment).** This text could not be posted to the
> issue: the run JWT injected at 15:43 local expired at 16:43:54 local, and the control
> plane itself was down 16:44-16:58 local (embedded Postgres on `127.0.0.1:54329` stopped
> accepting connections; the server exited with `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL ... dist/index.js`).
> It was restarted by another session at ~16:58. Next heartbeat should POST this text to
> `/api/issues/00d5303e-bc4c-4263-8c1c-38c3334caa29/comments`, create a
> `request_confirmation` interaction for board diff acceptance, and PATCH the issue to
> `in_review`.

### Branch and commits

`fix/agent-route-services-mocks`, tip **`9d08235`**, five commits on top of `b37b6fa`:

- `ff513c7` — shared `server/src/__tests__/helpers/services-mock.ts` (`createServicesMock`):
  stubs every service factory exported by `services/index.ts` plus inert
  `logActivity`/`publishLiveEvent`, with per-suite overrides. Migrates the four suites that
  failed with `No "agentMemoryService" export is defined on the "../services/index.js" mock`
  (`agent-live-run-routes`, `agent-cross-tenant-authz-routes`,
  `agent-adapter-validation-routes`, `agent-test-environment-routes`).
- `e7d8909` — `helpers/adapter-plugin-store-mock.ts`; the adapter suites stop loading the
  operator's `~/.paperclip/adapter-plugins.json` (machine-dependent cold load).
- `79b6453` — adopts `createServicesMock` in the remaining three agent route suites
  (`agent-instructions-routes`, `agent-permissions-routes`, `agent-skills-routes`).
- `714a3d0` / `62689b3` — route-graph warm-ups in `beforeAll`, and skips the plugin store in
  the agent permission suite.
- `9d08235` — server project `testTimeout: 20_000`, so a cold Windows/NTFS route-graph
  transform is no longer reported as a 5s test failure. This is the last remaining false
  failure (`issue-agent-mutation-ownership-routes`).

Also included: `services-mock-coverage.test.ts`, which fails when `services/index.ts` gains a
`*Service` export the helper does not stub, and README notes for both helpers.
**No production code changes.**

### Verification (exact command, run in the project checkout)

```
node node_modules/vitest/vitest.mjs run --project @paperclipai/server \
  server/src/__tests__/agent-live-run-routes.test.ts \
  server/src/__tests__/agent-cross-tenant-authz-routes.test.ts \
  server/src/__tests__/agent-adapter-validation-routes.test.ts \
  server/src/__tests__/agent-test-environment-routes.test.ts \
  server/src/__tests__/services-mock-coverage.test.ts \
  server/src/__tests__/issue-agent-mutation-ownership-routes.test.ts \
  server/src/__tests__/agent-instructions-routes.test.ts \
  server/src/__tests__/agent-permissions-routes.test.ts \
  server/src/__tests__/agent-skills-routes.test.ts
```

On `9d08235`: `Test Files 9 passed (9)` / `Tests 163 passed (163)`.

Progression, for the audit trail:

| tip | result |
| --- | --- |
| pre-patch (`b37b6fa`) | 10/10 `agent-live-run-routes` fail: `No "agentMemoryService" export ...` |
| `e7d8909` | 6-suite subset 88/88 |
| `34d2c8e` (before `9d08235`) | 162/163, one 5s cold-start timeout in `issue-agent-mutation-ownership-routes` |
| `9d08235` | 163/163 |

The `9d08235` change was validated on a cold detached worktree as well: without it the same
9-suite command failed 4-6 tests at the 5s default; with it, 163/163.

### Known scope boundaries (not regressions from this branch)

- `agents-service-clear-error`, `agents-service-secret-bindings`, `plugin-managed-agents`
  still fail on a fresh-DB migration collision (`CREATE TABLE "company_skill_comments"`).
  That is ERRA-25, not mock rot.

### Process risk worth flagging

Several agent sessions share one checkout. During this work the branch was amended
repeatedly (`c2cb926` → `6d7fb56` → `e7d8909` → `79b6453` → `714a3d0` → `62689b3` → `34d2c8e`
→ `9d08235`) and the working tree was switched between `fix/agent-route-services-mocks` and
`fix/erra-29-*` branches, which momentarily made files look deleted and made test runs
unstable. Treat commit SHAs, not the working tree, as authoritative, and avoid scheduling two
agents into one worktree.

### Artifacts (this agent workspace)

- `ERRA-21-e7d8909.patch` — diff `b37b6fa..e7d8909` (superseded; kept for the trail)
- `ERRA-21-9d08235.patch` — diff `b37b6fa..9d08235` (review this one)
- `ERRA-21-vitest-9d08235.log` — the 163/163 run
- `ERRA-21-vitest-34d2c8e.log` — the 162/163 run that motivated `9d08235`

Nothing merged, deployed, tagged, or rebuilt. The dev server was not restarted by this
worker. Board reviews the diff before anything ships.
