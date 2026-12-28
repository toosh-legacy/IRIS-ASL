import argparse
import time

import httpx
import pytest
from pydantic import ValidationError

from app import cli, db
from app.config import ROOT, Settings, get_settings
from app.live import registry
from app.security import hash_password, issue_token, read_token, verify_password
from tests.conftest import ORIGIN

LONG = "k" * 40


def settings(**values: object) -> Settings:
    return Settings(_env_file=None, **{"secret_key": "", **values})  # type: ignore[arg-type]


async def login(http: httpx.AsyncClient, email: str, password: str) -> httpx.Response:
    return await http.post("/auth/login", json={"email": email, "password": password})


def test_tokens_reject_tampering_and_expiry() -> None:
    token = issue_token("usr_1")
    assert read_token(token) is not None
    body, signature = token.split(".")
    for bad in ("", "x", "a.b", f"{body}x.{signature}", f"{body}.{signature[:-2]}", f"{token}.x"):
        assert read_token(bad) is None
    assert read_token("é.é") is None
    assert read_token(issue_token("usr_1", ttl=-1)) is None


def test_passwords() -> None:
    stored = hash_password("correct horse")
    assert "correct" not in stored
    assert verify_password("correct horse", stored)
    assert not verify_password("wrong", stored)
    assert not verify_password("", None)


def test_unsafe_configuration_refuses_to_boot(monkeypatch) -> None:
    monkeypatch.delenv("SECRET_KEY")
    settings()
    settings(app_mode="live", auth_mode="password", secret_key=LONG)
    settings(app_mode="live", allow_demo_auth_in_live=True, secret_key=LONG)
    for bad in (
        {"app_mode": "live", "secret_key": LONG},
        {"app_mode": "live", "auth_mode": "password"},
        {"auth_mode": "password", "secret_key": "short"},
        {"frontend_origin": "*"},
        {"fixture_speed": 0},
    ):
        with pytest.raises(ValidationError) as error:
            settings(**bad, llm_api_key="SECRET-MARKER")
        assert "SECRET-MARKER" not in str(error.value)


def test_env_example_boots_unchanged(monkeypatch) -> None:
    monkeypatch.delenv("SECRET_KEY")
    loaded = Settings(_env_file=ROOT / ".env.example")  # type: ignore[call-arg]
    assert loaded.secret_key == loaded.database_url == loaded.stun_urls == ""


async def test_password_login_and_cli_user(http, monkeypatch, capsys) -> None:
    monkeypatch.setenv("SIGNMIND_PASSWORD", "a-good-password")
    doctor = argparse.Namespace(
        org="org_cli", name="Doc", role="therapist", email="Doc@example.test", therapist=[]
    )
    patient = argparse.Namespace(
        org="org_cli",
        name="Pat",
        role="client",
        email="pat@example.test",
        therapist=["doc@example.test"],
    )
    async with db.pool().acquire() as conn:
        await cli.create_user(conn, doctor)
        await cli.create_user(conn, patient)
        with pytest.raises(SystemExit, match="already exists"):
            await cli.create_user(conn, argparse.Namespace(**{**vars(doctor), "org": "org_twice"}))
        assert not await conn.fetchval("SELECT 1 FROM organizations WHERE id = 'org_twice'")
    assert "a-good-password" not in capsys.readouterr().out
    response = await login(http, "doc@example.test", "a-good-password")
    assert response.status_code == 200
    token = response.json()["token"]
    me = (await http.get("/me", headers={"Authorization": f"Bearer {token}"})).json()
    assert [c["display_name"] for c in me["clients"]] == ["Pat"]

    wrong = await login(http, "doc@example.test", "nope")
    unknown = await login(http, "ghost@example.test", "nope")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


async def test_seed_is_idempotent_and_reset_spares_real_orgs(demo, capsys) -> None:
    socket = await demo.client.connect()
    async with db.pool().acquire() as conn:
        await conn.execute("INSERT INTO organizations (id, name) VALUES ('org_real', 'Real')")
        await cli.seed(conn)
        await cli.seed(conn)
        count = "SELECT count(*) FROM users WHERE org_id = $1"
        assert await conn.fetchval(count, cli.DEMO_ORG) == 3
        await cli.reset_demo(conn)
        left = {r["id"] for r in await conn.fetch("SELECT id FROM organizations")}
    assert "org_real" in left and cli.DEMO_ORG not in left
    assert "shown once" in capsys.readouterr().out
    assert (await demo.client.get("/me")).status_code == 401
    # A running API forgets live sessions whose organisation was deleted under it.
    await registry.sweep()
    assert await socket.closed() == 4401 and registry.get(demo.session_id) is None


async def test_login_is_rate_limited(http) -> None:
    codes = [(await login(http, "ghost@example.test", "x")).status_code for _ in range(11)]
    assert codes == [401] * 10 + [429]


async def test_demo_launch_limits_and_password_mode(http, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "demo_launch_per_minute", 1)
    assert (await http.post("/demo/launch", json={})).status_code == 200
    limited = await http.post("/demo/launch", json={})
    assert limited.status_code == 429 and limited.json()["error"]["code"] == "rate_limited"
    monkeypatch.setattr(get_settings(), "auth_mode", "password")
    assert (await http.post("/demo/launch", json={})).status_code == 404


async def test_commands_are_rate_limited_but_stop_is_not(demo, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "commands_per_minute", 1)
    path = f"/sessions/{demo.session_id}"
    assert (await demo.client.post(f"{path}/join")).status_code == 200
    assert (await demo.client.post(f"{path}/join")).status_code == 429
    assert (await demo.client.post(f"{path}/recognition/stop")).status_code == 200


async def test_health_and_config_are_public_and_plain(http) -> None:
    health = (await http.get("/health")).json()
    assert health == {"status": "ok", "database": True, "mode": "fixture", "auth_mode": "demo"}
    config = (await http.get("/config")).json()
    assert config["recognition"] == config["speech"] == "fixture"
    assert config["ranking_mode"] == "lexical"


async def test_errors_never_echo_input_or_internals(http, demo) -> None:
    marker = "SECRET-MARKER"
    responses = [
        await http.post("/auth/login", json={"email": marker, "password": [marker], marker: 1}),
        await http.post("/auth/login", content="{" + marker),
        await http.get(f"/nothing/{marker}"),
        await http.put("/health"),
        await demo.therapist.post("/sessions", {"client_id": f"{marker}\0"}),
        await demo.therapist.get(f"/sessions/{marker}%00"),
        await demo.therapist.get(f"/clients/{demo.client_id}/sessions?cursor=%00"),
        await http.get("/me", headers={"Authorization": f"Bearer {marker}"}),
        await http.post("/auth/login", content=b"x" * 600_000),
    ]
    assert [r.status_code for r in responses] == [422, 422, 404, 405, 422, 404, 404, 401, 413]
    for response in responses:
        assert set(response.json()) == {"error"}
        assert set(response.json()["error"]) == {"code", "message"}
        assert marker not in response.text


async def test_crash_is_sanitized_and_not_logged_verbatim(demo, monkeypatch, caplog) -> None:
    async def explode(*_: object, **__: object) -> None:
        raise RuntimeError("transcript text SECRET-MARKER")

    monkeypatch.setattr("app.routers.sessions.session_for", explode)
    response = await demo.client.get(f"/sessions/{demo.session_id}")
    assert response.status_code == 500 and response.json()["error"]["code"] == "internal_error"
    assert "SECRET-MARKER" not in response.text + caplog.text
    assert "RuntimeError" in caplog.text


async def test_security_headers_and_cors(http) -> None:
    allowed = await http.get("/health", headers={"Origin": ORIGIN})
    assert allowed.headers["access-control-allow-origin"] == ORIGIN
    assert allowed.headers["x-content-type-options"] == "nosniff"
    assert allowed.headers["cache-control"] == "no-store"
    other = await http.get("/health", headers={"Origin": "https://evil.test"})
    assert "access-control-allow-origin" not in other.headers


async def test_expired_sandbox_is_locked_out_and_deleted(demo) -> None:
    socket = await demo.client.connect()
    org = demo.live.org_id
    await db.pool().execute(
        "UPDATE organizations SET expires_at = now() - interval '1 second' WHERE id = $1", org
    )
    assert (await demo.client.get("/me")).status_code == 401
    await registry.sweep()
    assert await socket.closed() == 4401
    left = await db.pool().fetchval("SELECT count(*) FROM utterances WHERE org_id = $1", org)
    assert left == 0 and registry.get(demo.session_id) is None


async def test_ended_session_leaves_memory(demo) -> None:
    await demo.therapist.post(f"/sessions/{demo.session_id}/end")
    demo.live.expires_at = time.monotonic() - 1
    await registry.sweep()
    assert registry.get(demo.session_id) is None
    assert (await demo.client.get(f"/sessions/{demo.session_id}")).json()["state"] == "ended"


async def test_an_administrator_can_replace_a_forgotten_password(http, monkeypatch, capsys) -> None:
    lost = argparse.Namespace(
        org="org_lost", name="Lee", role="therapist", email="lee@example.test", therapist=[]
    )
    async with db.pool().acquire() as conn:
        monkeypatch.setenv("SIGNMIND_PASSWORD", "the-old-password")
        await cli.create_user(conn, lost)
        monkeypatch.setenv("SIGNMIND_PASSWORD", "the-new-password")
        await cli.set_password(conn, argparse.Namespace(email=" Lee@example.test"))
        with pytest.raises(SystemExit, match="No account"):
            await cli.set_password(conn, argparse.Namespace(email="nobody@example.test"))
    assert "new-password" not in capsys.readouterr().out
    assert (await login(http, "lee@example.test", "the-old-password")).status_code == 401
    assert (await login(http, "lee@example.test", "the-new-password")).status_code == 200
