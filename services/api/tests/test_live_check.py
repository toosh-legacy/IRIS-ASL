"""scripts/live_check.py against the stand-in provider, over real local HTTP."""

import os
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Iterator

import pytest
import uvicorn

from app.config import ROOT

sys.path.insert(0, str(ROOT / "scripts"))
from fake_sign_speak import KEY, Fake  # noqa: E402


@pytest.fixture(scope="module")
def service() -> Iterator[tuple[Fake, str]]:
    fake = Fake()
    sock = socket.create_server(("127.0.0.1", 0))
    server = uvicorn.Server(uvicorn.Config(fake.app(), log_level="error"))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.02)
    yield fake, f"http://127.0.0.1:{sock.getsockname()[1]}/v1"
    server.should_exit = True
    thread.join(10)


def check(url: str, **extra: str) -> tuple[int, str]:
    env = {**os.environ, "SIGN_SPEAK_BASE_URL": url, "SIGN_SPEAK_API_KEY": KEY, "APP_MODE": "live"}
    env |= {"AUTH_MODE": "password", "SECRET_KEY": "s" * 40, "STT_PROVIDER": "sign-speak"}
    cmd = [sys.executable, str(ROOT / "scripts" / "live_check.py")]
    done = subprocess.run(cmd, env=env | extra, capture_output=True, text=True)  # noqa: S603
    return done.returncode, done.stdout + done.stderr


def test_a_good_key_passes_without_opening_a_call_or_showing_a_secret(service) -> None:
    fake, url = service
    fake.reset()
    code, out = check(url)
    assert code == 0, out
    assert "An expired client secret is refused." in out
    assert "FAIL" not in out
    assert fake.calls == {}
    assert fake.problems == []
    assert not any(secret in out for secret in (KEY, *fake.secrets))
    assert {r["auth"] for r in fake.requests if "/calls" in r["path"]} <= {"", "s8k_cs_"}


@pytest.mark.parametrize(
    ("fault", "says"),
    [
        ({"mint": [{"code": "insufficient_credits"}]}, "no credits left"),
        ({"mint": [{"code": "beta_required"}]}, "preview features are not switched on"),
        ({"mint": [{"code": "realtime_disabled"}]}, "may not open live sessions"),
        ({"models": [{"code": "rate_limited"}]}, "Too many requests"),
    ],
)
def test_a_refusal_says_what_to_do(service, fault, says) -> None:
    fake, url = service
    fake.reset()
    fake.faults |= fault
    code, out = check(url)
    assert code == 1
    assert says in out
    assert "Not ready" in out


def test_a_wrong_key_is_named_but_not_shown(service) -> None:
    fake, url = service
    fake.reset()
    code, out = check(url, SIGN_SPEAK_API_KEY="s8k_sk_someone_elses")
    assert code == 1
    assert "mistyped, unknown or revoked" in out
    assert "someone_elses" not in out
    code, out = check(url, SIGN_SPEAK_API_KEY="s8k_admin_abc")
    assert code == 1
    assert "not a secret key" in out
    assert "admin_abc" not in out


def test_the_key_never_leaves_over_plain_http() -> None:
    code, out = check("http://example.invalid/v1")
    assert code == 1
    assert "Nothing was sent" in out
