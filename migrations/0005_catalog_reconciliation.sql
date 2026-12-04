ALTER TABLE applications ADD COLUMN catalog_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_apps_user_catalog_key
  ON applications(user_id, catalog_key)
  WHERE catalog_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS catalog_sync_state (
  user_id TEXT NOT NULL,
  catalog_key TEXT NOT NULL,
  catalog_version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, catalog_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
