# Build status

Updated 2026-12-23. Commands and results are in [TEST_RESULTS.md](TEST_RESULTS.md).
**Verified** means exercised by a test or a real run in fixture mode. **Stand-in only** means tested
against a fake provider, never the real service.

| Phase | Status | Notes |
|---|---|---|
| 1 Foundation, provider research | Verified | One-command start, no Docker. Provider facts in PROVIDER_CONTRACT.md |
| 2 Data, auth, consent, events | Verified | Every route is covered by tenant and role isolation tests |
| 3 Meeting, capture, captions | Verified in fixture mode; live **stand-in only** | Two-browser video, in-place captions, sticky stop |
| 4 Context engine | Verified with built-in rules; Claude engine **stand-in only** | One validator for both |
| 5 Memory, graph, search, summary | Verified; vector ranking with a fake embedder only | |
| 6 Accessibility, resilience, security | Verified in Chromium; journey also in Firefox and WebKit | axe on every page; see gaps |
| 7 Delivery | Docs, scripts, deploy files ready | Not hosted. The deploy files have never been run. CI runs on GitHub for every push |

## Required features

| Feature | Status |
|---|---|
| Sign-Speak IRIS 5 live ASL | Implemented to the published docs. **Blocked:** no key or signer |
| Meeting UI, two-way video | Verified |
| Spoken English captions | Fixture verified; live stand-in only |
| Emotional context engine | Verified |
| Evidence memory and EvidenceChain graph | Verified |
| Consent, stop, retention, deletion | Verified |
| Longitudinal comparison | Verified |
| Notes and source-linked summary | Verified |
| Signed memory search | Fixture verified; live stand-in only |
| Patient and therapist portals, calendar, published records, check-ins, patterns, search assistant | Verified. Added at the user's request; not in the handoff |
| Adding a patient and a one-time invitation link | Verified, with and without passwords. No email is sent: the therapist passes the link on |
| Signed interface prompts (stretch) | Excluded: needs qualified, consenting signers |

## External blockers

1. Sign-Speak API key, and reading the API terms at client.sign-speak.com.
2. Organizer's written answer on therapy-adjacent and hosted use.
3. A consenting adult signer, for the live check and the video.
4. Hosting account, domain and possibly a TURN server.
5. Review by Deaf signers and a qualified clinician or interpreter. None has happened.

## Known gaps

- Not tested: Safari video, real phones, screen readers, two separate networks, TURN.
- The rules engine misses some stated feelings (5 of 49 on locked fictional lines) and leaves
  them blank. It is an English rules engine over translated text.
- One API process only. A restart loses unconfirmed captions and stop holds.
- A forgotten password is replaced by an administrator with `sm.py set-password`, not from the app.
- Sign-in slows down guessing from one address, not a guess spread over many addresses.
- If a browser dies during a live signed search, that provider call ends only when the provider ends it.

## Earlier gate, 2026-12-22 (before the portal)

- Clean copy (tracked and unignored files only, warm package caches): `sm.py demo` installed, built and
  started in about 60 s on Windows.
- Scripted two-tab walkthrough at normal speed on that clean copy: consent, call, captions, sourced
  feeling, confirm, correct, stop, end, review, graph, history. No browser errors, and no new lines
  in the 8 s after stop. Images in [screenshots/](screenshots/) are newer: `e2e/rehearsal.spec.ts` follows DEMO.md step by step and takes them. The green picture is Chromium's
  fake camera.
