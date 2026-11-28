# ERRA-25 — fresh-DB migrations fail (0117 replays 0099–0116)

Status: patch + regression tests delivered on a branch, verification matrix green.
Not merged, not deployed, not tagged. The patch edits applied migration history,
so it needs board review before anything ships.

## Deliverable

- Branch: `fix/erra-25-fresh-db-migrations`
- Worktree: `C:\Users\pc\AppData\Local\Temp\opencode\erra25-fresh-db`
- Patch file: `ERRA-25-fresh-db-migrations.patch` (this directory, `git diff main...HEAD`)
- Commits:
  - `fc5c4cc` fix(db): make fresh-database migrations apply without replay errors
  - `66842e4` test(db): retry embedded Postgres temp-dir cleanup on Windows
  - `390b7b0` test(db): tolerate slow Windows temp-dir release in embedded Postgres setup
  - `15b2bbf` test(db): prove reduced 0117 replays on an already-migrated database
  - `82d0ae7` test(db): give embedded Postgres migration tests a realistic timeout

Diff: 6 files, +320 / −340.

## Root cause (confirmed)

`packages/db/src/migrations/0117_busy_ser_duncan.sql` was an auto-generated
drift dump that re-issued `CREATE TABLE` / `ADD COLUMN` / `CREATE INDEX` for
objects already created by the hand-written, idempotent migrations 0099–0116 —
without `IF NOT EXISTS`. On an empty database the very first statement
(`CREATE TABLE "company_skill_comments"`) already existed, so the chain aborted
before any later migration ran. `startEmbeddedPostgresTestDatabase()` calls
`applyPendingMigrations()`, so every embedded-Postgres suite died in setup.

Negative control (same worktree, migrations reverted to `main`):
`erra25-before-check.log` →
`BEFORE-CHECK RESULT: FAILED as expected -> Failed to start embedded PostgreSQL test database: Failed query: CREATE TABLE "company_skill_comments" (...)`,
i.e. byte-for-byte the failure in the issue.

## Change (option B — keep only what 0117 uniquely adds)

| File | Change |
| --- | --- |
| `packages/db/src/migrations/0117_busy_ser_duncan.sql` | 385 → 66 lines. Removed every statement that only re-created objects owned by 0099–0116. Kept: `documents` / `document_revisions` company FK re-creation with `ON DELETE cascade`, `document_annotation_*`.`issue_id` → nullable, `agents.natal_*` and `companies.founding_*/natal_*` columns, and the two `*_exactly_one_owner_chk` CHECK constraints. All remaining statements are idempotent (`IF EXISTS`, `ADD COLUMN IF NOT EXISTS`, `EXCEPTION WHEN duplicate_object`), so a database that already applied the original 0117 can replay the reduced file. |
| `packages/db/src/migrations/0121_material_triathlon.sql` | Wrapped in a `DO` block that no-ops when `agent_memories` is absent. 0120 only creates that table when pgvector is available, and stock embedded Postgres is not, so a fresh chain died here with `relation "agent_memories" does not exist`. |
| `packages/db/src/migrations-fresh-database.test.ts` | New regression test (2 cases): (a) empty cluster through `startEmbeddedPostgresTestDatabase()` → `inspectMigrations()` is `upToDate` with 123/123 applied, plus assertions that the objects 0117 used to duplicate (skill tables, workspace, teams, external_objects, issue_watchdogs, routine_documents, the 0105/0116 indexes) and the objects 0117 uniquely adds (natal/founding columns, the two CHECK constraints) all exist; (b) replay: apply the full chain, delete the `0117` row from `drizzle.__drizzle_migrations`, re-run `applyPendingMigrations()` and assert `upToDate` again — i.e. every remaining 0117 statement is genuinely idempotent. |
| `packages/db/src/test-embedded-postgres.ts` | Windows releases the postmaster data-dir handles asynchronously after `stop()`; `rmSync` intermittently threw `EPERM` during *setup* and failed whole suites. Cleanup is now async, retries ~3 s, then gives up (a leaked temp dir is harmless; a throw here is not). |
| `packages/db/src/client.test.ts`, `packages/db/src/backup-lib.test.ts` | 20 s per-test budgets → 60 s for the embedded-Postgres migration tests. Every one of those tests drives the full 123-migration chain (the legacy-replay ones twice); before this patch the chain aborted at 0117, so the budget was never exercised. With the chain fixed they timed out at 20 s on this Windows/NTFS host without a single migration error. |

No `packages/db/src/schema/*` file changed, so `pnpm db:generate` produces no
drift for this patch.

## Verification matrix (all commands run from the worktree)

| # | Check | Command | Result |
| --- | --- | --- | --- |
| 0 | negative control | migrations reverted, `pnpm --filter @paperclipai/db exec vitest run src/migrations-fresh-database.test.ts` | FAIL as expected with the exact `company_skill_comments` error (`erra25-before-check.log`) |
| 1 | empty DB bootstraps | `pnpm --filter @paperclipai/db exec vitest run src/migrations-fresh-database.test.ts` | **PASS 2/2** — 31.5 s + 33.1 s (`erra25-fresh-head-cto.log`) |
| 2 | empty DB `upToDate`, 123/123 | asserted inside case (a) | **PASS** |
| 3 | already-migrated DB replays reduced 0117 | asserted inside case (b) | **PASS** |
| 4 | the 3 blocked suites | `pnpm --filter @paperclipai/server exec vitest run src/__tests__/agents-service-clear-error.test.ts src/__tests__/agents-service-secret-bindings.test.ts src/__tests__/plugin-managed-agents.test.ts` | **PASS 3 files / 15 tests**, 122 s (`erra25-3suites-cto.log`) |
| 5 | `client.test.ts` | `pnpm --filter @paperclipai/db exec vitest run src/client.test.ts` | **PASS 8/8** (as the passing file in `erra25-client-green-cto.log`) |
| 6 | `backup-lib.test.ts` | `pnpm --filter @paperclipai/db exec vitest run src/backup-lib.test.ts` | **PASS 5/5**, 202 s (`erra25-backup-green-cto.log`) |
| 7 | typecheck + migration numbering | `pnpm --filter @paperclipai/db typecheck` | **PASS**, no diagnostics (`erra25-typecheck.log`) |

I did not run `pnpm db:migrate` against the live dev database: it is in use by
the running control plane and an agent must not mutate it. Case (b) above covers
the same property (existing DB + reduced 0117 file) against a throwaway cluster.

## Reviewer notes / risks

1. **Migration-history edit.** 0117 and 0121 are rewritten after some
   environments applied them. The reconciler hashes file contents, so a
   rewritten file re-runs where the old one was recorded. Every remaining
   statement is written for exactly that replay; case (b) of the regression test
   is the evidence. This is the first thing to check in review.
2. **CHECK constraints validate existing rows.** `ADD CONSTRAINT
   document_annotation_*_exactly_one_owner_chk` validates a non-empty table.
   Original 0117 carried the same statement, so behaviour is unchanged, but a
   dev DB holding annotation rows where both `issue_id` and `routine_id` are
   NULL would still fail there. Fresh DBs are unaffected.
3. **Option A / C not taken.** Option A bakes the drift into history and leaves
   ~80 dead statements; option C (squash + regenerate) needs a repair path for
   DBs that already ran 0117–0122. Option B fixes the chain without inventing
   one.
4. **Timeout bump is not a correctness change.** 20 s → 60 s only in the
   embedded-Postgres migration tests, which now really run the chain. Without it
   the suites fail on slow hosts with `Test timed out`, which looks like a
   regression but is not.

## Secondary finding — the release build does not ship migrations on Windows

`packages/db/package.json` `build` is
`pnpm run check:migrations && tsc && cp -r src/migrations dist/migrations`.
`cp` is POSIX, `@paperclipai/db` is the only workspace package that uses it, and
`.npmrc` does not enable pnpm's shell emulator, so under `cmd.exe` the copy step
fails after `tsc` succeeds. `client.ts` resolves migrations as
`new URL("./migrations", import.meta.url)`, so a `dist` consumer without
`dist/migrations` takes the `no-migration-journal-*` branches and cannot
bootstrap — a fresh install would look exactly like this bug again.

Not fixed here to keep the branch to the migration chain. Suggested follow-up:
copy with `node -e "require('node:fs').cpSync('src/migrations','dist/migrations',{recursive:true})"`
and assert `dist/migrations/meta/_journal.json` exists after build.

## Environment notes from this heartbeat

- The control-plane API on :3100 was down for several minutes while the server
  crash-looped on `connect ECONNREFUSED 127.0.0.1:54329` right after logging
  `Embedded PostgreSQL already running; reusing existing process (pid=25200, port=54329)` —
  a stale `postmaster.pid` whose PID had been recycled to an unrelated process.
  It recovered on its own around 17:00.
- This host ran 8–9 concurrent vitest jobs (42 `postgres.exe`, 1.9–2.2 GB free
  RAM, 6 GB free disk) during these runs, which is what produced the 20 s
  timeouts and one `57P02 terminating connection because of crash of another
  server process` warning. Neither repeated once the affected test files were
  run on their own.
