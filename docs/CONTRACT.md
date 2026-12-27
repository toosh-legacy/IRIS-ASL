# SignMind internal contract (v1)

Authority for API, WebSocket and Python module boundaries. JSON shapes are named after the
interfaces in `apps/web/lib/types.ts`; the API mirrors them in `app/models/contracts.py`.
`SignMind_Coding_Agent_Handoff.md` is the product spec. If the two disagree, tell the lead.

## Decisions

- **No Docker.** Local Postgres 18 + pgvector comes from `scripts/localdb.py` (pip wheel).
- **Provider**: Sign-Speak `/v1` WebRTC. The browser holds the media connection using a short-lived
  client secret minted by our server, then relays data-channel events to us as `provider.event`.
  The handoff's flat `slr_*` names are the legacy API and are not used.
- **Spoken English captions** use the same provider's `asr` modality.
- **Auth**: HMAC-signed bearer token, kept in `sessionStorage` so two tabs can hold two roles.
  Never in a URL. `AUTH_MODE=demo` enables `/api/demo/launch`; `AUTH_MODE=password` disables it.
  `APP_MODE=live` refuses to boot with `AUTH_MODE=demo` unless `ALLOW_DEMO_AUTH_IN_LIVE=true`.
- **Demo sandboxes**: each demo launch clones the fictional seed into its own org (24 h expiry), so
  judges and parallel tests never share data.
- **Only the speaker** may confirm, correct, retract or delete their words. A therapist can ask for
  clarification, dismiss a relationship, annotate and summarise.
- **Live captions stay in memory.** A row reaches `utterances` only when the speaker confirms it and
  has `transcript_persistence`. It is retrievable only while that session's client also has
  `memory_retrieval` granted. During a session, related lines and the session graph also need the grant of
  that session. The client can change either for a past session.
- **Stop is sticky.** Whoever stops processing holds it; only that person can lift the hold.
  If both people stop, each lifts their own hold; the API reports one at a time.
- **Corrections** drop summary items citing the old text and return the summary to draft. Linked notes
  are kept but marked `source_withdrawn`. Delete, retract and consent withdrawal also blank the notes.
- **Signed search text** stays in the browser in live mode until the user reviews and submits it.
- **Graph is a projection**, computed on read from evidence. Only dismissals are stored.

## REST

All under `/api`, JSON, `Authorization: Bearer`. Errors are `ApiError` with a stable `code`.
401 no/invalid token. 404 for anything outside the caller's scope (never reveal existence).
403 `forbidden_role` when a member lacks the role. 409 state or revision conflict. 422 invalid. 429.

| Route | Who | Body -> Response |
|---|---|---|
| GET `/health` | public | `{status:"ok", database:bool, mode, auth_mode}` |
| GET `/config` | public | `{mode, demo_available, recognition:"fixture"\|"live"\|"unavailable", speech: same, ice_servers, context_engine, ranking_mode}` |
| POST `/demo/launch` | public, demo only, rate limited | `{}` -> `{session_id, client_id, therapist:{token,user}, client:{token,user}}` |
| POST `/auth/login` | public | `{email,password}` -> `{token,user}` |
| GET `/me` | any | `{user, clients: ClientRef[], waiting: client id[]}`; `waiting` have no sign-in of their own yet |
| POST `/clients` | therapist | `{display_name}` -> `ClientInvite {client, code, expires_at}`; 409 `too_many_clients` |
| POST `/clients/{id}/invite` | therapist | `{}` -> `ClientInvite`; the earlier link stops working; 409 `has_account` |
| POST `/invites/look` | public, rate limited | `{code}` -> `{display_name, therapist_name, needs_password}`; 404 `invite_unknown` for used, replaced, expired or made up |
| POST `/invites/accept` | public, rate limited | `{code, email?, password?}` -> `{token,user}`, once; both are required with `AUTH_MODE=password`; 409 `email_taken` |
| POST `/sessions` | therapist | `{client_id, label?}` -> `SessionState` |
| GET `/sessions/{id}` | member | `SessionState` |
| POST `/sessions/{id}/join` | member | `{session: SessionState, capabilities: string[]}` |
| POST `/sessions/{id}/consent` | member (own) | `{scopes: Partial<Record<Scope,bool>>}` -> `ConsentState` |
| POST `/sessions/{id}/recognition/start` | member (own stream) | `{}` -> `RecognitionStart`; 403 `consent_required`, 409 `held_by_other`, 409 `already_active`, 503 `provider_unavailable` |
| POST `/sessions/{id}/recognition/stop` | member | `{}` -> `SessionState`. Idempotent. Stops both streams, cancels jobs, sets the hold |
| POST `/sessions/{id}/recognition/call` | member (own stream) | `{stream_id, call_url}` so the server can hang up. Must be under the provider base URL |
| POST `/sessions/{id}/end` | therapist | `SessionState` |
| GET `/sessions/{id}/transcript` | member | `{transcripts: Transcript[]}` (memory + approved, by time) |
| WS `/sessions/{id}/events` | member | see below |
| PATCH `/utterances/{id}` | see Decisions | `{action:"confirm"\|"correct"\|"retract"\|"request_clarification", expected_revision, text?}` -> `Transcript`; 409 `stale_revision` |
| DELETE `/utterances/{id}` | speaker | 204, purges everything derived |
| GET `/sessions/{id}/related` `?utterance_id=` | therapist | `Retrieval` |
| POST `/sessions/{id}/related/dismiss` | therapist | `{from_utterance_id,to_utterance_id}` -> 204 |
| GET `/sessions/{id}/graph` | therapist | `Graph`, current session candidates + related approved history |
| GET `/clients/{id}/graph` `?topic=&session_id=&from=&to=` | therapist | `Graph`, approved only |
| GET `/clients/{id}/threads` | therapist | `Threads`: stated feelings by kind, and links between lines of different meetings. Suggestions, never causes |
| GET `/clients/{id}/story` | therapist | `Story`: a feeling per line (said, or suggested with reasons), named moments, four framework lenses, and wants. The therapist's own reading, not shown to the client |
| PUT/DELETE `/clients/{id}/moments/{utterance_id}` | therapist | name a line as a key moment, `{title}` -> 204 |
| PUT/DELETE `/clients/{id}/wants/{utterance_id}` | therapist | mark a line as something they want, `{title, met_by?}` -> 204; 422 if `met_by` was said earlier |
| PUT `/clients/{id}/tones/{utterance_id}` | therapist | keep or remove a suggested feeling, `{family, accepted}` -> 204 |
| GET `/sessions/{id}/reading` | therapist | `Reading`: the same engine over the call so far, live, off by default in the app. Never sent to the client |
| GET `/clients/{id}/sessions` | therapist or that client | `{sessions: SessionSummary[], next_cursor}` `?cursor=&limit=` |
| GET `/clients/{id}/evidence` | therapist or that client | `{evidence: Evidence[]}`; for the client `items` is always `[]` |
| GET `/clients/{id}/compare` `?topic=` | therapist | `{topic, entries: Evidence[]}` chronological, feelings only |
| POST `/clients/{id}/memory/search` | therapist or that client | `{query, source:"typed"\|"asl", confirmed:bool}` -> `Retrieval`; 422 `query_not_confirmed` |
| POST `/clients/{id}/memory/query-captures` | same | `{consent_live_processing:true}` -> `{capture_id, mode, credentials}` |
| GET / DELETE `/clients/{id}/memory/query-captures/{cid}` | creator | `{capture_id, state:"provisional"\|"settled", text}`; memory only, never an utterance |
| GET/POST `/sessions/{id}/annotations` | therapist | `{annotations}` / `{body, kind, utterance_id?}` -> `Annotation` |
| PATCH/DELETE `/annotations/{id}` | author | `{body}` -> `Annotation` / 204 |
| GET `/sessions/{id}/summary` | therapist | `Summary`, drafted from approved evidence if absent |
| PATCH `/sessions/{id}/summary` | therapist | `{items, status, expected_revision}` -> `Summary`; evidence items must cite approved ids |

Further codes: 409 `mode_mismatch`, `stopped`, `session_ended`, `not_settled`, `retracted`,
`stream_inactive`, `source_withdrawn`; 422 `invalid_call_url`, `text_required`, `unknown_utterance`,
`invalid_cursor`. `confirm` and `request_clarification` keep the revision; `correct` increments it
and counts as confirmed. `/recognition/call` returns 204.

### Portal

A `Meeting` is the calendar entry; it owns at most one session, opened by the first person to join.
A `PatientRecord` is a note, plan or prescription the therapist writes. The patient only ever receives
records with `published_at` set; everything else is absent from their responses, not flagged.

| Route | Who | Body / result |
|---|---|---|
| GET `/meetings` `?client_id=` | both | `{meetings: Meeting[]}`, oldest first, each with the records the caller may read |
| POST `/meetings` | therapist | `{client_id, title, starts_at, duration_min}` -> `Meeting`; `starts_at` needs a time zone |
| POST `/meetings/{id}/join` | both | `{session_id}`; from 15 minutes before; `too_early`, `meeting_over`, `meeting_cancelled`, `session_ended` |
| POST `/meetings/{id}/cancel` | therapist | `Meeting` |
| POST `/meetings/{id}/checkin` | patient | `{rating: 1-5 or null}`; the patient's own answer, never inferred |
| GET `/clients/{id}/records` | both | `{records: PatientRecord[]}`; published only for the patient |
| POST `/clients/{id}/records` | therapist | `{kind, title, body, publish, meeting_id?, session_id?}` |
| PATCH / DELETE `/records/{id}` | its author | `{title?, body?, publish?}` |
| GET `/reminders` `?client_id=` | both | `{reminders: Reminder[]}`; the caller's own only, never anyone else's |
| POST `/reminders` | both | `{title, due_at, client_id?}`; only a therapist may name a patient |
| PATCH / DELETE `/reminders/{id}` | its author | `{done}` / 204 |
| POST `/clients/{id}/ask` | therapist | `{question}` -> `AskAnswer`: a search with sources. It declines to assess, explain or advise |

## WebSocket

First frame `{type:"auth",token}` within 5 s, else close 4401; non-member 4404; bad origin 4403. A newer socket of the same person closes the older one with 4409, which must not reconnect by itself.
The server replies with `snapshot`, then `ServerEvent`s with an increasing `sequence`, counted
per role so that a patient cannot infer private therapist activity from it. Gaps are normal (replies
to another tab of the same person use numbers too), so the browser drops `sequence <= last` and never infers a loss; on reconnect it gets a new snapshot.
`context.updated`, `retrieval.updated`, `graph.updated` and `snapshot.therapist` go to the
therapist only. Frames over 64 KB or 40/s close the socket. `signal` is relayed to the other role.
The therapist is the *polite* WebRTC peer; the client makes the first offer after both send `ready`.

## Python modules

```
app/config.py           Settings (pydantic-settings), get_settings()                      [core]
app/db.py               pool(), migrate(); asyncpg                                        [core]
app/security.py         tokens, password hash, require_user dependency                    [core]
app/access.py           session_for(user, id), client_for(user, id) -> row or 404         [core]
app/models/contracts.py pydantic mirror of types.ts                                       [core]
app/live.py             LiveSession registry: transcripts, streams, hold, sequence,
                        sockets, broadcast(event, roles), jobs                            [core]
app/routers/*.py        sessions, consent, recognition, events, utterances, demo, auth,
                        annotations                                                       [core]
app/services/retention.py  persist_confirmed / purge_utterance / apply_consent_change     [core]
app/services/seed.py    clone_seed(conn, org_id) from fixtures/mock.json                  [core]
app/providers/*.py      iris.py, fixture.py, base.py; llm.py, embedding.py, meaning.py    [pipeline]
app/pipeline/reducer.py  phrase snapshots -> Transcript upserts                           [pipeline]
app/pipeline/extract.py  extraction + validation                                          [pipeline]
app/pipeline/retrieve.py scoped retrieval                                                 [pipeline]
app/pipeline/threads.py  feelings by kind, links between meetings; families.py: the kinds  [pipeline]
app/pipeline/graph.py    projection                                                       [pipeline]
app/pipeline/summary.py  draft builder                                                    [pipeline]
app/routers/memory.py    related, graph, search, query-captures, compare, evidence, summary [pipeline]
```

Signatures the two sides rely on (pipeline implements, core calls):

```python
# app/providers/base.py
@dataclass(frozen=True)
class Phrase:                       # normalized provider segment
    key: str                        # stable identity inside a stream
    text: str
    start_ms: int; end_ms: int      # relative to the stream start
    status: Literal["tentative", "finalizing", "final"]
class StreamHandle(Protocol):
    async def stop(self) -> None: ...            # idempotent; hangs up the provider side
class ProviderError(Exception): code: str; message: str   # message is safe to show

# app/providers/__init__.py
async def start_stream(role: Role, stream_id: str, emit: Emit) -> tuple[StreamHandle, LiveCredentials | None]
    # Emit = Callable[[ProviderUpdate], Awaitable[None]]; ProviderUpdate has
    # phrases: list[Phrase] | None, activity, state, code. Fixture emits by itself on a task.
def parse_browser_event(role: Role, stream_id: str, event: dict) -> ProviderUpdate | None
    # live mode: validates one relayed data-channel event; unknown types -> None

# app/pipeline/reducer.py
class StreamReducer:                # one per stream; pure, no I/O
    def __init__(self, session_id, stream_id, speaker, speaker_name, provider, offset_ms): ...
    def apply(self, phrases: list[Phrase]) -> list[Transcript]     # only changed ones, revision+1

# app/pipeline/extract.py
async def extract(text, utterance_id, revision, speaker, recent: list[str]) -> UtteranceContext
# app/pipeline/retrieve.py
async def retrieve(conn, *, org_id, client_id, exclude_session_id, exclude_utterance_id,
                   text, topic, user_id, limit=3) -> Retrieval
async def index_utterance(conn, utterance_id, revision, text, topic) -> None   # no-op if lexical
```

Core runs the job: settled/corrected *client* utterance -> debounce -> `extract` -> `retrieve` ->
broadcast to the therapist. Before publishing it re-checks revision, state, hold and consent.
Persisting stores the already-validated context items as `confirmed` alongside the utterance.
