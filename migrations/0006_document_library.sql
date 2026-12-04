PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS document_collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon_value TEXT NOT NULL DEFAULT 'Folder',
  color TEXT NOT NULL DEFAULT '#315C49',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES document_collections(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_doc_collections_user ON document_collections(user_id, deleted_at, parent_id, sort_order);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  collection_id TEXT,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  normalized_url TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'link',
  description TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  icon_value TEXT NOT NULL DEFAULT 'FileText',
  color TEXT NOT NULL DEFAULT '#315C49',
  tags_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  last_opened_at TEXT,
  open_count INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (collection_id) REFERENCES document_collections(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_user_state ON documents(user_id, deleted_at, is_archived, sort_order);
CREATE INDEX IF NOT EXISTS idx_documents_user_collection ON documents(user_id, collection_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_documents_user_norm_url ON documents(user_id, normalized_url);
CREATE INDEX IF NOT EXISTS idx_documents_user_opened ON documents(user_id, last_opened_at);

CREATE TABLE IF NOT EXISTS document_tags (
  user_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (document_id, tag),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_document_tags_user_tag ON document_tags(user_id, tag);

CREATE TABLE IF NOT EXISTS document_associations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  UNIQUE(user_id, document_id, entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_doc_assoc_entity ON document_associations(user_id, entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_doc_assoc_doc ON document_associations(user_id, document_id);

CREATE TABLE IF NOT EXISTS sync_tombstones (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sync_tombstones_user_time ON sync_tombstones(user_id, deleted_at);

ALTER TABLE areas ADD COLUMN icon_value TEXT NOT NULL DEFAULT 'Layers';
ALTER TABLE projects ADD COLUMN icon_value TEXT NOT NULL DEFAULT 'FolderKanban';
ALTER TABLE reminders ADD COLUMN document_id TEXT REFERENCES documents(id) ON DELETE SET NULL;
ALTER TABLE focus_sessions ADD COLUMN document_id TEXT REFERENCES documents(id) ON DELETE SET NULL;
ALTER TABLE focus_sessions ADD COLUMN collection_id TEXT REFERENCES document_collections(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_reminders_document ON reminders(document_id);
