from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Request

from app.config import get_settings
from app.db import pool
from app.errors import not_found
from app.models.contracts import AuthResult, Body, DemoLaunch, User
from app.ratelimit import limiter
from app.routers.auth import caller_ip
from app.security import issue_token, new_id
from app.services.seed import clone_seed

SANDBOX_TTL = timedelta(hours=24)

router = APIRouter()


class LaunchBody(Body):
    pass


@router.post("/demo/launch")
async def launch(request: Request, body: LaunchBody | None = None) -> DemoLaunch:
    settings = get_settings()
    if settings.auth_mode != "demo":
        raise not_found()
    limiter.check("demo", caller_ip(request), settings.demo_launch_per_minute)
    org_id = new_id("org")
    async with pool().acquire() as conn, conn.transaction():
        await conn.execute(
            "INSERT INTO organizations (id, name, is_sandbox, expires_at)"
            " VALUES ($1, 'Demo sandbox', true, $2)",
            org_id,
            datetime.now(UTC) + SANDBOX_TTL,
        )
        seeded = await clone_seed(conn, org_id)
        users = {
            r["id"]: User(**dict(r))
            for r in await conn.fetch(
                "SELECT id, display_name, role FROM users WHERE org_id = $1", org_id
            )
        }

    def sign_in(user_id: str) -> AuthResult:
        token = issue_token(user_id, int(SANDBOX_TTL.total_seconds()))
        return AuthResult(token=token, user=users[user_id])

    return DemoLaunch(
        session_id=seeded.session_id,
        client_id=seeded.client_id,
        therapist=sign_in(seeded.therapist_id),
        client=sign_in(seeded.client_user_id),
    )
