# Test results

Run on 22 December 2026 on one Windows 11 machine: Python 3.13.7, Node 22.19, Chromium through
Playwright, embedded PostgreSQL 18 with pgvector. Everything below was observed in that run.

```sh
python scripts/sm.py test            # all suites in parallel, about a minute
python scripts/sm.py test e2e        # one suite; logs are in .local/run/test/
```

| Suite | What it runs | Result |
|---|---|---|
| python-lint | ruff on the API and scripts, mypy on the API | pass |
| web-lint | eslint, `next typegen`, `tsc --noEmit` | pass |
| pytest | API, pipeline and provider tests on throwaway databases | 220 passed |
| vitest | browser logic: call signalling, recognition, reducer, search capture | 50 passed |
| build | production build, then a scan of the bundle for secret names and values | pass |
| e2e | Playwright against the production build and a real API | 21 passed |

All six suites passed together in 48 seconds.

## Fixture mode, verified in a browser

Two separate browser contexts with fake cameras, one per role:

- The scripted path: consent, provisional then settled captions, "Relieved" reported "today" with its
  source, related history, correcting the misread line, graph update, confirm, note, end, review and
  summary approval. No line appeared twice and the unrelated client's vacation line never appeared.
- Video frames arrive on both sides, survive a reload, and the camera is released on Leave.
- Either person can stop captions, and only that person can restart them. Withdrawing consent
  mid-session stops both streams.
- The client's browser received no therapist-only event.
- A dropped socket recovers without duplicates. A blocked camera and an unreachable server are both
  explained on screen.
- A deleted line leaves both screens and the approved records, and its words are not in the API log.
- axe found no WCAG 2.2 A/AA violation on any page at desktop or 390 px width, and no page scrolls
  sideways at 390 px. Automated checks find only part of accessibility problems.

A further 24 adversarial scripts were run against the API: other tenants' ids, client access to
therapist routes, stop/start races, simultaneous corrections, confirm against delete, malformed and
oversized frames, injected text, and a full database text search after deletion. All passed on the last run.
They are not part of the repository; the pytest suite covers the same ground.

## Rules engine evaluation

`python -m tests.eval.run` in `services/api`. The cases are small, fictional and written by us, so
these numbers describe those cases, not accuracy on real conversation.

| Set | Feeling precision | Feeling recall |
|---|---|---|
| held out (16 lines) | 12/12 | 12/12 |
| fresh (12 lines) | 8/8 | 8/11 |

The rules miss some feelings rather than guess them. Retrieval on 8 held-out queries: 7/7 precision
at 3, 7/7 recall at 3, and nothing shown for the 2 queries with no match.

## Live mode: not verified

**No request has ever been sent to Sign-Speak.** There was no API key and no consenting signer, so
recognition quality, latency, quotas and the real event stream are all untested. What was tested:

- Server side, against a fake HTTP transport: minting, retries, error mapping, hang-up, and that the
  secret key only goes to a Sign-Speak call address.
- Browser side, against a local stand-in for the provider (`e2e/live-stub.spec.ts`): video only with
  no microphone audio, event relay, hang-up on stop and on reload, and a provider failure that is shown
  and never replaced with simulated captions.

## Also not tested

- Language-model extraction and embeddings (no keys). The defaults, rules and lexical ranking, were used.
- Two people on different networks, or any TURN server.
- Firefox, Safari, a physical phone, or a screen reader.
- The GitHub Actions workflow and the files in `deploy/`, which have never been run.
- Use by Deaf signers or clinicians.

## Known gaps

- If a tab dies without warning during a live signed search, our server cannot hang up that call. It
  ends when the provider ends it.
- An API restart loses captions that nobody confirmed. This is by design.
