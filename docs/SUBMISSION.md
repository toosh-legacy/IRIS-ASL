# Submission answers

For the form at [sign-speak.com/hackathon](https://www.sign-speak.com/hackathon). An entry is final once sent.
Closes **31 December 2026, 11:59 PM ET**. The prototype must stay free to try through 5 January 2027.

## Project name

SignMind

## Short description

SignMind is a video call for Deaf ASL signers and their therapists. IRIS 5 captions the signing live, and the therapist sees what the signer said they feel, what it was about, and when it came up in earlier visits, without looking away to take notes.

## What problem does it solve, and who is it for?

Signing needs your eyes. So does taking notes. When a hearing therapist looks down to write, they miss language, and the Deaf person across from them loses their attention.

SignMind is for Deaf ASL signers and the therapists who work with them. Captions start by themselves and both people see them. Beside the video, the therapist sees the feeling the signer stated, what it was about, and when the same person or problem came up before. After the call, the therapist edits a drafted summary and chooses which notes to share with the patient.

Insights come only from the words. SignMind never guesses emotion from a face, body or signing speed, which matters in ASL because facial expression is grammar. It does not diagnose, and it supports a qualified interpreter rather than replacing one.

This is a prototype with fictional patients. Deaf signers and clinicians have not tested it yet, and that is the next step.

## Which parts are new?

It is all new. The repository's first commit, on December 22, 2026, held only a one-line README, and the commit history shows everything built after it.

Built on the Sign-Speak API: live ASL captions in a two-person video call, spoken English captions beside them on one timeline, a "May be misread" mark on low-scoring captions, and a recorded AI signer, made with Sign-Speak, that lets one person show the live app.

Built on top of those captions: stated feelings with what each was about, a clock view of the call, links to the same matter in earlier visits, progress and open-wants graphs, an editable session summary, and separate patient and therapist portals with a calendar, reminders and sharing.

It uses standard open-source tools (Next.js, FastAPI, PostgreSQL, and a small open embedding model), and OpenAI can optionally name what a feeling was about.

## Working prototype

Install steps, free, for Windows, Mac or Linux. Needs Python 3.12+, Node.js 22+, Git and a Sign-Speak API key.

1. git clone -b demo-recorded-patient https://github.com/toosh-legacy/IRIS-ASL.git
2. cd IRIS-ASL
3. Copy .env.example to .env and set SIGN_SPEAK_API_KEY
4. python scripts/sm.py demo --recorded   (python3 on Mac or Linux)
5. Open the address it prints, press "Enter as a therapist", "Join call", "Join", and allow the camera and microphone.
6. When it says "Captions on", ask "How was your week?" A recorded AI signer answers, and Sign-Speak captions both of you live.

The first start takes a few minutes. To try again, press "Start over with a fresh demo" on the front page. No key? "python scripts/sm.py demo" runs with simulated captions and no signer video.

## How is Sign-Speak's technology integrated?

IRIS 5 is the input to the app: every live insight starts from its captions.

Our server calls POST /v1/realtime/client_secrets for a short-lived secret, so the API key never reaches the browser. The browser then opens a WebRTC call with POST /v1/realtime/calls, sends the signer's video, and receives captions on the sign-speak-events data channel. The server ends the call with DELETE.

Signing uses iris.5.view with continuous recognition and sign activity detection, at 30 fps with "patient" eagerness. Speech uses asr.1 in a second session.

Tentative, finalizing and final segments update one caption in place. Final lines are saved and feed the feelings, the links to earlier visits and the summary. We use the confidence score to mark weak captions "May be misread". Activity detection only starts and stops recognition. It is never read as emotion.

Our demo video's patient is an AI signer made with Sign-Speak from sentences we wrote. Its captions are read live from the video.

## Technical verification

Public repository: https://github.com/toosh-legacy/IRIS-ASL/tree/demo-recorded-patient (this branch is the one in the video).

Where to look:
- services/api/app/providers/iris.py: client secrets, session settings, events, hang-up
- apps/web/lib/recognition.ts: the browser's WebRTC call
- apps/web/components/meeting/recorded-patient.ts: the recorded signer. It sends video only, never caption text
- docs/PROVIDER_CONTRACT.md: what real calls returned on December 29, 2026, including the mistakes

To check it: "python scripts/sm.py demo --recorded" runs the live app. "python scripts/sm.py test" runs the automated checks. Our API usage should show iris.5.view and asr.1 real-time sessions from December 29 onward.

## Code repository link

https://github.com/toosh-legacy/IRIS-ASL/tree/demo-recorded-patient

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
