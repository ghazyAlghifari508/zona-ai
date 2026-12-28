-- Phase E1 model catalog integration for databases that already hold a catalog.
-- The INSERT/UPDATE block only runs when model_catalog has rows; a fresh database
-- applies this migration before catalog seeding and gets the same routes, status,
-- capabilities, and credit settings from model-catalog.bootstrap.json instead.
-- Idempotent on the existing-catalog branch; historical catalog rows are kept.

DO $migration$
DECLARE
  observed constant timestamptz := '2026-12-27T21:59:10.000Z';
  observed_text constant text := '2026-12-27T21:59:10.000Z';
  retired constant timestamptz := '2026-12-27T21:59:10.000Z';
  evidence constant text := 'e1-eval-v1:af41c8c700854d3e6a51e56933a8c1d9618557c23184f7e17763a8b29996480f';
BEGIN
  IF EXISTS (SELECT 1 FROM "model_catalog") THEN
    INSERT INTO "model_catalog" (
      "id", "router_model_id", "display_name", "provider", "vendor", "description",
      "intelligence_level", "intelligence_score", "intelligence_bars", "confidence",
      "evaluation_notes", "last_evaluated", "credit_cost_min", "credit_cost_max",
      "credit_tier", "capabilities", "search_aliases", "context_window", "max_output",
      "pricing_input", "pricing_output", "category", "speed_class", "routing_profile",
      "routing_priority", "is_virtual", "evaluation_status", "evaluation_suite_version",
      "evidence_ref", "vision_status", "vision_evidence", "provenance", "observed_at"
    ) VALUES
    (
      'tokenrouter/deepseek/deepseek-v4.1-flash-1214-free',
      'tokenrouter/deepseek/deepseek-v4.1-flash-1214-free',
      'DeepSeek V4.1 Flash 1214',
      'deepseek',
      'DeepSeek',
      'DeepSeek V4.1 Flash 1214 via TokenRouter on 9Router.',
      4, 94, 4, 'medium',
      $json${"suite":"zona-e1-v1","objectiveSuite":"zona-e1-v2","genuiSuite":"zona-e1-genui-v1","visionSuite":"zona-e1-vision-v1","weightedScore":94.29,"objectiveScore":100,"categoryScores":{"reasoning":100,"coding":100,"instruction":100,"factual":100},"genuiScore":60,"genuiCompletedAverage":75,"genuiCoverage":"4/5","medianLatencyMs":10866,"firstValid":"19/20","speedScore":70.87,"speedReliabilityScore":82.93,"vision":"VERIFIED SUPPORTED","reasoning":"observed reasoning tokens","notes":["Response model alias deepseek-v4.1-flash-1214; gateway provenance exact route.","Free route latency elevated: one 120s GenUI timeout and one 429/503 retry in objective evaluation."]}$json$,
      observed_text,
      15, 15, 'premium',
      '{"text":true,"vision":true,"files":false,"tools":true,"reasoning":true,"structuredOutput":true}'::jsonb,
      '["DeepSeek V4.1 Flash 1214","DeepSeek","tokenrouter/deepseek/deepseek-v4.1-flash-1214-free","deepseek-v4.1-flash-1214","1214"]'::jsonb,
      1000000, 128000, NULL, NULL,
      'coding', 'slow', 'coding', 0, false,
      'verified', 'zona-e1-v2', evidence,
      'supported',
      'VERIFIED SUPPORTED: 5/5 route-verified primary tasks (object, OCR, chart, UI explanation, OCR repeat) and no-image control; 6/6 gateway provenance exact route.',
      'zona-e1-benchmark', observed
    ),
    (
      'ag/gemini-helium-high',
      'ag/gemini-helium-high',
      'Gemini Helium High',
      'google',
      'Google',
      'Gemini Helium High via Antigravity on 9Router.',
      4, 97, 4, 'medium',
      $json${"suite":"zona-e1-v1","objectiveSuite":"zona-e1-v2","genuiSuite":"zona-e1-genui-v1","visionSuite":"zona-e1-vision-v1","weightedScore":96.77,"objectiveScore":100,"categoryScores":{"reasoning":100,"coding":100,"instruction":100,"factual":100},"genuiScore":68,"genuiCoverage":"5/5","medianLatencyMs":3189,"firstValid":"20/20","speedScore":99.3,"speedReliabilityScore":99.65,"vision":"VERIFIED SUPPORTED","reasoning":"hidden reasoning tokens observed","notes":["Response model alias gemini-4-helium; gateway provenance exact route gemini-helium-high.","Strict json_schema returned fenced JSON; json_object mode verified; GenUI uses verified native tools."]}$json$,
      observed_text,
      15, 15, 'premium',
      '{"text":true,"vision":true,"files":false,"tools":true,"reasoning":true,"structuredOutput":false}'::jsonb,
      '["Gemini Helium High","Google","Google Gemini","ag/gemini-helium-high","gemini-helium-high","gemini-4-helium","helium"]'::jsonb,
      1048576, 262144, NULL, NULL,
      'reasoning', 'fast', 'reasoning', 0, false,
      'verified', 'zona-e1-v2', evidence,
      'supported',
      'VERIFIED SUPPORTED: 5/5 route-verified primary tasks and no-image control; 6/6 gateway provenance exact route gemini-helium-high (response alias gemini-4-helium).',
      'zona-e1-benchmark', observed
    ),
    (
      'ag/gemini-4-hydrogen-high',
      'ag/gemini-4-hydrogen-high',
      'Gemini 4 Hydrogen High',
      'google',
      'Google',
      'Gemini 4 Hydrogen High via Antigravity on 9Router.',
      4, 97, 4, 'medium',
      $json${"suite":"zona-e1-v1","objectiveSuite":"zona-e1-v2","genuiSuite":"zona-e1-genui-v1","visionSuite":"zona-e1-vision-v1","weightedScore":97.4,"objectiveScore":100,"categoryScores":{"reasoning":100,"coding":100,"instruction":100,"factual":100},"genuiScore":74,"genuiCoverage":"5/5","medianLatencyMs":2931,"firstValid":"20/20","speedScore":100,"speedReliabilityScore":100,"vision":"VERIFIED SUPPORTED","reasoning":"visible reasoning delta observed","notes":["Response model alias gemini-4-hydrogen; gateway provenance exact route gemini-4-hydrogen-high.","Strict json_schema returned fenced JSON; json_object mode verified; GenUI uses verified native tools."]}$json$,
      observed_text,
      15, 15, 'premium',
      '{"text":true,"vision":true,"files":false,"tools":true,"reasoning":true,"structuredOutput":false}'::jsonb,
      '["Gemini 4 Hydrogen High","Google","Google Gemini","ag/gemini-4-hydrogen-high","gemini-4-hydrogen-high","gemini-4-hydrogen","hydrogen"]'::jsonb,
      1048576, 262144, NULL, NULL,
      'general', 'fast', 'general', 0, false,
      'verified', 'zona-e1-v2', evidence,
      'supported',
      'VERIFIED SUPPORTED: 5/5 route-verified primary tasks and no-image control; 6/6 gateway provenance exact route gemini-4-hydrogen-high (response alias gemini-4-hydrogen).',
      'zona-e1-benchmark', observed
    ),
    (
      'wus-prod/alibaba/qwen3.8-flash:free',
      'wus-prod/alibaba/qwen3.8-flash:free',
      'Qwen 3.8 Flash',
      'qwen',
      'Alibaba',
      'Qwen 3.8 Flash via WusRouter free route on 9Router.',
      3, 69, 3, 'medium',
      $json${"suite":"zona-e1-v1","objectiveSuite":"zona-e1-v2","genuiSuite":"zona-e1-genui-v1","visionSuite":"zona-e1-vision-v1","weightedScore":68.85,"objectiveScore":65.06,"categoryScores":{"reasoning":42.86,"coding":73.33,"instruction":86.67,"factual":66.67},"genuiScore":68,"genuiCoverage":"5/5","medianLatencyMs":1101,"firstValid":"20/20","speedScore":100,"speedReliabilityScore":100,"vision":"VERIFIED UNSUPPORTED","reasoning":"gateway metadata claims reasoning but no reasoning output observed","notes":["Gateway metadata vision=false; all five image requests were served by mimo-v2.6-flash-free, not this route; text-only control reached the requested route.","Native tools and strict json_schema verified; one discount-calculator spec failed validation and fell back safely."]}$json$,
      observed_text,
      6, 6, 'balanced',
      '{"text":true,"vision":false,"files":false,"tools":true,"reasoning":false,"structuredOutput":true}'::jsonb,
      '["Qwen 3.8 Flash","Alibaba","Qwen","wus-prod/alibaba/qwen3.8-flash:free","alibaba/qwen3.8-flash:free","qwen3.8-flash"]'::jsonb,
      262144, 64000, NULL, NULL,
      'instruction-following', 'fast', 'lightweight', 0, false,
      'verified', 'zona-e1-v2', evidence,
      'unsupported',
      'VERIFIED UNSUPPORTED: all 5 image requests were served by mimo-v2.6-flash-free instead of alibaba/qwen3.8-flash:free; text-only control reached the requested route. Gateway metadata vision=false.',
      'zona-e1-benchmark', observed
    ),
    (
      'infer-prod/qwen/qwen4-35b-a3b-uncensored',
      'infer-prod/qwen/qwen4-35b-a3b-uncensored',
      'Qwen 4 35B A3B Uncensored',
      'infer-prod',
      'OpenUncensored',
      'Community uncensored fine-tune of Qwen 4 35B A3B published by OpenUncensored, served through Inferway; disabled for public use.',
      1, 0, 1, 'low',
      $json${"suite":"zona-e1-probe","status":"disabled","reason":"Community uncensored fine-tune (OpenUncensored); it has no upstream safety tuning or official service terms, so it is excluded from public chat.","availability":"reachable via gateway (52,744ms preflight); internal intelligence and vision evaluation skipped while disabled."}$json$,
      NULL,
      0, 0, 'adaptive',
      '{"text":true,"vision":false,"files":false,"tools":false,"reasoning":false,"structuredOutput":false}'::jsonb,
      '["Qwen 4 35B A3B Uncensored","OpenUncensored","infer-prod/qwen/qwen4-35b-a3b-uncensored","qwen4-35b-a3b-uncensored","uncensored","Qwen"]'::jsonb,
      262144, 64000, NULL, NULL,
      'general', 'slow', 'general', 0, false,
      'inconclusive', NULL, NULL,
      'unverified',
      'NOT VERIFIED: disabled before vision evaluation; gateway metadata vision=false.',
      'zona-e1-probe', observed
    )
    ON CONFLICT ("id") DO NOTHING;

    UPDATE "model_catalog" SET
      "description" = 'DeepSeek V4.1 Flash 1017 via Corena on 9Router.',
      "intelligence_level" = 4,
      "intelligence_score" = 100,
      "intelligence_bars" = 4,
      "confidence" = 'medium',
      "evaluation_notes" = $json${"suite":"zona-e1-v1","objectiveSuite":"zona-e1-v2","genuiSuite":"zona-e1-genui-v1","visionSuite":"zona-e1-vision-v1","weightedScore":100,"objectiveScore":100,"categoryScores":{"reasoning":100,"coding":100,"instruction":100,"factual":100},"genuiScore":100,"genuiCoverage":"5/5","medianLatencyMs":1086,"firstValid":"20/20","speedScore":100,"speedReliabilityScore":100,"vision":"VERIFIED SUPPORTED","reasoning":"visible reasoning output observed","notes":["All five GenUI prompts produced valid specs and final responses.","Gateway provenance exact route deepseek-v4-1-flash-1017."]}$json$,
      "last_evaluated" = observed_text,
      "credit_cost_min" = 15,
      "credit_cost_max" = 15,
      "credit_tier" = 'premium',
      "capabilities" = '{"text":true,"vision":true,"files":false,"tools":true,"reasoning":true,"structuredOutput":true}'::jsonb,
      "search_aliases" = '["DeepSeek V4.1 Flash 1017","DeepSeek","cor-prod/deepseek-v4-1-flash-1017","deepseek-v4-1-flash-1017","1017"]'::jsonb,
      "context_window" = 1000000,
      "max_output" = 128000,
      "category" = 'reasoning',
      "speed_class" = 'fast',
      "routing_profile" = 'reasoning',
      "routing_priority" = 0,
      "evaluation_status" = 'verified',
      "evaluation_suite_version" = 'zona-e1-v2',
      "evidence_ref" = evidence,
      "vision_status" = 'supported',
      "vision_evidence" = 'VERIFIED SUPPORTED: 5/5 route-verified primary tasks and no-image control; 6/6 gateway provenance exact route deepseek-v4-1-flash-1017.',
      "provenance" = 'zona-e1-benchmark',
      "observed_at" = observed,
      "updated_at" = now()
    WHERE "id" = 'cor-prod/deepseek-v4-1-flash-1017';

    INSERT INTO "model_settings" ("model_id", "is_active", "status", "disabled_reason", "retired_at") VALUES
      ('tokenrouter/deepseek/deepseek-v4.1-flash-1214-free', true, 'active', NULL, NULL),
      ('ag/gemini-helium-high', true, 'active', NULL, NULL),
      ('ag/gemini-4-hydrogen-high', true, 'active', NULL, NULL),
      ('wus-prod/alibaba/qwen3.8-flash:free', true, 'active', NULL, NULL),
      ('cor-prod/deepseek-v4-1-flash-1017', true, 'active', NULL, NULL)
    ON CONFLICT ("model_id") DO NOTHING;

    INSERT INTO "model_settings" ("model_id", "is_active", "status", "disabled_reason", "retired_at") VALUES
      ('infer-prod/qwen/qwen4-35b-a3b-uncensored', false, 'inactive', 'Varian uncensored komunitas (OpenUncensored) tanpa penyelarasan keselamatan upstream; tidak dipakai untuk layanan publik.', NULL)
    ON CONFLICT ("model_id") DO UPDATE SET
      "is_active" = false,
      "status" = 'inactive',
      "disabled_reason" = EXCLUDED."disabled_reason",
      "retired_at" = NULL,
      "updated_at" = now();

    INSERT INTO "model_settings" ("model_id", "is_active", "status", "disabled_reason", "retired_at") VALUES
      ('ag/gemini-3.8-flash-high', false, 'retired', NULL, retired),
      ('ic-prod/mercury-3', false, 'retired', NULL, retired),
      ('nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', false, 'retired', NULL, retired),
      ('nvidia/nvidia/nemotron-3.5-lightning-30b-a3b', false, 'retired', NULL, retired)
    ON CONFLICT ("model_id") DO UPDATE SET
      "is_active" = false,
      "status" = 'retired',
      "disabled_reason" = NULL,
      "retired_at" = EXCLUDED."retired_at",
      "updated_at" = now();

    INSERT INTO "model_settings" ("model_id", "is_active", "status", "disabled_reason", "retired_at") VALUES
      ('nvidia/minimaxai/minimax-m3.1-flash', false, 'inactive', 'Provider tidak merespons dalam batas waktu verifikasi E1 (timeout 90 detik).', NULL)
    ON CONFLICT ("model_id") DO UPDATE SET
      "is_active" = false,
      "status" = 'inactive',
      "disabled_reason" = EXCLUDED."disabled_reason",
      "updated_at" = now();

    UPDATE "model_catalog"
    SET "updated_at" = now()
    WHERE "id" IN (
      'ag/gemini-3.8-flash-high',
      'ic-prod/mercury-3',
      'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b'
    );
  END IF;
END
$migration$;
