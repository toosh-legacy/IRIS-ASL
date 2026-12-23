import asyncio
import contextlib
import importlib.util
import json
import os
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import asyncpg

from app.config import ROOT

MIGRATIONS = ROOT / "db" / "migrations"
MIGRATION_LOCK = 0x5167_4D49

_pool: asyncpg.Pool | None = None


def pool() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError("database pool is not open")
    return _pool


async def _init_connection(conn: asyncpg.Connection) -> None:
    await conn.set_type_codec(
        "jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog", format="text"
    )


def connection(url: str) -> dict[str, Any]:
    """How to reach a configured database. Anything that is not on this machine is encrypted."""
    parts = urlsplit(url)
    host = parts.hostname or ""
    if parts.port == 6543 and host.endswith("supabase.com"):
        raise RuntimeError(
            "DATABASE_URL uses Supabase's transaction pooler (port 6543), which does not support"
            " prepared statements. Copy the Session pooler address instead (port 5432)."
        )
    local = host in ("", "localhost", "127.0.0.1", "::1")
    return {"dsn": url} if local or "sslmode=" in parts.query else {"dsn": url, "ssl": "require"}


async def open_pool(url: str, size: int = 10) -> asyncpg.Pool:
    global _pool
    # command_timeout keeps a stuck query from holding a session lock forever.
    _pool = await asyncpg.create_pool(
        **connection(url), min_size=1, max_size=size, init=_init_connection, command_timeout=30
    )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        current, _pool = _pool, None
        await current.close()


async def migrate(conn: Any) -> list[str]:
    """Apply pending db/migrations files in order. Safe to run from several processes at once."""
    applied: list[str] = []
    async with conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock($1)", MIGRATION_LOCK)
        await conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            " name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        done = {r["name"] for r in await conn.fetch("SELECT name FROM schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name not in done:
                await conn.execute(path.read_text(encoding="utf-8"))
                await conn.execute("INSERT INTO schema_migrations (name) VALUES ($1)", path.name)
                applied.append(path.name)
    return applied


@contextlib.contextmanager
def _file_lock(path: Path) -> Iterator[None]:
    """Two processes starting the embedded server together would corrupt its port file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + 60
    while True:
        try:
            os.close(os.open(path, os.O_CREAT | os.O_EXCL))
            break
        except (FileExistsError, PermissionError):
            with contextlib.suppress(OSError):
                if time.time() - path.stat().st_mtime > 60:
                    path.unlink()
            if time.monotonic() > deadline:
                raise RuntimeError("the embedded database lock is stuck") from None
            time.sleep(0.1)
    try:
        yield
    finally:
        path.unlink(missing_ok=True)


def _start_embedded() -> str:
    spec = importlib.util.spec_from_file_location("localdb", ROOT / "scripts" / "localdb.py")
    if spec is None or spec.loader is None:
        raise RuntimeError("scripts/localdb.py is missing")
    localdb = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(localdb)
    with _file_lock(localdb.BASE / "start.lock"):
        return str(localdb.start())


async def embedded_url(database: str = "signmind") -> str:
    """Start or reuse the embedded PostgreSQL and make sure the database exists."""
    admin = await asyncio.to_thread(_start_embedded)
    conn = await asyncpg.connect(admin)
    try:
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", database):
            with contextlib.suppress(asyncpg.DuplicateDatabaseError, asyncpg.UniqueViolationError):
                await conn.execute(f'CREATE DATABASE "{database}"')
    finally:
        await conn.close()
    return admin.rsplit("/", 1)[0] + "/" + database
