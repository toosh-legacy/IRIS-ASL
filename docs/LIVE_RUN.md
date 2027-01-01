# First live run

A person signs to the real Sign-Speak service for the first time. Plan 45 minutes, two people (one a
consenting signer) and one computer. Real calls so far used only published videos and AI signers, so
expect surprises and write them down.

## 1. Before the day

- [ ] Read the API terms in the Sign-Speak dashboard, above all what happens to live video.
- [ ] Get the organizer's written answer on whether this use is allowed
      ([why](PROVIDER_CONTRACT.md#blockers)).
- [ ] Ask Sign-Speak to confirm that `slr-continuous` and `sign-activity-detection` are on for your
      account, and how long they keep live video.
- [ ] Find a fluent signer who agrees to take part. If you don't sign, arrange an interpreter: the
      consent below should be understood in ASL, not only read in English.
- [ ] Agree on fictional sentences. Nobody describes their real life.

## 2. Set up

Put this in `.env` (copy `.env.example`). Never paste the key anywhere else.

```
APP_MODE=live
AUTH_MODE=password
SECRET_KEY=<python -c "import secrets; print(secrets.token_hex(32))">
SIGN_SPEAK_API_KEY=<your secret key, starts with s8k_sk_>
STT_PROVIDER=off
```

`STT_PROVIDER=off` leaves speech out the first time: one thing at a time, and speech uses the second of
your two live sessions.

```
python scripts/sm.py bootstrap
python scripts/live_check.py
```

The check opens no call and sends no video. Go on only when it says the key works. Then make one
account each, therapist first (it asks for a password of 10 or more characters):

```
python scripts/sm.py create-user --role therapist --name "Dr. Rowan" --email therapist@example.org
python scripts/sm.py create-user --role client --name "Alex" --email signer@example.org --therapist therapist@example.org
python scripts/sm.py demo --live
```

Instead of the second account, the therapist can sign in, press **Add a patient** and send the signer the
link. The signer then chooses their own password.

Close other apps that use the camera. Light the signer from the front, with hands and face in view.

## 3. Consent

Read or sign this to the signer, and wait for a clear yes to each part:

> This is a test of a student project. It is not therapy and not a medical service.
>
> When we are both in the call, video from your camera goes over the internet to a company called
> Sign-Speak, by itself. Their computers turn your signing into English text. That video shows your face and hands.
>
> We don't record video. We don't know for certain how long Sign-Speak keeps it. *(If they have told
> you, say what they said.)*
>
> The English text may be wrong. It is saved so that I can look back at it. If you want a line gone, tell me and
> I will have it deleted. *(If this server makes backups:)* A deleted line can stay in our backups for up to a week.
>
> You can press **Leave** or turn off your camera at any time, or just wave, and we stop. You don't need a reason.
> Leaving, turning off your camera or closing the page works at once.
>
> Please sign only made-up things. Is that all right? May I write down how well the captions worked?

No recording, screenshots or photos of the signer unless they separately agree.

## 4. Run

Two browser tabs, each signed in as one person. The therapist presses **New session**; the signer
presses **Join** on their own page.

- [ ] The setup page says video goes to Sign-Speak. It does **not** say "simulated".
- [ ] The signer joins alone. Nothing is captioned yet, and nothing is sent.
- [ ] The therapist joins. Captions start by themselves within seconds.
- [ ] Sign one short sentence, lower the hands, wait. Does text appear, and does it settle?
- [ ] Sign two sentences without pausing. Do they stay separate lines, in order?
- [ ] Sign a feeling and its topic ("I felt overwhelmed at the team meeting"). Does the therapist's
      Insights panel show the stated feeling, and only that?
- [ ] Press **CC** twice. The captions go and come back.
- [ ] Have the signer turn their camera off and on. Captions should carry on.
- [ ] The signer presses **Leave**. No more text comes. Join again.
- [ ] End the session. In the Sign-Speak dashboard, check usage and that no session is still open.

Stop at once if the signer seems unsure, if text appears before you are both in or after someone leaves, or if you see
"Simulated captions" anywhere.

Later, if this went well: remove `STT_PROVIDER=off`, and speech is captioned too.

## 5. Write down

| What | Note |
|---|---|
| Date, model, browser, camera | |
| Seconds from joining to the first caption | |
| Seconds from the end of a sentence to first text, and to settled text | |
| What was signed, and what the caption said (signer's judgement) | |
| Wrong captions that looked right: the most important ones | |
| Did sentences end with punctuation? Were lines cut or joined oddly? | |
| Did captions start and stop by themselves with the signing? | |
| Any error text, with the time | |
| Usage in seconds and credits spent, from the dashboard | |
| The signer's own comments | |

Errors are in `.local/run/api.log`. Lines starting `provider` carry a request id you can quote to
Sign-Speak; they never contain the key or any caption.

## 6. Afterwards

`python scripts/sm.py stop`. Delete saved lines if the signer asks (`DELETE /api/utterances/{id}` as the signer). Update
[PROVIDER_CONTRACT.md](PROVIDER_CONTRACT.md) with what turned out to be different, and say plainly in
the submission what was and was not tested live.

| If you see | Then |
|---|---|
| "rejected this server's credentials" | Run `live_check.py` again; the key is wrong or revoked |
| "refused the session settings" | A preview is off or a model is unavailable. Try `SIGN_SPEAK_MODEL=iris.5.glance` |
| "no usage left" or "out of credits" | Check credits and the key's own limit |
| Waiting for a slot | Another session is still open. It frees up when that one ends |
| Captions are on but no text | Move back, add light, sign towards the camera, pause between sentences |
| Everything is slow | Try `SIGN_SPEAK_MODEL=iris.5.glance`, which is faster and a little less accurate |
