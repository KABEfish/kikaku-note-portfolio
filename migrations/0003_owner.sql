ALTER TABLE proposals ADD COLUMN body_json TEXT CHECK(body_json IS NULL OR json_valid(body_json));
ALTER TABLE proposals ADD COLUMN rev INTEGER NOT NULL DEFAULT 1;
ALTER TABLE proposals ADD COLUMN mode TEXT NOT NULL DEFAULT 'mock' CHECK(mode IN ('mock','live'));
CREATE TABLE owner_profiles (uid TEXT PRIMARY KEY, name TEXT NOT NULL);
