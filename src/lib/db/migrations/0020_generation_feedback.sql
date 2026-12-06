CREATE TABLE "generation_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"generation_run_id" uuid NOT NULL,
	"rating" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generation_feedback_rating_check" CHECK ("generation_feedback"."rating" IN ('like', 'dislike')),
	CONSTRAINT "generation_feedback_reason_check" CHECK ("generation_feedback"."reason" IS NULL OR ("generation_feedback"."rating" = 'dislike' AND "generation_feedback"."reason" IN ('inaccurate', 'irrelevant', 'unclear', 'incomplete', 'other')))
);
--> statement-breakpoint
ALTER TABLE "generation_feedback" ADD CONSTRAINT "generation_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_feedback" ADD CONSTRAINT "generation_feedback_generation_run_id_generation_runs_id_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."generation_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "generation_feedback_user_id_generation_run_id_unique" ON "generation_feedback" USING btree ("user_id","generation_run_id");--> statement-breakpoint
CREATE INDEX "generation_feedback_generation_run_id_idx" ON "generation_feedback" USING btree ("generation_run_id");