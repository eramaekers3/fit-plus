// How long a workout takes you, learned from when you tapped each set in past workouts.
// The time for a set runs from the set before it to that set: the rest, the walk over, and the lifting.
// Exercises with little or no history lean on their planned rest, scaled by how fast you usually go.
import { useEffect, useMemo, useState } from 'react';
import { useSessions } from './data.js';

const WORKOUTS = 16; // how many past workouts count
const RECENT = 9; // and how many of an exercise's latest sets
const MIN_GAP = 15; // seconds: closer together means sets logged in a batch
const MAX_GAP = 15 * 60; // longer means a break, not a set
const WARMUP = 10 * 60;

const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Seconds for one set with no history: its rest, the work, and setting up for an exercise's first set. */
const planned = (it, first) => (Number(it.rest) || 90) + (it.kind === 'jump' ? 15 : it.perSide ? 70 : 40) + (first ? 45 : 0);

const timed = (session) =>
  (session.items || [])
    .flatMap((it) => (it.log || []).map((l, i) => ({ ex: it.ex, first: i === 0, plan: planned(it, i === 0), t: Date.parse(l.at) })))
    .filter((x) => x.t)
    .sort((a, b) => a.t - b.t);

/** What your past workouts say: a function giving the seconds for a set, and your usual warm-up. */
export function learnPace(sessions) {
  const past = sessions
    .filter((s) => s.status === 'done' || s.status === 'active')
    .sort((a, b) => b.date.localeCompare(a.date) || (b.startedAt || '').localeCompare(a.startedAt || ''))
    .slice(0, WORKOUTS);
  const gaps = []; // newest first
  const leads = [];
  for (const s of past) {
    const sets = timed(s);
    if (!sets.length) continue;
    const lead = (sets[0].t - Date.parse(s.startedAt)) / 1000;
    if (lead >= 60 && lead <= 40 * 60) leads.push(lead);
    for (let i = sets.length - 1; i > 0; i--) {
      const sec = (sets[i].t - sets[i - 1].t) / 1000;
      if (sec >= MIN_GAP && sec <= MAX_GAP) gaps.push({ ...sets[i], sec });
    }
  }
  const speed = gaps.length >= 6 ? Math.min(2, Math.max(0.4, median(gaps.map((g) => g.sec / g.plan)))) : 1;
  const byEx = new Map();
  for (const g of gaps) {
    const k = `${g.ex}|${g.first}`;
    if (!byEx.has(k)) byEx.set(k, []);
    if (byEx.get(k).length < RECENT) byEx.get(k).push(g.sec);
  }
  return {
    set(it, first) {
      const guess = planned(it, first) * speed;
      const seen = byEx.get(`${it.ex}|${first}`);
      return seen ? (median(seen) * seen.length + guess) / (seen.length + 1) : guess;
    },
    warmup: leads.length ? (median(leads.slice(0, RECENT)) * leads.length + WARMUP) / (leads.length + 1) : WARMUP,
  };
}

/**
 * Seconds left in a workout: every set not logged yet, less the time already gone since the last one.
 * Before the first set it includes the warm-up. `startedAt` is null for a workout that hasn't begun.
 */
export function secondsLeft({ items, startedAt = null, pace, now = Date.now(), quick = false }) {
  let left = 0;
  let nextSet = 0; // the soonest set to come
  let last = 0;
  let any = false;
  const todo = items.filter((it) => !it.skipped);
  for (const it of items) for (const l of it.log || []) {
    any = true;
    last = Math.max(last, Date.parse(l.at) || 0);
  }
  for (const it of todo) {
    for (let i = (it.log || []).length; i < it.sets; i++) {
      const sec = pace.set(it, i === 0);
      if (!nextSet) nextSet = sec;
      left += sec;
    }
  }
  if (!left) return 0;
  if (any) return left - Math.min(Math.max(0, (now - last) / 1000), nextSet);
  // Your warm-up time runs up to the first set, so it stands in for that set's own time.
  // The quick warm-up is about 6 of the full 10 minutes.
  const lead = Math.max(pace.warmup * (quick ? 0.6 : 1), nextSet);
  const gone = startedAt ? Math.max(0, (now - Date.parse(startedAt)) / 1000) : 0;
  return left - nextSet + lead - Math.min(gone, lead);
}

const words = (sec) => {
  const m = Math.max(1, Math.round(sec / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

function usePace() {
  const sessions = useSessions();
  return useMemo(() => learnPace(sessions), [sessions]);
}

/** "52 min" for a workout you haven't started. */
export function useWorkoutLength(items, quick = false) {
  const pace = usePace();
  return useMemo(() => (items ? words(secondsLeft({ items, pace, quick })) : ''), [items, pace, quick]);
}

/** { left: "24 min", at: "5:48" } for the running workout, kept current; null before it starts and once every set is in. */
export function useTimeLeft(session) {
  const pace = usePace();
  const [now, setNow] = useState(Date.now);
  const on = !!session && session.status === 'active';
  useEffect(() => {
    if (!on) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 15000);
    document.addEventListener('visibilitychange', tick); // back from the lock screen
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [on, session]);
  if (!on) return null;
  const sec = secondsLeft({ items: session.items || [], startedAt: session.startedAt, pace, now, quick: !session.minimal && session.length === 'quick' });
  if (!sec) return null;
  return { left: words(sec), at: new Date(now + sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '') };
}
