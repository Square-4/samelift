# SameLift for Hevy

**One lift. Two names. Half your history.**

Hevy keeps a separate chart, records and previous weights for every exercise name. If you imported from
Strong, made your own exercise before finding Hevy's, or duplicated one, a single lift can end up split
in two. SameLift finds those lifts, shows both histories on one chart, and joins them inside Hevy.

An independent add-on. Not made, sponsored or endorsed by Hevy.

## Try it without an account

Open <https://samelift.hevy-square.workers.dev/?sample>, or go to
<https://samelift.hevy-square.workers.dev> and choose **Try with sample workouts**, or run it on your computer (Node 20 or newer,
nothing to install):

```
npm start
```

Then open <http://localhost:8787/?sample>. The sample is a made-up account with four split lifts, one of
them a trap (same name, different machine).

## Test it with your own Hevy account

1. Choose **Connect Hevy** and approve.
2. Pick a lift from the list. If you have no split lifts, use **Pick two yourself** with any two exercises
   that are measured the same way. You can undo it.
3. Read the preview, answer who can see the workouts, and press **Join**.
4. Open the exercise in Hevy to see the joined history.
5. Press **Undo** to put the old name back.

## What keeps your log safe

- **Preview.** Every workout that would change is listed, and each can be unticked.
- **One first.** It edits one workout, reads it back from Hevy and compares everything. If anything apart
  from the exercise name changed, it stops there and says what.
- **Fresh copy each time.** Hevy's API replaces the whole workout on every edit, so SameLift reads the
  workout again just before editing. If you changed it in the meantime, it's left alone.
- **Photos.** Workouts with a photo or video are skipped, because an edit could remove them.
- **Privacy.** Hevy requires a private or not-private setting with every edit but doesn't tell apps the
  current one. SameLift asks you. It never guesses.
- **Undo.** The undo list is saved before each edit, so it survives a closed page. You can also save it as
  a file.

## Limits

- Exercises measured in different ways (weight and reps, time, distance) can't be joined.
- Apps can't delete exercises, so you delete the empty name in Hevy yourself. The app shows how.
- Hevy doesn't show apps the note at the top of a routine, so updating routines is off by default.
- If you delete the old exercise in Hevy, undo may not work.
- Personal records and charts belong to Hevy. SameLift changes the workouts; Hevy works out the rest.

## How it uses the Hevy API

| Permission | Why |
|---|---|
| `modify-workout` | Read workouts and change the exercise name in them |
| `modify-routine` | Read routines and, if you tick the box, swap the name there too |
| `read-exercise` | Compare names, equipment and muscles |
| `read-profile` | Your user ID, username and kg or lb setting |

Sign-in uses Hevy's OAuth. The client secret stays on the server. Tokens are kept in an encrypted,
HttpOnly cookie. There's no database, no analytics and no AI at run time; the server doesn't save or log
workouts.

## Run it with your own Hevy app

1. Create an app at <https://developers.hevy.com/apps> with the four permissions above and the redirect
   address `http://localhost:8787/auth/callback`.
2. Copy `.env.example` to `.env` and fill it in.
3. `npm start`

To host it on Cloudflare Workers, set `HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET` and `SESSION_KEY`
as secrets and deploy with `wrangler.jsonc`. Add `<your address>/auth/callback` as a redirect address in Hevy.

## Tests

```
npm test
```

They cover matching, merge plans, sign-in, token refresh, rate limits, lost replies, and a full join and
undo that must leave every workout's exercises exactly as they were. They run against a pretend Hevy server in
`test/fake-hevy.mjs`. To click through the whole flow against it, run `node test/dev-with-fake.mjs` and
open <http://localhost:8790>.

Built with help from Claude. MIT licence.
