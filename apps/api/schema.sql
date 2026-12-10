-- Idempotent schema for the Chat-With-Your-Documents app.
-- Safe to run on every boot: all statements are IF NOT EXISTS.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- for gen_random_uuid()

-- Users --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Documents: a logical document, identified by (user_id, name). ------------
-- current_version_id points at the version that answers come from.
CREATE TABLE IF NOT EXISTS documents (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name               TEXT NOT NULL,
  current_version_id UUID,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

-- Versions: each upload of a document is a version. ------------------------
CREATE TABLE IF NOT EXISTS document_versions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_no  INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'processing', -- processing | ready | error
  page_count  INTEGER,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Chunks: retrievable units with their embedding. -------------------------
CREATE TABLE IF NOT EXISTS chunks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id  UUID NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page        INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  text        TEXT NOT NULL,
  embedding   vector(__EMBDIM__) NOT NULL
);

-- Chat history -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE,
  role        TEXT NOT NULL,                 -- user | assistant
  content     TEXT NOT NULL,
  citations   JSONB NOT NULL DEFAULT '[]',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes ------------------------------------------------------------------
-- Tenancy / lookup indexes (every query filters by user_id).
CREATE INDEX IF NOT EXISTS idx_documents_user          ON documents(user_id);
CREATE INDEX IF NOT EXISTS idx_versions_document        ON document_versions(document_id);
CREATE INDEX IF NOT EXISTS idx_chunks_user_doc          ON chunks(user_id, document_id);
CREATE INDEX IF NOT EXISTS idx_chunks_version           ON chunks(version_id);
CREATE INDEX IF NOT EXISTS idx_chat_user_doc            ON chat_messages(user_id, document_id);

-- Approximate nearest-neighbour index on the embedding (cosine distance).
CREATE INDEX IF NOT EXISTS idx_chunks_embedding
  ON chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
