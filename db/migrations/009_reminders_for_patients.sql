-- Reminders are for a patient: their own, or set for them by a therapist.
-- A therapist's old ones were promised to be private, so they go instead of becoming visible.
DELETE FROM reminders r USING users u WHERE u.id = r.user_id AND u.role = 'therapist';
UPDATE reminders r SET client_id = c.id FROM clients c
  WHERE c.user_id = r.user_id AND c.org_id = r.org_id;
DELETE FROM reminders WHERE client_id IS NULL;
ALTER TABLE reminders ALTER COLUMN client_id SET NOT NULL;
ALTER TABLE reminders ADD COLUMN kind text NOT NULL DEFAULT 'reminder'
  CHECK (kind IN ('reminder', 'check_in'));
CREATE INDEX reminders_client_idx ON reminders (client_id, due_at);
