-- Something a person said they want, named by the therapist, and the later line where it came true.
CREATE TABLE wants (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  utterance_id text NOT NULL REFERENCES utterances(id) ON DELETE CASCADE,
  title text NOT NULL,
  -- Deleting the later line opens the want again.
  met_by text REFERENCES utterances(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, utterance_id)
);
CREATE INDEX wants_utterance_idx ON wants (utterance_id);
CREATE INDEX wants_met_by_idx ON wants (met_by);
ALTER TABLE wants ENABLE ROW LEVEL SECURITY;
