-- Amounts and holds are integer nano-USD. Keep the exchange rate per request.
CREATE TABLE ai_usage (
  mode TEXT NOT NULL CHECK(mode IN ('mock','live')),
  id TEXT NOT NULL,
  proposal TEXT NOT NULL,
  turn INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,
  time INTEGER NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  model TEXT NOT NULL,
  rate TEXT NOT NULL,
  yen INTEGER NOT NULL,
  hold INTEGER NOT NULL CHECK(hold >= 0),
  amount INTEGER CHECK(amount >= 0),
  status TEXT NOT NULL,
  input INTEGER, cached INTEGER, output INTEGER, ms INTEGER,
  before_bytes INTEGER NOT NULL, after_bytes INTEGER NOT NULL,
  PRIMARY KEY(mode,id)
);
CREATE INDEX ai_usage_calendar ON ai_usage(mode,day);
CREATE TABLE ai_replies (
  mode TEXT NOT NULL,
  id TEXT NOT NULL,
  reply TEXT NOT NULL CHECK(json_valid(reply)),
  PRIMARY KEY(mode,id),
  FOREIGN KEY(mode,id) REFERENCES ai_usage(mode,id)
);
