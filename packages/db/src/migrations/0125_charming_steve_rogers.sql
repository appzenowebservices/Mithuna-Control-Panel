CREATE TABLE "harness_edits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"harness_key" text NOT NULL,
	"candidate_version_id" uuid NOT NULL,
	"baseline_version_id" uuid,
	"title" text NOT NULL,
	"root_cause" text NOT NULL,
	"rationale" text NOT NULL,
	"predicted_outcome" text NOT NULL,
	"observed_outcome" text,
	"model" text,
	"task_context" text,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"decision_note" text,
	"proposed_by_user_id" text,
	"proposed_by_agent_id" uuid,
	"decided_by_user_id" text,
	"decided_by_agent_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_eval_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"suite_id" uuid NOT NULL,
	"harness_version_id" uuid NOT NULL,
	"edit_id" uuid,
	"model" text,
	"status" text DEFAULT 'completed' NOT NULL,
	"score" real,
	"task_results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text,
	"error" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by_user_id" text,
	"created_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_eval_suites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"metric" text DEFAULT 'pass_rate' NOT NULL,
	"held_out" boolean DEFAULT true NOT NULL,
	"tasks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"baseline_score" real,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by_user_id" text,
	"created_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"agent_id" uuid,
	"harness_key" text NOT NULL,
	"name" text NOT NULL,
	"version" integer NOT NULL,
	"parent_version_id" uuid,
	"model" text,
	"adapter_type" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"config_hash" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"metadata" jsonb,
	"created_by_user_id" text,
	"created_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "harness_edits" ADD CONSTRAINT "harness_edits_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_edits" ADD CONSTRAINT "harness_edits_candidate_version_id_harness_versions_id_fk" FOREIGN KEY ("candidate_version_id") REFERENCES "public"."harness_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_edits" ADD CONSTRAINT "harness_edits_baseline_version_id_harness_versions_id_fk" FOREIGN KEY ("baseline_version_id") REFERENCES "public"."harness_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_edits" ADD CONSTRAINT "harness_edits_proposed_by_agent_id_agents_id_fk" FOREIGN KEY ("proposed_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_edits" ADD CONSTRAINT "harness_edits_decided_by_agent_id_agents_id_fk" FOREIGN KEY ("decided_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_eval_runs" ADD CONSTRAINT "harness_eval_runs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_eval_runs" ADD CONSTRAINT "harness_eval_runs_suite_id_harness_eval_suites_id_fk" FOREIGN KEY ("suite_id") REFERENCES "public"."harness_eval_suites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_eval_runs" ADD CONSTRAINT "harness_eval_runs_harness_version_id_harness_versions_id_fk" FOREIGN KEY ("harness_version_id") REFERENCES "public"."harness_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_eval_runs" ADD CONSTRAINT "harness_eval_runs_edit_id_harness_edits_id_fk" FOREIGN KEY ("edit_id") REFERENCES "public"."harness_edits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_eval_runs" ADD CONSTRAINT "harness_eval_runs_created_by_agent_id_agents_id_fk" FOREIGN KEY ("created_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_eval_suites" ADD CONSTRAINT "harness_eval_suites_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_eval_suites" ADD CONSTRAINT "harness_eval_suites_created_by_agent_id_agents_id_fk" FOREIGN KEY ("created_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_versions" ADD CONSTRAINT "harness_versions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_versions" ADD CONSTRAINT "harness_versions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_versions" ADD CONSTRAINT "harness_versions_parent_version_id_harness_versions_id_fk" FOREIGN KEY ("parent_version_id") REFERENCES "public"."harness_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_versions" ADD CONSTRAINT "harness_versions_created_by_agent_id_agents_id_fk" FOREIGN KEY ("created_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "harness_edits_company_status_created_idx" ON "harness_edits" USING btree ("company_id","status","created_at");--> statement-breakpoint
CREATE INDEX "harness_edits_company_harness_created_idx" ON "harness_edits" USING btree ("company_id","harness_key","created_at");--> statement-breakpoint
CREATE INDEX "harness_edits_candidate_idx" ON "harness_edits" USING btree ("candidate_version_id");--> statement-breakpoint
CREATE INDEX "harness_edits_baseline_idx" ON "harness_edits" USING btree ("baseline_version_id");--> statement-breakpoint
CREATE INDEX "harness_eval_runs_company_suite_created_idx" ON "harness_eval_runs" USING btree ("company_id","suite_id","created_at");--> statement-breakpoint
CREATE INDEX "harness_eval_runs_company_version_created_idx" ON "harness_eval_runs" USING btree ("company_id","harness_version_id","created_at");--> statement-breakpoint
CREATE INDEX "harness_eval_runs_edit_created_idx" ON "harness_eval_runs" USING btree ("edit_id","created_at");--> statement-breakpoint
CREATE INDEX "harness_eval_suites_company_status_idx" ON "harness_eval_suites" USING btree ("company_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "harness_eval_suites_company_name_idx" ON "harness_eval_suites" USING btree ("company_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "harness_versions_company_key_version_idx" ON "harness_versions" USING btree ("company_id","harness_key","version");--> statement-breakpoint
CREATE INDEX "harness_versions_company_key_status_idx" ON "harness_versions" USING btree ("company_id","harness_key","status");--> statement-breakpoint
CREATE INDEX "harness_versions_company_agent_created_idx" ON "harness_versions" USING btree ("company_id","agent_id","created_at");--> statement-breakpoint
CREATE INDEX "harness_versions_parent_idx" ON "harness_versions" USING btree ("parent_version_id");