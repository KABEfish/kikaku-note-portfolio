-- Existing attempts retain NULL. Never infer historical error codes.
ALTER TABLE ai_usage ADD COLUMN diagnostics TEXT
  CHECK(diagnostics IS NULL OR json_valid(diagnostics));
