import base64
import hashlib
import hmac
import json
import secrets
import time
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header

from app.config import get_settings
from app.db import pool
from app.errors import ApiException
from app.models.contracts import Role, User
from app.ratelimit import limiter

TOKEN_TTL = 12 * 3600
# Without SECRET_KEY (fixture demo only) tokens die with the process, as the live state does.
_EPHEMERAL_KEY = secrets.token_bytes(32)


@dataclass(frozen=True)
class AuthUser:
    id: str
    org_id: str
    display_name: str
    role: Role

    def public(self) -> User:
        return User(id=self.id, display_name=self.display_name, role=self.role)


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_urlsafe(16)}"


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(body: str) -> bytes:
    key = get_settings().secret_key.encode() or _EPHEMERAL_KEY
    return hmac.new(key, b"signmind.v1." + body.encode(), hashlib.sha256).digest()


def issue_token(user_id: str, ttl: int = TOKEN_TTL) -> str:
    body = _b64(json.dumps({"sub": user_id, "exp": int(time.time()) + ttl}).encode())
    return f"{body}.{_b64(_sign(body))}"


def read_token(token: str) -> tuple[str, int] | None:
    """(user id, expiry) for a valid unexpired token."""
    try:
        body, signature = token.split(".")
        if not hmac.compare_digest(_sign(body), _unb64(signature)):
            return None
        claims = json.loads(_unb64(body))
        subject, expiry = str(claims["sub"]), int(claims["exp"])
    except (ValueError, KeyError, TypeError):
        return None
    return (subject, expiry) if expiry > time.time() else None


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024 * 1024, dklen=32
    )


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${_b64(salt)}${_b64(_scrypt(password, salt))}"


_DUMMY_HASH = f"scrypt${_b64(bytes(16))}${_b64(bytes(32))}"


def verify_password(password: str, stored: str | None) -> bool:
    """Unknown accounts still pay for one hash, so timing does not reveal which emails exist."""
    _, salt, digest = (stored or _DUMMY_HASH).split("$")
    matches = hmac.compare_digest(_scrypt(password, _unb64(salt)), _unb64(digest))
    return matches and stored is not None


async def user_from_token(token: str) -> tuple[AuthUser, int] | None:
    claims = read_token(token)
    if claims is None:
        return None
    row = await pool().fetchrow(
        "SELECT u.id, u.org_id, u.display_name, u.role FROM users u"
        " JOIN organizations o ON o.id = u.org_id"
        " WHERE u.id = $1 AND (o.expires_at IS NULL OR o.expires_at > now())",
        claims[0],
    )
    return (AuthUser(**dict(row)), claims[1]) if row else None


async def require_user(authorization: Annotated[str, Header()] = "") -> AuthUser:
    scheme, _, token = authorization.partition(" ")
    found = await user_from_token(token.strip()) if scheme.lower() == "bearer" else None
    if found is None:
        raise ApiException(401, "unauthenticated", "Sign in to continue.")
    return found[0]


CurrentUser = Annotated[AuthUser, Depends(require_user)]


async def command_limit(user: CurrentUser) -> None:
    limiter.check("command", user.id, get_settings().commands_per_minute)
