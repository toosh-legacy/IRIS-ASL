# Submission answers

For the form at [sign-speak.com/hackathon](https://www.sign-speak.com/hackathon). An entry is final once sent.
Closes **31 December 2026, 11:59 PM ET**. The prototype must stay free to try through 5 January 2027.

## Project name

SignMind

## Short description

SignMind is a video call for Deaf people who sign and their therapists. It captions the signing live with IRIS 5, shows the therapist each mood and what caused it, and writes the session notes, so the therapist can keep their eyes on the person.

## What problem does it solve, and who is it for?

Status quo: In a 2025 survey of 71 Deaf adults in the U.S., 63% showed signs of a current mental health problem. Only 31% of them were in treatment. That leaves nearly 7 in 10 without care.

The problem: Even in therapy, signing needs your eyes, and so does taking notes. Each time a therapist looks down to write, they miss what is being signed. If they don't write, they must remember it all later. Paperwork is already heavy: in a 2026 survey of 862 practitioners, 37% of burned-out clinicians spent 6 or more hours a week on non-clinical work.

Who it is for:
- Deaf patients, who deserve full attention in their own language
- Therapists, who need to follow the signing and remember each visit
- Clinics, which want to serve Deaf patients well, alongside interpreters

Our solution: SignMind captions the signing, tracks what the patient says they feel, and drafts the notes. The therapist just watches and listens.

Sources: Aldalur et al. 2025; SimplePractice and Heard 2026

## Which parts are new?

Everything in SignMind is new and was built for this hackathon. Most sign language tools stop once the signing becomes text. We start there. As a patient signs, SignMind picks out the feelings they describe and what caused them, and places each one on a clock that shows the whole conversation at a glance. It then connects today to earlier visits, so a therapist can see what keeps coming back, what is getting better, and what the patient still wants. When the call ends, the notes are already drafted, and the therapist only has to check and approve them. Patients get their own space too, with the notes shared with them, their next appointment and their reminders. We found no other app that turns live signing into mood insights and session notes for a therapist. Hearing patients already have tools like this, because those tools listen to speech. SignMind brings the same support to people who sign.

## Working prototype

Free, on Windows, Mac or Linux. You need Python 3.12+, Node.js 22+, Git and a Sign-Speak key.

1. Clone the repository:
git clone https://github.com/toosh-legacy/IRIS-ASL.git
cd IRIS-ASL

2. Start the app (python3 on Mac or Linux). The first start takes a few minutes:
python scripts/sm.py demo --key YOUR_SIGN_SPEAK_KEY

3. Open http://localhost:3000, press "Enter as a therapist", "Join call", then "Join".

4. Open the same address in a second tab on the same computer, press "Enter as a patient" and join the same way.

5. The therapist speaks and the patient signs. Captions start by themselves. End the call to see the notes.

No one to sign? Add --recorded to step 2 and an AI signer answers, captioned live.

Full installation guide: https://github.com/toosh-legacy/IRIS-ASL/blob/main/README.md#run-it

## How is Sign-Speak's technology integrated?

Sign-Speak is the heart of SignMind. Without it, there are no captions, no moods and no notes.

When a call starts, the patient's video goes live to IRIS 5 through Sign-Speak's Realtime API, and IRIS 5 turns the signing into English. Sign-Speak's speech recognition does the same for the therapist's voice. Both people read one shared conversation, and nobody has to press a button to start it.

We then use everything Sign-Speak gives us. The words tell us what the patient feels and why. The timing places each moment on the conversation clock. The confidence score tells us when a caption may be wrong, so we mark it for the therapist. Once a caption is final, it feeds the graphs, the links to past visits and the session notes.

The signer in our demo was also made with Sign-Speak. IRIS 5 reads that signing live, just as it would for a person on camera.

## Technical verification

Our proof is a public repository that anyone can run: https://github.com/toosh-legacy/IRIS-ASL

How it works: our server asks Sign-Speak for a short-lived client secret, so the API key never reaches the browser. The browser then streams live video over WebRTC to the Realtime API. IRIS 5 (iris.5.view) reads the signing and asr.1 reads the therapist's speech.

Where to look in the code:
- services/api/app/providers/iris.py: the Sign-Speak connection
- apps/web/lib/recognition.ts: the live video stream
- services/api/app/pipeline: how captions become moods, graphs and notes

How to check it: start the app with your key, join from two tabs and sign to the camera. The caption appears a few seconds later. Nothing is scripted. If nobody can sign, add --recorded and our AI signer answers, also read live.

Each call also appears in your API usage as two live sessions: one for signing, one for speech.

Our demo video shows a real live call with the AI signer, shortened for length.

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
