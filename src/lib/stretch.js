// The nightly stretch: about 5 minutes, built from what you trained today and yesterday.
//
// Inputs: your fit+ lift days (which exercises you logged, soreness from the body check, back
// pain after), cardio you logged here (basketball, zone 2, intervals, walks) and Apple Health
// workouts pulled through lifestyle+. Each one loads muscle groups; today counts fully,
// yesterday a bit less. The routine picks the stretches that cover the most loaded groups,
// keeps the low back in mind (leg days tend to leave it tight), and orders them
// standing → kneeling → lying so you end on the floor, ready for bed.
//
// Training decides which muscles; variety.js decides which stretch for each one, so the same kind
// of day doesn't get the same routine. The stretches themselves are in stretches.js.
import { useMemo } from 'react';
import { put, useRecord } from '../store.js';
import { STRETCHES, STRETCH } from './stretches.js';
import { chooser, hits, useVariety } from './variety.js';
import { idFor } from './ids.js';
import { addDays } from './dates.js';
import { EXERCISES, DAYS } from './program.js';
import { useSessions, useCardio } from './data.js';
import { useHealthWorkouts } from './lifestyle.js';

export const MUSCLES = {
  quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves', hips: 'Hip flexors',
  adductors: 'Inner thighs', lowback: 'Low back', back: 'Lats & upper back', chest: 'Chest',
  shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', core: 'Core',
};

// Exercises → muscles come from program.js (`muscles` count fully, `also` half). These add the
// hips and inner thighs, which the program doesn't rate but a stretch cares about.
const EXTRA = {
  boxjump: ['hips'], broadjump: ['hips', 'calves'], cmj: ['hips'],
  bss: ['hips', 'adductors'], splitsquat: ['hips', 'adductors'],
  frontsquat: ['adductors', 'hips'], ssbsquat: ['adductors', 'hips'], legpress: ['adductors'],
  trapbar: ['hips'],
};

// Exercise names from anywhere else (or a renamed fit+ exercise), matched loosely.
const BY_NAME = [
  [/jump|hop|bound/i, ['quads', 'glutes', 'calves']],
  [/deadlift|rdl|good ?morning/i, ['hamstrings', 'glutes', 'lowback']],
  [/squat|lunge|step-?up|leg press/i, ['quads', 'glutes', 'hips']],
  [/hip thrust|bridge/i, ['glutes', 'hamstrings']],
  [/ham(string)? curl|leg curl|nordic/i, ['hamstrings']],
  [/calf/i, ['calves']],
  [/bench|chest|push-?up|fly|dip/i, ['chest', 'triceps', 'shoulders']],
  [/row|pull-?up|pulldown|chin/i, ['back', 'biceps']],
  [/shoulder|overhead|lateral|raise|press/i, ['shoulders', 'triceps']],
  [/tricep|pushdown|extension|skull/i, ['triceps']],
  [/curl/i, ['biceps']],
  [/plank|pallof|carry|ab|core|crunch/i, ['core']],
];

// Apple Health workout types → [muscle, weight].
// fit+'s own cardio logs.
const FIT_CARDIO = {
  bball: ['basketball', [['calves', 1], ['hips', 0.8], ['quads', 0.8], ['adductors', 0.7], ['glutes', 0.6], ['hamstrings', 0.5], ['lowback', 0.3]]],
  intervals: ['intervals', [['calves', 0.8], ['hips', 0.7], ['quads', 0.7], ['hamstrings', 0.6], ['glutes', 0.4]]],
  zone2: ['zone 2', [['calves', 0.6], ['hips', 0.5], ['quads', 0.5], ['hamstrings', 0.4]]],
  walk: ['a walk', [['calves', 0.4], ['hips', 0.3], ['hamstrings', 0.2]]],
};

const CARDIO = [
  [/basketball/i, 'basketball', [['calves', 1], ['hips', 0.8], ['quads', 0.8], ['adductors', 0.7], ['glutes', 0.6], ['hamstrings', 0.5], ['lowback', 0.3]]],
  [/run|jog/i, 'a run', [['calves', 1], ['hamstrings', 0.8], ['hips', 0.8], ['quads', 0.6], ['glutes', 0.4]]],
  [/cycl|bike|spin/i, 'a ride', [['quads', 0.9], ['hips', 0.8], ['glutes', 0.4], ['calves', 0.3]]],
  [/walk|hik/i, 'a walk', [['calves', 0.4], ['hips', 0.3], ['hamstrings', 0.2]]],
  [/swim|row/i, 'cardio', [['back', 0.7], ['shoulders', 0.7], ['chest', 0.3]]],
  [/elliptical|stair/i, 'cardio', [['quads', 0.6], ['calves', 0.6], ['hips', 0.5], ['glutes', 0.4]]],
];

const GAP = 5; // seconds to get into each stretch (and to switch sides)
const TARGET = 300;
const MAX = 390; // a little over 5 minutes is fine (there's always a hamstring stretch)

/** How long a routine takes, getting into position included. */
export const stretchSecs = (s) => (s.sides ? s.secs * 2 + GAP : s.secs) + GAP;
export const READY_SECS = GAP;

/** Standing → kneeling → lying, calm ones last. */
export const inFlow = (a, b) => a.pos - b.pos || (a.calm ? 1 : 0) - (b.calm ? 1 : 0) || STRETCHES.indexOf(STRETCH[a.id]) - STRETCHES.indexOf(STRETCH[b.id]);

function addLoad(load, muscles, w) {
  for (const m of muscles) load[m] = (load[m] || 0) + w;
}

function exLoad(load, exId, name, k) {
  const ex = EXERCISES[exId];
  if (ex) {
    addLoad(load, ex.muscles || [], k);
    addLoad(load, ex.also || [], k * 0.5);
    addLoad(load, EXTRA[exId] || [], k * 0.5);
    return;
  }
  const hit = BY_NAME.find(([re]) => re.test(name || ''));
  if (hit) addLoad(load, hit[1], k * 0.8);
}

/** A lift day: the exercises you logged sets for (or the whole day's plan if none are logged yet). */
function sessionLoad(load, s, k) {
  const items = (s.items || []).filter((it) => (it.log || []).length);
  if (items.length) items.forEach((it) => exLoad(load, it.ex, it.name, k));
  else if (s.status === 'done' && DAYS[s.day]) DAYS[s.day].slots.forEach((sl) => exLoad(load, sl.ex, '', k));
  // Soreness from the body check (0-3) and back pain after (0-10) push the stretch toward those spots.
  const sore = (s.check && s.check.sore) || {};
  for (const [m, v] of Object.entries(sore)) if (MUSCLES[m] && v > 0) load[m] = (load[m] || 0) + v * k;
  if (Number(s.backPain) > 0) load.lowback = (load.lowback || 0) + Math.min(6, Number(s.backPain)) * k;
}

const LEGS = ['quads', 'hamstrings', 'glutes'];
const SMALL = ['biceps', 'triceps', 'core'];
const UPPER = ['chest', 'back', 'shoulders'];

/**
 * Builds the routine for the night of `date` from that day's and the day before's training.
 * `nights` and `favs` (variety.js) are what you've stretched lately and your favorites.
 * Returns { items, secs, why, focus: [muscle labels], rest: bool }.
 */
export function buildStretch({ date, sessions = [], cardio = [], health = [], nights = [], favs = [] }) {
  const yday = addDays(date, -1);
  const load = {};
  const why = { today: [], yday: [] };
  const note = (bucket, label) => !why[bucket].includes(label) && why[bucket].push(label);
  const cardioLoad = (pairs, mins, k) => {
    const scale = k * Math.min(1.5, Math.max(0.4, (mins || 30) / 45)) * 2;
    for (const [m, w] of pairs) load[m] = (load[m] || 0) + w * scale;
  };

  for (const [d, k, bucket] of [[date, 1, 'today'], [yday, 0.6, 'yday']]) {
    // Lift days: finished ones, or today's if you've logged sets and haven't hit Finish yet.
    const lifts = sessions.filter((s) => s.date === d && (s.status === 'done' || (s.items || []).some((it) => (it.log || []).length)));
    for (const s of lifts) {
      sessionLoad(load, s, k);
      note(bucket, DAYS[s.day] ? DAYS[s.day].short.toLowerCase() : 'lift');
    }
    // Cardio logged in fit+, then Apple Health workouts that weren't already logged here.
    const logged = new Set();
    for (const c of cardio.filter((x) => x.date === d)) {
      const kind = FIT_CARDIO[c.type];
      if (!kind) continue;
      cardioLoad(kind[1], c.min, k);
      logged.add(kind[0]);
      note(bucket, kind[0]);
    }
    for (const h of health.filter((x) => x.date === d)) {
      const kind = CARDIO.find(([re]) => re.test(h.type || ''));
      if (kind) {
        if (logged.has(kind[1])) continue;
        cardioLoad(kind[2], h.minutes, k);
        note(bucket, kind[1]);
      } else if (/strength|functional|cross/i.test(h.type || '') && !lifts.length) {
        // A lift in Apple Health with no fit+ session: assume full body.
        addLoad(load, ['quads', 'glutes', 'hamstrings', 'back', 'chest', 'shoulders'], k);
        note(bucket, 'a lift');
      }
    }
  }

  // Leg days tend to leave the low back tight, so it always gets something after one.
  const legLoad = LEGS.reduce((a, m) => a + (load[m] || 0), 0);
  if (legLoad > 1.5) load.lowback = Math.max(load.lowback || 0, 1 + legLoad * 0.15);

  const rest = Object.keys(load).length === 0;
  // Arms and core recover fast and don't need much stretching; big muscles and hips come first.
  for (const m of SMALL) if (load[m]) load[m] *= 0.5;
  // A small floor so short days still get a full 5 minutes; on rest days, a general hips-and-back wind-down.
  for (const m of Object.keys(MUSCLES)) if (!SMALL.includes(m)) load[m] = (load[m] || 0) + (rest ? 0.5 : 0.1);
  if (rest) {
    load.lowback += 0.8;
    load.hips += 0.4;
  }

  const focus = Object.entries(load)
    .filter(([m]) => m !== 'core')
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([m]) => MUSCLES[m]);

  const left = { ...load };
  const picked = [];
  let secs = 0;
  const choose = chooser({ date, nights, favs });
  const fits = (s) => !picked.includes(s) && !(s.group && picked.some((p) => p.group === s.group)) && secs + stretchSecs(s) <= MAX;
  /** Adds a stretch for muscle `m`, if one fits. */
  const add = (m) => {
    const s = choose(STRETCHES.filter((x) => !x.calm && !x.desk && hits(x, m) && fits(x)), m, left);
    if (!s) return false;
    picked.push(s);
    secs += stretchSecs(s);
    // Diminishing returns: a covered muscle counts for less next time.
    for (const [k, w] of Object.entries(s.t)) left[k] = (left[k] || 0) * (1 - 0.7 * w);
    return true;
  };
  const covered = (m) => picked.some((p) => hits(p, m));
  const byNeed = (ms) => [...ms].sort((a, b) => (left[b] || 0) - (left[a] || 0));

  // Every night gets a hamstring stretch, lying down.
  add('hamstrings');
  // Then what you worked hardest, something for the low back after legs, and at least one upper
  // stretch on a real upper-body day even when the legs are the bigger load.
  const main = byNeed(Object.keys(MUSCLES)).find((m) => m !== 'core' && !covered(m));
  if (main) add(main);
  if (legLoad > 1.5 && !covered('lowback')) add('lowback');
  const upper = byNeed(UPPER.filter((m) => load[m] >= 1.5))[0];
  if (upper && !UPPER.some(covered)) add(upper);
  // Fill the time, one muscle after another. A muscle gets a second stretch only once nothing else fits.
  while (secs < TARGET - 20) {
    const order = byNeed(Object.keys(MUSCLES));
    if (!order.filter((m) => !covered(m)).some(add) && !order.some(add)) break;
  }
  // Room left over: end on a calm one.
  if (secs < TARGET) {
    const calm = choose(STRETCHES.filter((s) => s.calm && fits(s)), 'lowback', left);
    if (calm) {
      picked.push(calm);
      secs += stretchSecs(calm);
    }
  }

  const items = picked.sort(inFlow);
  return { items, secs, why, focus, rest };
}

/** One line on what tonight's routine is built from. */
export function whyLine({ why, rest }) {
  if (rest) return 'No training today or yesterday, so this is a general wind-down for your hips and back.';
  const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0]);
  const parts = [];
  if (why.today.length) parts.push(`today’s ${list(why.today)}`);
  if (why.yday.length) parts.push(`yesterday’s ${list(why.yday)}`);
  return `Built for ${parts.join(' and ')}.`;
}

/** Tonight's routine, kept in step with your lifts, cardio and Apple Health. */
export function useStretch(date) {
  const sessions = useSessions();
  const cardio = useCardio();
  const health = useHealthWorkouts();
  const { nights, favs } = useVariety(date);
  return useMemo(() => buildStretch({ date, sessions, cardio, health, nights, favs }), [date, sessions, cardio, health, nights, favs]);
}

/** One `stretch` record per night you finish the routine. */
const stretchId = (date) => idFor(`stretch:${date}`);

export function useStretched(date) {
  const rec = useRecord(stretchId(date));
  return !!(rec && rec.at);
}

/** `items`: what you did, so the next nights can switch it up. */
export function markStretched(date, items = []) {
  put('stretch', { id: stretchId(date), date, moves: items.map((x) => x.id), at: new Date().toISOString() });
}
