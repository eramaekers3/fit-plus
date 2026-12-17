# fit+

Workouts and health, in the same style as lifestyle+ and shoot+ (dark grainy look, springy motion,
haptics, accent color, logo color and heading font choices). Installed from Safari to the Home Screen.

It runs Ethan's 8-Week Galpin Program for you: every lift day it works out the exercises, sets, weight,
reps and rest from what you logged last time, then adjusts for how you feel today.

- **Today** — which week of the 8 you're in, the next workout with its main lift's weight, this week's
  lifts / zone 2 minutes / hard session, protein so far, your weight trend and your vertical.
- **Train** — pick a day (it suggests the next one), rate soreness per muscle, sleep and basketball, see
  exactly what changed and why, then lift: target weight on each exercise, tap reps-left-in-the-tank to
  log a set, the rest timer starts on its own. Warm-up checklist, supersets, finish with a back rating.
- **Fuel** — protein against 0.8 g per pound (from your latest weigh-in), one-tap saved meals, the last
  7 days, weight with a 7-day average and whether you're gaining at the right pace.
- **Progress** — estimated max on each main lift, weekly sets per muscle against Galpin's 10–20, zone 2
  per week, vertical jump tests, back ratings and what came before flare-ups, records, history.
- **Focus** — an optional pick on the body check (Balanced by default): Chest, Back, Shoulders, Arms, Legs
  or Abs. Jumps and the main lift never change. Hypertrophy work led by that area gets one more set; if the
  day doesn't train it, a focus exercise takes the place of one of the day's other accessories (same spot,
  superset and sets), so the workout doesn't get longer. Abs, the main slot and other focus work are never
  replaced; it picks the accessory whose muscle the day already trains most elsewhere. Sore muscles (2+)
  get nothing extra; deloads skip the extra sets but still swap; the minimum session gets nothing. Same
  focus 3 lifts in a row → it suggests the area with the fewest sets this week. `FOCUS` in
  `src/lib/program.js`, `addFocus` in `src/lib/engine.js`.
- **Gym / Home** — a switch on Train. Home swaps in versions for the home gym (dumbbells, the Body-Solid
  cable machine, bench, plyo box, stability ball): dumbbell bench, goblet squats, dumbbell RDLs, ball
  hamstring curls, and forward/sideways jumps instead of box or max-height jumps (low ceiling). Home machine
  lifts track their own weights. The list is `HOME` in `src/lib/program.js`.
- **2 / 3 / 4 lift days** — a switch at the top of Plan (also in Settings). 3 is the original program;
  2 folds it into two longer full-body days (Day A, Day B); 4 is lower / upper / lower / upper. All three use
  the same exercises, so weights carry over. The week plan never puts two leg days back to back, but an
  upper day can sit next to another lift. The days are `DAYS` and `SPLITS` in `src/lib/program.js`.
- **Abs** — two short pieces a week, each paired as a superset with a lift you're already resting from:
  leg lifts and the crunch machine (ab rolls instead of the machine at home). 3 days: Day 1 and Day 3;
  2 days: Day A and Day B; 4 days: Upper 1 and Upper 2.
- **Usual lift times** — fit+ notes when you start each workout. Once you've started at about the same time
  (within 45 min) on the same weekday in 2 of the last 3 weeks, that becomes your usual time: the week plan on
  Today puts that weekday's lift there (marked "usual") when your calendar's free, and the lift-day reminders
  use it (morning heads-up + 30 min before). Turn it off in Settings. `liftHabits` in `src/lib/weekplan.js`.
- **Plan** — the 8 weeks, each day's exercises with next time's weights, swaps (lat pulldown for pull-ups,
  safety bar for front squat…), setting a weight by hand, the warm-up and the rules.
- **+ button** — log protein, a weigh-in or cardio.

## How the workouts are written

All in `src/lib/engine.js`, from the program in `src/lib/program.js`:

- **Weeks** from the Monday you pick: 1–3 build (main lifts 4 × 5), 4 deload, 5–7 strength (5 × 3),
  8 deload + vertical retest. Then it starts again with your new numbers.
- **Main lifts**: every rep with 2+ in the tank → +5 lb next week. Missed reps or failure → same weight.
  Missed reps on 2+ sets → 5% lighter. Moving to 5 × 3 → worked out from your estimated max
  (weight × (1 + (reps + reps in reserve) / 30)).
- **Hypertrophy**: top of the rep range on every set → +5 lb (dumbbells) or +10 lb (machines) and back to
  the bottom of the range; otherwise same weight, aim for one more rep.
- **Deloads**: half the sets, same weights, jumps 2 × 3.
- **Soreness** (0–3 per muscle): 2 → one set fewer, main lifts aim for 3 in the tank; 3 → hypertrophy for
  that muscle skipped, main lift 10% lighter. Legs 2+ or basketball yesterday → half the jumps. Low back
  2+ → front squat becomes split squats, trap bar 15% lighter. Soreness only changes that day; next
  week's weights come from what you actually lifted.
- **Back over 3/10** last session → lower-body main lift 10% lighter next time.
- **Under 6 hours of sleep** → it offers the minimum session (jumps + main lift).

## Looks

Mist and Glow (each in light, dark or matching the iPhone) and Classic, picked in Settings → Customize
along with the accent, heading font, spacing, corners, background color, tab names and Today's cards.

- `src/styles.css` is the whole app and is what Classic uses. `src/looks.css` sits on top for Mist and Glow
  and only applies when `<html>` has `data-skin`. Colors there are variables per look and per light/dark, with
  one color per activity (`--k-lift`, `--k-z2`, `--k-hard`, `--k-food`…).
- `src/components/TodaySkin.jsx` has Today's cards for Mist and Glow; Classic's are in `src/views/TodayView.jsx`.
  `WorkoutShape.jsx` draws a workout as its sets: bars in Mist, a dial in Glow.
- `src/lib/theme.js` lists the choices and puts them on the page. `index.html` sets the look early so the loading screen matches.
- For words in an accent or status color, use the `-t` variables (`--sun-t`, `--mint-t`…), which stay readable on light pages.
- `src/lib/homeCards.js` lists Today's cards and which can be half width.

### Your own sets and supersets

Change them during a workout (under each exercise) or for good in Plan or Train → Edit. Permanent changes are in the
`dayEdits` setting (`src/lib/dayedits.js`) and `prescribe` applies them before deloads and soreness, so those still cut
from your numbers. `src/lib/supersets.js` has the pairing rules.

### Time left

`src/lib/pace.js` estimates it from when each set was logged in your last 16 workouts: the usual time between sets for each
exercise, leaning on its planned rest until there's enough history, plus your usual warm-up.

## Run it on your computer

```bash
npm install
npm run dev
```

It starts with sample data (you're in week 3 of a made-up block). Tap **Clear it** at the top to start
fresh, then pick the Monday your week 1 starts.

## Set up the database (Supabase)

fit+ lives in the **same Supabase project as lifestyle+ and shoot+**, in its own tables (`fit_records`
and `fit_record_history`), so the apps never see or change each other's data. Your sign-in is shared:
the same email and password work in all three.

1. In that Supabase project, open **SQL Editor → New query**, paste `supabase/fit-plus.sql`, press **Run**.
2. **Project Settings → API**: copy the **Project URL** and the **anon public** key (the same ones lifestyle+ uses).
3. Copy `.env.example` to `.env` and paste the two values in. Restart `npm run dev`.
4. Open **Settings** (top right) and sign in with your lifestyle+ account.

## Put it on your iPhone

1. Make a new GitHub repo (for example `fit-plus`) and push this folder to it.
2. At [vercel.com](https://vercel.com), import the repo. It detects Vite.
3. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then deploy.
4. Open the site in **Safari** → **Share → Add to Home Screen**.

Long-press the Home Screen icon for **Start workout** and **Log protein** shortcuts. Sign in again inside
the installed app.

## How the data works

Same as lifestyle+: every workout, weigh-in, protein entry, cardio session and vertical test is one row in
a records table. Changes save on the phone first (works offline, including mid-workout in a gym with no
signal), then sync. Newer edits win. Row Level Security means only your account can read your rows.

## Project map

```
src/
  App.jsx                    tabs, header, + button, rest timer bar, which sheet is open
  store.js                   local storage + Supabase sync + sign in (from lifestyle+)
  seed.js                    sample data
  lib/program.js             the 8-week program: exercises, days, weeks, warm-up, back rules
  lib/engine.js              weeks, progression, today's adjustments, weekly sets, records
  lib/data.js                reading and writing workouts, weigh-ins, protein, cardio
  lib/rest.js                the rest timer
  lib/logo.js                the glass dumbbell + plus mark (header, loading screen, icons)
  views/                     Today, Train, Fuel, Progress, Plan
  components/QuickLog.jsx    the + sheet and the vertical test
  components/Charts.jsx      line, band bars, column bars
  styles.css                 lifestyle+ styles plus fit+ pieces at the end
supabase/fit-plus.sql        the tables (run once)
```

Not medical advice. Pain that's sharp, lingers, or runs down a leg means stop and see a physical therapist.
