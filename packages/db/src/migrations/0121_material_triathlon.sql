-- 0121_material_triathlon: agent_memories priority/pinned/supersedes columns.
--
-- 0120 creates agent_memories only when pgvector is available on the host
-- (stock embedded Postgres used by offline tests ships without it and skips the
-- table on purpose). These statements therefore have to tolerate the table not
-- existing, otherwise a fresh database on a pgvector-less host aborts the whole
-- migration chain here with `relation "agent_memories" does not exist`.
DO $agent_memories_columns$
BEGIN
  IF to_regclass('public.agent_memories') IS NULL THEN
    RAISE NOTICE 'agent_memories missing (pgvector unavailable) - skipping 0121 column additions';
    RETURN;
  END IF;

  ALTER TABLE "agent_memories" ADD COLUMN IF NOT EXISTS "priority" integer DEFAULT 0 NOT NULL;
  ALTER TABLE "agent_memories" ADD COLUMN IF NOT EXISTS "pinned" boolean DEFAULT false NOT NULL;
  ALTER TABLE "agent_memories" ADD COLUMN IF NOT EXISTS "supersedes" uuid;

  BEGIN
    ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_supersedes_agent_memories_id_fk" FOREIGN KEY ("supersedes") REFERENCES "public"."agent_memories"("id") ON DELETE set null ON UPDATE no action;
  EXCEPTION
    WHEN duplicate_object THEN null;
  END;
END
$agent_memories_columns$;
