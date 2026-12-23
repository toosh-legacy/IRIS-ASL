-- Hosts such as Supabase can serve the public schema over their own web API. This app never uses
-- that: every read goes through our server, which owns the tables and is not subject to these
-- policies. With row level security on and no policy, everyone else gets nothing.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables
           WHERE schemaname = current_schema() AND tableowner = current_user LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
