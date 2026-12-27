# First live run

Signing goes to the real Sign-Speak service for the first time. Plan 45 minutes, two people (one a
consenting signer) and one computer. Everything so far was rehearsed against a stand-in, so expect
surprises and write them down.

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
```

Leave `STT_PROVIDER` empty the first time: one thing at a time, and speech uses the second of your
two live sessions.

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
> When you press **Start captions**, video from your camera goes over the internet to a company called
> Sign-Speak. Their computers turn your signing into English text. That video shows your face and hands.
>
> We don't record video. We don't know for certain how long Sign-Speak keeps it. *(If they have told
> you, say what they said.)*
>
> The English text may be wrong. It is saved only if you turn on saving and confirm a line, and you can
> correct or delete it. *(If this server makes backups:)* A deleted line can stay in our backups for up
> to a week.
>
> You can press **Stop processing** at any time, or just wave, and we stop. You don't need a reason.
> Either of us can stop it. If your computer loses contact with our server but can still reach
> Sign-Speak, a stop from me can't reach you, and your video can go on for up to 20 seconds. Pressing
> Stop on your own screen, turning off your camera or closing the page works at once.
>
> Please sign only made-up things. Is that all right? May I write down how well the captions worked?

No recording, screenshots or photos of the signer unless they separately agree.

## 4. Run

Two browser tabs, each signed in as one person. The therapist presses **New session**; the signer
presses **Join** on their own page.

- [ ] The setup page says video goes to Sign-Speak. It does **not** say "simulated".
- [ ] The signer turns on Live processing and joins. Nothing is captioned yet.
- [ ] The signer presses **Start captions**. "Waiting for captions" should become "Your captions on"
      within seconds.
- [ ] Sign one short sentence, lower the hands, wait. Does text appear, and does it settle?
- [ ] Sign two sentences without pausing. Do they stay separate lines, in order?
- [ ] Sign a feeling and its topic ("I felt overwhelmed at the team meeting"). Does the therapist's
      Insights panel show the stated feeling, and only that?
- [ ] Correct one line, confirm one, delete one.
- [ ] The therapist presses **Stop processing**. Both screens say who stopped, and no more text comes.
- [ ] Start again, then have the signer turn their camera off and on.
- [ ] End the session. In the Sign-Speak dashboard, check usage and that no session is still open.

Stop at once if the signer seems unsure, if text appears before Start or after Stop, or if you see
"Simulated captions" anywhere.

Later, if this went well: a signed search from the signer's page, then `STT_PROVIDER=sign-speak`.

## 5. Write down

| What | Note |
|---|---|
| Date, model, browser, camera | |
| Seconds from Start to "Your captions on" | |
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

`python scripts/sm.py stop`. Delete saved lines if the signer asks. Update
[PROVIDER_CONTRACT.md](PROVIDER_CONTRACT.md) with what turned out to be different, and say plainly in
the submission what was and was not tested live.

| If you see | Then |
|---|---|
| "rejected this server's credentials" | Run `live_check.py` again; the key is wrong or revoked |
| "refused the session settings" | A preview is off or a model is unavailable. Try `SIGN_SPEAK_MODEL=iris.5.glance` |
| "no usage left" or "out of credits" | Check credits and the key's own limit |
| Waiting for a slot | Another session is still open. It frees up when that one ends |
| "Your captions on" but no text | Move back, add light, sign towards the camera, pause between sentences |
| Everything is slow | Try `SIGN_SPEAK_MODEL=iris.5.glance`, which is faster and a little less accurate |
