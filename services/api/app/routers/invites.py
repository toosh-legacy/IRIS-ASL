"""Adding patients, and the one-time links that let them in.

The code is in the link's fragment and in request bodies, never in a URL we receive, so it is not in
any access log. It works once, for a week, and a newer link replaces an older one.
"""

import asyncio
import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import asyncpg
from fastapi import APIRouter, Depends, Request

from app.access import client_for, require_role
from app.config import get_settings
from app.db import pool
from app.errors import ApiException
from app.models.contracts import (
    AuthResult,
    ClientBody,
    ClientInvite,
    ClientRef,
    InviteAcceptBody,
    InviteBody,
    InviteOffer,
)
from app.ratelimit import limiter
from app.routers.auth import caller_ip
from app.security import AuthUser, CurrentUser, command_limit, hash_password, issue_token, new_id
from app.services.retention import audit

INVITE_TTL = timedelta(days=7)
MAX_CLIENTS = 200

router = APIRouter()
command = Depends(command_limit)


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


async def _invite(conn: Any, user: AuthUser, client: ClientRef) -> ClientInvite:
    code, expires = secrets.token_urlsafe(24), datetime.now(UTC) + INVITE_TTL
    await conn.execute(
        "INSERT INTO invites (code_hash, client_id, invited_by, expires_at) VALUES ($1, $2, $3, $4)"
        " ON CONFLICT (client_id) DO UPDATE SET code_hash = excluded.code_hash,"
        " invited_by = excluded.invited_by, expires_at = excluded.expires_at, created_at = now()",
        _hash(code),
        client.id,
        user.id,
        expires,
    )
    await audit(conn, user.org_id, user.id, "client.invited", client.id)
    return ClientInvite(client=client, code=code, expires_at=expires)


@router.post("/clients", dependencies=[command])
async def add_client(body: ClientBody, user: CurrentUser) -> ClientInvite:
    require_role(user, "therapist")
    user_id, client = new_id("usr"), ClientRef(id=new_id("cli"), display_name=body.display_name)
    async with pool().acquire() as conn, conn.transaction():
        # Two requests at once must not both see room for one more.
        await conn.execute("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", user.id)
        held = await conn.fetchval("SELECT count(*) FROM client_access WHERE user_id = $1", user.id)
        if held >= MAX_CLIENTS:
            raise ApiException(409, "too_many_clients", "You can't add more patients here.")
        # The row exists before the sign-in does: words and consent need an owner.
        await conn.execute(
            "INSERT INTO users (id, org_id, display_name, role) VALUES ($1, $2, $3, 'client')",
            user_id,
            user.org_id,
            client.display_name,
        )
        await conn.execute(
            "INSERT INTO clients (id, org_id, user_id, display_name) VALUES ($1, $2, $3, $4)",
            client.id,
            user.org_id,
            user_id,
            client.display_name,
        )
        await conn.execute(
            "INSERT INTO client_access (client_id, user_id) VALUES ($1, $2)", client.id, user.id
        )
        await audit(conn, user.org_id, user.id, "client.added", client.id)
        return await _invite(conn, user, client)


@router.post("/clients/{client_id}/invite", dependencies=[command])
async def invite(client_id: str, user: CurrentUser) -> ClientInvite:
    client = await client_for(user, client_id, "therapist")
    async with pool().acquire() as conn, conn.transaction():
        account = await conn.fetchrow(
            "SELECT email FROM users WHERE id = $1 FOR UPDATE", client["user_id"]
        )
        if account is None:
            raise ApiException(409, "no_patient_user", "This patient can't be invited.")
        if account["email"]:
            raise ApiException(
                409, "has_account", f"{client['display_name']} already has a sign-in."
            )
        return await _invite(
            conn, user, ClientRef(id=client["id"], display_name=client["display_name"])
        )


async def _offer(conn: Any, request: Request, code: str) -> Any:
    limiter.check("invite", caller_ip(request), 30)
    row = await conn.fetchrow(
        "SELECT i.client_id, c.org_id, u.id AS user_id, u.email, u.display_name,"
        " t.display_name AS therapist_name"
        " FROM invites i JOIN clients c ON c.id = i.client_id JOIN users u ON u.id = c.user_id"
        " JOIN users t ON t.id = i.invited_by JOIN organizations o ON o.id = c.org_id"
        " WHERE i.code_hash = $1 AND i.expires_at > now()"
        " AND (o.expires_at IS NULL OR o.expires_at > now())"
        " FOR UPDATE OF i, u",
        _hash(code),
    )
    if row is None or row["email"]:
        raise ApiException(
            404, "invite_unknown", "This invitation has been used, replaced or has expired."
        )
    return row


def _needs_password() -> bool:
    return get_settings().auth_mode == "password"


@router.post("/invites/look")
async def look(body: InviteBody, request: Request) -> InviteOffer:
    row = await _offer(pool(), request, body.code)
    return InviteOffer(
        display_name=row["display_name"],
        therapist_name=row["therapist_name"],
        needs_password=_needs_password(),
    )


@router.post("/invites/accept")
async def accept(body: InviteAcceptBody, request: Request) -> AuthResult:
    stored = None
    if _needs_password():
        if not body.email or not body.password:
            raise ApiException(422, "invalid_request", "Enter an email and a password.")
        # Check the code before the slow hash, so made-up codes stay cheap to refuse.
        await _offer(pool(), request, body.code)
        stored = await asyncio.to_thread(hash_password, body.password)
    async with pool().acquire() as conn, conn.transaction():
        row = await _offer(conn, request, body.code)
        if stored and body.email:
            try:
                async with conn.transaction():
                    await conn.execute(
                        "UPDATE users SET email = $2, password_hash = $3 WHERE id = $1",
                        row["user_id"],
                        body.email.strip().lower(),
                        stored,
                    )
            except asyncpg.UniqueViolationError:
                raise ApiException(
                    409, "email_taken", "That email already has an account. Use another one."
                ) from None
        await conn.execute("DELETE FROM invites WHERE client_id = $1", row["client_id"])
        await audit(conn, row["org_id"], row["user_id"], "invite.accepted", row["client_id"])
    user = AuthUser(row["user_id"], row["org_id"], row["display_name"], "client")
    return AuthResult(token=issue_token(user.id), user=user.public())
