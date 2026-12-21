ALTER TABLE "users" ADD COLUMN "plan_id" text DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_plan_id_check" CHECK ("users"."plan_id" in ('free', 'pro', 'ultra'));--> statement-breakpoint
UPDATE "users" SET "plan_id" = CASE
  WHEN EXISTS (SELECT 1 FROM "payments" WHERE "payments"."user_id" = "users"."id" AND "payments"."status" = 'paid' AND "payments"."plan_id" = 'ultra') THEN 'ultra'
  WHEN EXISTS (SELECT 1 FROM "payments" WHERE "payments"."user_id" = "users"."id" AND "payments"."status" = 'paid' AND "payments"."plan_id" = 'pro') THEN 'pro'
  ELSE 'free'
END;