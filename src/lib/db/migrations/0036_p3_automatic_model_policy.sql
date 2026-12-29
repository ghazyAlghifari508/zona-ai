CREATE INDEX "model_catalog_intelligence_index_idx" ON "model_catalog" USING btree ("intelligence_index");--> statement-breakpoint
UPDATE "model_catalog"
SET "intelligence_level" = CASE
    WHEN "intelligence_index" < 20 THEN 1
    WHEN "intelligence_index" < 30 THEN 2
    WHEN "intelligence_index" <= 40 THEN 3
    ELSE 4
  END,
  "intelligence_bars" = CASE
    WHEN "intelligence_index" < 20 THEN 1
    WHEN "intelligence_index" < 30 THEN 2
    WHEN "intelligence_index" <= 40 THEN 3
    ELSE 4
  END
WHERE "intelligence_index" IS NOT NULL;