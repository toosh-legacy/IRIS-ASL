"""The only way routes reach a session or client: scoped by org, client and membership.

Anything outside the caller's scope is a 404, so existence is never revealed.
"""

import asyncio
from dataclasses import dataclass
from typing import Annotated

import asyncpg
from fastapi import Depends, Header

from app.db import pool
from app.errors import ApiException, log_exception, not_found
from app.live import LiveSession, registry
from app.models.contracts import Role
from app.security import AuthUser, read_token, require_user

LOOKUP_S = 1.0  # how long captions may run on while a stop waits for the database


def require_role(user: AuthUser, role: Role | None) -> None:
    if role is not None and user.role != role:
        raise ApiException(403, "forbidden_role", "Your role cannot do this.")


async def session_for(user: AuthUser, session_id: str, role: Role | None = None) -> asyncpg.Record:
    row = await pool().fetchrow(
        """
        SELECT s.id, s.org_id, s.client_id, s.label, s.mode, s.state, s.started_at, s.ended_at,
               c.display_name AS client_name, c.user_id AS client_user_id
        FROM sessions s
        JOIN clients c ON c.id = s.client_id AND c.org_id = s.org_id
        JOIN session_members m ON m.session_id = s.id AND m.user_id = $2 AND m.role = $4
        WHERE s.id = $1 AND s.org_id = $3
          AND CASE WHEN $4 = 'client' THEN c.user_id = $2
              ELSE EXISTS (SELECT 1 FROM client_access a
                           WHERE a.client_id = s.client_id AND a.user_id = $2) END
        """,
        session_id,
        user.id,
        user.org_id,
        user.role,
    )
    if row is None:
        raise not_found()
    require_role(user, role)
    return row


async def client_for(user: AuthUser, client_id: str, role: Role | None = None) -> asyncpg.Record:
    row = await pool().fetchrow(
        """
        SELECT c.id, c.org_id, c.user_id, c.display_name FROM clients c
        WHERE c.id = $1 AND c.org_id = $3
          AND CASE WHEN $4 = 'client' THEN c.user_id = $2
              ELSE EXISTS (SELECT 1 FROM client_access a
                           WHERE a.client_id = c.id AND a.user_id = $2) END
        """,
        client_id,
        user.id,
        user.org_id,
        user.role,
    )
    if row is None:
        raise not_found()
    require_role(user, role)
    return row


@dataclass(frozen=True)
class Found:
    user: AuthUser
    live: LiveSession
    recorded: bool  # False when the database could not be reached


async def reach(session_id: str, authorization: Annotated[str, Header()] = "") -> Found:
    """The caller and their live session, for requests that must work without the database.

    If it is down, a valid token of someone who is in the session in this process is enough. Only
    use that to stop things.
    """
    try:
        async with asyncio.timeout(LOOKUP_S):
            user = await require_user(authorization)
            await session_for(user, session_id)
            return Found(user, await registry.open(session_id), True)
    except ApiException:
        raise
    except Exception as exc:
        claims = read_token(authorization.partition(" ")[2].strip())
        live = registry.get(session_id)
        member = live.members.get(claims[0]) if live and claims else None
        if live is None or member is None:
            raise
        log_exception("session lookup", exc)
        user = AuthUser(member.user_id, live.org_id, member.display_name, member.role)
        return Found(user, live, False)


Reached = Annotated[Found, Depends(reach)]
