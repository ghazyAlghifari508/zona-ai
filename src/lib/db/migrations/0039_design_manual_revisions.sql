DROP INDEX "artifact_versions_generation_run_id_unique";--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "revision_origin" text DEFAULT 'model' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "artifact_versions_generation_run_id_unique" ON "artifact_versions" USING btree ("generation_run_id") WHERE "artifact_versions"."revision_origin" = 'model';--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD CONSTRAINT "artifact_versions_revision_origin_check" CHECK ("artifact_versions"."revision_origin" in ('model', 'manual'));--> statement-breakpoint
