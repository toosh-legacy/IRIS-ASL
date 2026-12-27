"""Tenant isolation and roles, checked on every route the app registers."""

import re

import pytest

from app.db import pool
from app.main import app
from app.security import issue_token

UNSCOPED = {"/health", "/config", "/demo/launch", "/auth/login", "/me"}
UNSCOPED |= {"/clients", "/invites/look", "/invites/accept"}  # see test_core_invites.py
UNSCOPED |= {"/reminders", "/reminders/{reminder_id}"}  # see test_reminders.py
S, C, U, A = "/sessions/{session_id}", "/clients/{client_id}", "/utterances/{u}", "/annotations/{a}"
MEETING, RECORD = "/meetings/{m}", "/records/{r}"
WHEN = "2099-01-01T10:00:00Z"
CAPTURE = f"{C}/memory/query-captures/{{q}}"
DISMISS = {"from_utterance_id": "{u}", "to_utterance_id": "{u}"}
SEARCH = {"query": "meeting", "source": "typed", "confirmed": True}

# (method, path, body, therapist only)
ROUTES = [
    ("POST", "/sessions", {"client_id": "{client_id}"}, True),
    ("GET", S, None, False),
    ("POST", f"{S}/join", {}, False),
    ("POST", f"{S}/consent", {"scopes": {"live_processing": True}}, False),
    ("POST", f"{S}/recognition/start", {}, False),
    ("POST", f"{S}/recognition/stop", {}, False),
    ("POST", f"{S}/recognition/call", {"stream_id": "x", "call_url": "https://x"}, False),
    ("POST", f"{S}/end", {}, True),
    ("GET", f"{S}/transcript", None, False),
    ("PATCH", U, {"action": "confirm", "expected_revision": 1}, False),
    ("DELETE", U, None, False),
    ("GET", f"{S}/related?utterance_id={{u}}", None, True),
    ("POST", f"{S}/related/dismiss", DISMISS, True),
    ("GET", f"{S}/graph", None, True),
    ("GET", f"{S}/reading", None, True),
    ("GET", f"{C}/graph", None, True),
    ("GET", f"{C}/threads", None, True),
    ("POST", f"{C}/invite", {}, True),
    ("GET", f"{C}/sessions", None, False),
    ("GET", f"{C}/evidence", None, False),
    ("GET", f"{C}/compare?topic=x", None, True),
    ("POST", f"{C}/memory/search", SEARCH, False),
    ("POST", f"{C}/memory/query-captures", {"consent_live_processing": True}, False),
    ("GET", CAPTURE, None, False),
    ("DELETE", CAPTURE, None, False),
    ("GET", f"{S}/annotations", None, True),
    ("POST", f"{S}/annotations", {"body": "x", "kind": "note"}, True),
    ("PATCH", A, {"body": "x"}, True),
    ("DELETE", A, None, True),
    ("GET", f"{S}/summary", None, True),
    ("PATCH", f"{S}/summary", {"items": [], "status": "draft", "expected_revision": 1}, True),
    ("GET", "/meetings?client_id={client_id}", None, False),
    ("POST", "/meetings", {"client_id": "{client_id}", "title": "x", "starts_at": WHEN}, True),
    ("POST", f"{MEETING}/join", {}, False),
    ("POST", f"{MEETING}/cancel", {}, True),
    ("POST", f"{MEETING}/checkin", {"rating": None}, False),
    ("GET", f"{C}/records", None, False),
    ("GET", f"{C}/story", None, True),
    ("PUT", f"{C}/moments/{{utterance_id}}", {"title": "x"}, True),
    ("DELETE", f"{C}/moments/{{utterance_id}}", None, True),
    ("PUT", f"{C}/wants/{{utterance_id}}", {"title": "x"}, True),
    ("DELETE", f"{C}/wants/{{utterance_id}}", None, True),
    ("PUT", f"{C}/tones/{{utterance_id}}", {"family": "sad", "accepted": True}, True),
    ("POST", f"{C}/records", {"kind": "plan", "title": "x", "body": "x"}, True),
    ("PATCH", RECORD, {"title": "x"}, True),
    ("DELETE", RECORD, None, True),
    ("POST", f"{C}/ask", {"question": "meeting"}, True),
]


def shape(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "{}", path.split("?")[0])


def test_route_table_is_complete() -> None:
    listed = {(method, shape(path)) for method, path, _, _ in ROUTES}
    actual = {
        (method.upper(), shape(path.removeprefix("/api")))
        for path, methods in app.openapi()["paths"].items()
        for method in methods
        if path.removeprefix("/api") not in UNSCOPED
    }
    assert actual == listed


@pytest.fixture
async def fill(demo):
    """Fills path parameters with ids that really exist in the demo sandbox."""
    note = await demo.therapist.post(
        f"/sessions/{demo.session_id}/annotations", {"body": "private note"}
    )
    values = {
        "session_id": demo.session_id,
        "client_id": demo.client_id,
        "a": note.json()["id"],
        "q": "unknown",
        "m": await pool().fetchval(
            "SELECT id FROM meetings WHERE session_id = $1", demo.session_id
        ),
        "r": await pool().fetchval(
            "SELECT id FROM records WHERE client_id = $1 AND published_at IS NOT NULL LIMIT 1",
            demo.client_id,
        ),
        "u": await pool().fetchval(
            "SELECT id FROM utterances WHERE client_id = $1 LIMIT 1", demo.client_id
        ),
    }

    def apply(value):
        if isinstance(value, dict):
            return {k: apply(v) for k, v in value.items()}
        if isinstance(value, str):
            for key, actual in values.items():
                value = value.replace("{" + key + "}", actual)
        return value

    return apply


async def test_outsiders_see_404_everywhere(http, demo, launch, fill) -> None:
    other = await launch()
    for method, path, body, _ in ROUTES:
        for outsider in (other.therapist, other.client):
            response = await outsider.call(method, fill(path), fill(body))
            assert response.status_code == 404, (method, path, outsider.user["role"])
        anonymous = await http.request(method, fill(path), json=fill(body))
        assert anonymous.status_code == 401, (method, path)
        assert anonymous.json()["error"]["code"] == "unauthenticated"


async def test_client_is_refused_every_therapist_route(demo, fill) -> None:
    for method, path, body, therapist_only in ROUTES:
        if therapist_only:
            response = await demo.client.call(method, fill(path), fill(body))
            # A note's existence is itself private, so the client gets 404 for it.
            assert response.status_code == (404 if path == A else 403), (method, path)
            assert "private note" not in response.text


async def test_org_membership_alone_is_not_enough(demo) -> None:
    org = await pool().fetchval("SELECT org_id FROM sessions WHERE id = $1", demo.session_id)
    colleague = f"colleague_{org}"
    await pool().execute(
        "INSERT INTO users (id, org_id, display_name, role)"
        " VALUES ($1, $2, 'Colleague', 'therapist')",
        colleague,
        org,
    )
    demo.therapist.token = issue_token(colleague)
    assert (await demo.therapist.get("/me")).json()["clients"] == []
    assert (await demo.therapist.get(f"/sessions/{demo.session_id}")).status_code == 404
    assert (await demo.therapist.get(f"/clients/{demo.client_id}/sessions")).status_code == 404


async def test_losing_client_access_closes_the_session(demo) -> None:
    await pool().execute("DELETE FROM client_access WHERE client_id = $1", demo.client_id)
    assert (await demo.therapist.get(f"/sessions/{demo.session_id}")).status_code == 404


async def test_client_sees_only_their_own_record(demo) -> None:
    clients = (await demo.therapist.get("/me")).json()["clients"]
    other = next(c["id"] for c in clients if c["id"] != demo.client_id)
    assert [c["id"] for c in (await demo.client.get("/me")).json()["clients"]] == [demo.client_id]
    assert (await demo.client.get(f"/clients/{other}/sessions")).status_code == 404
    assert (await demo.therapist.get(f"/clients/{other}/sessions")).status_code == 200


async def test_session_history_pages_and_hides_insights_from_client(demo) -> None:
    path = f"/clients/{demo.client_id}/sessions"
    await demo.therapist.post(f"/sessions/{demo.session_id}/annotations", {"body": "x"})
    seen, query = [], "?limit=3"
    while query:
        page = (await demo.therapist.get(path + query)).json()
        seen += page["sessions"]
        query = f"?limit=3&cursor={page['next_cursor']}" if page["next_cursor"] else ""
    assert [s["label"] for s in seen] == ["Session 4", "Session 3", "Session 2", "Session 1"]
    assert seen[0]["note_count"] == 1 and seen[2]["feelings"] == ["Excluded", "Happy"]
    own = (await demo.client.get(path)).json()["sessions"]
    assert all(s["feelings"] == [] and s["note_count"] == 0 for s in own)
    assert (await demo.therapist.get(f"{path}?cursor=junk")).status_code == 422


async def test_new_session_starts_without_consent(demo) -> None:
    state = (await demo.therapist.post("/sessions", {"client_id": demo.client_id})).json()
    assert state["label"] == "Session 5" and state["state"] == "open"
    assert len(state["consents"]) == 2
    assert not any(any(c["scopes"].values()) for c in state["consents"])
    assert (await demo.client.get(f"/sessions/{state['id']}")).status_code == 200


async def test_annotations(demo) -> None:
    base = f"/sessions/{demo.session_id}/annotations"
    note = (await demo.therapist.post(base, {"body": "first", "kind": "observation"})).json()
    assert note["author_name"] == demo.therapist.user["display_name"]
    edited = await demo.therapist.patch(f"/annotations/{note['id']}", {"body": "second"})
    assert edited.json()["body"] == "second"
    assert (await demo.therapist.post(base, {"body": "x", "utterance_id": "no"})).status_code == 422
    assert (await demo.therapist.delete(f"/annotations/{note['id']}")).status_code == 204
    assert (await demo.therapist.get(base)).json() == {"annotations": []}


async def test_a_browser_on_another_origin_can_use_every_verb_the_story_needs(http) -> None:
    """The web app and the API run on different ports, so every verb a route uses must preflight."""
    for method in ("PUT", "DELETE", "PATCH"):
        response = await http.options(
            "/clients/cli_x/moments/utt_x",
            headers={"origin": "http://localhost:3000", "access-control-request-method": method},
        )
        assert method in response.headers["access-control-allow-methods"], method
