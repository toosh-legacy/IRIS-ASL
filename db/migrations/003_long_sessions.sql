-- Milliseconds since the session began overflow an integer after 24.8 days, and a session has no
-- time limit, so saving a line in an old open session failed.
ALTER TABLE utterances
  ALTER COLUMN t_start_ms TYPE bigint,
  ALTER COLUMN t_end_ms TYPE bigint;
