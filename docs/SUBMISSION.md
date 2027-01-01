# Submission answers

For the form at [sign-speak.com/hackathon](https://www.sign-speak.com/hackathon). An entry is final once sent.
Closes **31 December 2026, 11:59 PM ET**. The prototype must stay free to try through 5 January 2027.

## Project name

SignMind

## Short description

SignMind is a video call for Deaf ASL signers and their therapists. IRIS 5 captions the signing live, and SignMind turns those words into a clear picture of each mood, why it changed, and a written summary, so the therapist never has to look away to take notes.

## What problem does it solve, and who is it for?

Signing needs your eyes. So does taking notes. When a hearing therapist looks down to write, they miss language, and the Deaf person across from them loses their attention.

SignMind is for Deaf ASL signers and their therapists. Both see live captions. The therapist also sees:
- A clock of the conversation. Each colored part is a moment, its mood and what it was about.
- Graphs of earlier visits: what keeps coming back, whether it is improving, and what the person still wants.
- A summary of the whole call, drafted when it ends, for the therapist to edit and approve.

So a therapist sees not just "she was upset", but "angry when her manager forgot the interpreter", and that it came up before.

Moods come only from what the person said, never from their face, because in ASL facial expression is grammar. SignMind does not diagnose, and supports an interpreter rather than replacing one. Patients shown are fictional. Testing with Deaf signers and clinicians is next.

## Which parts are new?

All of it. Sign language tools usually stop at the caption. SignMind starts there. We found no other app that turns live ASL recognition into mood insights and session notes for a therapist.

New on the Sign-Speak API:
- Live captions for both sides of a call: IRIS 5 for signing and ASR for speech, on one timeline
- Mood reading from signed words: the feeling stated and what it was about
- The session clock: the whole conversation in one picture, good and hard moments colored
- History graphs: the same person, place or problem linked across visits, progress over time, and open wants
- Automatic notes: the full transcript becomes a summary of moods, reasons and next steps, each tied to the lines behind it
- A "May be misread" mark when Sign-Speak's confidence is low
- A recorded AI signer, so anyone can try a live call without knowing ASL

Therapy note-takers listen to speech. SignMind gives Deaf patients the same support in their own language.

## Working prototype

Free, on Windows, Mac or Linux. Install Python 3.12+, Node.js 22+ and Git, then paste this one line in a terminal (PowerShell on Windows, python3 on Mac or Linux) with your Sign-Speak key:

git clone https://github.com/toosh-legacy/IRIS-ASL.git; cd IRIS-ASL; python scripts/sm.py demo --key YOUR_SIGN_SPEAK_KEY

Open the address it prints, normally http://localhost:3000. Press "Enter as a therapist", "Join call", "Join", and allow the camera and microphone. At "Captions on", ask "How was your week?" A recorded AI signer answers, captioned live. End the call to see the summary.

The first start takes a few minutes. Without --key it runs with simulated captions. Full steps are in the README.

## How is Sign-Speak's technology integrated?

Every insight in SignMind starts with Sign-Speak. Our server creates a short-lived client secret (/v1/realtime/client_secrets), and the browser streams video over WebRTC (/v1/realtime/calls). IRIS 5 (iris.5.view) reads the signing and asr.1 the therapist's speech.

What we do with what comes back:
- Caption text: shown to both people, then read for moods, causes and wants
- Tentative and final states: captions appear early, and only final words feed insights and notes
- Timestamps: place each moment on the session clock, so each mood sits beside what it was about
- Confidence: weak captions are marked "May be misread"
- Sign activity detection: starts and stops recognition by itself, so there is no button to press

Final captions power the rest: the clock, links to earlier visits, mood and progress graphs, open wants, search, and the summary of the whole transcript.

The AI signer in our demo was also made with Sign-Speak, and is captioned live.

## Technical verification

Public repository: https://github.com/toosh-legacy/IRIS-ASL

Where the integration is:
- services/api/app/providers/iris.py: client secrets, session settings and caption events
- apps/web/lib/recognition.ts: the browser's live WebRTC connection
- services/api/app/pipeline: how captions become moods, links, graphs and the session summary
- docs/PROVIDER_CONTRACT.md: what the live API returned in our tests, including its mistakes

To check it, run the line under "Working prototype" and hold a live call. The captions and insights appear as Sign-Speak answers. Our API usage should show real-time sessions with iris.5.view and asr.1. "python scripts/sm.py test" runs the automated tests.

## Code repository link

https://github.com/toosh-legacy/IRIS-ASL

## What worked well?

Short-lived client secrets made it simple to keep the API key off the browser. One real-time API covers both signing and speech, so both sides of a conversation share the same code. Tentative, finalizing and final states let captions appear early and settle in place. The public event schemas let us build and test before we had a key. The confidence score was useful: most good captions scored 0.95 or more, and the three under 0.9 were all wrong in ways that mattered.

## What should we improve?

- The same clip once came back as "hopeful" and another time as "hopeless". More stable results, or alternatives when the model is unsure, would matter most.
- Video with an odd height (854 x 481) was billed but returned no text and no error. Please return an error.
- Segment times count from the start of an utterance, and no event says when that was. A call-relative time would let apps line up signing with speech.
- Segment ids change when the text changes, so updating a caption in place takes extra work.
- Signing took about 4 to 8 seconds to first text in our tests, which is long in a conversation.

## Known gaps

- No Deaf signer, clinician or interpreter has reviewed it. Nobody has signed to it live: real calls used
  published videos and generated AI signers.
- Captions can be wrong in ways that matter. See [the first real calls](PROVIDER_CONTRACT.md#first-real-calls).
- Not tested: Safari video, real phones, screen readers, two separate networks, TURN.
- There is no hosted copy. The deploy files have never been run.
- One API process only. A restart loses captions that had not settled.
