# Demo script: you and a recorded patient

This branch, `demo-recorded-patient`, is for showing SignMind when nobody can sign. You are the therapist and speak
into your microphone. The patient is a recording. `main` does not have this.

**What is real:** your words and the signing in the video both go to Sign-Speak during the call, and the captions and
insights come from what it answers. Nothing on screen is typed beforehand. **What is not:** the patient is an AI signer
made with Sign-Speak from six written sentences, and the earlier visits are fictional. The call says "recorded AI
signer" on the picture. Say it in the video too.

## Start

Needs `SIGN_SPEAK_API_KEY` in `.env`. An OpenAI key there names what each feeling was about.

```
git checkout demo-recorded-patient
python scripts/sm.py demo --recorded
```

Open the address it prints. Press **Start over with a fresh demo** before each take, go back to the front page, and press
**Enter as a therapist**. Allow the microphone. A take uses about 1 credit.

## The call

**Join call**, **Join**. Wait for "Captions on" at the top, then ask, one at a time:

| You say | The patient signs |
|---|---|
| Hi Jordan, how was your week? | I went back to the team meeting. I felt nervous. |
| What helped you in that meeting? | My coworker sent me the slides early. I felt relieved. |
| What was hard at work? | I was angry when my manager forgot the interpreter. |
| What happened because of that? | I missed the decision. I felt frustrated. |
| And how are things at home? | My sister is learning to sign. I feel proud of her. |
| What would you like to do next? | I want to ask for an interpreter every week. |

- The answers come in this order whatever you ask, so keep to the order.
- **End each one as a question, then stop talking.** The answer starts about a second later. After a remark, like "That
  sounds hard", the patient waits longer and then goes on with the next answer.
- **Wait for the caption before you speak again.** It usually settles 4 to 10 seconds after the signing stops, and once took 13. You can
  cut that wait from the video, but say that you did.
- Captions are read anew each time, so words change ("nervous" may become "anxious"). If a line comes out wrong, show
  it: that is what "May be misread" and asking the person are for.

## Three minutes

| Time | Show | Say |
|---|---|---|
| 0:00 | The therapist's home page | Signing needs your eyes. So does taking notes. SignMind keeps the therapist's eyes on the signer. It is a fictional demo and does not diagnose. |
| 0:15 | **Join call**, **Join** | I don't sign, so the patient is a recorded AI signer. The captions are read from the video live, by IRIS 5. |
| 0:25 | The six questions | Let the captions and **Insights** speak. Point at the feeling when it changes. |
| 1:35 | A part of the clock, then **Came up before** | Not "unhappy at minute one", but about what, in the person's words, and when it came up in earlier visits. |
| 1:50 | Press the feeling: **History** | Each small clock is a visit. The thread joins the same matter across visits. |
| 2:10 | **End**, **End for both**. The review | The summary is drafted. The therapist edits it, and chooses which notes to share. |
| 2:35 | **People**, **Jordan Vale** | 22 visits, and every quote opens its visit. |
| 2:50 | Close | Captions can be wrong, and they support an interpreter, they don't replace one. |

If the captions stop, press **Try again**. For a demo without any key or internet service, use `python scripts/sm.py demo`:
there both people are simulated and there is no picture.
