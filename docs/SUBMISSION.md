# Submission draft

Facts checked on 2026-12-22 against the [official rules](https://www.sign-speak.com/hackathon/rules).
Submissions close **31 December 2026, 11:59 PM ET**. The prototype must stay free to try through
5 January 2027. Entries cannot be edited after submitting. **Nothing has been submitted.**

**Project:** SignMind

**Pitch:** ASL-first conversations with a memory the signer controls: every insight opens onto the
exact words it came from.

**Problem and audience:** Signing needs visual attention, and so does note-taking. In a therapy-style
conversation, a hearing therapist who looks down to write misses language. SignMind is for Deaf ASL
signers and the therapists who work with them. The workflow is a hypothesis: it has not yet been
tested with Deaf signers or clinicians.

**What it does:** Two people meet by video. Signing becomes captions both can see. A private sidebar
organises what the signer said, finds earlier approved lines on the same topic, and links them in an
evidence graph. Both have a portal with a shared calendar: the patient joins calls and reads what the
therapist publishes, and the therapist sees check-ins and stated feelings over time and can search the
history with a cited assistant. The signer confirms, corrects or deletes their own lines, and changes carry through.
It never infers emotion from appearance.

**How Sign-Speak is integrated (under 1000 characters):** The signer's browser opens a WebRTC call to
Sign-Speak `/v1` using a short-lived client secret minted by our server, so the API key is never
exposed. We use `iris.5.view` with continuous recognition and sign activity detection. Tentative,
finalizing and final segments update one caption line in place. Final lines feed grounded extraction,
retrieval of earlier approved records, and the evidence graph. The same pipeline can caption spoken
English with `asr.1` and accept a signed search of past sessions. Activity detection is shown only as
connection status, never as emotion.

*Confirm this paragraph with a real live run before submitting. It describes code that has only been
tested against a local stand-in.*

**Which parts are new:** The first commit held only a one-line README. Everything else was built after it.
Check the commit dates fall inside 16 to 31 December 2026.

## Rubric map

| Criterion | Weight | Where to look |
|---|---:|---|
| Community impact | 30% | Signer controls correction, storage, memory and stopping. Community feedback: none yet |
| Technical implementation | 25% | [Architecture](ARCHITECTURE.md), [test results](TEST_RESULTS.md) |
| Innovation | 20% | Correctable, source-linked memory of signed conversation |
| Accessibility and UX | 15% | Captions beside the video, resizable text, keyboard paths, list form of the graph |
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
