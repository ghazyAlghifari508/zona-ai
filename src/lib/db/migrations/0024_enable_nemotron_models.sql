-- Makes the two P1 Nemotron models available in environments whose catalog
-- already exists. On a fresh database the catalog is still empty at migration
-- time and the startup bootstrap seeds everything (including these models from
-- model-catalog.bootstrap.json), so this migration must stay out of its way.
-- Additive and idempotent: existing rows and admin settings are preserved.

DO $migration$
BEGIN
  IF EXISTS (SELECT 1 FROM "model_catalog") THEN
    INSERT INTO "model_catalog" (
      "id", "router_model_id", "display_name", "provider", "vendor", "description",
      "intelligence_level", "intelligence_score", "intelligence_bars", "confidence",
      "evaluation_notes", "last_evaluated", "credit_cost_min", "credit_cost_max",
      "credit_tier", "capabilities", "search_aliases", "context_window", "max_output",
      "pricing_input", "pricing_output", "category", "speed_class", "routing_profile",
      "routing_priority", "is_virtual", "evaluation_status",
      "evaluation_suite_version", "evidence_ref", "vision_status", "vision_evidence",
      "provenance", "observed_at"
    ) VALUES
    (
      'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
      'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
      'Nemotron 3.5 Lightning 30B A3B',
      'nvidia',
      'NVIDIA',
      'NVIDIA Nemotron 3.5 Lightning 30B A3B via 9Router.',
      3, 73, 3, 'medium',
      $json${"suite":"zona-p1-v1","run":"p1-eval-v1","weightedScore":73.25,"categories":{"coding":80,"reasoning":25,"instruction":100,"factual":100,"indonesian":100},"speedScore":82,"tokenEfficiencyScore":1,"medianLatencyMs":7964,"totalCompletionTokens":12421,"validTasks":18,"plannedTasks":18,"capabilities":{"text":true,"streaming":true,"reasoning":true,"vision":false,"tools":true,"structuredOutput":true,"firstTokenMs":13,"contextVerifiedTokens":6321,"contextAdvertisedTokens":128000,"maxOutputTokens":64000,"notes":["reasoning observed (376 completion tokens for a short answer)","vision not attributed to route: served=mimo-v2.6-flash-free"]}}$json$,
      '2026-12-21T12:27:28.088Z',
      6, 6, 'balanced',
      '{"text":true,"vision":false,"files":false,"tools":true,"reasoning":true,"structuredOutput":true}'::jsonb,
      '["Nemotron 3.5 Lightning 30B A3B","NVIDIA","nvidia/nvidia/nemotron-3.5-lightning-30b-a3b","nemotron","nemotron 3.5 lightning","lightning","nvidia"]'::jsonb,
      128000, 64000, NULL, NULL,
      'instruction-following', 'fast', 'general', 27, false,
      'verified', 'zona-p1-v1',
      'p1-eval-v1:ae60a750a4d9283253684387173be01560ba5295d5a83b0eb19e182984370500',
      'inconclusive',
      'vision not attributed to route: served=mimo-v2.6-flash-free',
      'zona-p1-benchmark',
      '2026-12-21T12:27:28.088Z'
    ),
    (
      'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      'Nemotron 3 Nano Omni 30B A3B Reasoning',
      'nvidia',
      'NVIDIA',
      'NVIDIA Nemotron 3 Nano Omni 30B A3B Reasoning via 9Router.',
      4, 93, 4, 'medium',
      $json${"suite":"zona-p1-v1","run":"p1-eval-v1","weightedScore":92.65,"categories":{"coding":100,"reasoning":87.5,"instruction":100,"factual":100,"indonesian":100},"speedScore":100,"tokenEfficiencyScore":3,"medianLatencyMs":2534,"totalCompletionTokens":3800,"validTasks":18,"plannedTasks":18,"capabilities":{"text":true,"streaming":true,"reasoning":true,"vision":false,"tools":true,"structuredOutput":true,"firstTokenMs":7,"contextVerifiedTokens":6321,"contextAdvertisedTokens":128000,"maxOutputTokens":64000,"notes":["reasoning observed (99 completion tokens for a short answer)","vision not attributed to route: served=mimo-v2.6-flash-free"]}}$json$,
      '2026-12-21T12:27:28.088Z',
      15, 15, 'premium',
      '{"text":true,"vision":false,"files":false,"tools":true,"reasoning":true,"structuredOutput":true}'::jsonb,
      '["Nemotron 3 Nano Omni 30B A3B Reasoning","NVIDIA","nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning","nemotron","nemotron 3 nano omni","nano omni","nvidia"]'::jsonb,
      128000, 64000, NULL, NULL,
      'coding', 'fast', 'coding', 7, false,
      'verified', 'zona-p1-v1',
      'p1-eval-v1:ae60a750a4d9283253684387173be01560ba5295d5a83b0eb19e182984370500',
      'inconclusive',
      'vision not attributed to route: served=mimo-v2.6-flash-free',
      'zona-p1-benchmark',
      '2026-12-21T12:27:28.088Z'
    )
    ON CONFLICT DO NOTHING;

    INSERT INTO "model_settings" ("model_id", "is_active", "status") VALUES
      ('nvidia/nvidia/nemotron-3.5-lightning-30b-a3b', true, 'active'),
      ('nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', true, 'active')
    ON CONFLICT ("model_id") DO NOTHING;
  END IF;
END
$migration$;
