ALTER TABLE "companies" ADD COLUMN "created_by_kind" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "created_by_actor_id" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "created_by_model" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "created_by_source" text;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "created_by_kind" text;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "created_by_actor_id" text;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "created_by_model" text;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "created_by_source" text;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "created_by_kind" text;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "created_by_actor_id" text;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "created_by_model" text;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "created_by_source" text;--> statement-breakpoint
CREATE TABLE "entity_contributors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"contributor_type" text NOT NULL,
	"contributor_id" text NOT NULL,
	"agent_id" uuid,
	"agent_key_id" text,
	"model" text,
	"source" text DEFAULT 'api' NOT NULL,
	"role" text DEFAULT 'author' NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "entity_contributors" ADD CONSTRAINT "entity_contributors_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_contributors" ADD CONSTRAINT "entity_contributors_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_contributors_entity_idx" ON "entity_contributors" USING btree ("company_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "entity_contributors_contributor_idx" ON "entity_contributors" USING btree ("contributor_type","contributor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entity_contributors_unique_idx" ON "entity_contributors" USING btree ("company_id","entity_type","entity_id","contributor_type","contributor_id","role");
