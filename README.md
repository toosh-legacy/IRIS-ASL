# SignMind

ASL-first video conversations with captions, and a private memory in which every insight opens onto
the exact words it came from. Built for the IRIS 5 Hackathon by Sign-Speak.

A Deaf signer signs. Both people see captions. The therapist's private sidebar shows the feeling the
signer **stated**, the topic, and earlier approved records that relate to it. The signer can correct
any line, and the correction flows through to everything derived from it. Either person can stop.

**This is a fictional demonstration, not for clinical use.** It does not diagnose, score risk, or
infer emotion from a face, body or signing pace. Captions supplement a qualified interpreter; they do
not replace one. Never enter real patient information.

![The therapist's home page: a large calendar, with the open call and what each color means beside it](docs/screenshots/03-therapist-home.png)

![A call: captions under the video, and beside them the feeling the signer stated with its source](docs/screenshots/05-call-therapist.png)

The green picture is the test browser's stand-in for a camera. Everyone shown is fictional.

## Run it

Needs Python 3.12+ and Node 22+. No Docker, no database install, no API keys.

```
python scripts/sm.py demo
```

Clone the repository and run it from its folder. The first run installs dependencies, which takes a few
minutes and prints npm peer-dependency warnings that are harmless. It then starts an embedded PostgreSQL with pgvector, the API and
the web app, and prints the address (normally http://localhost:3000; if a port is
busy it uses the next free one).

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

`make <command>` works too. The walkthrough is in [docs/DEMO.md](docs/DEMO.md).

## The portal

The front page says what SignMind is and why. **Get Started** opens the sign-in page, and the two buttons
at the bottom enter the fictional demo as the patient or the therapist. Each lands on a large calendar that
stays put. Meetings and reminders are on it in different colors, with what each color means beside it.

- **Patient:** the next call, an optional "How are you today?" and reminders. **Shared with you** has the
  notes, plans and prescriptions their therapist chose to publish, by meeting or as one history.
  **Your words** holds their own saved lines, to correct or delete.
- **Therapist:** the next call, reminders and planning. **People** lights up one person's days on the calendar and
  opens their full history: patterns over time, published and personal records, and transcripts with a
  search assistant that cites its sources and gives no opinion. **Add a patient** makes a one-time link.

To see both sides, open the address in two tabs and choose one button in each.

## Two modes, never mixed

**Fixture mode** (default) plays typed, simulated captions through the same event, consent, evidence
and permission code as live mode. It is labelled "Simulated captions" throughout. No video leaves the
browser for recognition.

**Live mode** uses Sign-Speak IRIS 5. Put this in `.env` (copy `.env.example`):

```
APP_MODE=live
AUTH_MODE=password
SECRET_KEY=<32+ random bytes>
SIGN_SPEAK_API_KEY=<secret key>
STT_PROVIDER=sign-speak        # optional spoken English captions
```

Check the key with `python scripts/live_check.py` (it sends no video), create accounts with
`python scripts/sm.py create-user --help`, then run `python scripts/sm.py demo --live`. For the first run
with a signer, follow [docs/LIVE_RUN.md](docs/LIVE_RUN.md). If live recognition fails, the app says so. It never switches to
simulated captions.

> The live path is written against Sign-Speak's published `/v1` documentation and tested against a
> local stand-in. **It has not been run against the real service**: that needs a key and a consenting
> signer. See [docs/PROVIDER_CONTRACT.md](docs/PROVIDER_CONTRACT.md).

Earlier lines are matched by meaning with a small open model,
[all-MiniLM-L12-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L12-v2) (Apache-2.0), run
by [FastEmbed](https://github.com/qdrant/fastembed) on this machine. It is free, needs no key, and no
words leave the server. The first start downloads it once (130 MB). Without it, or with
`EMBEDDING_PROVIDER=words`, lines are matched by shared words. Kinds of feeling follow the
[GoEmotions](https://arxiv.org/abs/2005.00547) categories, applied only to words the signer said.

Optional: `LLM_PROVIDER=anthropic` extracts context with Claude instead of the built-in rules, and an
OpenAI-compatible embedding endpoint adds vector ranking (with the built-in database on Linux, only on
processors with AVX-512). Both send approved or live caption text to
that provider, so cover it in the consent you ask for.

## Privacy by design

- Nothing is captured before consent. Captions, saving and memory search are separate
  choices, and only the first is needed for captions.
- Unconfirmed captions stay in memory. A line is saved only when its speaker confirms it and has
  allowed saving. No video or audio is ever stored.
- Deleting a line, or turning off saving, removes its context, vector, graph links and summary lines,
  and blanks notes attached to it.
- Memory search is off until the signer turns it on. Without it the therapist sees no earlier lines during
  that session, and cannot look back at that session later. The signer can change it for any past session.
- The server decides who sees what. Therapist-only data is never sent to the client's connection.

These are prototype safeguards. No compliance claim is made.

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [API contract](docs/CONTRACT.md) ·
[Provider contract](docs/PROVIDER_CONTRACT.md) · [Test results](docs/TEST_RESULTS.md) ·
[Build status](docs/BUILD_STATUS.md) · [Demo script](docs/DEMO.md) ·
[Submission](docs/SUBMISSION.md) · [Deployment](deploy/)
