// The iPhone app's Lock Screen and watch, during a workout. They get the workout from here, and sets
// logged there come back here to be saved. Does nothing in Safari.
//
// A set logged out there carries an id (`wid`), kept on the saved set, so one that arrives twice
// counts once. ios/WatchShared/Workout.swift is the other half.
import { useEffect } from 'react';
import { get, patch, useSettings } from '../store.js';
import { useOpenSession } from './data.js';
import { ask, isNative, tell } from './native.js';
import { setRest, useRestTimer } from './rest.js';
import { dayLabel } from './program.js';

/** The workout as the Lock Screen and watch need it. */
export const describe = (session) => ({
  id: session.id,
  title: dayLabel(session.day),
  items: (session.items || [])
    .filter((it) => !it.skipped)
    .map((it) => ({
      key: String(it.key),
      name: it.name,
      kind: it.kind,
      sets: it.sets,
      reps: Math.round(Number(it.reps) || 0),
      w: it.kind === 'jump' && !it.jumpW ? null : (it.w ?? null),
      bw: !!it.bw,
      step: Number(it.inc) || 5,
      rest: Number(it.rest) || 0,
      ss: it.ss || null,
      rir: it.rir ?? null,
      unit: it.unit === 'm' ? 'm' : 'reps',
      log: (it.log || []).map((l, i) => ({ id: l.wid || `p${i}`, w: l.w ?? null, reps: l.reps ?? null, rir: l.rir ?? null })),
    })),
});

/** Adds sets logged outside the page to a workout's items. Skips ones already there or past the last set. */
export function addSets(items, sets) {
  return items.map((it) => {
    const mine = sets.filter((s) => s.key === String(it.key));
    if (!mine.length) return it;
    const log = [...(it.log || [])];
    let w = it.w;
    for (const s of mine) {
      if (log.length >= it.sets || log.some((l) => l.wid === s.id)) continue;
      const entry = it.kind === 'jump' ? { reps: s.reps, h: null, ...(it.jumpW ? { w: s.w ?? it.w ?? 0 } : {}) } : { w: s.w ?? it.w ?? 0, reps: s.reps, rir: s.rir ?? null };
      log.push({ ...entry, at: new Date(s.at).toISOString(), wid: s.id });
      if (s.w != null && it.kind !== 'jump') w = s.w;
    }
    return log.length === (it.log || []).length ? it : { ...it, log, w };
  });
}

let draining = null;
let again = false; // something new came in while saving
/** Saves what was logged while the page was away. */
function drain() {
  if (draining) {
    again = true;
    return draining;
  }
  draining = (async () => {
    const { sets, rest } = await ask('workout.pending');
    const by = {};
    for (const s of sets) (by[s.session] ??= []).push(s);
    for (const [id, list] of Object.entries(by)) {
      const session = get(id); // gone if you discarded it
      if (session) patch(id, { items: addSets(session.items || [], list) });
    }
    if (sets.length) await new Promise((done) => setTimeout(done, 400)); // let it reach this phone's storage first
    if (sets.length || rest !== undefined) await tell('workout.got', { ids: sets.map((s) => s.id) });
    if (rest !== undefined) setRest(rest);
  })()
    .catch(() => {})
    .finally(() => {
      draining = null;
      if (again) {
        again = false;
        drain();
      }
    });
  return draining;
}

export function useLiveWorkout() {
  const session = useOpenSession();
  const rest = useRestTimer();
  const { notify } = useSettings();
  const ring = !notify || notify.rest !== false;

  useEffect(() => {
    if (!isNative) return;
    const back = () => document.visibilityState === 'visible' && drain();
    drain();
    window.addEventListener('plus:action', drain);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('plus:action', drain);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  useEffect(() => {
    if (!isNative) return;
    let old = false;
    // Take in anything logged out there first, so this never puts it back a set.
    drain().then(() => {
      if (old) return;
      const open = session && session.status !== 'check' ? describe(session) : null;
      tell('workout.board', {
        workout: open,
        rest: rest && { ends: rest.ends, total: rest.total },
        ring,
        fresh: !!open && open.items.every((it) => !it.log.length),
      });
    });
    return () => (old = true);
  }, [session, rest, ring]);
}
