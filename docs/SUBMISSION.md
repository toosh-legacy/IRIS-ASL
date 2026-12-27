# Submission draft

Facts checked on 2026-12-22 against the [official rules](https://www.sign-speak.com/hackathon/rules).
Submissions close **31 December 2026, 11:59 PM ET**. The prototype must stay free to try through
5 January 2027. Entries cannot be edited after submitting. **Nothing has been submitted.**

**Project:** SignMind

**Pitch:** ASL-first video sessions that caption themselves and show the therapist, live, what the signer said
they feel and how it compares with every visit before.

**Problem and audience:** Signing needs visual attention, and so does note-taking. In a therapy-style
conversation, a hearing therapist who looks down to write misses language. SignMind is for Deaf ASL
signers and the therapists who work with them. The workflow is a hypothesis: it has not yet been
tested with Deaf signers or clinicians.

**What it does:** Two people meet by video. Captions start by themselves and both can see them. Beside the picture
the therapist sees the feeling the signer just stated, the call so far as a line, and past visits as a graph. Both have
a portal around a calendar: the patient joins calls, checks in, keeps reminders and reads what the therapist shares; the
therapist sees each person's story over time and can search it with an assistant.
It never infers emotion from appearance.

**How Sign-Speak is integrated (under 1000 characters):** The signer's browser opens a WebRTC call to
Sign-Speak `/v1` using a short-lived client secret minted by our server, so the API key is never
exposed. We use `iris.5.view` with continuous recognition and sign activity detection. Tentative,
finalizing and final segments update one caption line in place. Final lines feed grounded extraction,
retrieval of earlier lines, and the live insights. The same pipeline can caption spoken
English with `asr.1`. Activity detection is shown only as
connection status, never as emotion.

*Confirm this paragraph with a real live run before submitting. It describes code that has only been
tested against a local stand-in.*

**Which parts are new:** The first commit held only a one-line README. Everything else was built after it.
Check the commit dates fall inside 16 to 31 December 2026.

## Rubric map

| Criterion | Weight | Where to look |
|---|---:|---|
| Community impact | 30% | Built around the signer's view of the screen. Community feedback: none yet |
| Technical implementation | 25% | [Architecture](ARCHITECTURE.md), `python scripts/sm.py test` |
| Innovation | 20% | Live reading of signed conversation from words alone, beside a graph of every earlier visit |
| Accessibility and UX | 15% | Captions under the video, resizable text, labelled buttons, keyboard paths, graphs in text form |
| Presentation | 10% | [Demo script](DEMO.md) |

## Still needed from you

1. **Organizer's answer in writing.** The public customer terms (5.1) exclude health diagnostic use
   and limit use to personal, non-commercial purposes. Ask whether a hosted, fictional,
   non-diagnostic, therapy-style demo is allowed.
2. **Sign-Speak account:** register, accept the API terms after reading them, create a key.
3. **A live run** with a consenting adult signer.
4. **Hosting** that judges can reach, following [deploy/](../deploy/). WebRTC between networks may need TURN.
5. **Video** of 3 minutes or less, public or unlisted on YouTube or Vimeo.
6. **Feedback** from Deaf signers and, ideally, a Deaf clinician or mental health interpreter.
7. **Submit the form.**

## Known gaps

- The live path has only met a local stand-in, never Sign-Speak itself.
- Not tested: Safari video, real phones, screen readers, two separate networks, TURN.
- The built-in rules miss some stated feelings (5 of 49 on locked fictional lines) and leave them blank.
- One API process only. A restart loses captions that had not settled.
- The deploy files have never been run.
- No Deaf signer, clinician or interpreter has reviewed any of it.
