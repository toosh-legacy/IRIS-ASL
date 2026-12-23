# Deploying SignMind

Nothing here has been deployed yet: no host, domain or authorization was available. The files are
ready for one Linux VM. No containers are involved.

| Part | What runs | Notes |
|---|---|---|
| Web | `signmind-web.service`, Node on 127.0.0.1:3000 | stateless |
| API | `signmind-api.service`, Uvicorn on 127.0.0.1:8000 | exactly **one** process |
| Proxy | `Caddyfile` | TLS, `/api/*` to the API (WebSocket included), the rest to the web server |
| Database | managed PostgreSQL 15+ with pgvector | same region as the API |
| TURN | a hosted service or coturn | needed when the two people are on different networks |

The API holds unsaved captions, sockets and stop holds in memory, by design. So keep one worker and
one replica, do not use a serverless or scale-to-zero host, and expect a restart to drop unsaved
captions. Any host that gives a persistent process and WebSockets works with the same two commands.

## Steps

1. Create the database, then run `CREATE EXTENSION vector;` as an admin if the app user may not.
2. Install Python 3.12+ and Node.js 22, create a `signmind` user, and clone into `/srv/signmind`.
3. Write `/etc/signmind/api.env` (owner root, mode 600) from the list below.
4. Install and build. The API address is compiled into the web build, so rebuild if it changes:

   ```sh
   cd /srv/signmind
   python3 scripts/sm.py bootstrap
   python3 scripts/sm.py build https://signmind.example.org
   ```

5. Copy the two units to `/etc/systemd/system`, put your host name in `Caddyfile` and copy it to
   `/etc/caddy/Caddyfile`, then `systemctl enable --now signmind-api signmind-web` and reload Caddy.
   Migrations run when the API starts.
6. Check `https://<host>/api/health` returns `"database":true`, launch a demo, and open the second
   role from another network to prove TURN.

## Environment

```sh
APP_MODE=fixture                 # or live
AUTH_MODE=demo                   # judges launch their own 24 h fictional sandbox
SECRET_KEY=                      # openssl rand -hex 32
DATABASE_URL=postgresql://user:password@host/signmind?sslmode=require
FRONTEND_ORIGIN=https://signmind.example.org
API_BASE_URL=https://signmind.example.org
TURN_URL=turns:turn.example.org:5349
TURN_USERNAME=
TURN_PASSWORD=
```

For live recognition set `APP_MODE=live` and `SIGN_SPEAK_API_KEY`. Live mode refuses demo sign-in
unless `ALLOW_DEMO_AUTH_IN_LIVE=true`; set that only for a supervised demo, because every visitor
could then spend provider credit.

- **Secrets** belong only in the API's environment. The build fails if the browser bundle contains
  one. Never create a `NEXT_PUBLIC_` variable for anything but the API address.
- **TURN credentials reach the browser**, as WebRTC requires. Use a dedicated, quota-limited account
  and rotate it after judging.
- **Cameras need HTTPS.** Plain HTTP works only on localhost.
- **Another proxy**: forward `Upgrade` and `Connection` for `/api/sessions/*/events`, set the idle
  timeout above 60 s, turn off response buffering, and pass `X-Forwarded-For` for rate limits.
- **Logs**: access logs are off in the API unit. Keep request bodies out of the proxy logs too.
- **Data**: fictional records only. This is not a clinical or HIPAA-ready deployment.
