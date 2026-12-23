-- A one-time link that lets a patient set up their own sign-in. Only a hash of it is kept, so
-- somebody who can read the database still cannot use one.
CREATE TABLE invites (
  code_hash text PRIMARY KEY,
  client_id text NOT NULL UNIQUE REFERENCES clients(id) ON DELETE CASCADE,
  invited_by text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE invites ENABLE ROW LEVEL SECURITY;
