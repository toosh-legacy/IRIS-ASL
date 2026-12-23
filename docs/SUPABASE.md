# Using Supabase

SignMind uses Supabase as a plain PostgreSQL server. The browser never talks to Supabase, only to our API,
so the project URL and the publishable, secret, anon and service_role keys are **not** needed.

1. Create a project at supabase.com. Save the database password it asks for. A password with only letters
   and digits avoids having to URL-encode it.
2. In the project, press **Connect** and copy the **Session pooler** address (port **5432**). Not the
   transaction pooler on 6543, which does not support prepared statements. The direct address needs IPv6
   on the free plan.
3. Put it in `.env` with your password in place of `[YOUR-PASSWORD]`:

   ```
   DATABASE_URL=postgresql://postgres.PROJECT:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres
   SECRET_KEY=        # 32 or more random characters, so sign-ins survive a restart
   ```

4. Run `python scripts/sm.py database`. It connects over TLS, creates the tables and counts the rows.
5. Run `python scripts/sm.py seed` for a lasting copy of the sample data, and
   `python scripts/sm.py demo` to start the app. Every visitor's demo also gets its own copy, deleted
   after 24 hours.

**Access:** migration 004 turns on row level security for every table and adds no policy, so Supabase's own web
API can read nothing. Supabase's advisor may note "RLS enabled, no policy"; that is intended.

**Tests** always use the local database. They never touch `DATABASE_URL`.

**Not verified:** this has not been run against a real Supabase project yet. Only fictional data belongs in it.
