# SignMind

SignMind is a video call for Deaf people who sign and their therapists, built on Sign-Speak's IRIS 5 for the IRIS 5
Hackathon.

## About

Signing needs your eyes, and so does taking notes. SignMind lets the therapist keep their eyes on the person:

- **Live captions** of the signing and the speech, for both people
- **Mood insights** from what the signer said: the feeling and what it was about, on a clock of the conversation
- **History** that links today to earlier visits: what keeps coming back, progress, and open wants
- **Session notes** drafted from the whole transcript, for the therapist to edit and approve
- **A space for the patient** with shared notes, appointments and reminders

**This is a fictional demonstration, not for clinical use.** It does not diagnose, score risk, or
infer emotion from a face, body or signing pace. Captions supplement a qualified interpreter; they do
not replace one. Never enter real patient information.

![The therapist's home page: a large calendar with what each color means, and the open call beside it](docs/screenshots/03-therapist-home.png)

![A call: captions under the video, one bar of buttons, and the insights beside the picture](docs/screenshots/05-call-therapist.png)

The green picture is the test browser's stand-in for a camera. Everyone shown is fictional.

## Run it

**1. Install three free programs**, if you don't have them: [Python 3.12+](https://www.python.org/downloads/),
[Node.js 22+](https://nodejs.org) and [Git](https://git-scm.com). On Windows, tick **Add python.exe to PATH** in the
Python installer.

**2. Clone the repository.** Open a terminal (PowerShell on Windows) and run:

```
git clone https://github.com/toosh-legacy/IRIS-ASL.git
cd IRIS-ASL
```

**3. Start the app** with your Sign-Speak secret key, which starts with `s8k_sk_`. On a Mac or Linux, type `python3`
instead of `python`.

```
python scripts/sm.py demo --key YOUR_SIGN_SPEAK_KEY
```

The first start downloads what it needs, which takes a few minutes. After that it takes seconds. You need no
Docker and no account.

**The database sets itself up.** The same command starts a PostgreSQL database on your computer and fills it with fictional
patients and their past visits. New calls, summaries, notes and reminders are saved there. Each demo you enter gets its own
copy, which is kept for 24 hours.

**4. Join as the therapist.** Open the address it prints, normally http://localhost:3000. Press **Enter as a therapist**,
**Join call**, then **Join**, and allow the camera and microphone.

**5. Join as the patient.** Open the same address in a second tab on the same computer. Press **Enter as a patient**,
**Join call**, then **Join**. This is the person who signs. Captions start by themselves once both people are in.

**6. Talk.** The therapist speaks and the patient signs to the camera, for example "How was your week?" and "I felt nervous
at the team meeting." Sign-Speak captions both, and the therapist's tab shows the mood and what it was about.

**7. See what it made of the call.** In the therapist's tab, press a colored part of the clock, press the feeling to open
**History**, then end the call for the written summary.

**No one to sign?** Add `--recorded` and an AI signer answers the therapist, captioned live:
`python scripts/sm.py demo --key YOUR_SIGN_SPEAK_KEY --recorded`. Ask these in order, and wait for
each caption: "How was your week?", "What helped you in that meeting?", "What was hard at work?", "What happened because of
that?", "How are things at home?", "What would you like to do next?"

**No key?** Run `python scripts/sm.py demo`. The same app runs with simulated captions, labelled as such.

| To do this | Type this in the `IRIS-ASL` folder |
|---|---|
| Stop it | `python scripts/sm.py stop` |
| Start it again | The same command as in step 3 |
| Get a newer version | `python scripts/sm.py stop`, `git pull`, then start it again |

| If you see | Do this |
|---|---|
| Another address than :3000 | Nothing. That port was busy, so use the address it printed |
| `python` was not found | Try `python3`, or `py` on Windows |
| It stopped halfway through a download | Run the same command again. It carries on from there |
| The conversation has finished, or captions don't start | Press **Start over with a fresh demo** at the bottom of the front page, then enter again |

### Other commands

| Command | What it does |
|---|---|
| `python scripts/sm.py bootstrap` | Install dependencies only |
| `python scripts/sm.py dev` | Development servers |
| `python scripts/sm.py seed` | Load the fictional records (safe to repeat) |
| `python scripts/sm.py simulate` | Replay `fixtures/mock_sessions.txt` through the app and rewrite the sample data |
| `python scripts/sm.py database` | Check the database connection and count what is in it |
| `python scripts/sm.py test` | Every check, in parallel. Add names to run some |
| `python scripts/sm.py set-password --email …` | Replace a forgotten password |
| `python scripts/sm.py reset-demo` | Delete demo data only |
| `python scripts/sm.py status` / `stop` | See or stop what it started |

`make <command>` works too.

## The portal

The front page says what SignMind is and why. **Get Started** opens the sign-in page, and the two buttons
at the bottom enter the fictional demo as the patient or the therapist. Each lands on a large calendar that
stays put, with the next call beside it.

- **Patient:** the next call, an optional "How are you today?", and reminders: their own, or set by the
  therapist. **Shared with you** has the notes, plans and prescriptions their therapist chose to share.
- **Therapist:** the next call with a short brief on the person, and **Add to calendar** for a meeting or a reminder for a patient. **People** is one
  list that shows what stands out for each. A person's page has three tabs: the story as graphs, every visit with a search assistant, and notes.
  **Add a patient** makes a one-time link.

## The call

One bar at the bottom: **Mute**, **Stop video**, **CC**, **Settings** (caption size, camera, microphone) and the way
out. The therapist also has **Insights**: the feeling now, and the call as a clock. Each colored part is where
something was talked about. Press one for what it was about, the words, and when the same person, place or matter
came up in earlier visits. **Line** shows which way the call is going. What the person still wants is below.
Pressing the feeling opens **History**, where each graph answers one question:

| Graph | Question | Why it is there |
|---|---|---|
| **Links** | What joins the visits? | Each visit is a small clock, and a thread joins the parts about the same person, place or matter. Therapists ask for feelings with their context ([TheraTrack](https://arxiv.org/html/2601.18179v1)) |
| **Progress** | Is it moving? | Giving therapists feedback on progress helps a little on average ([58 studies](https://pubmed.ncbi.nlm.nih.gov/33721605/)). Clinicians read plain line graphs best, with milestones marked ([RAND](https://www.rand.org/pubs/research_reports/RR3078.html)) |
| **Feelings** | What keeps coming back? | The same study: patterns and stuck points |
| **Wants** | What is still open? | Agreeing on goals goes with better outcomes ([APA](https://www.apa.org/pubs/journals/special/5705507)) |

Below them are the last plan and reminders, because work between visits goes with better outcomes
([23 studies](https://pubmed.ncbi.nlm.nih.gov/20930925/)), and the times the person said it felt good. Every answer is a
count of visits with the quotes behind it. The studies support showing this kind of information. They did not test
SignMind. The patient's side never shows or receives any of it.

When the call ends, the review page has the **note the therapist would otherwise write**: a summary of the whole
transcript, with what the call was about, each mood and what it was about, what changed, and what the person wants. Every
sentence cites the lines it rests on. It stays a draft until the therapist edits or approves it. An OpenAI or Claude key
writes it in sentences. Without one, it lists the moods in order above the person's own words.

A live call needs two people, and captions start once both have joined. The patient joins with the microphone off, because
they sign. Without a key, one person is enough: the simulation speaks for whoever is missing. To see both sides, open the
app in a second tab.

## Two modes, never mixed

**Fixture mode** (default) plays typed, simulated captions through the same event, consent, evidence
and permission code as live mode. It is labelled "Simulated captions" throughout. No video leaves the
browser for recognition.

**Live mode** uses Sign-Speak: IRIS 5 for signing and `asr.1` for speech, with one key. To switch over:

1. Put the key in `.env` (copy `.env.example`):

   ```
   APP_MODE=live
   SECRET_KEY=<python -c "import secrets; print(secrets.token_hex(32))">
   SIGN_SPEAK_API_KEY=<secret key, starts with s8k_sk_>
   ALLOW_DEMO_AUTH_IN_LIVE=true   # keeps the two demo buttons; only on your own computer
   ```

2. `python scripts/live_check.py` tests the key. It opens no call and sends no video.
3. `python scripts/sm.py demo --live`, then join from two windows. Captions start by themselves once both people
   are in, and end when one leaves. With `--recorded`, an AI signer answers until then.

For real accounts, or a server others can reach, use `AUTH_MODE=password` instead of the last line and
`python scripts/sm.py create-user --help`. `STT_PROVIDER=off` captions signing only. If live recognition fails, the app says so. It never switches to
simulated captions.

> The live path has run against the real Sign-Speak service (December 29, 2026) with published videos of
> signers and a generated avatar. The gist came through, but the same clip once turned "hopeful" into
> "hopeless", so **captions can be wrong in ways that matter**. Nobody has signed to it live yet. See [docs/PROVIDER_CONTRACT.md](docs/PROVIDER_CONTRACT.md).

Earlier lines are matched by meaning with a small open model,
[all-MiniLM-L12-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L12-v2) (Apache-2.0), run
by [FastEmbed](https://github.com/qdrant/fastembed) on this machine. It is free, needs no key, and no
words leave the server. The first start downloads it once (130 MB). Without it, or with
`EMBEDDING_PROVIDER=words`, lines are matched by shared words. Kinds of feeling follow the
[GoEmotions](https://arxiv.org/abs/2005.00547) categories, applied only to words the signer said.

Optional: put an OpenAI or Claude key in `LLM_API_KEY` in `.env` and restart. The model then names what each feeling was about,
reads the context instead of the built-in keywords, and writes the summary of the whole transcript after a call. `python scripts/ai_check.py` tests the key with one made-up
sentence and shows the spending. The app stops asking the model at `LLM_BUDGET_USD` ($10 in total by default). Separately, an
OpenAI-compatible embedding endpoint adds vector ranking (with the built-in database on Linux, only on
processors with AVX-512). Both send approved or live caption text to
that provider, so cover it in the consent you ask for.

## Privacy by design

- Nothing is captured before someone joins, and the join page says what joining allows. There are no further switches.
- Captions are saved as text once they settle. No video or audio is ever stored.
- Nothing starts, and no video goes to Sign-Speak, until both people are in a live call. With the recorded patient, it
  starts when the therapist joins.
- Deleting a line through the API removes its context, vector, links and summary lines, and blanks notes
  attached to it. The app has no button for this.
- The server decides who sees what. Therapist-only data is never sent to the client's connection.

These are prototype safeguards. No compliance claim is made.

## Where things are

| Folder | What is in it |
|---|---|
| `apps/web/app` | The routes. Each one only opens a component |
| `apps/web/components` | One folder for each part of the product: `landing`, `demo`, `portal` (home), `calendar`, `patients`, `records` (what is shared), `meeting` (the call), `insights`, `story`, `review`, and `ui` for shared pieces |
| `apps/web/lib` | API client, live connection, video, wire types, small helpers |
| `apps/web/e2e` | Browser tests |
| `services/api/app` | `routers` (endpoints), `pipeline` (what is read from the words), `providers` (Sign-Speak, simulation, models), `services` (saving, demo data) |
| `db/migrations`, `fixtures`, `scripts`, `deploy` | Schema, fictional data, commands, server setup |

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [API contract](docs/CONTRACT.md) ·
[Provider contract](docs/PROVIDER_CONTRACT.md) · [Deployment](deploy/)
