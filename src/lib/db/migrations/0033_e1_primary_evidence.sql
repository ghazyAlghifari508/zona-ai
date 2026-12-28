-- Splits the E1 evidence reference into the closed primary digest that the
-- catalog records and the supplementary GenUI recheck digest that the report
-- cites. Idempotent: only rows still holding an earlier E1 digest are rewritten.

UPDATE "model_catalog"
SET "evidence_ref" = 'e1-eval-v1:af41c8c700854d3e6a51e56933a8c1d9618557c23184f7e17763a8b29996480f',
    "updated_at" = now()
WHERE "id" IN (
  'tokenrouter/deepseek/deepseek-v4.1-flash-1214-free',
  'ag/gemini-helium-high',
  'ag/gemini-4-hydrogen-high',
  'wus-prod/alibaba/qwen3.8-flash:free',
  'cor-prod/deepseek-v4-1-flash-1017'
)
  AND "evidence_ref" LIKE 'e1-eval-v1:%'
  AND "evidence_ref" <> 'e1-eval-v1:af41c8c700854d3e6a51e56933a8c1d9618557c23184f7e17763a8b29996480f';
