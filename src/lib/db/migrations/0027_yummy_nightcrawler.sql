CREATE TABLE "admin_entitlement_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"plan_id" text NOT NULL,
	"granted_by_user_id" text,
	"granted_by_email" text NOT NULL,
	"reason" text,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_email" text,
	CONSTRAINT "admin_entitlement_grants_plan_id_check" CHECK ("admin_entitlement_grants"."plan_id" in ('free', 'pro', 'ultra'))
);
--> statement-breakpoint
CREATE TABLE "trial_entitlements" (
	"user_id" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"credits_granted" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trial_entitlements_plan_id_check" CHECK ("trial_entitlements"."plan_id" in ('free', 'pro', 'ultra')),
	CONSTRAINT "trial_entitlements_window_check" CHECK ("trial_entitlements"."expires_at" > "trial_entitlements"."started_at")
);
--> statement-breakpoint
ALTER TABLE "admin_entitlement_grants" ADD CONSTRAINT "admin_entitlement_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_entitlement_grants" ADD CONSTRAINT "admin_entitlement_grants_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trial_entitlements" ADD CONSTRAINT "trial_entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_entitlement_grants_user_id_idx" ON "admin_entitlement_grants" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_entitlement_grants_live_unique" ON "admin_entitlement_grants" USING btree ("user_id") WHERE "admin_entitlement_grants"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "trial_entitlements_expires_at_idx" ON "trial_entitlements" USING btree ("expires_at");