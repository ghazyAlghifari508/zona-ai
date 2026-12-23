-- Shortens the Nemotron display names. Only the known long names are updated,
-- so an administrator's custom rename is preserved.

UPDATE "model_catalog"
SET "display_name" = 'Nemotron 3.5 Lightning', "updated_at" = now()
WHERE "id" = 'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b'
  AND "display_name" = 'Nemotron 3.5 Lightning 30B A3B';

UPDATE "model_catalog"
SET "display_name" = 'Nemotron 3 Nano Omni', "updated_at" = now()
WHERE "id" = 'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'
  AND "display_name" = 'Nemotron 3 Nano Omni 30B A3B Reasoning';
