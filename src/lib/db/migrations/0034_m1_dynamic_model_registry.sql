ALTER TABLE "model_catalog" ADD COLUMN "icon_key" text;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD COLUMN "intelligence_index" real;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD COLUMN "benchmark_source_url" text;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD COLUMN "benchmark_version" text;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD COLUMN "benchmark_verified_at" text;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD COLUMN "credit_cost_configured" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD COLUMN "access_mode" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD COLUMN "capability_status" jsonb;--> statement-breakpoint
UPDATE "model_catalog"
SET
  "icon_key" = CASE
    WHEN lower("vendor") = 'openai' OR lower("provider") IN ('openai', 'codex') THEN 'openai'
    WHEN lower("vendor") = 'anthropic' OR lower("provider") IN ('anthropic', 'claude') THEN 'anthropic'
    WHEN lower("vendor") = 'xai' OR lower("provider") IN ('xai', 'grok', 'gcli') THEN 'xai'
    WHEN lower("vendor") = 'google' OR lower("provider") IN ('google', 'antigravity') THEN 'gemini'
    WHEN lower("vendor") IN ('alibaba', 'qwen') OR lower("provider") = 'qwen' THEN 'qwen'
    WHEN lower("vendor") = 'deepseek' OR lower("provider") IN ('deepseek', 'cbai') THEN 'deepseek'
    WHEN lower("vendor") = 'meta' OR lower("provider") = 'oc' THEN 'meta'
    WHEN lower("vendor") = 'mistral ai' OR lower("provider") = 'mistral' THEN 'mistral'
    WHEN lower("vendor") = 'minimax' OR lower("provider") = 'minimax' THEN 'minimax'
    WHEN lower("vendor") = 'xiaomi' OR lower("provider") IN ('mimo', 'xiaomi') THEN 'xiaomi'
    WHEN lower("vendor") = 'tencent' OR lower("provider") IN ('tencent', 'hunyuan') THEN 'tencent'
    WHEN lower("vendor") = 'zhipu ai' OR lower("provider") IN ('glm', 'zhipu') THEN 'zhipu'
    WHEN lower("vendor") = 'nvidia' THEN 'nvidia'
    WHEN lower("vendor") = 'poolside' THEN 'poolside'
    WHEN lower("vendor") = 'inception labs' OR lower("provider") = 'inception' THEN 'inception'
    WHEN lower("vendor") = 'subq' OR lower("provider") = 'subq-prod' THEN 'subq'
    WHEN lower("vendor") = 'shanghai ai lab' OR lower("provider") = 'atria' THEN 'atria'
    WHEN lower("vendor") = 'zona' OR lower("provider") = 'zona-router' THEN 'zona'
    ELSE NULL
  END,
  "access_mode" = CASE WHEN "credit_tier" = 'premium' THEN 'premium' ELSE 'standard' END,
  "credit_cost_configured" = ("evaluation_status" IN ('legacy', 'verified') OR "is_virtual"),
  "capability_status" = jsonb_build_object(
    'text', CASE WHEN coalesce(("capabilities"->>'text')::boolean, false) THEN 'supported' ELSE 'unsupported' END,
    'vision', CASE
      WHEN "vision_status" = 'supported' AND coalesce(("capabilities"->>'vision')::boolean, false) THEN 'supported'
      WHEN coalesce(("capabilities"->>'vision')::boolean, false) AND "vision_status" IN ('unverified', 'not-tested', 'inconclusive') THEN 'unknown'
      ELSE 'unsupported'
    END,
    'reasoning', CASE WHEN coalesce(("capabilities"->>'reasoning')::boolean, false) THEN 'supported' ELSE 'unsupported' END,
    'tools', CASE WHEN coalesce(("capabilities"->>'tools')::boolean, false) THEN 'supported' ELSE 'unsupported' END,
    'structuredOutput', CASE WHEN coalesce(("capabilities"->>'structuredOutput')::boolean, false) THEN 'supported' ELSE 'unsupported' END,
    'files', CASE WHEN coalesce(("capabilities"->>'files')::boolean, false) THEN 'supported' ELSE 'unsupported' END
  );--> statement-breakpoint
UPDATE "model_catalog"
SET "capabilities" = jsonb_build_object(
  'text', ("capability_status"->>'text') = 'supported',
  'vision', ("capability_status"->>'vision') = 'supported',
  'files', ("capability_status"->>'files') = 'supported',
  'tools', ("capability_status"->>'tools') = 'supported',
  'reasoning', ("capability_status"->>'reasoning') = 'supported',
  'structuredOutput', ("capability_status"->>'structuredOutput') = 'supported'
);--> statement-breakpoint
ALTER TABLE "model_catalog" ALTER COLUMN "capability_status" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_catalog" ADD CONSTRAINT "model_catalog_access_mode_check" CHECK ("model_catalog"."access_mode" in ('auto','standard','premium'));--> statement-breakpoint
ALTER TABLE "model_catalog" ADD CONSTRAINT "model_catalog_intelligence_index_check" CHECK ("model_catalog"."intelligence_index" is null or "model_catalog"."intelligence_index" >= 0);--> statement-breakpoint
ALTER TABLE "model_catalog" ADD CONSTRAINT "model_catalog_credit_range_check" CHECK ("model_catalog"."credit_cost_min" <= "model_catalog"."credit_cost_max");
