ALTER TABLE "artifacts" DROP CONSTRAINT "artifacts_kind_check";--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_kind_check" CHECK ("artifacts"."kind" IN ('prd', 'agent-skill', 'checklist', 'pdf', 'docx', 'xlsx'));--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "source_spec" jsonb;
