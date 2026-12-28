-- Replaces the provisional E1 digest with the canonical artifact hash recorded in
-- the E1 report. The five promoted rows are the only rows written by 0029, so this
-- is scoped to them and stays idempotent on databases that already carry the value.

UPDATE "model_catalog"
SET "evidence_ref" = 'e1-eval-v1:6da5e60239168108cef09b7a3b23b558cee836d5e14d403092f36b781e226836',
    "updated_at" = now()
WHERE "id" IN (
  'tokenrouter/deepseek/deepseek-v4.1-flash-1214-free',
  'ag/gemini-helium-high',
  'ag/gemini-4-hydrogen-high',
  'wus-prod/alibaba/qwen3.8-flash:free',
  'cor-prod/deepseek-v4-1-flash-1017'
)
  AND "evidence_ref" IS DISTINCT FROM 'e1-eval-v1:6da5e60239168108cef09b7a3b23b558cee836d5e14d403092f36b781e226836';
