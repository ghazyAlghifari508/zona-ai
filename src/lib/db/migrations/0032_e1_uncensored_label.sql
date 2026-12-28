-- Corrects the disabled uncensored row's attribution now that the upstream
-- publisher is confirmed (OpenUncensored fine-tune of Qwen 4 35B A3B). The row
-- stays disabled; only the catalog label, description, and reason change.

UPDATE "model_catalog"
SET "display_name" = 'Qwen 4 35B A3B Uncensored',
    "vendor" = 'OpenUncensored',
    "description" = 'Community uncensored fine-tune of Qwen 4 35B A3B published by OpenUncensored, served through Inferway; disabled for public use.',
    "search_aliases" = '["Qwen 4 35B A3B Uncensored","OpenUncensored","infer-prod/qwen/qwen4-35b-a3b-uncensored","qwen4-35b-a3b-uncensored","uncensored","Qwen"]'::jsonb,
    "evaluation_notes" = $json${"suite":"zona-e1-probe","status":"disabled","reason":"Community uncensored fine-tune (OpenUncensored); it has no upstream safety tuning or official service terms, so it is excluded from public chat.","availability":"reachable via gateway (52,744ms preflight); internal intelligence and vision evaluation skipped while disabled."}$json$,
    "updated_at" = now()
WHERE "id" = 'infer-prod/qwen/qwen4-35b-a3b-uncensored';

UPDATE "model_settings"
SET "disabled_reason" = 'Varian uncensored komunitas (OpenUncensored) tanpa penyelarasan keselamatan upstream; tidak dipakai untuk layanan publik.',
    "updated_at" = now()
WHERE "model_id" = 'infer-prod/qwen/qwen4-35b-a3b-uncensored';
