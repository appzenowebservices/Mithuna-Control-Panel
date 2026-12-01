import { createHash } from "node:crypto";
import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { applyPendingMigrations, inspectMigrations } from "./client.js";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./test-embedded-postgres.js";

const embeddedPostgresSupport = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = embeddedPostgresSupport.supported ? describe : describe.skip;

if (!embeddedPostgresSupport.supported) {
  console.warn(
    `Skipping embedded Postgres fresh-database migration test on this host: ${
      embeddedPostgresSupport.reason ?? "unsupported environment"
    }`,
  );
}

// Regression test for ERRA-25: migration 0117_busy_ser_duncan was an
// auto-generated drift dump that re-created objects already created by
// migrations 0099-0116 without IF NOT EXISTS. Any fresh database (pnpm
// db:migrate, and every startEmbeddedPostgresTestDatabase() suite setup) failed
// on its first statement with `relation "company_skill_comments" already
// exists`, so a brand-new deployment could never initialise its schema.
describeEmbeddedPostgres("fresh database migrations", () => {
  const cleanups: Array<() => Promise<void>> = [];

  async function freshDatabase(prefix: string) {
    const db = await startEmbeddedPostgresTestDatabase(prefix);
    cleanups.push(db.cleanup);
    return db;
  }

  afterEach(async () => {
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      try {
        await cleanup?.();
      } catch {
        // Windows occasionally keeps a handle on the embedded cluster temp dir for a
        // moment after shutdown; the migrated schema assertions have already run.
      }
    }
  });

  it(
    "bootstraps an empty database from the migration chain without replay errors",
    async () => {
      // startEmbeddedPostgresTestDatabase() runs applyPendingMigrations() against
      // an empty cluster, which is exactly the path that failed before the fix.
      const tempDb = await freshDatabase("paperclip-db-fresh-migrations-");

      const state = await inspectMigrations(tempDb.connectionString);
      expect(state.status).toBe("upToDate");
      if (state.status === "upToDate") {
        expect(state.appliedMigrations.length).toBe(state.availableMigrations.length);
        expect(state.availableMigrations.length).toBeGreaterThanOrEqual(123);
        expect(state.tableCount).toBeGreaterThan(0);
      }

      const sql = postgres(tempDb.connectionString, { max: 1, onnotice: () => {} });
      try {
        // Objects that 0117 used to re-create from 0099: they must exist, and the
        // migration chain must have succeeded even though their CREATE TABLE
        // statements were emitted twice historically.
        const tables = await sql.unsafe<{ table_name: string }[]>(
          `
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name IN (
                'company_skill_comments',
                'company_skill_stars',
                'company_skill_versions',
                'company_workspaces',
                'external_object_mentions',
                'external_objects',
                'issue_watchdogs',
                'routine_documents',
                'teams',
                'team_skills'
              )
            ORDER BY table_name
          `,
        );
        expect(tables.map((row) => row.table_name)).toEqual([
          "company_skill_comments",
          "company_skill_stars",
          "company_skill_versions",
          "company_workspaces",
          "external_object_mentions",
          "external_objects",
          "issue_watchdogs",
          "routine_documents",
          "team_skills",
          "teams",
        ]);

        // Objects that 0117 genuinely adds must still be created.
        const columns = await sql.unsafe<{ table_name: string; column_name: string }[]>(
          `
            SELECT table_name, column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND (
                (table_name = 'agents' AND column_name IN ('natal_birth_date_time', 'natal_chart_vectors'))
                OR (table_name = 'companies' AND column_name IN ('founding_date_time', 'natal_chart_vectors'))
              )
            ORDER BY table_name, column_name
          `,
        );
        expect(columns).toEqual([
          { table_name: "agents", column_name: "natal_birth_date_time" },
          { table_name: "agents", column_name: "natal_chart_vectors" },
          { table_name: "companies", column_name: "founding_date_time" },
          { table_name: "companies", column_name: "natal_chart_vectors" },
        ]);

        const constraints = await sql.unsafe<{ conname: string }[]>(
          `
            SELECT conname
            FROM pg_constraint
            WHERE conname IN (
              'document_annotation_comments_exactly_one_owner_chk',
              'document_annotation_threads_exactly_one_owner_chk'
            )
            ORDER BY conname
          `,
        );
        expect(constraints.map((row) => row.conname)).toEqual([
          "document_annotation_comments_exactly_one_owner_chk",
          "document_annotation_threads_exactly_one_owner_chk",
        ]);

        // Indexes that 0117 originally re-created (environments rework, the
        // company_workspaces set): they must still come from 0105/0116.
        const indexes = await sql.unsafe<{ indexname: string }[]>(
          `
            SELECT indexname
            FROM pg_indexes
            WHERE schemaname = 'public'
              AND indexname IN (
                'company_workspaces_company_idx',
                'environments_local_driver_idx',
                'environments_name_idx',
                'environments_status_idx'
              )
            ORDER BY indexname
          `,
        );
        expect(indexes.map((row) => row.indexname)).toEqual([
          "company_workspaces_company_idx",
          "environments_local_driver_idx",
          "environments_name_idx",
          "environments_status_idx",
        ]);
      } finally {
        await sql.end();
      }
    },
    180_000,
  );

  // Existing databases carry the original 0117 hash in
  // drizzle.__drizzle_migrations. Editing the file leaves a stale hash, so the
  // reconciler replays the reduced file. Every remaining statement must be
  // idempotent, otherwise this fix would break environments that already
  // migrated (verification matrix item 2 in ERRA-25).
  it(
    "replays the reduced 0117 on a database that already applied the original",
    async () => {
      const tempDb = await freshDatabase("paperclip-db-0117-replay-");
      const migrationFile = "0117_busy_ser_duncan.sql";
      const content = await fs.promises.readFile(
        new URL(`./migrations/${migrationFile}`, import.meta.url),
        "utf8",
      );
      const hash = createHash("sha256").update(content).digest("hex");

      const sql = postgres(tempDb.connectionString, { max: 1, onnotice: () => {} });
      try {
        const removed = await sql.unsafe<{ id: number }[]>(
          `DELETE FROM "drizzle"."__drizzle_migrations" WHERE hash = '${hash}' RETURNING id`,
        );
        expect(removed).toHaveLength(1);
      } finally {
        await sql.end();
      }

      await applyPendingMigrations(tempDb.connectionString);

      const state = await inspectMigrations(tempDb.connectionString);
      expect(state.status).toBe("upToDate");
      if (state.status === "upToDate") {
        expect(state.appliedMigrations).toContain(migrationFile);
      }
    },
    180_000,
  );
});
