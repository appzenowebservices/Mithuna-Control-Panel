CREATE TABLE "company_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"category" text DEFAULT 'General' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"effective_at" timestamp with time zone,
	"owner_user_id" text,
	"scope" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rules_hash" text DEFAULT '' NOT NULL,
	"created_by_user_id" text,
	"created_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "policy_evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text,
	"decision" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text NOT NULL,
	"agent_id" uuid,
	"run_id" uuid,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"policy_snapshots" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"exceptions_used" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rules_evaluated" integer DEFAULT 0 NOT NULL,
	"context_hash" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "policy_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"policy_id" uuid NOT NULL,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by_user_id" text,
	"approved_by_user_id" text,
	"decision_note" text,
	"expires_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_policies" ADD CONSTRAINT "company_policies_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_policies" ADD CONSTRAINT "company_policies_created_by_agent_id_agents_id_fk" FOREIGN KEY ("created_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_evaluations" ADD CONSTRAINT "policy_evaluations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_evaluations" ADD CONSTRAINT "policy_evaluations_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_exceptions" ADD CONSTRAINT "policy_exceptions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_exceptions" ADD CONSTRAINT "policy_exceptions_policy_id_company_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."company_policies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_policies_company_key_idx" ON "company_policies" USING btree ("company_id","key");--> statement-breakpoint
CREATE INDEX "company_policies_company_status_idx" ON "company_policies" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "company_policies_company_category_idx" ON "company_policies" USING btree ("company_id","category");--> statement-breakpoint
CREATE INDEX "policy_evaluations_company_created_idx" ON "policy_evaluations" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "policy_evaluations_company_decision_created_idx" ON "policy_evaluations" USING btree ("company_id","decision","created_at");--> statement-breakpoint
CREATE INDEX "policy_evaluations_company_resource_idx" ON "policy_evaluations" USING btree ("company_id","resource_type","resource_id");--> statement-breakpoint
CREATE INDEX "policy_evaluations_agent_created_idx" ON "policy_evaluations" USING btree ("agent_id","created_at");--> statement-breakpoint
CREATE INDEX "policy_exceptions_company_status_created_idx" ON "policy_exceptions" USING btree ("company_id","status","created_at");--> statement-breakpoint
CREATE INDEX "policy_exceptions_company_resource_idx" ON "policy_exceptions" USING btree ("company_id","action","resource_type","resource_id");--> statement-breakpoint
CREATE INDEX "policy_exceptions_policy_idx" ON "policy_exceptions" USING btree ("policy_id");