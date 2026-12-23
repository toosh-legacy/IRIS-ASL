-- The portal: scheduled meetings, therapist records and the patient's own check-ins.

CREATE TABLE meetings (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  client_id text NOT NULL,
  therapist_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  starts_at timestamptz NOT NULL,
  duration_min integer NOT NULL DEFAULT 50 CHECK (duration_min BETWEEN 5 AND 480),
  cancelled_at timestamptz,
  -- The room. Created when the first person joins.
  session_id text UNIQUE REFERENCES sessions(id) ON DELETE SET NULL,
  -- The patient's own answer to "How are you today?", never inferred. 1 very hard, 5 very good.
  checkin smallint CHECK (checkin BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (client_id, org_id) REFERENCES clients(id, org_id) ON DELETE CASCADE,
  UNIQUE (id, client_id, org_id)
);
CREATE INDEX meetings_client_idx ON meetings (org_id, client_id, starts_at);

-- Private to their author until published_at is set. Only then can the patient see them.
CREATE TABLE records (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  client_id text NOT NULL,
  author_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  meeting_id text,
  kind text NOT NULL CHECK (kind IN ('meeting_note','prescription','plan')),
  title text NOT NULL,
  body text NOT NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (client_id, org_id) REFERENCES clients(id, org_id) ON DELETE CASCADE,
  FOREIGN KEY (meeting_id, client_id, org_id) REFERENCES meetings(id, client_id, org_id)
);
CREATE INDEX records_client_idx ON records (org_id, client_id, created_at);

-- Sessions from before the calendar existed still belong on it.
INSERT INTO meetings (id, org_id, client_id, therapist_id, title, starts_at, session_id)
SELECT 'mtg_' || s.id, s.org_id, s.client_id, t.user_id, s.label, s.started_at, s.id
FROM sessions s
CROSS JOIN LATERAL (
  SELECT m.user_id FROM session_members m
  WHERE m.session_id = s.id AND m.role = 'therapist' LIMIT 1
) t;
