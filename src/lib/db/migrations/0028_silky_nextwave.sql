ALTER TABLE "users" ADD COLUMN "trial_credits" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_trial_credits_check" CHECK ("users"."trial_credits" >= 0);