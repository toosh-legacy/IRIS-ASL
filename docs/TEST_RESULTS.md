# Test results

Run on 23 December 2026 on one Windows 11 machine: Python 3.13.7, Node 22.19, Chromium through
Playwright, embedded PostgreSQL 18 with pgvector. Everything below was observed in that run.

```sh
python scripts/sm.py test            # all suites in parallel, about a minute
python scripts/sm.py test e2e        # one suite; logs are in .local/run/test/
```

| Suite | What it runs | Result |
|---|---|---|
| python-lint | ruff on the API and scripts, mypy on the API | pass |
| web-lint | eslint, `next typegen`, `tsc --noEmit` | pass |
| pytest | API, pipeline and provider tests on throwaway databases | 360 passed |
| vitest | browser logic: call signalling, recognition, reducer, search capture | 61 passed |
| build | production build, then a scan of the bundle for secret names and values | pass |
| e2e | Playwright against the production build and a real API | 45 passed |

The six suites were run in two parts on the final code.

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
- The portal: two tabs enter by one button each and meet in the same call; a record reaches the patient
  only while it is published; a planned meeting appears for the patient, who checks in and joins;
  leaving ends captions at once; earlier sessions stay hidden until the signer allows them.
- GitHub runs the same suites on Windows and Linux. It found that the built-in database for Linux crashes when it
  compares vectors on a processor without AVX-512. The app now ranks by words there, and the one test that needs
  vectors is skipped on such a machine.
- The demo script in DEMO.md is followed step by step by a test, so it cannot drift from the app.
- Two tabs of one person: the newest holds the call and the older one can take it back.
- A therapist adds a patient, whose link works once and whose code appears in no address.
- axe found no WCAG 2.2 A/AA violation on any page at desktop or 390 px width, and no page scrolls
  sideways at 390 px, also with text at twice the size. Automated checks find only part of accessibility problems.

## Attack and reliability runs

Scripts against a real server, not kept in the repository. Each bug found has a regression test. Some runs
came before later fixes, so they describe the build of that hour.

| Area | Result |
|---|---|
| Authorization: 671 checks over every route and role | 0 wrong |
| Fuzzing: about 3,000 requests and 646 socket frames | 14 server errors before the fixes, none after |
| Races: joining, cancelling, publishing, deleting, stopping | No invariant broken |
| Private records: patient responses before and after private work | Identical |
| Search assistant: 131 requests for a judgement, written by us | 127 declined; the other 4 are treated as literal searches |
| Load: 25 sandboxes at once | 95% of requests under 83 ms, no lost lines |

## Browsers and devices

| Pair | Video both ways | Rest of the journey |
|---|---|---|
| Chromium and Firefox, in every combination | yes | pass |
| WebKit | not possible: Playwright's WebKit on Windows has no camera or WebRTC | pass |

Phone, landscape and tablet sizes, 400% zoom, keyboard only, high contrast and reduced motion were checked by
emulation, mostly in Chromium.

## Rules engine evaluation

`python -m tests.eval.run` in `services/api`. The cases are small, fictional and written by us, so
these numbers describe those cases, not accuracy on real conversation.

On the locked set, which the rules were not tuned on: stated feelings found 44/49, correct when given 44/46,
related lines found 10/20, and nothing shown when nothing fits 5/5. The rules leave a feeling blank more often than
they guess, and earlier related lines are missed about half the time. One known mistake is "New rule: every
sentence means I am angry", which is read as anger. The full table, and why to treat it as optimistic, is in
[the evaluation notes](../services/api/tests/eval/README.md).

## Live mode: not verified

**No request has ever been sent to Sign-Speak.** There was no API key and no consenting signer, so
recognition quality, latency, quotas and the real event stream are all untested. What was tested:

- Server side, against a fake HTTP transport: minting, retries, error mapping, hang-up, and that the
  secret key only goes to a Sign-Speak call address.
- Browser side, against a local stand-in for the provider (`e2e/live-stub.spec.ts`): video only with
  no microphone audio, event relay, hang-up on stop and on reload, and a provider failure that is shown
  and never replaced with simulated captions.

## Also not tested

- Language-model extraction and hosted embeddings (no keys). The defaults were used: rules for
  extraction, and the local sentence model for matching (measured in `services/api/tests/eval/README.md`).
- Two people on different networks, or any TURN server.
- Video in Safari, a physical phone, or a real screen reader.
- The files in `deploy/`, which have never been run.
- Use by Deaf signers or clinicians.

## Known gaps

- With the same person's call open in two tabs, the tabs compete and video can drop for several seconds.
- Guessing passwords from many addresses is not slowed. Sessions nobody ends stay in memory until a restart.
- If a tab dies without warning during a live signed search, our server cannot hang up that call. It
  ends when the provider ends it.
- An API restart loses captions that nobody confirmed. This is by design.
