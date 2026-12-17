// Your changes to the program's days, kept in settings so they sync:
//   dayEdits: { [day]: { sets: { [exercise]: +1 or -1… }, ss: { [exercise]: 'A' or '' } } }
// Exercises are the program's own (a slot), so a change stays put when you swap the exercise in it.
// Sets are kept as a difference, so the main lift still follows the week (4 × 5, then 5 × 3).
import { DAYS } from './program.js';
import { saveSettings } from '../store.js';
import { freeLetter, link, reletter, tidy } from './supersets.js';

export const editsFor = (settings, day) => (settings.dayEdits || {})[day] || {};
export const hasEdits = (settings, day) => {
  const e = editsFor(settings, day);
  return Object.values(e.sets || {}).some(Boolean) || !!e.ss;
};

/** A day's slots as you have them: { ...slot, sets, plus, ss }, in order. `phase` gives the main lift's sets. */
export function daySlots(day, settings, phase) {
  const e = editsFor(settings, day);
  const list = DAYS[day].slots.map((slot) => {
    const plus = (e.sets || {})[slot.ex] || 0;
    const base = slot.main ? Math.min(phase.main[0], slot.maxSets || 99) : slot.sets;
    return { ...slot, plus, sets: Math.max(1, base + plus), ss: (e.ss && slot.ex in e.ss ? e.ss[slot.ex] : slot.ss) || null };
  });
  return tidy(list);
}

const save = (settings, day, changes) => saveSettings({ dayEdits: { ...(settings.dayEdits || {}), [day]: { ...editsFor(settings, day), ...changes } } });

/** Changes how many sets an exercise gets on this day from now on. */
export const changeSets = (settings, day, ex, by) => {
  const sets = { ...(editsFor(settings, day).sets || {}) };
  const n = (sets[ex] || 0) + by;
  if (n) sets[ex] = n;
  else delete sets[ex];
  save(settings, day, { sets });
};

const ssMap = (list) => Object.fromEntries(list.map((x) => [x.ex, x.ss || '']));

/** Joins two neighbors into a superset, or splits the superset between them. `slots` is from daySlots. */
export function toggleLink(settings, day, slots, i) {
  const [a, b] = [slots[i], slots[i + 1]];
  let next;
  if (a.ss && a.ss === b.ss) {
    // Split here: what comes after gets its own letter (and stops being a superset if it's alone).
    const rest = new Set(slots.slice(i + 1).filter((x) => x.ss === a.ss).map((x) => x.ex));
    const letter = freeLetter(slots);
    next = reletter(slots.map((x) => (rest.has(x.ex) ? { ...x, ss: letter } : x)));
  } else if (a.ss && b.ss) next = reletter(slots.map((x) => (x.ss === b.ss ? { ...x, ss: a.ss } : x)));
  else next = a.ss ? link(slots, (x) => x === b, (x) => x === a) : link(slots, (x) => x === a, (x) => x === b);
  save(settings, day, { ss: ssMap(next) });
}

/** Makes a workout's supersets the day's supersets. Exercises you added just for today are left out. */
export function keepSupersets(settings, day, items) {
  const inDay = new Set(DAYS[day].slots.map((x) => x.ex));
  const now = ssMap(DAYS[day].slots.map((x) => ({ ex: x.ex, ss: (editsFor(settings, day).ss || {})[x.ex] ?? x.ss })));
  const here = new Set(items.map((it) => it.slot));
  // Exercises removed today keep their own pairing, under letters today's supersets aren't using.
  const taken = new Set(items.map((it) => it.ss).filter(Boolean));
  const spare = {};
  for (const ex of Object.keys(now)) {
    const l = now[ex];
    if (here.has(ex) || !l || !taken.has(l)) continue;
    if (!spare[l]) {
      spare[l] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((x) => !taken.has(x) && !Object.values(now).includes(x));
      taken.add(spare[l]);
    }
    now[ex] = spare[l];
  }
  for (const it of items) if (it.slot && inDay.has(it.slot)) now[it.slot] = it.ss || '';
  save(settings, day, { ss: now });
}

export function clearEdits(settings, day) {
  const dayEdits = { ...(settings.dayEdits || {}) };
  delete dayEdits[day];
  saveSettings({ dayEdits });
}
