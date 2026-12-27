# Automatic transcripts

Needs migrations 019 to 021 and 034, the server function `transcribe` and version 2.4.24 of both apps. Apps from 2.3.6 on keep working alongside the migrations and after a rollback. Without 034 Mage DM 2.4.24 does not start a recording and says why. Without 021 anyone who makes an account can record on your OpenAI credit. Without 020 everything works as in 2.4.0: lines take longer, more of them get the wrong name, and everyone reads their three lines in every recording. Without 019 the Transcripts screen says so, and everything else works.

Mage asks every player first. Once everyone has accepted, the phones on the table listen, and Mage writes down who said what, with the DM as "Storyteller". Listening needs the Android app. In a browser, players can answer the question and read transcripts.

## Setting up

You need an OpenAI API account, which is separate from ChatGPT. Speech costs $0.0045 a minute, so four hours of non-stop talking costs about $1.10.

Do every Supabase step in the project the apps use. Its ID is `ivyhhqtonrakxuttmhed`, the first part of `VITE_SUPABASE_URL` in `.github/workflows/build-apk.yml`. The Supabase links below open that project.

1. **Database.** In the [SQL Editor](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/sql/new), run `migrations/019_transcripts.sql`, `migrations/020_faster_transcripts.sql`, `migrations/021_recording_access.sql` and `migrations/034_wait_for_everyone.sql`, one after the other. This read-only query then shows `true` four times:

   ```sql
   select to_regprocedure('public.my_transcripts()') is not null as has_019,
     to_regprocedure('public.my_voice()') is not null as has_020,
     to_regprocedure('public.allow_recording(text,boolean)') is not null as has_021,
     to_regprocedure('public.ask_to_record(uuid,text)') is not null as has_034;
   ```

2. **OpenAI.** Buy credit on the [billing page](https://platform.openai.com/account/billing) (the minimum is $5), set a hard monthly limit on the [limits page](https://platform.openai.com/settings/organization/limits), and create a key on the [API keys page](https://platform.openai.com/settings/organization/api-keys).
3. **Secret.** On the Supabase [Edge Function Secrets page](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/functions/secrets), enter `OPENAI_API_KEY` as the key and your OpenAI key as the value, then **Save**. Never put it in an app, a repository or a chat.
4. **Function.** Open [Edge Functions](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/functions), then **Deploy a new function**, then **Via Editor**. Name it `transcribe`, replace the example code with [`functions/transcribe/index.ts`](functions/transcribe/index.ts), and choose **Deploy function**.
5. **JWT check.** Open the function's details and turn off JWT verification. A recording phone uses a pass for that one recording instead of an account, and the function checks it.
6. **Test it.** Open [the function's address](https://ivyhhqtonrakxuttmhed.supabase.co/functions/v1/transcribe) in a browser:

   | You see | It means |
   | --- | --- |
   | `{"ready":true,"voices":true}` | The function and its keys are in place. The query in step 1 checks the database. |
   | only `{"ready":true}` | This is the function from 2.4.0. Replace its code, as described below. |
   | `"voices":false` | Supabase gave the function no secret key of its own. Transcripts work, but everyone reads their lines in every recording. |
   | `"missing":"OPENAI_API_KEY"` | The secret is missing or misspelt (step 3). |
   | an error with 401, or about authorization | JWT verification is still on (step 5). |
   | an error with 404, or "not found" | The function has another name or is in another project (step 4). If it is in another project, the database update and the secret probably are too. |

7. **Approve the DMs**, yourself included, as described in the next section.

A wrong key or empty balance shows in the apps during a recording. Speech waits on the phones until it is fixed.

### Who may record

Anyone can make a Mage account, and every recording uses your OpenAI credit. So a DM can only start one once you have approved them. Players need no approval. In the [SQL Editor](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/sql/new), run one of these lines, with the email of the DM's Mage account:

```sql
select * from allow_recording('name@example.com');         -- may record
select * from allow_recording('name@example.com', false);  -- may no longer record
select * from allow_recording();                           -- shows who may record
```

Each line shows everyone who is approved afterwards. No rows means nobody is. Whoever had recorded before you ran 021 is approved from the start.

Other DMs who tap **Start recording** read that recording isn't switched on for their account yet, and that they should ask you. If you remove a DM during a recording, it goes on until it ends.

### Coming from 2.4.1 to 2.4.23

In the [SQL Editor](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/sql/new), run `migrations/034_wait_for_everyone.sql`, before or after updating the apps. The function stays as it is.

If you ever run 019 or 020 again, run 034 again after them. Until then Mage DM says so and does not record.

### Coming from 2.4.0

Do both steps, in any order, before or after updating the apps:

1. In the [SQL Editor](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/sql/new), run `migrations/020_faster_transcripts.sql`, `migrations/021_recording_access.sql` and `migrations/034_wait_for_everyone.sql`, one after the other.
2. In [Edge Functions](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/functions), open `transcribe` and its code, replace all of it with [`functions/transcribe/index.ts`](functions/transcribe/index.ts), and choose **Deploy updates**. Then repeat step 6. If you see 401, JWT verification came back on (step 5).

Everyone reads their three lines once more in the next recording, because 2.4.0 did not keep voices. Phones with 2.4.0 and 2.4.1 can record together.

## Before you record

Mage asks every player in the chronicle before each recording. Until everyone has accepted, the microphones stay off and nothing is written down.

- The DM taps **Start recording**. That is their own yes.
- Each player is asked, on whatever screen they are: **Accept**, **Don't record me** (Mage keeps waiting, for the whole table) or **I'm not at the table** (Mage does not wait for them). They can change their answer at any time.
- The DM sees who is missing, and all answers under **See who**. **Not here** is for a player who is absent and has not answered. It counts for this recording only, and their own answer replaces it. A player who declined cannot be skipped.
- A few seconds after the last answer, the phones of those who accepted start to listen by themselves, even with the screen off. On Android they need permission to use the microphone.
- Someone who changes their mind taps **Stop**, then **Don't record me**. Mage stops for the whole table until they accept again. Whatever has not been written down yet is deleted. Earlier lines stay, and players can delete their own. **Stop this phone** only turns off that phone's microphone, so the other phones still hear its owner.
- Someone who joins the chronicle during a recording is asked too. Mage waits again, and here too deletes what has not been written down yet.

Mage can only ask people in the chronicle. Tell everyone else in the room yourself that Mage writes down what is said and remembers how the voices of its users sound. Many places require their consent.

**Older apps.** A DM with a version before 2.4.24 records without asking everyone. Players with an older version see **Join** and **Not now**. Joining counts as accepting, **Not now** as no answer yet. Their app already says "Recording" and listens while Mage waits, but nothing it hears is kept or sent on.

For good results:

- Everyone who talks needs a phone. Someone without one is usually credited to a neighbour.
- Each phone lies on the table right in front of its owner and stays there. Phones pushed to the middle of the table get people mixed up far more often.
- The first time, one person at a time teaches Mage their voice: three short lines, read from their own seat. Mage remembers it for the next recordings, wherever people sit.
- If Mage cannot tell which voice is someone's, it asks them to read again. That happens mostly in echoing rooms and with phones in the middle of the table. Reading again in every recording gives the best names, but is not needed.
- In the first minutes some names may be wrong or change, until Mage has heard everyone. If someone keeps getting another name, the DM gives a few of their lines the right one within eight minutes, or that person reads their lines again. Mage learns from both for the rest of the recording.
- Music stays quiet. In tests, music that was clearly audible did little harm (see below). Music as loud as talking did.
- If two people talk at once, each gets a line of their own, but often only one of them is understood well.
- Phones may lock and other apps may be open. If Android closes Mage, it starts listening again by itself. Where that isn't possible, a notification says "Mage stopped listening". Tap it to carry on.

## How it works

Every phone hears everyone, so the database compares them. Times count in frames of a quarter of a second.

- While someone's yes is missing, the database ignores what phones report and answers `hold`, and they keep their microphones off (`settle_recording`). They ask again every two seconds. Speech counts from 3.5 seconds after the last answer, when every phone listens.
- While it hears speech, a phone reports once a second how loud each frame was, the pitch of the voice, and 12 numbers that describe how it sounds (`speech_tick`, `SpeechVoice.java`). It sends no sound at this point.
- Phones set their clocks by the database's, so that a frame is the same moment on all of them. Phones a quarter of a second apart would put one word in nine under two names.
- Reading the lines gives a pattern for each person: how loud their voice is on every phone, its pitch, and its sound. The pitch and sound on their own phone are kept for the next recordings (`kept_voices`).
- Soft sound that rises equally on every phone, such as music, is nobody's and is left out.
- `decide_speech` waits for every phone that was in touch during the last 20 seconds. It then picks the person whose pattern fits each frame best, also looking at the frames before and after.
- A line ends when its speaker pauses: after a second in a short line, after half a second in a longer one, and after a quarter of a second once it lasts 12 seconds. If someone else spoke meanwhile, what follows is a new line below theirs. So lines appear sooner and in the order people spoke.
- Only one phone, normally the speaker's own, sends the sound. The function `transcribe` passes it to OpenAI's `gpt-transcribe` and saves the line. As hints for the spelling it adds the names of characters and players, Mage terms, and the names used most in the chronicle's chapters.
- If sending breaks off halfway, the phone may try again after 90 seconds. The same words never become two lines.

**Looking back.** Several minutes of talk tell better who is who than one moment does. So now and then, while it waits for OpenAI, the function sorts the last eight minutes into voices, whoever they belong to. It then works out whose voice each one is, from what was kept, whose phone it is loudest on, and what the DM corrected. The database uses the result for what follows, and gives earlier lines another name where that is certain. Lines that the DM named or anyone edited never change by themselves.

A line that the DM gives another name within eight minutes shows for the rest of the recording whose voice that is. One such line settles a doubt. Several count for more than everything else.

## How well it works

A real table will differ. The DM can change who said a line with two taps.

These are recorded meetings with known words, most of 4 to 7 people, played through simulated phones with the apps' own listening code, the real database rules and the real function. People turned their heads, and some phones heard better than others, as measured with separate devices on real tables. The share of words with the right name when one person speaks at a time:

| | 2.4.0, everyone reads | 2.4.1, everyone reads | Mage knows everyone from before | One person never read | Nobody ever read |
| --- | --- | --- | --- | --- | --- |
| Game, phones in front of their owners | 88% | 98% | 96% | 93% | 96% |
| Busy meeting, phones in front of their owners | 83% | 97% | 93% | 93% | 90% |
| Two or three people | 94% | 99% | 98% | 97% | 95% |
| Background music | 89% | 98% | 97% | 97% | 94% |
| Loud background | 81% | 96% | 92% | 95% | 82% |
| Some phones far more sensitive than others | 86% | 98% | 91% | 93% | 88% |
| People leaning and turning a lot | 75% | 95% | 87% | 93% | 76% |
| Echoing room | 73% | 95% | 85% | 92% | 63% |
| Phones in the middle of the table | 65% | 95% | 78% | 89% | 32% |
| Three devices shared by everyone | 70% | 88% | 62% | 84% | 18% |

While names settle, during the first minute, fewer are right: about 75% if Mage knows everyone from before. Between 4% and 9% of the words also appear under a second name. Someone without a phone is credited to a neighbour.

If nobody reads again, now and then someone's voice is taken for another person's: 7 in 83 people with phones in front of their owners, 22 in 83 with phones in the middle. Mage does not always notice. That person reading their lines again puts it right almost every time. Up to five of their lines corrected by the DM do so for 11 in 12 people at the games, and for 18 in 25 in the busy meetings. When the DM corrected about three wrong lines early on, the right names rose from 83% to 89% for the rest of 18-minute recordings.

The finished text of the same games and meetings, with an open speech model in the place of OpenAI's that answers within about a second:

| | 2.4.0, everyone reads | 2.4.1, everyone reads | Mage knows everyone from before |
| --- | --- | --- | --- |
| Game: mistakes per 100 words | 32 | 17 | 29, and 20 after two minutes |
| Busy meeting: mistakes per 100 words | 55 | 42 | 55 |
| Game: right order when the speaker changes | 95% | 98% | 97% |
| Busy meeting: right order when the speaker changes | 73% | 77% | 78% |
| A line appears after its last word | 9.5 s | 4.4 s | 4.4 s |

A mistake is a word that is misheard, missing or extra, and a word under the wrong name counts as two. In the meetings people talk at once all the time. Noise filters and a higher sound quality did not make the text any better, so the sound goes to OpenAI as the phone hears it. What helps is to leave out the moments before and after a line in which someone else speaks.

The meetings are from Microsoft's [NOTSOFAR-1](https://huggingface.co/datasets/microsoft/NOTSOFAR). The 12 numbers were worked out from those and from the [AMI corpus](https://groups.inf.ed.ac.uk/ami/corpus/). Both are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). For the game, the same sentences were put in a new order, with one storyteller and little interrupting. Half of the recordings, with other people, were set aside while tuning, and score as well as the other half.

## Limits and privacy

- One recording at a time in each chronicle. It ends when the DM stops it, after 12 hours, or after 30 minutes without speech. Silence while Mage waits for someone does not count.
- Each player's answer is kept with the recording. The apps show the answers only to the DM, and only while the recording runs.
- At most 6 hours of speech per recording are sent to OpenAI.
- Sound is never stored on the server. OpenAI [says](https://developers.openai.com/api/docs/guides/your-data) it neither keeps sound sent to this service nor trains on it.
- A phone without a connection keeps unsent speech in the app's private storage, then deletes it once it is sent or 24 hours after the recording ends.
- Everyone in the chronicle can read its transcripts. The DM can correct, reassign or delete any line, and players their own.
- What the phones report about loudness and sound is deleted after eight minutes, except for lines that the DM gave to someone. That and the patterns of a recording are deleted once it has ended and every phone has reported, or a day after it ends.
- Of each voice, 13 numbers are kept for the next recordings: its pitch and how it sounds. They are not a recording and cannot be played, but they do describe a person's voice. The apps cannot read them, not even the DM's. They are deleted when that person taps **Forget my voice** under Transcripts, or deletes their account.
- Tables are only readable through row security. Phones change them through functions that check the pass, of which only a hash is stored.

## Tests

Use a disposable, empty database with every migration applied, never the live project:

- `tests/consent.sql`: nothing is written down before everyone has accepted, or after someone withdraws.
- `tests/consent-race.mjs`: six people answer, withdraw, leave and come back while everyone talks.
- `tests/access.sql`: who reaches the map pictures, and that joining takes the invite code.
- `tests/transcripts.sql`: rules and permissions.
- `tests/voices.sql`: where lines end, whose voice it is, and what is kept of a voice.
- `tests/transcripts-race.mjs`: six phones at the same moment.
- `tests/speech-match.mjs`: speaker matching and looking back, at made-up tables.
- `deno test --allow-net=127.0.0.1 --allow-env functions/transcribe/index.test.ts`: the function, with a stand-in for OpenAI.
