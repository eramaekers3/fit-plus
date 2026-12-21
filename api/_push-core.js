// Decides which fit+ reminders are due right now for one person. No database or network here,
// so it can be tested on its own; api/push-tick.js gathers the data and does the sending.

// Defaults for Settings → Notifications. Times are minutes after midnight; days are 1 = Mon … 7 = Sun.
export const DEFAULT_NOTIFY = {
  rest: true, // push when the rest timer is up
  sound: true, // and a chime in the app
  lift: true, // lift-day morning reminder
  liftAt: 8 * 60,
  liftLead: true, // and a heads-up 30 min before a planned lift
  stretch: true,
  stretchAt: 21 * 60 + 30,
  weigh: true,
  weighDay: 1,
  weighAt: 7 * 60 + 30,
};
export const LEAD = 30;

// The tick runs every minute; a few minutes of grace covers a late or skipped run. Each reminder
// has a key, and push_log makes sure a key is only ever sent once.
const GRACE = 4;
const isDue = (nowMin, target) => nowMin - target >= 0 && nowMin - target < GRACE;

const pad = (n) => String(n).padStart(2, '0');
// Notifications are short: "9:00", "4:30" (no am/pm).
export const minLabel = (m) => `${(Math.floor(m / 60) % 24) % 12 || 12}:${pad(m % 60)}`;
export const addDays = (s, n) => {
  const d = new Date(`${s}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** 1 = Mon … 7 = Sun */
export const dowOf = (s) => ((new Date(`${s}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const weekStartOf = (s) => addDays(s, 1 - dowOf(s));

/** The date and minute of the day where the phone is. */
export function localParts(d, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz || 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute };
}

/** Whether any reminder could be due this minute, so the tick only reads data when it needs to. */
export function anyDue(notify, date, min) {
  const n = { ...DEFAULT_NOTIFY, ...(notify || {}) };
  const dow = dowOf(date);
  return (
    (n.lift && (isDue(min, n.liftAt) || n.liftLead)) ||
    (n.stretch && isDue(min, n.stretchAt)) ||
    (n.weigh && dow === n.weighDay && isDue(min, n.weighAt))
  );
}

/**
 * Returns [{ key, tag, title, body, url }] for reminders due at `now`.
 * Style: the title says what to do, the line under it gives one detail. No app name, no emoji.
 * `tag` is the kind (kept in the notification's data). On the phone every new fit+ notification replaces the last one (see public/sw.js).
 *   notify:     settings.notify
 *   lifts:      today's planned lifts from the week plan [{ label, start?, end?, main? }]
 *   liftedToday, stretched, weighedToday: booleans
 */
export function dueNotifications({ now, tz, notify, lifts = [], liftedToday = false, stretched = false, weighedToday = false }) {
  const n = { ...DEFAULT_NOTIFY, ...(notify || {}) };
  const { date, min } = localParts(now, tz);
  const dow = dowOf(date);
  const out = [];

  // 1. Lift day: in the morning, and 30 minutes before the planned time.
  if (n.lift && lifts.length && !liftedToday) {
    const l = lifts[0];
    const when = l.start != null ? `${minLabel(l.start)}${l.end != null ? `–${minLabel(l.end)}` : ''}` : '';
    if (isDue(min, n.liftAt) && (l.start == null || l.start - LEAD > min)) {
      out.push({ key: `lift:${date}`, tag: 'lift', title: 'Lift today', body: when ? `${l.label} · ${when}` : l.label, url: '/#train' });
    }
    if (n.liftLead && l.start != null && isDue(min, l.start - LEAD)) {
      out.push({ key: `lift-lead:${date}:${l.start}`, tag: 'lift', title: 'Head to the gym', body: `${l.label} · ${when}`, url: '/#train' });
    }
  }

  // 2. Tonight's stretch.
  if (n.stretch && !stretched && isDue(min, n.stretchAt)) {
    out.push({ key: `stretch:${date}`, tag: 'stretch', title: 'Stretch tonight', body: '5 min', url: '/#today' });
  }

  // 3. Weekly weigh-in.
  if (n.weigh && dow === n.weighDay && !weighedToday && isDue(min, n.weighAt)) {
    out.push({ key: `weigh:${date}`, tag: 'weigh', title: 'Weigh in', body: 'Before breakfast', url: '/#weigh' });
  }

  return out;
}
