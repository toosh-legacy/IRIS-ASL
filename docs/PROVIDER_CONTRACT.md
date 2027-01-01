# Provider contract: Sign-Speak real time

Retrieved 2026-12-22 from public pages, without an account. Implementation:
`services/api/app/providers/iris.py`. See [the first real calls](#first-real-calls).
`scripts/fake_sign_speak.py` is a stand-in built from these pages, with a real WebRTC peer; it can only
prove that we follow the pages. `scripts/live_check.py` tests a real key without opening a call, and
[LIVE_RUN.md](LIVE_RUN.md) is the checklist for the first real run.

## Sources

| What | URL |
|---|---|
| Real-time guide | https://docs.sign-speak.com/guides/realtime.md |
| Client secret reference | https://docs.sign-speak.com/api-reference/realtime/create-a-client-secret-for-one-real-time-session.md |
| Start a call | https://docs.sign-speak.com/api-reference/realtime/start-a-webrtc-session-from-an-sdp-offer.md |
| Hang up a call | https://docs.sign-speak.com/api-reference/realtime/hang-up-a-real-time-session.md |
| Event schemas (public, no auth) | https://api.sign-speak.com/v1/asyncapi.json |
| Errors and retry rules | https://docs.sign-speak.com/guides/errors.md |
| Versioning and previews | https://docs.sign-speak.com/guides/versioning.md |
| Webhooks (not used: real time has none) | https://docs.sign-speak.com/guides/webhooks.md |
| Hackathon rules | https://www.sign-speak.com/hackathon/rules |

## First real calls

December 29, 2026, live mode, `iris.5.view` and `asr.1`. Published videos and generated avatars only: nobody
signed for this test. Through the whole app, except the weather clip.

| What was signed | What came back |
|---|---|
| CDC, "Parents Supporting Children" (public domain, a Certified Deaf Interpreter, no text in the picture). Transcript: "When parents and caregivers deal with COVID-19 calmly and confidently, they can provide the best support for their children." | "When parents and caregivers need to be calm and confident it can have a positive effect on their children." |
| National Weather Service, lightning safety (public domain, captions cropped away). "It can strike you before the rain begins and after it stops." | "There won't be any rain, but there can be lightning." |
| FEMA, crisis counseling. Its captions were in the picture, so this proves little. | The message, with the phone number |
| An acted session: an avatar signed four invented lines | All four usable in the first run |
| The same four clips again | "I felt hopeful" came back as "feeling hopeless", and "at my cousin's wedding" as "My dad came in" |

- **The same video can be captioned differently, even with the opposite feeling.** A caption is a guess at a
  translation, not a quote. It happened with hands frozen in the air
  between lines, and with hands at rest.
- **Settings compared** the same day on four avatar lines and one CDC sentence, twice each, hands at rest in
  between. Three setups of `iris.5.view`: as before (`balanced`, 15 frames a second) every feeling was right but the
  long sentence lost its parts; `patient` at 30 was as good on feelings, lost less, and scored highest, so the app
  uses it; without continuous mode long sentences were best, but "hopeful" became "hopeless" once. Ten captions a
  setup is a hint, not a benchmark. `iris.5.gaze` was not tried: Sign-Speak rates it equal on short sentences.
- **The score helps.** Good captions mostly scored 0.95 or more. The three under 0.9 were that "hopeless" (0.81),
  an invented detail (0.86) and a sentence with half its meaning gone (0.81). Below 0.9 the therapist sees "May be
  misread". Some wrong captions score high ("at my father's wedding", 0.99), so no mark is no promise.
- Speech was captioned word for word, about 1 s behind. Signing took about 4 to 8 s to first text.
- The speech clock did not move through silence, so speech is placed by when its first text arrived.
- A picture with an odd height (854 x 481, from a web video) was billed and gave no text and no error. At
  640 x 480 the same clip worked. Cameras have even sizes; check this first if captions stay empty.
- Cost, from the usage report that day: 0.0267 credits a second of recognized signing (1.6 a minute), the same
  for a second of avatar, and 0.02 a minute connected with sign activity detection.
- Signing stops counting when the hands go down. Held up, one utterance runs on and later lines start too early.

## Blockers

1. **Nobody has signed to it live yet.** The real calls used published videos and a generated avatar.
2. **The API terms at client.sign-speak.com are unread** (they need an account). Read them before
   any live use, especially retention and permitted use of video.
3. **Organizer permission: the project owner reports having it** (December 29, 2026). Keep it in writing. The public customer terms, section 5.1, exclude health
   diagnostic and medical emergency uses and limit use to personal non-commercial purposes. On its
   face that conflicts with a hosted app. SignMind is non-diagnostic and uses fictional
   content, but it is therapy-adjacent.

## Hackathon facts (from the rules page above)

- Submissions close Dec 31 2026, 11:59 PM ET. Judging is Jan 1-5 2027.
- The video is 3 minutes or less.
- Each registered entrant gets a $100 API credit.
- The prototype must be free to try through Jan 5 2027.
- Only work built during the submission period is scored.

## /v1 and the legacy API

The handoff's `slr_model`, `slr_continuous` and `use_sign_activity_detection` belong to the legacy
unversioned API. We use `/v1` only.

| Handoff / legacy | /v1 |
|---|---|
| `slr_model` | `session.slr.model` |
| `slr_continuous` | `session.slr.continuous`, preview header `slr-continuous` |
| `use_sign_activity_detection` | `session.slr.sign_activity_detection.enabled`, preview header `sign-activity-detection` |
| autotrigger defaults to true | `autotrigger` defaults to **false**; we set it to true |
| `prediction` | segment `text` |
| pose-frame `start` / `end` | segment `start` / `end`, in **seconds** |
| `is_finalizing`, `is_final` | segment `status`: `tentative`, `finalizing`, `final` |
| log-confidence | `confidence` on `slr.transcript.done`; relative, not a probability. The number is not shown or stored, only whether it is below 0.9 |

## Shapes we use

Mint, server only, once per stream:

```
POST https://api.sign-speak.com/v1/realtime/client_secrets
Authorization: Bearer <secret key>
Sign-Speak-Beta: slr-continuous, sign-activity-detection

{"expires_after_seconds": 120,
 "session": {"modalities": ["slr"],
             "slr": {"model": "iris.5.view", "continuous": true,
                     "eagerness": "patient", "fps": 30,
                     "sign_activity_detection": {"enabled": true, "autotrigger": true}}}}
```

Spoken captions (on unless `STT_PROVIDER=off`) use
`{"modalities": ["asr"], "asr": {"model": "asr.1"}}` and no preview header.

From the `201` we read `client_secret.value`, `client_secret.expires_at` and `ice_servers`. The
browser gets those and `calls_url`. It never gets the secret key.

The browser posts its SDP offer to `/v1/realtime/calls` with the client secret, audio section before
video, and a data channel named `sign-speak-events`. The `Location` header is the call URL, which it
reports to us. On stop the server sends `DELETE <call URL>` with the secret key. We accept only
`https://api.sign-speak.com/v1/realtime/calls/<id>`, because the key is sent there.

Events accepted from the browser relay (everything else is ignored):

| Event | Used for |
|---|---|
| `slr.transcript.delta` / `.done`, `asr.transcript.delta` / `.done` | `item_id`, `segments[].start/end/text/status` |
| `sign_activity_detection.activity` | `state`: `signing` or `idle`. Transport status only |
| `session.waiting` | state `starting`, code `provider_waiting` |
| `session.admitted` | state `active` |
| `session.ended` | `hung_up` is idle; other reasons are errors |
| `error` with `fatal: true` | state `error` |

Relayed events come from a participant's browser, so a modified browser could forge that person's own
captions. The server accepts events only for the sender's own stream, not the other person's.

**Identity.** The guide says a phrase keeps its segment `id` only "while its text and times stay the
same", so the id changes on every revision. We key a phrase by `item_id` plus its position.

**Time.** SLR segment times count from the start of the utterance, not of the call. No event gives
that start, so an item is placed by when its first text arrived. Those timestamps are approximate.
ASR times count from the start of the call's audio, which we take as `session.admitted`.

## Errors

| Provider code | Our code | Retried |
|---|---|---|
| no key configured, network failure | `provider_unavailable` | network only |
| `missing_api_key`, `invalid_api_key`, `wrong_key_type` | `provider_auth` | no |
| `insufficient_credits`, `account_suspended`, `quota_exceeded` | `provider_quota` | no |
| `invalid_parameter`, `invalid_model`, `unsupported_language`, `unknown_beta`, `beta_required`, `realtime_disabled`, `model_not_available`, `not_available` | `provider_config` | no |
| `rate_limited`, `overloaded` | `provider_busy` | yes |
| `too_many_waiting`, `waiting_timeout` | `provider_busy` | no |
| `session_expired` | `provider_session_ended` | no |
| `internal_error` | `provider_error` | yes |

At most 3 attempts with exponential backoff. `Retry-After` is honoured up to 5 seconds; a longer wait
is returned to the user as busy. Live mode never falls back to the fixture.

## Unverified

The code relies on each of these, and the pages do not settle them:

- An audio section offered as `inactive` is accepted. The guide only says the section must exist. We
  use it so that a signer's microphone is never sent.
- Browsers may read `Location` on the `201` (`Access-Control-Expose-Headers`), and may send `DELETE`
  with `keepalive` while a page unloads. `live_check.py` checks the first.
- `session.admitted` echoes `slr.sign_activity_detection.autotrigger`. If it does not, the browser also
  sends `slr.start`, and nothing says what that does with autotrigger on.
- A pause in signing ends the utterance with `slr.transcript.done` when continuous mode and
  autotrigger are both on.
- What happens to video sent while waiting for a slot. The guide says it "isn't processed", not that it
  is dropped. The browser sends it from Start, so the consent text covers it.
- Phrases keep their order and position within an item. We use the position as a phrase's identity.
- An utterance stays under 200 phrases and 64 KB, and events under 40 a second. Beyond that we drop
  the event or close our socket.
- A call id contains only letters, digits, `-` and `_`. Otherwise the server cannot hang up.
- ASR's zero point is the moment of `session.admitted`.
- Opening `/realtime/calls` with a body that is not SDP is refused before anything is billed.
- Whether both previews are enabled for a hackathon account, and which models it may use.
- Whether `POST /realtime/client_secrets` accepts `Idempotency-Key`. Its reference does not list the
  header, so we do not send it. Repeating a mint is harmless: an unused secret expires.
- Whether final text carries sentence punctuation. Lines settle at punctuation, at the end of the
  utterance, when the next one starts, or at 60 words.
- Real latency. The guide reports a 5.4 s median lock-in for `iris.5.view` on Sign-Speak's own
  benchmark. We saw about 4 to 8 s to first text in a few calls, which is not a benchmark.
- What Sign-Speak retains from a real-time session, and for how long.
- The account limit is 2 live sessions by default. One meeting with signing and speech uses both, so
  a second meeting would wait.

## Context model (optional, separate provider)

`LLM_API_KEY` in `.env` switches this on (`LLM_PROVIDER=off` keeps it off). It names events and sends settled client lines, plus up to four earlier lines, to OpenAI's Responses API
(`gpt-6-luna`, with `store: false`) or the Claude API (`claude-opus-5-6`); the key decides which. Without a key
nothing is sent. `gpt-6-luna` was tried on 40 fictional lines: all
answered, 2.2 s median, about $0.0002 a line. The Claude API has not been tried. The Claude
model requires 30-day data retention, so participants' consent must cover it. The Claude request enables
server-side fallback, so another Claude model may answer if the first declines. If the call fails, the
built-in rules answer and their items are marked `rules`.

`LLM_BUDGET_USD` (10 by default) is a total for this machine, not a monthly amount. Each request sets aside
its highest possible cost before it is sent, and is not sent if that would pass the limit; keywords then name
the events. The count is in `.local/ai_spend.sqlite`, at the list prices in `app/providers/budget.py`. Deleting
that file or using the key elsewhere is not seen by the app, so set a hard limit at the provider too.

This limit does not cover Sign-Speak. It bills recognized signing by the second, and sign activity detection
(which the app uses) for each connected minute. `scripts/live_check.py` shows the credits used. Limit that key
in its dashboard.
