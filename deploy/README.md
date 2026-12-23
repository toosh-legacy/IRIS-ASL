# Deploying SignMind

Nothing here has been deployed yet: no host, domain or authorization was available. What was
rehearsed on one Windows machine, with the real `Caddyfile` rules and a throwaway certificate: the
production build, TLS, secure WebSockets, camera and microphone, headers, sign-in limits by forwarded
address, a proxy reload, an API restart, migrations on existing data, and backup and restore.
**Not rehearsed:** systemd, coturn, a public certificate, and two different networks.

| Part | What runs | Notes |
|---|---|---|
| Web | `signmind-web.service`, Node on 127.0.0.1:3000 | stateless |
| API | `signmind-api.service`, Uvicorn on 127.0.0.1:8000 | exactly **one** process |
| Proxy | `Caddyfile` | TLS, `/api/*` to the API (WebSocket included), the rest to the web server |
| Database | PostgreSQL 15+ with pgvector | on the same VM, or managed in the same region |
| TURN | `turnserver.conf` for coturn | needed when the two people are on different networks |

The API holds unsaved captions, sockets and stop holds in memory, by design. So keep one worker and
one replica, do not use a serverless or scale-to-zero host, and expect a restart to drop unsaved
captions and holds. In the rehearsal a restart took about 3 s and hung up the provider call first.

## Where to host

Prices per month, read on 2026-12-22 from the linked pages, before tax.

| | One VM (recommended) | Render | Fly.io |
|---|---|---|---|
| Runs | everything here, unchanged | two web services + Postgres | two machines + Managed Postgres |
| Lowest listed cost | [$12](https://www.digitalocean.com/pricing/droplets) DigitalOcean droplet, 2 GiB; daily backups +$3.60 | [$20](https://render.com/pricing) (7 + 7 + 6), plus storage at $0.30/GB | [$17.40](https://docs.fly.io/about/pricing) (2 × 6.70, 1 GB each + [4.00](https://docs.fly.io/postgres)) |
| WebSockets | no platform limit | [no maximum](https://render.com/docs/websocket); closed on maintenance | not checked |
| pgvector | [Ubuntu package](https://packages.ubuntu.com/noble/postgresql-16-pgvector) | [yes](https://render.com/docs/postgresql-extensions) | [yes](https://docs.fly.io/postgres) |
| TURN | coturn on the same VM, no extra cost | separate | separate |
| Watch out | you apply updates | a deploy replaces the instance, and our API must never run twice | scale to zero must be off |

The VM is cheapest, keeps the one-process rule simple and is the only one that can carry TURN too.
DigitalOcean's managed Postgres also [supports pgvector](https://docs.digitalocean.com/products/databases/postgresql/details/supported-extensions/)
and adds from [$15.15](https://www.digitalocean.com/pricing/managed-databases).

TURN alternatives: [Cloudflare](https://developers.cloudflare.com/realtime/turn/faq/) gives 1,000 GB free,
then $0.05/GB, but its passwords [last 48 hours at most](https://developers.cloudflare.com/realtime/turn/generate-credentials/)
and SignMind only takes a fixed one, so it needs code first.
[Metered](https://www.metered.ca/stun-turn) takes fixed passwords; $99 a month after a 500 MB trial.

## Steps for one Ubuntu 24.04 VM

Replace `signmind.example.org` throughout. Point its DNS `A` record at the VM first: Caddy needs it.

1. **Packages.** Take Node.js 22 and Caddy from their official
   repositories ([Node.js](https://nodejs.org/en/download), [Caddy](https://caddyserver.com/docs/install)).

   ```sh
   sudo apt update
   sudo apt install -y git python3 python3-venv postgresql postgresql-16-pgvector coturn
   ```

2. **Firewall.** Allow 22, 80 and 443 (TCP), 3478 (TCP and UDP) and 49160-49260 (UDP). Nothing else:
   3000, 8000 and 5432 stay private.

3. **Database.** Use a password of letters and digits (`openssl rand -hex 24`).

   ```sh
   sudo -u postgres createuser --pwprompt signmind
   sudo -u postgres createdb --owner signmind signmind
   sudo -u postgres psql -d signmind -c 'CREATE EXTENSION IF NOT EXISTS vector'
   ```

4. **Code.** The web address is compiled into the build, so build again if it changes. On a 2 GiB VM
   add 2 GiB of swap first; the build's memory use on Linux has not been measured.

   ```sh
   sudo useradd --system --create-home --home-dir /srv/signmind --shell /usr/sbin/nologin signmind
   sudo -u signmind git clone <repository> /srv/signmind/app
   cd /srv/signmind/app
   sudo -u signmind python3 scripts/sm.py bootstrap --no-browsers
   sudo -u signmind python3 scripts/sm.py build https://signmind.example.org
   ```

5. **Settings.** Create `/etc/signmind/api.env`, owner root, mode 600, from the list below.

6. **Services.**

   ```sh
   sudo cp deploy/signmind-*.service /etc/systemd/system/
   sudo cp deploy/turnserver.conf /etc/turnserver.conf    # then set realm and password
   sudo cp deploy/Caddyfile /etc/caddy/Caddyfile          # then set the host name
   sudo systemctl daemon-reload
   sudo systemctl enable --now signmind-api signmind-web coturn
   sudo systemctl restart coturn && sudo systemctl reload caddy
   ```

   Migrations run when the API starts.

7. **Check.** `https://<host>/api/health` returns `"database":true`. Launch a demo, open the second role
   on a phone using mobile data, and see video both ways: that proves TURN or a direct path. To prove
   TURN alone, use the [Trickle ICE page](https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/)
   and look for a `relay` candidate.

To update, when nobody is in a session: `git pull`, both commands from step 4, then
`sudo systemctl restart signmind-api signmind-web`.

## Environment

systemd takes everything after `=` as the value, so keep comments on their own lines.

```sh
# fixture, or live for real recognition
APP_MODE=fixture
# demo: judges launch their own 24 h fictional sandbox. password: accounts you create
AUTH_MODE=demo
# openssl rand -hex 32
SECRET_KEY=
DATABASE_URL=postgresql://signmind:PASSWORD@127.0.0.1/signmind
FRONTEND_ORIGIN=https://signmind.example.org
API_BASE_URL=https://signmind.example.org
STUN_URLS=stun:signmind.example.org:3478
TURN_URL=turn:signmind.example.org:3478
TURN_USERNAME=signmind
TURN_PASSWORD=
```

For a managed database add `?sslmode=require` and use its direct address, not a pooler.

For live recognition set `APP_MODE=live`, `AUTH_MODE=password` and `SIGN_SPEAK_API_KEY`. Live mode refuses
demo sign-in unless `ALLOW_DEMO_AUTH_IN_LIVE=true`; set that only for a supervised demo, because every
visitor could then spend provider credit. Accounts:

```sh
sudo sh -c 'set -a; . /etc/signmind/api.env; cd /srv/signmind/app; exec runuser -u signmind -- \
  python3 scripts/sm.py create-user --role therapist --name "Dr. Rowan" --email a@example.org'
```

- **Secrets** belong only in the API's environment. The build fails if the browser bundle contains
  one. Never create a `NEXT_PUBLIC_` variable for anything but the API address.
- **TURN credentials reach the browser**, as WebRTC requires. Change the password after judging.
- **Cameras need HTTPS.** Plain HTTP works only on localhost.
- **Another proxy**: forward `Upgrade` and `Connection` for `/api/sessions/*/events`, set the idle
  timeout above 60 s, turn off response buffering, copy the headers in `Caddyfile`, and pass
  `X-Forwarded-For`. If it is not on the same machine, put its address in `--forwarded-allow-ips` in
  the API unit; otherwise all visitors share one sign-in limit.
- **Logs**: access logs are off in the API unit. Keep request bodies out of the proxy logs too.
- **Data**: fictional records only. This is not a clinical or HIPAA-ready deployment.

## Backup and restore

`/etc/cron.d/signmind`, one file per weekday, so a week is kept. Create `/var/backups/signmind` first,
owned by `postgres`, mode 700.

```
15 3 * * * postgres pg_dump --format=custom --file=/var/backups/signmind/$(date +\%a).dump signmind
```

**A line somebody deletes stays in these files for up to a week**, and longer in VM backups. Tell
participants, or keep no backups: for a demo with fictional data, none is a fair choice.

To restore, stop the API, then restore into an empty database:

```sh
sudo systemctl stop signmind-api
sudo -u postgres dropdb signmind && sudo -u postgres createdb --owner signmind signmind
sudo -u postgres pg_restore --exit-on-error --single-transaction --dbname=signmind /var/backups/signmind/Tue.dump
sudo systemctl start signmind-api
```
