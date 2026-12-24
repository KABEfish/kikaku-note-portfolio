CREATE TABLE proposals (
  id TEXT PRIMARY KEY NOT NULL,
  creator_id TEXT NOT NULL,
  editor_name TEXT,
  template_id TEXT NOT NULL DEFAULT 'standard',
  template_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX proposals_recent ON proposals(creator_id, updated_at DESC, id);

CREATE TABLE proposal_fields (
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  value_json TEXT CHECK (value_json IS NULL OR json_valid(value_json)),
  edited_by TEXT NOT NULL CHECK (edited_by IN ('user', 'ai')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  PRIMARY KEY (proposal_id, field_key)
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX messages_thread ON messages(proposal_id, id);
