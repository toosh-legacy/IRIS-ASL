"""python -m app.cli migrate | database | seed | reset-demo | create-user | set-password"""

import argparse
import asyncio
import getpass
import os
import secrets
from typing import Any

from app import db
from app.config import get_settings
from app.security import TOKEN_TTL, hash_password, new_id
from app.services.seed import clone_seed

DEMO_ORG = "org_demo"
DEMO_EMAILS = {"therapist": "therapist@demo.signmind.test", "client": "client@demo.signmind.test"}


async def seed(conn: Any) -> None:
    async with conn.transaction():
        created = await conn.fetchval(
            "INSERT INTO organizations (id, name) VALUES ($1, 'SignMind demo')"
            " ON CONFLICT (id) DO NOTHING RETURNING id",
            DEMO_ORG,
        )
        if created is None:
            print("Already seeded. Run reset-demo first to start over.")
            return
        seeded = await clone_seed(conn, DEMO_ORG)
        ids = {"therapist": seeded.therapist_id, "client": seeded.client_user_id}
        for role, email in DEMO_EMAILS.items():
            password = secrets.token_urlsafe(12)
            await conn.execute(
                "UPDATE users SET email = $2, password_hash = $3 WHERE id = $1",
                ids[role],
                email,
                hash_password(password),
            )
            print(f"{role}: {email} / {password}  (shown once)")


COUNTED = (
    *("organizations", "users", "clients", "sessions", "utterances", "context_items"),
    *("summaries", "annotations", "meetings", "records", "reminders", "moments", "wants"),
)


async def show_database(conn: Any) -> None:
    """Which database this is and what it holds. Never prints the address, which has a password."""
    where = await conn.fetchval(
        "SELECT inet_server_addr() IS NULL OR host(inet_server_addr()) IN ('127.0.0.1', '::1')"
    )
    print("Connected to " + ("the local database" if where else "a remote database"))
    for table in COUNTED:
        print(f"  {table:<14}{await conn.fetchval(f'SELECT count(*) FROM {table}'):>7}")  # noqa: S608


async def reset_demo(conn: Any) -> None:
    result = await conn.execute("DELETE FROM organizations WHERE is_sandbox OR id = $1", DEMO_ORG)
    print(f"Removed {result.split()[-1]} demo organisations.")


def ask_password() -> str:
    password = os.environ.get("SIGNMIND_PASSWORD") or getpass.getpass("Password: ")
    if len(password) < 10:
        raise SystemExit("Use a password of at least 10 characters.")
    return password


async def set_password(conn: Any, args: argparse.Namespace) -> None:
    email = args.email.strip().lower()
    if not await conn.fetchval("SELECT 1 FROM users WHERE email = $1", email):
        raise SystemExit("No account has that email. Nothing was changed.")
    await conn.execute(
        "UPDATE users SET password_hash = $2 WHERE email = $1", email, hash_password(ask_password())
    )
    hours = TOKEN_TTL // 3600
    print(f"Password changed. Anyone already signed in stays signed in for up to {hours} hours.")


async def create_user(conn: Any, args: argparse.Namespace) -> None:
    password = ask_password()
    email = args.email.strip().lower()
    async with conn.transaction():
        await conn.execute(
            "INSERT INTO organizations (id, name) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING",
            args.org,
        )
        user_id = new_id("usr")
        created = await conn.fetchval(
            "INSERT INTO users (id, org_id, display_name, role, email, password_hash)"
            " VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (email) DO NOTHING RETURNING id",
            user_id,
            args.org,
            args.name,
            args.role,
            email,
            hash_password(password),
        )
        if created is None:
            raise SystemExit("An account with that email already exists. Nothing was changed.")
        if args.role == "client":
            client_id = new_id("cli")
            await conn.execute(
                "INSERT INTO clients (id, org_id, user_id, display_name) VALUES ($1, $2, $3, $4)",
                client_id,
                args.org,
                user_id,
                args.name,
            )
            for email in args.therapist:
                granted = await conn.fetchval(
                    "INSERT INTO client_access (client_id, user_id) SELECT $1, id FROM users"
                    " WHERE email = $2 AND org_id = $3 AND role = 'therapist' RETURNING user_id",
                    client_id,
                    email.strip().lower(),
                    args.org,
                )
                if granted is None:
                    raise SystemExit("No therapist with that email in this organisation.")
    print(f"Created {args.role} {user_id}")


async def run(args: argparse.Namespace) -> None:
    pool = await db.open_pool(get_settings().database_url or await db.embedded_url(), 2)
    try:
        async with pool.acquire() as conn:
            applied = await db.migrate(conn)
            if args.command == "migrate":
                print("Applied: " + (", ".join(applied) or "nothing, already up to date"))
            elif args.command == "database":
                await show_database(conn)
            elif args.command == "seed":
                await seed(conn)
            elif args.command == "reset-demo":
                await reset_demo(conn)
            elif args.command == "set-password":
                await set_password(conn, args)
            else:
                await create_user(conn, args)
    finally:
        await db.close_pool()


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("migrate", "database", "seed", "reset-demo"):
        commands.add_parser(name)
    user = commands.add_parser("create-user", help="password from SIGNMIND_PASSWORD or a prompt")
    user.add_argument("--org", required=True)
    user.add_argument("--role", required=True, choices=["therapist", "client"])
    user.add_argument("--email", required=True)
    user.add_argument("--name", required=True)
    user.add_argument(
        "--therapist", action="append", default=[], help="email of a therapist to give access"
    )
    commands.add_parser("set-password").add_argument("--email", required=True)
    asyncio.run(run(parser.parse_args()))


if __name__ == "__main__":
    main()
