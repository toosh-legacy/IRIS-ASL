"""A stand-in for Sign-Speak real time, for rehearsals. It recognizes nothing.

Built from the public /v1 reference and asyncapi.json (retrieved 2026-12-22). It can only prove
that SignMind follows those documents, not that the real service does. The WebRTC side needs
`aiortc`; without it, /realtime/calls checks secrets and offers but cannot answer one.
Control it through /_fake/*. Never point a deployment at it.

  python scripts/fake_sign_speak.py --port 8315 [--cert cert.pem --key key.pem]
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import secrets
import time
from contextlib import suppress
from typing import Any

import uvicorn
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

KEY = "s8k_sk_fake_for_rehearsal_only"
STATUS = {
    "invalid_parameter": 400, "invalid_model": 400, "unknown_beta": 400,
    "unsupported_language": 400, "invalid_content_type": 400, "invalid_sdp": 400,
    "missing_api_key": 401, "invalid_api_key": 401, "insufficient_credits": 402,
    "account_suspended": 402, "wrong_key_type": 403, "beta_required": 403,
    "realtime_disabled": 403, "model_not_available": 403, "not_found": 404, "rate_limited": 429,
    "quota_exceeded": 429, "too_many_waiting": 429, "internal_error": 500, "not_available": 501,
    "overloaded": 503,
}  # fmt: skip
MODELS = {
    "iris.5.glimpse": "slr", "iris.5.glance": "slr", "iris.5.view": "slr", "iris.5.gaze": "slr",
    "asr.1": "asr",
}  # fmt: skip
CONTINUOUS = {"iris.5.glance", "iris.5.view", "iris.5.gaze"}


class Refused(Exception):
    def __init__(self, code: str, param: str | None = None, retry_after: int | None = None):
        self.code, self.param, self.retry_after = code, param, retry_after


class Call:
    def __init__(self, fake: Fake, config: dict[str, Any], secret: str) -> None:
        self.id, self.fake = "call_" + secrets.token_hex(6), fake
        self.config, self.secret = config, secret
        self.status, self.ended_by, self.events = "waiting", "", []
        self.pc: Any = None
        self.channel: Any = None
        self.media: dict[str, int] = {}  # RTP bytes by section
        self.last_media_at = 0.0
        self.hung_up_at = 0.0

    def view(self) -> dict[str, Any]:
        return {
            "id": self.id, "status": self.status, "ended_by": self.ended_by, "media": self.media,
            "modalities": self.config["modalities"], "from_browser": self.events,
            "last_media_at": self.last_media_at, "hung_up_at": self.hung_up_at,
            "connection": self.pc.connectionState if self.pc else "",
        }  # fmt: skip

    def emit(self, kind: str, **fields: Any) -> None:
        event = {"type": kind, "event_id": "evt_" + secrets.token_hex(4), "client_event_id": None}
        self.fake.sent.append(event | fields)
        if self.channel and self.channel.readyState == "open":
            self.channel.send(json.dumps(event | fields))

    def session(self) -> dict[str, Any]:
        return {
            "id": self.id, "object": "realtime.session", "status": self.status,
            "created_at": int(time.time()), "expires_at": None, "config": self.config,
        }  # fmt: skip

    def opened(self, channel: Any) -> None:
        self.channel = channel
        channel.on("message", self.heard)
        self.emit("session.created", session=self.session())
        self.fake.admit()

    def heard(self, raw: str) -> None:
        event = json.loads(raw)
        self.events.append(event.get("type"))
        if not event.get("event_id") or not event.get("type"):
            self.fake.problems.append("client event without type or event_id")
        if self.status == "waiting":
            self.error("session_waiting", fatal=False)
        elif event.get("type") in ("slr.start", "slr.stop"):
            self.emit({"slr.start": "slr.started", "slr.stop": "slr.stopped"}[event["type"]])

    def error(self, code: str, fatal: bool) -> None:
        error = {"type": "api_error", "code": code, "message": f"fake {code}", "param": None}
        self.emit("error", error=error, fatal=fatal)

    async def end(self, reason: str, by: str) -> None:
        if self.status == "ended":
            return
        self.status, self.ended_by, self.hung_up_at = "ended", by, time.time()
        self.emit("session.ended", reason=reason)
        # Lingering proves the browser stops sending by itself, not because the far side left.
        await asyncio.sleep(max(0.3, self.fake.linger))  # let the last events out
        if self.pc:
            await self.pc.close()
        self.fake.admit()

    async def answer(self, sdp: str) -> str:
        from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription

        self.pc = pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
        pc.on("datachannel", self.opened)

        async def state() -> None:
            if pc.connectionState in ("closed", "failed") and self.status != "ended":
                self.status, self.ended_by = "ended", "peer"
                self.hung_up_at = time.time()
                self.fake.admit()

        pc.on("connectionstatechange", state)
        await pc.setRemoteDescription(RTCSessionDescription(sdp, "offer"))
        for index, item in enumerate(pc.getTransceivers()):
            self.count(item.receiver, f"{index}:{item.kind}")
        await pc.setLocalDescription(await pc.createAnswer())
        return pc.localDescription.sdp

    def count(self, receiver: Any, label: str) -> None:
        self.media[label] = 0

        async def counted(packet: Any, *args: Any, **kwargs: Any) -> None:
            self.media[label] += len(packet.payload)
            self.last_media_at = time.time()  # counted, then dropped: nothing is decoded or kept

        receiver._handle_rtp_packet = counted


class Fake:
    def __init__(self, key: str = KEY) -> None:
        self.key = key
        self.reset()

    def reset(self) -> None:
        self.secrets: dict[str, dict[str, Any]] = {}
        self.calls: dict[str, Call] = {}
        self.requests: list[dict[str, Any]] = []
        self.sent: list[dict[str, Any]] = []
        self.problems: list[str] = []
        self.faults: dict[str, list[Any]] = {"mint": [], "call": [], "models": [], "hangup": []}
        self.hold = False  # nobody is admitted
        self.linger = 0.0
        self.slots = 2
        self.ttl: int | None = None
        self.models = dict.fromkeys(MODELS, "active")

    def fault(self, where: str) -> None:
        if self.faults[where]:
            fault = self.faults[where].pop(0)
            raise Refused(fault["code"], fault.get("param"), fault.get("retry_after"))

    def admit(self) -> None:
        active = sum(c.status == "active" for c in self.calls.values())
        waiting = [c for c in self.calls.values() if c.status == "waiting" and c.channel]
        for position, call in enumerate(waiting):
            if not self.hold and active < self.slots:
                active += 1
                call.status = "active"
                call.emit("session.admitted", session=call.session())
            else:
                call.emit("session.waiting", session=call.session(), queue_position=position + 1)

    # --- HTTP ---

    def bearer(self, request: Request) -> str:
        return request.headers.get("authorization", "").removeprefix("Bearer ")

    def server_only(self, request: Request) -> None:
        key = self.bearer(request)
        if "origin" in request.headers:
            self.problems.append(f"a browser called {request.url.path}")
        if not key:
            raise Refused("missing_api_key")
        if key.startswith(("s8k_cs_", "s8k_admin_")):
            raise Refused("wrong_key_type")
        if key != self.key:
            raise Refused("invalid_api_key")

    async def list_models(self, request: Request) -> Response:
        self.server_only(request)
        self.fault("models")
        rows = [
            {"id": m, "object": "model", "modality": MODELS[m], "status": s, "realtime": True}
            for m, s in self.models.items()
        ]
        return JSONResponse({"object": "list", "data": rows, "has_more": False})

    async def mint(self, request: Request) -> Response:
        self.server_only(request)
        self.fault("mint")
        body = await request.json()
        ttl, session = body.get("expires_after_seconds", 60), body.get("session") or {}
        if type(ttl) is not int or not 10 <= ttl <= 600:
            raise Refused("invalid_parameter", "expires_after_seconds")
        beta = {b.strip() for b in request.headers.get("sign-speak-beta", "").split(",") if b}
        if beta - {"slr-continuous", "sign-activity-detection", "hotsign"}:
            raise Refused("unknown_beta")
        session.setdefault("modalities", ["slr"])
        for part, default in (("slr", "iris.5.glance"), ("asr", "asr.1")):
            if part in session["modalities"]:
                options = session.setdefault(part, {})
                model = options.setdefault("model", default)
                if MODELS.get(model) != part or self.models.get(model) == "retired":
                    raise Refused("invalid_model", f"session.{part}.model")
        slr = session.get("slr", {})
        for field, name in (
            ("continuous", "slr-continuous"),
            ("sign_activity_detection", "sign-activity-detection"),
        ):
            if slr.get(field):
                if name not in beta:
                    raise Refused("beta_required", f"session.slr.{field}")
                if slr["model"] not in CONTINUOUS:
                    raise Refused("invalid_parameter", "session.slr.model")
        value = "s8k_cs_" + secrets.token_hex(12)
        expires = time.time() + (self.ttl if self.ttl is not None else ttl)
        self.secrets[value] = {"expires": expires, "session": session, "used": False}
        return JSONResponse(
            {
                "id": "cs_" + secrets.token_hex(4), "object": "realtime.client_secret",
                "client_secret": {"value": value, "expires_at": int(expires)},
                "session": session, "ice_servers": [], "a_new_field": {"ignore": "me"},
            },
            201,
        )  # fmt: skip

    async def start(self, request: Request) -> Response:
        value, sdp = self.bearer(request), (await request.body()).decode()
        if value.startswith("s8k_sk_"):
            self.problems.append("a secret key was sent to /realtime/calls")
            raise Refused("wrong_key_type")
        minted = self.secrets.get(value)
        if minted is None or minted["used"] or minted["expires"] <= time.time():
            raise Refused("invalid_api_key")
        if request.headers.get("content-type") != "application/sdp":
            raise Refused("invalid_content_type")
        if not sdp.startswith("v=0"):
            raise Refused("invalid_sdp")
        self.fault("call")
        kinds = re.findall(r"^m=(\w+)", sdp, re.M)
        if kinds[:1] != ["audio"] or ("slr" in minted["session"]["modalities"]) != (
            kinds[1:2] == ["video"]
        ):
            self.problems.append(f"offer sections are {kinds}")
        minted["used"] = True
        call = Call(self, minted["session"], value)
        answer = await call.answer(sdp)
        self.calls[call.id] = call
        headers = {"Location": f"/v1/realtime/calls/{call.id}"}
        return Response(answer, 201, headers, "application/sdp")

    async def one_call(self, request: Request) -> Response:
        call = self.calls.get(request.path_params["call_id"])
        key = self.bearer(request)
        by = "server" if key == self.key else "browser"
        if by == "server" and "origin" in request.headers:
            self.problems.append("the secret key came from a browser")
        if by == "browser" and (call is None or key != call.secret or call.status == "ended"):
            raise Refused("invalid_api_key")
        if call is None or call.status == "ended":
            raise Refused("not_found")
        if request.method == "DELETE":
            if by == "server":
                self.fault("hangup")
            asyncio.get_running_loop().create_task(call.end("hung_up", by))
            return JSONResponse({"id": call.id, "deleted": True})
        if request.headers.get("content-type") != "application/trickle-ice-sdpfrag":
            raise Refused("invalid_content_type")
        await self.trickle(call, (await request.body()).decode())
        return Response(status_code=204)

    async def trickle(self, call: Call, fragment: str) -> None:
        from aiortc.sdp import candidate_from_sdp

        mid = None
        for line in fragment.splitlines():
            if line.startswith("a=mid:"):
                mid = line[6:]
            elif line.startswith("a=candidate:"):
                candidate = candidate_from_sdp(line[len("a=candidate:") :])
                candidate.sdpMid = mid
                with suppress(Exception):
                    await call.pc.addIceCandidate(candidate)

    # --- rehearsal controls ---

    async def control(self, request: Request) -> Response:
        if request.method == "GET":
            view = {"calls": [c.view() for c in self.calls.values()], "sent": self.sent}
            view |= {"problems": self.problems, "requests": self.requests, "now": time.time()}
            view["minted"] = len(self.secrets)
            return JSONResponse(view)
        body = await request.json()
        if body.pop("reset", False):
            for call in self.calls.values():
                if call.pc:
                    await call.pc.close()
            self.reset()
        open_calls = [c for c in self.calls.values() if c.status != "ended"]
        chosen = [c for c in open_calls if body.get("modality", "slr") in c.config["modalities"]]
        if event := body.pop("emit", None):
            for call in chosen:
                call.emit(event.pop("type"), **event)
        if raw := body.pop("raw", None):
            for call in chosen:
                call.channel.send(raw)
        if code := body.pop("fatal", None):
            reasons = {"session_expired": "expired", "internal_error": "worker_error"}
            for call in chosen:
                call.error(code, fatal=True)
                known = ("waiting_timeout", "quota_exceeded")
                reason = code if code in known else reasons.get(code, "quota_exceeded")
                await call.end(reason, "provider")
        if body.pop("drop", None):
            for call in chosen:
                call.status, call.ended_by = "ended", "dropped"
                await call.pc.close()
        for name in ("hold", "linger", "slots", "ttl", "faults", "models"):
            if name in body:
                value = body[name]
                setattr(self, name, {**getattr(self, name), **value} if name == "faults" else value)
        self.admit()
        return JSONResponse({"ok": True})

    def app(self) -> Starlette:
        def guarded(handler: Any) -> Any:
            async def endpoint(request: Request) -> Response:
                key = self.bearer(request)
                kind = "secret_key" if key == self.key else key[:7]
                record = {"method": request.method, "path": request.url.path, "auth": kind}
                record |= {"at": time.time(), "status": 0}
                self.requests.append(record)
                try:
                    response = await handler(request)
                except Refused as no:
                    error = {"type": "invalid_request_error", "code": no.code, "param": no.param}
                    error["message"] = f"fake {no.code}"
                    body = {"error": error, "request_id": "req_fake"}
                    response = JSONResponse(body, STATUS[no.code])
                    if no.retry_after is not None:
                        response.headers["Retry-After"] = str(no.retry_after)
                response.headers["request-id"] = "req_fake"
                record["status"] = response.status_code
                return response

            return endpoint

        cors = Middleware(
            CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
            expose_headers=["Location", "request-id"],
        )  # fmt: skip
        return Starlette(
            routes=[
                Route("/v1/models", guarded(self.list_models)),
                Route("/v1/realtime/client_secrets", guarded(self.mint), methods=["POST"]),
                Route("/v1/realtime/calls", guarded(self.start), methods=["POST"]),
                Route(
                    "/v1/realtime/calls/{call_id}",
                    guarded(self.one_call),
                    methods=["PATCH", "DELETE"],
                ),
                Route("/_fake/state", self.control, methods=["GET"]),
                Route("/_fake/control", self.control, methods=["POST"]),
            ],
            middleware=[cors],
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Fake Sign-Speak for rehearsals.")
    parser.add_argument("--port", type=int, default=8315)
    parser.add_argument("--cert")
    parser.add_argument("--key")
    args = parser.parse_args()
    tls = {"ssl_certfile": args.cert, "ssl_keyfile": args.key} if args.cert else {}
    uvicorn.run(Fake().app(), host="127.0.0.1", port=args.port, log_level="warning", **tls)
