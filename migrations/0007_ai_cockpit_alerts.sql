PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ai_cockpit_alert_deliveries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  handoff_path TEXT NOT NULL DEFAULT '/ai-cockpit',
  status TEXT NOT NULL DEFAULT 'pending',
  scheduled_after_utc TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ai_cockpit_alerts_status
  ON ai_cockpit_alert_deliveries(status, scheduled_after_utc);
