ALTER TABLE proposals ADD COLUMN stage TEXT NOT NULL DEFAULT 'ドラフト'
  CHECK(stage IN ('ドラフト','会議提出','企画OK','企画NG','書籍化','書籍化中止'));
