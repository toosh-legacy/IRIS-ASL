"""Checks that this server can use Sign-Speak before anybody signs.

  python scripts/live_check.py

Put SIGN_SPEAK_API_KEY and the other live settings in .env first (docs/LIVE_RUN.md). It opens no
call and sends no video or sound, so by the published billing rules it costs nothing. It takes
about 15 seconds, most of it waiting for a client secret to expire. The key is never printed.
"""

from __future__ import annotations

import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sm

OFFICIAL = "https://api.sign-speak.com/v1"
SHORT_TTL_S = 10  # the shortest the API allows
NOT_AN_OFFER = "this is not a call offer"  # so that even a working secret cannot open a call
ADVICE = {
    "missing_api_key": "No key reached the service. Check SIGN_SPEAK_API_KEY in .env.",
    "invalid_api_key": "The key is mistyped, unknown or revoked. Keys for the older API do not "
    "work here. Create a secret key in the Sign-Speak dashboard and paste it again.",
    "wrong_key_type": "This is not a secret key. Use one that starts with s8k_sk_.",
    "insufficient_credits": "The account has no credits left. Add credits in the dashboard.",
    "account_suspended": "The account is suspended. Ask Sign-Speak why.",
    "quota_exceeded": "The key or account has used up its quota. Raise it in the dashboard.",
    "realtime_disabled": "This key may not open live sessions. Raise its live-session limit.",
    "beta_required": "The preview features are not switched on for this account. Ask Sign-Speak.",
    "unknown_beta": "Sign-Speak renamed or closed a preview feature. The code needs an update.",
    "model_not_available": "This account may not use that model. Ask Sign-Speak, or set "
    "SIGN_SPEAK_MODEL=iris.5.glance.",
    "invalid_model": "That model does not exist (any more). Set SIGN_SPEAK_MODEL=iris.5.glance.",
    "invalid_parameter": "Sign-Speak no longer accepts our settings. The code needs an update.",
    "rate_limited": "Too many requests. Wait a minute and run this again.",
    "overloaded": "Sign-Speak is busy. Run this again in a few minutes.",
    "internal_error": "Sign-Speak had a problem. Run this again in a few minutes.",
}


class Stop(Exception):
    """A step failed, and the later ones would only fail the same way."""


class Report:
    def __init__(self) -> None:
        self.hidden: list[str] = []
        self.counts = {"OK": 0, "WARN": 0, "FAIL": 0}

    def hide(self, value: str) -> None:
        if value:
            self.hidden.append(value)

    def line(self, mark: str, text: str) -> None:
        for value in self.hidden:
            text = text.replace(value, "[hidden]")
        self.counts[mark] += 1
        print(f"{mark:<5} {text}", flush=True)


def problem(res: Any) -> tuple[str, str]:
    """The error code and a sentence about it. The provider's own message is never shown."""
    try:
        code = str(res.json()["error"]["code"])
    except (ValueError, KeyError, TypeError):
        code = ""
    code = code if re.fullmatch(r"[a-z_]{1,40}", code) else "unknown"
    request_id = res.headers.get("request-id", "")
    quoted = f" (request {request_id})" if re.fullmatch(r"[A-Za-z0-9_-]{1,64}", request_id) else ""
    advice = ADVICE.get(code, "This answer is not in Sign-Speak's documentation.")
    return code, f"{advice} [{res.status_code} {code}]{quoted}"


def check_settings(report: Report) -> Any:
    from pydantic import ValidationError

    from app.config import Settings

    settings = Settings(app_mode="fixture", auth_mode="demo")  # readable even if live is not ready
    report.hide(settings.sign_speak_api_key)
    base = settings.sign_speak_base_url.rstrip("/")
    try:
        Settings(app_mode="live")
        report.line("OK", "The live settings are complete.")
    except ValidationError as error:
        why = "; ".join(str(e["msg"]).removeprefix("Value error, ") for e in error.errors())
        report.line("FAIL", f"The app would not start in live mode: {why}.")
    if base != OFFICIAL:
        report.line("WARN", f"Checking {base}, which is not the real Sign-Speak service.")
    if not re.match(r"https://|http://(localhost|127\.0\.0\.1)[:/]", base):
        report.line("FAIL", "SIGN_SPEAK_BASE_URL must start with https://. Nothing was sent.")
        raise Stop
    key = settings.sign_speak_api_key
    if not key:
        report.line("FAIL", "SIGN_SPEAK_API_KEY is empty. Put the secret key in .env.")
        raise Stop
    if not key.startswith("s8k_sk_"):
        report.line("FAIL", "SIGN_SPEAK_API_KEY is not a secret key: those start with s8k_sk_.")
        raise Stop
    report.line("OK", "A secret key is set. It will not be shown.")
    return settings


def with_key(settings: Any) -> dict[str, str]:
    """Only for the two server requests. Everything a browser would send uses a client secret."""
    return {"Authorization": f"Bearer {settings.sign_speak_api_key}"}


def check_models(report: Report, http: Any, settings: Any) -> None:
    res = http.get("/models", headers=with_key(settings))
    if res.status_code != 200:
        report.line("FAIL", "Sign-Speak refused the key. " + problem(res)[1])
        raise Stop
    report.line("OK", "Sign-Speak accepted the key.")
    try:
        models = {m["id"]: m for m in res.json()["data"]}
    except (ValueError, KeyError, TypeError):
        report.line("WARN", "The model list has an unexpected shape, so it was not checked.")
        return
    wanted = [settings.sign_speak_model]
    if settings.stt_provider == "sign-speak":
        wanted.append("asr.1")
    for name in wanted:
        model = models.get(name)
        if model is None:
            iris = ", ".join(sorted(m for m in models if m.startswith("iris"))) or "none"
            report.line("FAIL", f"{name} is not available to this key. Iris models: {iris}.")
        elif model.get("status") != "active" or model.get("realtime") is False:
            state = "not usable live" if model.get("realtime") is False else model.get("status")
            report.line("WARN", f"{name} is listed, but it is {state}.")
        else:
            report.line("OK", f"{name} is available to this key.")


def mint(report: Report, http: Any, settings: Any, modality: Any, ttl: int) -> str:
    """The same request the app makes for each live stream."""
    from pydantic import ValidationError

    from app.providers import iris

    session = iris.session_config(modality, settings.sign_speak_model)
    what = "signing" if modality == "slr" else "speech"
    headers = with_key(settings)
    if modality == "slr":
        headers["Sign-Speak-Beta"] = iris.BETA
    body = {"expires_after_seconds": ttl, "session": session}
    res = http.post("/realtime/client_secrets", json=body, headers=headers)
    if res.status_code != 201:
        report.line("FAIL", f"No client secret for {what}. " + problem(res)[1])
        raise Stop
    try:
        minted = iris._Minted.model_validate_json(res.content)
    except ValidationError:
        report.line("FAIL", f"The client secret for {what} has an unexpected shape.")
        raise Stop from None
    report.hide(minted.client_secret.value)
    left = minted.client_secret.expires_at - time.time()
    if ttl != SHORT_TTL_S:
        turn = any("turn" in str(server.get("urls")) for server in minted.ice_servers)
        relay = "with a relay server" if turn else "without a relay server"
        report.line("OK", f"Got a client secret for {what}, {relay}, valid for {left:.0f} s.")
        if not -5 <= left - ttl <= 5:
            report.line("WARN", f"We asked for {ttl} s. Is this computer's clock right?")
    return minted.client_secret.value


def knock(http: Any, secret: str, origin: str) -> Any:
    headers = {"Authorization": f"Bearer {secret}", "Origin": origin}
    headers["Content-Type"] = "application/sdp"
    return http.post("/realtime/calls", content=NOT_AN_OFFER, headers=headers)


def check_browser_access(report: Report, http: Any, origin: str, answer: Any) -> None:
    allowed = answer.headers.get("access-control-allow-origin", "")
    exposed = answer.headers.get("access-control-expose-headers", "").lower()
    if allowed not in ("*", origin):
        report.line("WARN", f"Browsers at {origin} may be refused: no cross-site permission seen.")
    elif "location" not in exposed and exposed != "*":
        report.line("WARN", "The call address may be hidden from browsers (Location not exposed).")
    else:
        report.line("OK", "Browsers may open calls and read the call's address.")
    refused = []
    for method in ("POST", "PATCH", "DELETE"):
        ask = {"Origin": origin, "Access-Control-Request-Method": method}
        ask["Access-Control-Request-Headers"] = "authorization,content-type"
        path = "/realtime/calls" + ("" if method == "POST" else "/call_check")
        res = http.request("OPTIONS", path, headers=ask)
        methods = res.headers.get("access-control-allow-methods", "")
        if res.status_code >= 300 or (method not in methods and "*" not in methods):
            refused.append(method)
    if refused:
        report.line("WARN", f"The browser's pre-check was refused for {', '.join(refused)}.")


def check_calls(report: Report, http: Any, settings: Any, secret: str) -> None:
    origin = settings.origins[0] if settings.origins else "http://localhost:3000"
    fresh = knock(http, secret, origin)
    code, why = problem(fresh)
    if fresh.status_code == 400:
        report.line(
            "OK", f"The call address knows the secret and refused our blank offer [{code}]."
        )
    else:
        report.line("WARN", f"A blank offer was not refused the documented way. {why}")
    check_browser_access(report, http, origin, fresh)
    print(f"      Waiting {SHORT_TTL_S} s for another secret to expire...", flush=True)
    stale = mint(report, http, settings, "slr", SHORT_TTL_S)
    time.sleep(SHORT_TTL_S + 2)
    expired = knock(http, stale, origin)
    if expired.status_code == 401:
        report.line("OK", "An expired client secret is refused.")
    else:
        code = problem(expired)[0]
        report.line("WARN", f"Could not confirm expiry: [{expired.status_code} {code}].")


def show_usage(report: Report, http: Any, settings: Any) -> None:
    """Reading it is free. Credits run out long before minutes do, and a call shows up late."""
    params = {"start_time": int(time.time()) - 30 * 86_400}
    try:
        rows = http.get("/usage", headers=with_key(settings), params=params).json()["data"]
        used = sum(row.get("credits") or 0 for row in rows)
        media = (r["input_seconds"] for r in rows if r.get("line") != "sign_activity_detection")
        minutes = sum(media) / 60
    except (ValueError, KeyError, TypeError):
        return  # nice to know, never a reason to stop
    report.line("OK", f"Used in 30 days: {used:.2f} credits, for {minutes:.1f} minutes of media.")


def main() -> int:
    import httpx

    report = Report()
    try:
        settings = check_settings(report)
        base = settings.sign_speak_base_url.rstrip("/")
        with httpx.Client(base_url=base, timeout=15) as http:
            check_models(report, http, settings)
            show_usage(report, http, settings)
            secret = mint(report, http, settings, "slr", 120)
            if settings.stt_provider == "sign-speak":
                mint(report, http, settings, "asr", 120)
            check_calls(report, http, settings, secret)
    except httpx.HTTPError as error:
        kind = type(error).__name__
        report.line("FAIL", f"Could not reach Sign-Speak ({kind}). Check the internet connection.")
    except Stop:
        pass
    failed, warned = report.counts["FAIL"], report.counts["WARN"]
    if failed:
        print("\nNot ready. Fix the FAIL lines above, then run this again.")
    else:
        notes = f" Read the {warned} WARN line(s) first." if warned else ""
        print(f"\nThe key works with SignMind.{notes} No call was opened and no video was sent.")
        print("This says nothing about recognition: for that, follow docs/LIVE_RUN.md.")
    return 1 if failed else 0


if __name__ == "__main__":
    if not sm.PY.exists():
        sys.exit("Run this first: python scripts/sm.py bootstrap")
    if Path(sys.prefix).resolve() != sm.PY.parent.parent.resolve():
        sys.exit(subprocess.run([str(sm.PY), __file__]).returncode)
    sys.path.insert(0, str(sm.API))
    sys.exit(main())
