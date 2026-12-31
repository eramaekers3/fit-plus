// Which stretch you get for a muscle.
//
// The routines decide that, say, your glutes need something. This picks which glute stretch:
//   - never the one you did the last time you stretched that muscle (or on your last stretch day),
//     as long as there's another that fits, and less often the one from the time before
//   - favorites come up more, but they sit out a turn like everything else, so never every time
//   - the rest is chance, fixed for the day: the plan doesn't reshuffle while you look at it
//
// Tonight's plan only looks at days before today, so stretching or tapping a heart now changes
// what comes next, not the routine you're in.
import { useMemo } from 'react';
import { get, put, useKind } from '../store.js';
import { idFor } from './ids.js';
import { addDays, todayISO } from './dates.js';

const FAV = 3; // how much likelier a favorite is
const AGAIN = [0, 0.4, 0.75]; // likelihood by how many times ago you did it for that muscle
const LOOKBACK = 35; // days

/** A stretch aimed at muscle `m`, not just touching it. */
export const hits = (s, m) => (s.t[m] || 0) >= 0.7;
export const topOf = (s) => Object.entries(s.t).sort((a, b) => b[1] - a[1])[0][0];

/** 0-1, the same all day for one stretch. */
const luck = (seed) => (parseInt(idFor(seed).slice(0, 8), 16) + 0.5) / 2 ** 32;

/**
 * Returns choose(options, muscle, need): one of `options`, or undefined when there are none.
 *   nights: [[stretch ids]] for each day you stretched, newest first (all before `date`)
 *   favs:   favorite stretch ids
 *   need:   { muscle: load }; a stretch that also covers other loaded muscles gets a small edge
 *   salt:   keeps different routines on the same day from all landing on the same picks
 */
export function chooser({ date, nights = [], favs = [], salt = '' }) {
  return (options, m, need = {}) => {
    if (options.length < 2) return options[0];
    const forIt = new Set(options.map((s) => s.id));
    const turns = nights.filter((n) => n.some((id) => forIt.has(id)));
    const chance = (s) => {
      const ago = turns.findIndex((n) => n.includes(s.id));
      const again = nights[0]?.includes(s.id) ? 0 : ago < 0 ? 1 : AGAIN[ago] ?? 1;
      const top = Math.max(need[m] || 0, 0.01);
      const also = Object.entries(s.t).reduce((a, [k, w]) => a + (k === m ? 0 : w * Math.min(1, (need[k] || 0) / top)), 0);
      return again * (favs.includes(s.id) ? FAV : 1) * (s.t[m] || 0.5) * (1 + 0.5 * also);
    };
    // A weighted draw: the highest luck^(1/chance) wins. What sat out only returns if nothing else fits.
    const draw = (s) => Math.log(luck(`${date}:${salt}:${s.id}`)) / Math.max(chance(s), 1e-6);
    return options.reduce((a, b) => (draw(b) > draw(a) ? b : a));
  };
}

/* ---------- What you did, and what you like ---------- */

/** The stretches from each day before `date`, newest first. Tonight's stretch and picked routines both count. */
export function nightsBefore(date, stretches, routines) {
  const from = addDays(date, -LOOKBACK);
  const days = {};
  for (const r of [...stretches, ...routines.filter((x) => x.kind === 'stretch')]) {
    if (!r.date || r.date >= date || r.date < from || !(r.moves || []).length) continue;
    (days[r.date] ||= new Set());
    r.moves.forEach((id) => days[r.date].add(id));
  }
  return Object.keys(days).sort().reverse().map((d) => [...days[d]]);
}

// One `stretchfav` record per stretch: { stretch, on, since, was }. `was` is what it was before
// today's taps, so today's plans hold still.
const favId = (id) => idFor(`stretchfav:${id}`);

export function toggleFavorite(id) {
  const r = get(favId(id));
  const today = todayISO();
  const on = !(r && r.on);
  put('stretchfav', { id: favId(id), stretch: id, on, since: today, was: r ? (r.since === today ? r.was : r.on) : false });
  return on;
}

/** Ids with a heart right now. */
export function useFavorites() {
  const recs = useKind('stretchfav');
  return useMemo(() => new Set(recs.filter((r) => r.on).map((r) => r.stretch)), [recs]);
}

/** What the pickers need for `date`: { date, nights, favs }. */
export function useVariety(date) {
  const stretches = useKind('stretch');
  const routines = useKind('routine');
  const recs = useKind('stretchfav');
  return useMemo(() => ({
    date,
    nights: nightsBefore(date, stretches, routines),
    favs: recs.filter((r) => (r.since < date ? r.on : r.was)).map((r) => r.stretch),
  }), [date, stretches, routines, recs]);
}
