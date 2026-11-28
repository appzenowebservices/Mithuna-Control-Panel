CREATE TABLE "team_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"principal_type" text DEFAULT 'user' NOT NULL,
	"principal_id" text NOT NULL,
	"membership_role" text DEFAULT 'member' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "team_memberships_team_principal_unique_idx" ON "team_memberships" USING btree ("team_id","principal_type","principal_id");--> statement-breakpoint
CREATE INDEX "team_memberships_principal_status_idx" ON "team_memberships" USING btree ("principal_type","principal_id","status");--> statement-breakpoint
CREATE INDEX "team_memberships_team_status_idx" ON "team_memberships" USING btree ("team_id","status");