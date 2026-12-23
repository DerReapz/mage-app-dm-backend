# Automatic transcripts

Needs migration 019 and version 2.4.0 of both apps. 019 only adds to the database, so 2.3.6 keeps working alongside it and after a rollback. Without 019 the Transcripts screen says so, and everything else works.

Everyone at the table joins on their own phone. Mage writes down who said what, with the DM as "Storyteller". Recording needs the Android app. A browser can read transcripts.

## Setting up

You need an OpenAI API account, which is separate from ChatGPT. Speech costs $0.0045 a minute, so four hours of non-stop talking costs about $1.10.

Do every Supabase step in the project the apps use. Its ID is `ivyhhqtonrakxuttmhed`, the first part of `VITE_SUPABASE_URL` in `.github/workflows/build-apk.yml`. The Supabase links below open that project.

1. **Database.** In the [SQL Editor](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/sql/new), run `migrations/019_transcripts.sql`. This read-only query then shows `true`:

   ```sql
   select to_regprocedure('public.my_transcripts()') is not null as has_019;
   ```

2. **OpenAI.** Buy credit on the [billing page](https://platform.openai.com/account/billing) (the minimum is $5), set a hard monthly limit on the [limits page](https://platform.openai.com/settings/organization/limits), and create a key on the [API keys page](https://platform.openai.com/settings/organization/api-keys).
3. **Secret.** On the Supabase [Edge Function Secrets page](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/functions/secrets), enter `OPENAI_API_KEY` as the key and your OpenAI key as the value, then **Save**. Never put it in an app, a repository or a chat.
4. **Function.** Open [Edge Functions](https://supabase.com/dashboard/project/ivyhhqtonrakxuttmhed/functions), then **Deploy a new function**, then **Via Editor**. Name it `transcribe`, replace the example code with [`functions/transcribe/index.ts`](functions/transcribe/index.ts), and choose **Deploy function**.
5. **JWT check.** Open the function's details and turn off JWT verification. A recording phone uses a pass for that one recording instead of an account, and the function checks it.
6. **Test it.** Open [the function's address](https://ivyhhqtonrakxuttmhed.supabase.co/functions/v1/transcribe) in a browser:

   | You see | It means |
   | --- | --- |
   | `{"ready":true}` | The function and its key are in place. The query in step 1 checks the database. |
   | `"missing":"OPENAI_API_KEY"` | The secret is missing or misspelt (step 3). |
   | an error with 401, or about authorization | JWT verification is still on (step 5). |
   | an error with 404, or "not found" | The function has another name or is in another project (step 4). If it is in another project, the database update and the secret probably are too. |

A wrong key or empty balance shows in the apps during a recording. Speech waits on the phones until it is fixed.

## Before you record

Tell everyone in the room, including people without the app. Many places require their consent. Nobody's phone records until they tap **Join** and Android has permission to use the microphone.

For good results:

- Everyone who talks needs a phone. Someone without one is usually credited to a neighbour.
- Each phone lies on the table right in front of its owner and stays there. Phones pushed to the middle of the table get people mixed up far more often.
- One person at a time teaches Mage their voice: three short lines, read from their own seat.
- Music stays quiet. In tests, background music that was clearly audible did little harm: 98% of the words got the right name. With music nearly as loud as talking it was 91% to 97%, and with louder music 38% to 87%.
- If two people talk at once, often only one of them is written down.
- Phones may lock and other apps may be open. If Android closes Mage, it starts listening again by itself. Where that isn't possible, a notification says "Mage stopped listening". Tap it to carry on.

## How speakers are told apart

Every phone hears everyone, so the database compares them. Times count in frames of a quarter of a second.

- While it hears speech, a phone reports how loud each frame was and the pitch of the voice (`speech_tick`). It sends no sound at this point.
- Phones set their clocks by the database's, so that a frame is the same moment on all of them. Phones a quarter of a second apart would put one word in nine under two names.
- Teaching gives a pattern for each person: how loud their voice is on every phone, and its pitch.
- Soft sound that rises equally on every phone, such as music, is nobody's and is left out.
- `decide_speech` waits for every phone that was in touch during the last 20 seconds. It then picks the person whose pattern fits each frame best, also looking at the frames before and after. A poor fit becomes "Unknown speaker".
- Only one phone, normally the speaker's own, sends the sound. The function `transcribe` passes it to OpenAI's `gpt-transcribe`, with character names and Mage terms as hints, and saves the line.
- If sending breaks off halfway, the phone may try again after 90 seconds. The same words never become two lines.

The share of speech credited to the right person, out of what was said by one person at a time:

| Made-up tables (`node tests/speech-match.mjs`) | Right |
| --- | --- |
| 3, 4 or 6 people | 99%, 97%, 95% |
| Phones moved halfway through | 92% |
| Echoing room | 83% |
| Background music | 91% |
| Loud background | 89% |
| Very loud background | 79% |
| Phones far from their owners | 72% |
| Nobody taught their voice | 54% |

| Real voices, 5 to 7 people | Taking turns | Busy meeting |
| --- | --- | --- |
| Phones in front of their owners | 98% | 96% |
| Loud background | 98% | 94% |
| Some microphones far more sensitive than others | 97% | 93% |
| Phones moved halfway through | 97% | 91% |
| People leaning and turning a lot | 94% | 87% |
| Echoing room | 88% | 82% |
| Phones in the middle of the table | 81% | 76% |

The real voices are five recorded meetings from Microsoft's [NOTSOFAR-1](https://huggingface.co/datasets/microsoft/NOTSOFAR), played through simulated phones with clocks up to 40 ms wrong and the apps' own listening code. The last column is the meetings as they were recorded. For the middle column the same sentences were put in a new order, with one storyteller and little interrupting, as at a game table.

Between 1% and 7% of the words appear under two names. When people in the meetings talk at once, half of the words at best get the right name.

A real table will differ. The DM can change who said a line with two taps.

## Limits and privacy

- One recording at a time in each chronicle. It ends when the DM stops it, after 12 hours, or after 30 minutes without speech.
- At most 6 hours of speech per recording are sent to OpenAI.
- Sound is never stored on the server. OpenAI [says](https://developers.openai.com/api/docs/guides/your-data) it neither keeps sound sent to this service nor trains on it.
- A phone without a connection keeps unsent speech in the app's private storage, then deletes it once it is sent or 24 hours after the recording ends.
- Everyone in the chronicle can read its transcripts. The DM can correct, reassign or delete any line, and players their own. Loudness reports are deleted as soon as they are used. Voice patterns are deleted once every phone has reported, or a day after the recording ends.
- Tables are only readable through row security. Phones change them through functions that check the pass, of which only a hash is stored.

## Tests

Use a disposable, empty database with every migration applied, never the live project:

- `tests/transcripts.sql`: rules and permissions.
- `tests/transcripts-race.mjs`: six phones at the same moment.
- `tests/speech-match.mjs`: speaker matching.
- `deno test --allow-net=127.0.0.1 --allow-env functions/transcribe/index.test.ts`: the function, with a stand-in for OpenAI.
