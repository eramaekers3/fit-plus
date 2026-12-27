# fit+ for iPhone

A native app around the live site (fit-plus-sage.vercel.app). Changes to the site show up here without a new build; only changes in
this folder need one. The site talks to the phone through `src/lib/native.js`, which does nothing in Safari.

- During a workout, the Lock Screen and Dynamic Island show your set. Tap how many reps you had left to log it; then they count down your rest.
- During a stretch or warm-up, they show the one you're on with its countdown, plus back, pause and skip. `App/RoutineHub.swift` keeps it moving while
  the phone is locked, playing silence so iOS doesn't freeze the app (`src/lib/liveRoutine.js` is the page's half).
- Apple Watch: the same as a workout, plus heart rate and calories. Start the workout on your iPhone and it opens on your wrist.
- `WatchShared/Workout.swift` decides what set is next for both. The page describes the workout to it and saves what comes back (`src/lib/liveWorkout.js`).
- Finished workouts can be saved to Apple Health (Settings), unless your watch already recorded one.
- Widgets: your next workout and week, for the Home Screen and Lock Screen (`Shared/FitWidgets.swift`, fed by `src/lib/widget.js`).

The look: the site sends what's picked in Customize (`theme.set`, from `src/lib/theme.js`), and `Theme.swift` turns it into the colors, fonts and
corners everything outside the page is drawn with. It copies the numbers in `src/looks.css`, so a change there needs one here too. The file is
the same in all four apps. The fonts in `Fonts/` are open source (`FONT-LICENSES.txt`), renamed so they can't clash with others.

## Getting it on your phone

One time, with an Apple Developer membership:

1. [App Store Connect](https://appstoreconnect.apple.com) → Users and Access → Integrations → App Store Connect API → make a
   **Team key** with the **Admin** role and download the `.p8` file (Apple only lets you download it once).
2. GitHub → this repo → Settings → Secrets and variables → Actions → add:
   - `ASC_KEY_ID`: the key's ID
   - `ASC_ISSUER_ID`: the Issuer ID above the list of keys
   - `ASC_KEY_P8`: everything in the `.p8` file
   - `APPLE_TEAM_ID`: from [your membership page](https://developer.apple.com/account)
3. GitHub → Actions → iPhone app → Run workflow (on `main`). The first run registers `com.eramaekers.fitplus` and then stops within a minute.
4. App Store Connect → Apps → + → New App: iOS, any unused name, bundle ID `com.eramaekers.fitplus`, any SKU.
5. Run the workflow again. When it's done, add yourself under TestFlight → Internal Testing and open TestFlight on your phone.

Pushing to `iphone-app` instead makes a practice release build and sends nothing.

After that, any change to `ios/` on `main` builds and uploads by itself. TestFlight builds last 90 days.

## Notifications

The ones the server sends need Apple's push key: developer.apple.com → Keys → + → Apple Push Notifications service. Add to this
app's Vercel project: `APNS_KEY` (everything in that `.p8` file), `APNS_KEY_ID` and `APPLE_TEAM_ID`. The same key works for all the apps.
