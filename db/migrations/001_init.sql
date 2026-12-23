-- SignMind schema. Fictional demo data only; no raw media is ever stored here.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE organizations (
  id text PRIMARY KEY,
  name text NOT NULL,
  is_sandbox boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('therapist','client')),
  email text UNIQUE,
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, org_id)
);

CREATE TABLE clients (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text REFERENCES users(id) ON DELETE SET NULL,
  display_name text NOT NULL,
  UNIQUE (id, org_id)
);

-- Which therapists may see which clients. Org membership alone is not enough.
CREATE TABLE client_access (
  client_id text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (client_id, user_id)
);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  client_id text NOT NULL,
  label text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('fixture','live')),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','ended')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  FOREIGN KEY (client_id, org_id) REFERENCES clients(id, org_id) ON DELETE CASCADE,
  UNIQUE (id, client_id, org_id)
);
CREATE INDEX sessions_client_idx ON sessions (org_id, client_id, started_at DESC);

CREATE TABLE session_members (
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('therapist','client')),
  PRIMARY KEY (session_id, user_id)
);

-- Append-only history. The current state of a scope is its row with the highest version.
CREATE TABLE consents (
  id bigserial PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  participant_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN
    ('live_processing','transcript_persistence','clip_retention','memory_retrieval')),
  granted boolean NOT NULL,
  version integer NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, participant_id, scope, version)
);

-- Only human-confirmed utterances with persistence consent are ever written here.
-- Unapproved live captions stay in process memory.
CREATE TABLE utterances (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  client_id text NOT NULL,
  session_id text NOT NULL,
  speaker_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  speaker text NOT NULL CHECK (speaker IN ('therapist','client')),
  source text NOT NULL,
  source_language text NOT NULL,
  t_start_ms integer NOT NULL,
  t_end_ms integer NOT NULL,
  occurred_at timestamptz NOT NULL,
  revision integer NOT NULL,
  approved_text text NOT NULL,
  topic text,
  verification text NOT NULL DEFAULT 'confirmed' CHECK (verification = 'confirmed'),
  corrected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, client_id, org_id)
    REFERENCES sessions(id, client_id, org_id) ON DELETE CASCADE,
  UNIQUE (id, revision),
  CHECK (t_end_ms >= t_start_ms)
);
CREATE INDEX utterances_scope_idx ON utterances (org_id, client_id, session_id, occurred_at);

CREATE TABLE context_items (
  id text PRIMARY KEY,
  utterance_id text NOT NULL,
  source_revision integer NOT NULL,
  kind text NOT NULL,
  value text NOT NULL,
  subject text NOT NULL,
  time_context text NOT NULL,
  source_span text NOT NULL,
  origin text NOT NULL,
  verification text NOT NULL DEFAULT 'candidate',
  FOREIGN KEY (utterance_id, source_revision)
    REFERENCES utterances(id, revision) ON DELETE CASCADE
);
CREATE INDEX context_items_utterance_idx ON context_items (utterance_id);

-- Dimension follows the configured model, so the column is untyped and the corpus is scanned
-- exactly (per-client corpora are small). Composite FK makes stale-revision vectors impossible.
CREATE TABLE embeddings (
  utterance_id text NOT NULL,
  revision integer NOT NULL,
  model text NOT NULL,
  dims integer NOT NULL,
  vector vector NOT NULL,
  PRIMARY KEY (utterance_id, model),
  FOREIGN KEY (utterance_id, revision) REFERENCES utterances(id, revision) ON DELETE CASCADE,
  CHECK (vector_dims(vector) = dims)
);

-- The graph itself is projected from utterances + context_items on read; only human
-- dismissals of a relationship need storage.
CREATE TABLE dismissals (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_utterance_id text NOT NULL,
  to_utterance_id text NOT NULL REFERENCES utterances(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, from_utterance_id, to_utterance_id)
);

CREATE TABLE annotations (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  author_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  utterance_id text,
  kind text NOT NULL DEFAULT 'note' CHECK (kind IN ('note','observation')),
  body text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','source_withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX annotations_session_idx ON annotations (session_id, created_at);

-- items: [{id, text, source_utterance_ids[], origin: 'evidence'|'clinician'}]
CREATE TABLE summaries (
  session_id text PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  items jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','approved')),
  revision integer NOT NULL DEFAULT 1,
  approved_by text REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Non-content audit trail: never store transcript text, spans, notes or queries here.
CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id text,
  action text NOT NULL,
  object_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
