ALTER TABLE "artifacts" DROP CONSTRAINT "artifacts_kind_check";--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_kind_check" CHECK ("artifacts"."kind" IN ('prd', 'agent-skill', 'checklist', 'pdf', 'docx', 'xlsx', 'design-canvas'));--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "layout_state" jsonb;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD COLUMN "design_meta" jsonb;
