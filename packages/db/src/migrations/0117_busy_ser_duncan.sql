-- 0117_busy_ser_duncan - reduced to statements that are genuinely new.
--
-- The original file was an auto-generated schema-drift dump that replayed work
-- already performed by migrations 0099-0116 (company_skill_* tables,
-- teams/team_skills, company_workspaces, external_objects,
-- issue_watchdogs, routine_documents, the company_skills profile columns,
-- plugin_* company_id columns, source_trust columns, agents/projects team_id
-- and the environments index rework), all without IF NOT EXISTS. On an empty
-- database the very first statement (CREATE TABLE "company_skill_comments")
-- failed with 42P07 "already exists", which aborted the entire chain; fresh
-- installs (pnpm db:migrate and startEmbeddedPostgresTestDatabase) could never
-- bootstrap their schema.
--
-- Every statement that merely re-created an existing object has been removed.
-- What remains is what 0117 uniquely contributes and what the Drizzle schema
-- requires:
--   * documents / document_revisions company_id FKs re-created with
--     ON DELETE cascade (0099-era constraints used NO ACTION),
--   * document_annotation_comments / _threads.issue_id made nullable so
--     routine-owned annotations can omit it,
--   * agents natal_* and companies founding_*/natal_* columns
--     (packages/db/src/schema/agents.ts, companies.ts),
--   * the exactly-one-owner CHECK constraints on
--     document_annotation_* that replace the looser owner_check from 0109.
--
-- The statements stay idempotent so databases that already applied the
-- original 0117 (same objects, different file hash) can replay this file
-- safely through the migration reconciler.

ALTER TABLE "document_revisions" DROP CONSTRAINT IF EXISTS "document_revisions_company_id_companies_id_fk";--> statement-breakpoint
ALTER TABLE "documents" DROP CONSTRAINT IF EXISTS "documents_company_id_companies_id_fk";--> statement-breakpoint
ALTER TABLE "document_annotation_comments" ALTER COLUMN "issue_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "document_annotation_threads" ALTER COLUMN "issue_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "natal_birth_date_time" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "natal_latitude" real;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "natal_longitude" real;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "natal_coordinate_system" text DEFAULT 'SIDEREAL';--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "natal_chart_vectors" jsonb;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "natal_chart_raw" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "founding_date_time" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "founding_latitude" real;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "founding_longitude" real;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "founding_coordinate_system" text DEFAULT 'SIDEREAL';--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "natal_chart_vectors" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "natal_chart_raw" jsonb;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "document_revisions" ADD CONSTRAINT "document_revisions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "documents" ADD CONSTRAINT "documents_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "document_annotation_comments" ADD CONSTRAINT "document_annotation_comments_exactly_one_owner_chk" CHECK (num_nonnulls("document_annotation_comments"."issue_id", "document_annotation_comments"."routine_id") = 1);
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "document_annotation_threads" ADD CONSTRAINT "document_annotation_threads_exactly_one_owner_chk" CHECK (num_nonnulls("document_annotation_threads"."issue_id", "document_annotation_threads"."routine_id") = 1);
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
