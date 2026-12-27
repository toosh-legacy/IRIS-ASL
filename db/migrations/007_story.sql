-- A therapist's own reading of a person's story. Each row hangs on one approved line and goes with it.
CREATE TABLE moments (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  utterance_id text NOT NULL REFERENCES utterances(id) ON DELETE CASCADE,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, utterance_id)
);
CREATE INDEX moments_utterance_idx ON moments (utterance_id);
ALTER TABLE moments ENABLE ROW LEVEL SECURITY;

-- What the therapist decided about a suggested feeling. It counts for the words it was made for.
CREATE TABLE tone_reviews (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  utterance_id text NOT NULL REFERENCES utterances(id) ON DELETE CASCADE,
  source_revision integer NOT NULL,
  family text NOT NULL,
  accepted boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, utterance_id)
);
CREATE INDEX tone_reviews_utterance_idx ON tone_reviews (utterance_id);
ALTER TABLE tone_reviews ENABLE ROW LEVEL SECURITY;
