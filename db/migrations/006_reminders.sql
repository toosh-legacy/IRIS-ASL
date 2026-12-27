-- Reminders on somebody's own calendar. Only the person who wrote one can see it.
CREATE TABLE reminders (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The patient it is about, when a therapist says so.
  client_id text,
  title text NOT NULL,
  due_at timestamptz NOT NULL,
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (client_id, org_id) REFERENCES clients(id, org_id) ON DELETE CASCADE
);
CREATE INDEX reminders_user_idx ON reminders (user_id, due_at);
ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
