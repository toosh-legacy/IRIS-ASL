import asyncio

from fastapi import APIRouter, Request

from app.config import LLM_MODELS, get_settings
from app.db import pool
from app.errors import ApiException
from app.models.contracts import AuthResult, ClientRef, LoginBody, Me
from app.providers.embedding import get_embedder
from app.ratelimit import limiter
from app.security import AuthUser, CurrentUser, issue_token, verify_password

router = APIRouter()


def caller_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post("/auth/login")
async def login(body: LoginBody, request: Request) -> AuthResult:
    email = body.email.strip().lower()
    address = caller_ip(request)
    limiter.check("login-ip", address, 20)
    # Per address, so a stranger's wrong guesses cannot lock the owner out of their own account.
    limiter.check("login-email", f"{address} {email}", 10)
    row = await pool().fetchrow(
        "SELECT id, org_id, display_name, role, password_hash FROM users WHERE email = $1", email
    )
    stored = row["password_hash"] if row else None
    if not await asyncio.to_thread(verify_password, body.password, stored) or row is None:
        raise ApiException(401, "invalid_credentials", "That email or password is not right.")
    user = AuthUser(row["id"], row["org_id"], row["display_name"], row["role"])
    return AuthResult(token=issue_token(user.id), user=user.public())


@router.get("/me")
async def me(user: CurrentUser) -> Me:
    rows = await pool().fetch(
        "SELECT c.id, c.display_name,"
        " (i.client_id IS NOT NULL OR ($4 AND u.email IS NULL)) AS waiting"
        " FROM clients c LEFT JOIN users u ON u.id = c.user_id"
        " LEFT JOIN invites i ON i.client_id = c.id WHERE c.org_id = $1 AND CASE WHEN $3 = 'client'"
        " THEN c.user_id = $2 ELSE EXISTS (SELECT 1 FROM client_access a"
        " WHERE a.client_id = c.id AND a.user_id = $2) END ORDER BY c.display_name",
        user.org_id,
        user.id,
        user.role,
        get_settings().auth_mode == "password",
    )
    return Me(
        user=user.public(),
        clients=[ClientRef(id=r["id"], display_name=r["display_name"]) for r in rows],
        waiting=[r["id"] for r in rows if r["waiting"]] if user.role == "therapist" else [],
    )


@router.get("/health")
async def health() -> dict[str, str | bool]:
    settings = get_settings()
    try:
        database = await asyncio.wait_for(pool().fetchval("SELECT 1"), 2) == 1
    except Exception:
        database = False
    return {
        "status": "ok",
        "database": database,
        "mode": settings.app_mode,
        "auth_mode": settings.auth_mode,
    }


@router.get("/config")
async def config() -> dict[str, object]:
    settings = get_settings()

    def availability(ready: bool) -> str:
        if settings.app_mode == "fixture":
            return "fixture"
        return "live" if ready else "unavailable"

    key = bool(settings.sign_speak_api_key)
    model = settings.llm_provider in LLM_MODELS and bool(settings.llm_api_key)
    vectors = get_embedder() is not None
    return {
        "mode": settings.app_mode,
        "demo_available": settings.auth_mode == "demo",
        "recognition": availability(key),
        "speech": availability(key and settings.stt_provider == "sign-speak"),
        "ice_servers": settings.ice_servers,
        "context_engine": "model" if model else "rules",
        "ranking_mode": "hybrid_vector" if vectors else "lexical",
    }
