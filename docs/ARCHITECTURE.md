# Architecture

```mermaid
flowchart LR
  subgraph Signer browser
    CAM[Camera] --> RTC1[Peer video]
    CAM --> SS[Sign-Speak call]
  end
  subgraph Therapist browser
    TV[Peer video]
    SB[Private sidebar]
  end
  RTC1 <-->|WebRTC, direct| TV
  SS <-->|WebRTC + short-lived secret| IRIS[IRIS 5]
  SS -->|relayed phrase events| API
  FX[Fixture player] --> API
  subgraph API[FastAPI, one process]
    RED[Phrase reducer] --> CAP[Captions, both roles]
    RED -->|settled client line| EX[Extract + validate]
    EX --> RET[Scoped retrieval]
    RET --> GR[Graph projection]
  end
  CAP --> TV
  EX --> SB
  RET --> SB
  GR --> SB
  API <--> PG[(PostgreSQL + pgvector)]
```

**Captions never wait for analysis.** The reducer turns provider snapshots into in-place updates of
stable lines and broadcasts them at once. Extraction and retrieval run as cancellable jobs keyed by
line and revision. Before publishing, a job re-checks revision, consent and whether anyone pressed
stop, so late results are dropped.

**One validator for every extractor.** Built-in rules and the optional Claude engine both produce
candidate items. Each must quote an exact substring of the line, have a known kind, and be about the
signer to count as a reported feeling. Anything else is dropped or marked as needing clarification.
Transcript text is treated as data, never as instructions.

**Retrieval filters first, ranks second.** SQL limits rows to one organisation, one client, confirmed
lines, and sessions whose client currently allows saving and reuse. Ranking only ever sees those rows. It is a hybrid:
closeness in meaning from a sentence model on this machine, raised a little by shared words and by a
shared topic. Without the model, words and topic decide alone. If nothing is relevant, nothing is shown.

**Feelings are threaded across meetings** (`pipeline/threads.py`). Stated feelings are grouped into 11
kinds based on GoEmotions (`families.py`), so "ignored" and "lonely" appear as one thread. Two lines of
different meetings are linked when they are about the same matter and the feeling came back or turned
around. A line such as "I felt lost for most of it" is read with the line before it, and both are shown.
Links cite their lines, can be dismissed, and never claim a cause. The model's cache holds hashes and
numbers in memory only.

**The graph is a view, not a store.** It is computed from evidence on read, so a correction or
deletion cannot leave a stale node behind. Only a person's dismissals are stored.

**Foreign keys carry the privacy rules.** Vectors and context items reference `(utterance, revision)`
and cascade on delete. A vector for an old revision cannot exist.

## Trust boundaries

| Boundary | Control |
|---|---|
| Browser to API | Signed bearer token, membership checked per request, role never taken from the client |
| Therapist to client data | Per-event role filter on the server; client connections never carry insights |
| Between clients and organisations | Composite foreign keys plus scoped queries; outsiders get 404 |
| API to Sign-Speak | Secret key stays on the server; browser gets a short-lived, single-call secret |
| Relayed captions | A modified browser could forge that person's *own* captions, not the other person's |

## Deviations from the handoff

| Handoff | Built | Why |
|---|---|---|
| Docker Compose | Embedded PostgreSQL from a pip wheel | Requested: no Docker |
| `slr_model`, `slr_continuous` | `/v1` nested session fields | The flat names are the legacy API |
| `graph_nodes`, `graph_edges` tables | Projection on read | Allowed by the handoff; no stale graph |
| Fixed vector dimension | Untyped vector, checked per row, exact scan | Follows whichever model is configured |

## Limits

One API process: live captions, sockets and stop holds are in memory. A restart keeps consent and
saved lines but loses unconfirmed captions. Tokens are kept in `sessionStorage` so one browser can
show both roles; a production build should use an identity provider.
