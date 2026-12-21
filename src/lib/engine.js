// The workout engine. Everything here is plain functions of your logs and settings, so each day's
// workout can be worked out (and re-worked out) without storing anything extra.
//
//   weekInfo      which week of the 8 you're in, and what that week means
//   prescribe     a day's workout: exercises, sets, target weight and reps, rest, and why it changed
//   nextDay       which lift day is up next this week
//   weekSummary   lifts done, zone 2 minutes, hard sessions, sets per muscle
//   e1rm, prsIn   estimated max and personal records

import { EXERCISES, HOME, DAYS, dayIds, PHASES, MUSCLES, LEG_MUSCLES, muscleName, exName, CARDIO_TYPES, EQUIP, equipFor, itemEq, eqName, eqInc, FOCUS, focusOf, FOCUS_REPS } from './program.js';
import { parse, addDays, weekStart } from './dates.js';
import { tidy } from './supersets.js';

/* ---------- Small helpers ---------- */
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const roundTo = (x, step = 5) => Math.max(0, Math.round(x / step) * step);
export const done = (sessions) => sessions.filter((s) => s.status === 'done');
const byDateDesc = (a, b) => (b.date === a.date ? (b.finishedAt || '').localeCompare(a.finishedAt || '') : b.date.localeCompare(a.date));

/** Estimated one-rep max (Epley), counting the reps you had left in the tank. */
export const e1rm = (w, reps, rir = 0) => (w > 0 && reps > 0 ? w * (1 + (reps + (rir || 0)) / 30) : 0);
/** The weight you could do for `reps` with `rir` left, from an estimated max. */
export const weightFor = (max, reps, rir = 2) => max / (1 + (reps + rir) / 30);

/* ---------- Weeks ---------- */

/**
 * Where a date falls in the program. Week 0 is any time before week 1 (your baseline week).
 * After week 8 the block starts again at week 1, with your new numbers.
 */
export function weekInfo(date, start) {
  if (!start) return { week: null, block: 0, phase: null };
  const d = daysBetween(start, date);
  if (d < 0) return { week: 0, block: 0, phase: PHASES[0], startsIn: -d };
  const w = Math.floor(d / 7);
  const week = (w % 8) + 1;
  return { week, block: Math.floor(w / 8) + 1, phase: PHASES[week], weekStart: addDays(start, w * 7) };
}

/* ---------- History ---------- */

/** Finished items for an exercise, newest first: [{ date, week, deload, item }] (only ones you logged sets for). */
export function historyOf(sessions, exId, before) {
  const out = [];
  for (const s of done(sessions).sort(byDateDesc)) {
    if (before && s.date > before) continue;
    for (const it of s.items || []) {
      if (it.ex === exId && (it.log || []).length) out.push({ date: s.date, week: s.week, deload: !!s.deload, item: it, session: s });
    }
  }
  return out;
}

/** The weight you actually worked at: the heaviest weight you did at least one full set with, else the heaviest. */
function workingWeight(item) {
  const sets = item.log || [];
  const full = sets.filter((x) => x.reps >= (item.reps || item.lo || 1));
  const pool = full.length ? full : sets;
  return Math.max(0, ...pool.map((x) => Number(x.w) || 0));
}

const bestE1 = (item) => Math.max(0, ...(item.log || []).map((x) => e1rm(Number(x.w) || 0, x.reps, x.rir)));

/* ---------- Dumbbell, barbell, cable ---------- */

// How much more you move on a barbell, or on a cable stack, than with dumbbells (both dumbbells added
// together). Starts from typical numbers and learns yours from lifts you've done more than one way.
const EQ_TYPICAL = { db: 1, bb: 1.3, cable: 1.15 };
const SAME_MOVE = { dbbench: 'bench' }; // different exercises, same movement

/** Your barbell-to-dumbbell and cable-to-dumbbell ratios, from your best recent sets: { db, bb, cable, learned }. */
export function eqRatios(sessions, before) {
  const from = before ? addDays(before, -150) : null;
  const best = {}; // move -> { db, bb, cable } in "both dumbbells" pounds for db
  for (const s of done(sessions)) {
    if ((before && s.date > before) || (from && s.date < from)) continue;
    for (const it of s.items || []) {
      const e = equipFor(it.ex);
      if (!e || !(it.log || []).length) continue;
      const eq = itemEq(it);
      const move = SAME_MOVE[it.ex] || it.ex;
      const v = bestE1(it) * (eq === 'db' ? e.n : 1);
      best[move] = best[move] || {};
      best[move][eq] = Math.max(best[move][eq] || 0, v);
    }
  }
  const out = { ...EQ_TYPICAL, learned: {} };
  for (const eq of ['bb', 'cable']) {
    const samples = Object.entries(best).filter(([, b]) => b.db && b[eq]).map(([m, b]) => ({ m, r: b[eq] / b.db }))
      .filter((x) => x.r > 0.6 && x.r < 2.5); // ignore odd ones (a bad log, a different grip)
    if (samples.length) {
      out[eq] = (EQ_TYPICAL[eq] + samples.reduce((t, x) => t + x.r, 0)) / (1 + samples.length);
      out.learned[eq] = samples.map((x) => x.m);
    }
  }
  return out;
}

/** Converts a weight between equipment for one exercise. n: dumbbells it uses. */
export function convertW(w, fromEq, toEq, n, r = EQ_TYPICAL) {
  if (!w || fromEq === toEq) return w;
  const load = fromEq === 'db' ? w * n : w / r[fromEq];
  return toEq === 'db' ? load / n : load * r[toEq];
}

/**
 * Which equipment to start an exercise with: whatever you used the last two times at this place
 * (gym or home), if they match; otherwise its usual one. One time on record counts.
 */
export function pickEq(exId, { sessions, date, home }) {
  const e = equipFor(exId);
  if (!e) return null;
  const hist = historyOf(sessions, exId, date).filter((h) => !(h.date === date && !h.session.finishedAt));
  const here = hist.filter((h) => !!h.session.home === !!home);
  for (const pool of [here, hist]) {
    if (pool.length === 1) return itemEq(pool[0].item);
    if (pool.length >= 2) return itemEq(pool[0].item) === itemEq(pool[1].item) ? itemEq(pool[0].item) : e.def;
  }
  return e.def;
}

const eqWord = (eq, n) => (eq === 'db' ? (n === 2 ? 'lb dumbbells' : 'lb dumbbell') : eq === 'bb' ? 'lb on the bar' : 'lb on the stack');

/* ---------- Prescribing a day ---------- */

/**
 * Builds a day's workout.
 *   day:      a lift day id from DAYS ('d1' | 'd2' | 'd3', or the 2- and 4-day splits' days)
 *   date:     'YYYY-MM-DD'
 *   sessions: every session record
 *   settings: app settings (programStart, swaps, nextWeights)
 *   check:    { sore: { muscleId: 0-3 }, bball: bool, sleep: hours|null, focus: FOCUS id|null }
 *   minimal:  true for the short version (jumps + main lift)
 *   length:   'quick' (~50 min: jumps 3 sets max, hypertrophy 2 sets, shorter rests, optional pairs
 *             left out) or 'full' (the program as written). Defaults to settings.length, then 'quick'.
 *   home:     true for the at-home version (home gym equipment; see HOME in program.js)
 *
 * Returns { week, block, phase, deload, items: [...], notes: [{ text, kind }] }.
 * Each item: { key, ex, name, kind, sets, reps, lo, hi, w, base, rir, rest, ss, perSide, unit, inc, skipped, why[] }
 */
export function prescribe({ day, date, sessions, settings, check = {}, minimal = false, home = false, length }) {
  const quick = !minimal && (length || settings.length || 'quick') !== 'full';
  const wk = weekInfo(date, settings.programStart);
  const phase = wk.phase || PHASES[1];
  const deload = !!phase.deload;
  const sore = check.sore || {};
  const s = (m) => Number(sore[m]) || 0;
  const legs = Math.max(0, ...LEG_MUSCLES.map(s));
  const lowback = s('lowback');
  const notes = [];
  const swaps = settings.swaps || {};
  const homeSwaps = settings.homeSwaps || {};
  const nextW = settings.nextWeights || {};
  const edits = (settings.dayEdits || {})[day] || {}; // your own sets and supersets (see dayedits.js)

  // The last finished session's back rating, if it was over 3/10.
  const prior = done(sessions).filter((x) => x.date < date || (x.date === date && x.finishedAt)).sort(byDateDesc)[0];
  const backFlare = prior && Number(prior.backPain) > 3 ? Number(prior.backPain) : 0;

  if (deload) notes.push({ kind: 'week', text: `Deload week: half the sets, same weights${phase.test ? '. Retest your vertical at the end of the week.' : '.'}` });
  if (check.bball && !deload) notes.push({ kind: 'bball', text: 'Basketball yesterday: jump sets cut in half.' });
  if (legs >= 2) notes.push({ kind: 'sore', text: 'Legs sore: jump sets cut in half (tired jumps are low quality and hard on the joints).' });
  if (lowback >= 2) notes.push({ kind: 'back', text: 'Low back sore: back-friendly swaps are on and spine-loading lifts are lighter.' });
  if (backFlare) notes.push({ kind: 'back', text: `Your back was ${backFlare}/10 last session: lower-body main lifts are 10% lighter today.` });
  if (check.sleep != null && check.sleep !== '' && Number(check.sleep) < 6 && !minimal)
    notes.push({ kind: 'sleep', text: `Short night (${check.sleep} h). Consider the minimum session: jumps and the main lift.`, offerMinimal: true });
  if (minimal) notes.push({ kind: 'minimal', text: 'Minimum session: jumps and the main lift. Cut sets, not load.' });
  if (quick && !deload) notes.push({ kind: 'quick', text: 'Quick session (~50 min): 3 jump sets, 2 sets of hypertrophy work, shorter rests. Main lift unchanged.' });
  if (home) notes.push({ kind: 'home', text: 'Home gym version: dumbbell and home-machine stand-ins, and jumps go out instead of up (low ceiling).' });

  const hasMain = DAYS[day].slots.some((sl) => sl.main);
  const items = DAYS[day].slots.map((slot, i) => {
    let exId = home ? homeSwaps[slot.ex] || HOME[slot.ex] || slot.ex : swaps[slot.ex] || slot.ex;
    const why = [];
    if (home && exId !== slot.ex) why.push(`Home stand-in for ${exName(slot.ex).toLowerCase()}`);
    // A sore low back swaps the front squat for split squats.
    if (lowback >= 2 && (slot.ex === 'frontsquat') && EXERCISES[exId].lowBack) {
      exId = 'splitsquat';
      why.push('Swapped for split squats: low back sore');
    }
    const ex = EXERCISES[exId];
    const eq = pickEq(exId, { sessions, date, home });
    const inc = eqInc(exId, eq);
    const actsMain = slot.main && ex.kind === 'main';
    const kind = ex.kind === 'jump' ? 'jump' : actsMain ? 'main' : 'acc';

    let sets;
    let lo;
    let hi;
    if (slot.main && actsMain) {
      [sets, lo] = phase.main;
      hi = lo;
      if (slot.maxSets) sets = Math.min(sets, slot.maxSets);
    } else if (slot.main) {
      // The main slot with a non-main stand-in (split squats): steady hypertrophy work.
      sets = 3;
      lo = 6;
      hi = 8;
    } else {
      sets = slot.sets;
      lo = slot.lo;
      hi = slot.hi;
    }

    // Quick session: fewer jump and hypertrophy sets (the main lift keeps the week's sets). Deloads are already short.
    if (quick && !deload && !slot.main) sets = Math.min(sets, kind === 'jump' ? 3 : 2);
    sets = Math.max(1, sets + ((edits.sets || {})[slot.ex] || 0));

    let rir = kind === 'main' ? 2 : kind === 'acc' ? 1 : null;
    let mult = 1;
    let skipped = null;

    if (deload) sets = kind === 'jump' ? 2 : Math.ceil(sets / 2);

    if (kind === 'jump') {
      if (!deload && (check.bball || legs >= 2)) {
        sets = Math.ceil(sets / 2);
        why.push(check.bball ? 'Half the jumps: basketball yesterday' : 'Half the jumps: legs sore');
      }
    } else {
      const muscles = [...ex.muscles, ...(ex.lowBack ? ['lowback'] : [])];
      const worst = Math.max(0, ...muscles.map(s));
      const worstName = muscles.reduce((a, m) => (s(m) > s(a) ? m : a), muscles[0]);
      if (kind === 'main') {
        if (worst >= 2) {
          sets = Math.max(1, sets - 1);
          rir = 3;
          why.push(`One set fewer, aim for 3 in the tank: ${muscleName(worstName).toLowerCase()} sore`);
        }
        if (worst >= 3) {
          mult = Math.min(mult, 0.9);
          why.push('10% lighter today');
        }
        if (lowback >= 2 && ex.lowBack) {
          mult = Math.min(mult, 0.85);
          rir = 3;
          if (!why.some((w) => w.includes('lighter'))) why.push('15% lighter: low back sore');
        }
        if (backFlare && ex.lowBack) {
          mult = Math.min(mult, 0.9);
          if (!why.some((w) => w.includes('lighter'))) why.push('10% lighter: back flared last session');
        }
      } else {
        if (worst >= 3) {
          skipped = `${muscleName(worstName)} very sore`;
        } else if (worst >= 2) {
          sets = Math.max(1, sets - 1);
          why.push(`One set fewer: ${muscleName(worstName).toLowerCase()} sore`);
        }
        // No main lift on this day (an upper hypertrophy day): the minimum keeps its first exercise.
        if (minimal && !skipped && (hasMain || i > 0)) skipped = 'Minimum session';
        if (quick && !skipped && slot.opt) skipped = 'Optional in a quick session';
      }
    }

    // Target weight and reps.
    const target = targetFor({ exId, kind, lo, hi, date, deload, sessions, override: nextW[exId], eq });
    let w = target.w;
    if (w != null && mult < 1) w = roundTo(w * mult, inc);
    if (target.why) why.unshift(target.why);

    return {
      key: `${i}-${exId}`,
      slot: slot.ex,
      ex: exId,
      name: eqName(exId, eq),
      eq,
      kind,
      sets,
      lo,
      hi,
      reps: kind === 'acc' ? target.reps : lo,
      w,
      base: target.w,
      tWhy: target.why || null,
      mult,
      rir,
      rest: quick && !slot.main ? Math.min(slot.rest, kind === 'jump' ? 75 : 90) : slot.rest,
      ss: (edits.ss && slot.ex in edits.ss ? edits.ss[slot.ex] : slot.ss) || null,
      perSide: !!ex.perSide,
      measure: ex.measure || 'Height',
      jumpW: !!ex.jumpW,
      noMeasure: !!ex.noMeasure,
      unit: ex.unit || 'reps',
      inc,
      bw: !!ex.bw,
      assist: !!ex.assist,
      cue: ex.cue,
      lastBest: target.lastBest,
      skipped,
      why,
      log: [],
    };
  });

  addFocus({ focus: focusOf(check.focus), items, notes, day, date, sessions, s, lowback, deload, minimal, quick, home, swaps, nextW });

  return { week: wk.week, block: wk.block, phase, deload, items: tidy(items), notes };
}

/**
 * The focus picked on the body check (see FOCUS in program.js). Jumps and the main lift never change.
 * Hypertrophy work led by the focus area gets one more set (up to 5); a part of the area the day doesn't
 * train gets an exercise in place of one of the day's other accessories (see below). Soreness wins:
 * a sore (2+) muscle gets nothing extra. Deloads skip the extra sets but still swap in missing pieces;
 * the minimum session gets nothing.
 * Changes `items` and `notes` in place.
 */
const ABS = ['legraise', 'machinecrunch', 'abroll', 'cablecrunch', 'revcrunch'];

function addFocus({ focus, items, notes, day, date, sessions, s, lowback, deload, minimal, quick, home, swaps, nextW }) {
  if (!focus) return;
  const name = focus.name.toLowerCase();
  if (minimal) return notes.push({ kind: 'focus', text: `${focus.name} focus: left out of the minimum session.` });

  const lead = (it) => (EXERCISES[it.ex] || { muscles: [] }).muscles[0];
  const boosted = [];
  const added = [];
  let soreSkip = false;
  for (const part of focus.parts) {
    const hits = items.filter((it) => it.kind === 'acc' && !it.skipped && part.m.includes(lead(it)));
    if (part.m.some((m) => s(m) >= 2) && !hits.some((it) => s(lead(it)) < 2)) {
      soreSkip = true;
      continue;
    }
    if (hits.length) {
      if (deload) continue; // deloads keep their sets; only missing pieces get added (at deload volume)
      for (const it of hits) {
        if (s(lead(it)) >= 2) {
          soreSkip = true;
          continue;
        }
        it.sets = Math.max(it.sets, Math.min(5, it.sets + 1));
        it.why.push(`Focus: one more set for ${name}`);
        boosted.push(it.name);
      }
      continue;
    }
    const have = new Set(items.map((it) => it.ex));
    const pick = part.pick
      .map((id) => (home ? id : swaps[id] || id))
      .find((id) => {
        const ex = EXERCISES[id];
        return ex && !have.has(id) && !added.includes(id) && (home ? !ex.gym : !ex.homeOnly) && !(lowback >= 2 && ex.lowBack);
      });
    if (pick) added.push(pick);
  }

  // Each pick takes the place of one of the day's other accessories (same spot, superset, rest and
  // sets), so the workout doesn't get longer. Never replaced: jumps, main lifts, the main slot's
  // stand-in, abs, other focus work. First choice is the one whose muscle the day already trains most
  // elsewhere (a second back exercise before the only shoulder one), latest in the day on a tie.
  // Only if nothing can go does the pick get added at the end.
  const focusMuscles = focus.parts.flatMap((p) => p.m);
  const trains = (it, m) => it.kind !== 'jump' && !!EXERCISES[it.ex] && EXERCISES[it.ex].muscles.includes(m);
  const taken = new Set();
  const victimFor = () => {
    const pool = items
      .map((it, i) => ({ it, i }))
      .filter(({ it, i }) => it.kind === 'acc' && !it.skipped && !taken.has(i) && !it.focus && !ABS.includes(it.ex) && !(DAYS[day].slots[i] || {}).main && !focusMuscles.includes(lead(it)))
      .map(({ it, i }) => ({ i, extra: items.filter((o, j) => j !== i && trains(o, lead(it))).length }))
      .sort((x, y) => y.extra - x.extra || y.i - x.i);
    return pool.length ? pool[0].i : null;
  };
  const replaced = [];
  const appended = [];
  const n = DAYS[day].slots.length;
  added.forEach((exId) => {
    const ex = EXERCISES[exId];
    const [lo, hi] = FOCUS_REPS[exId] || [8, 12];
    const eq = pickEq(exId, { sessions, date, home });
    const target = targetFor({ exId, kind: 'acc', lo, hi, date, deload, sessions, override: nextW[exId], eq });
    const at = victimFor();
    const old = at == null ? null : items[at];
    const why = [old ? `Replaces ${old.name.toLowerCase()} for your ${name} focus` : `Added for your ${name} focus`];
    if (target.why) why.unshift(target.why);
    const item = {
      key: `${at == null ? n + appended.length : at}-${exId}`,
      slot: old ? old.slot : null,
      ex: exId,
      name: eqName(exId, eq),
      eq,
      kind: 'acc',
      sets: old ? old.sets : deload || quick ? 2 : 3,
      lo,
      hi,
      reps: target.reps,
      w: target.w,
      base: target.w,
      tWhy: target.why || null,
      mult: 1,
      rir: 1,
      rest: old ? old.rest : lo >= 10 ? 60 : 90,
      ss: old ? old.ss : null,
      perSide: !!ex.perSide,
      measure: 'Height',
      jumpW: false,
      noMeasure: false,
      unit: ex.unit || 'reps',
      inc: eqInc(exId, eq),
      bw: !!ex.bw,
      assist: !!ex.assist,
      cue: ex.cue,
      lastBest: target.lastBest,
      skipped: null,
      focus: true,
      swappedFrom: old ? old.ex : null,
      why,
      log: [],
    };
    if (old) {
      taken.add(at);
      items[at] = item;
      replaced.push(`${exName(exId).toLowerCase()} in for ${old.name.toLowerCase()}`);
    } else {
      items.push(item);
      appended.push(exId);
    }
  });
  if (appended.length > 1) {
    const used = items.map((it) => it.ss).filter(Boolean).map((l) => l.charCodeAt(0));
    const letter = String.fromCharCode(used.length ? Math.max(...used) + 1 : 65);
    items.forEach((it) => appended.includes(it.ex) && it.focus && !it.swappedFrom && (it.ss = letter));
  }

  const bits = [];
  if (boosted.length) bits.push(`one more set on ${boosted.length === 1 ? boosted[0].toLowerCase() : `${boosted.length} exercises`}`);
  if (replaced.length) bits.push(replaced.join(', '));
  if (appended.length) bits.push(`${appended.map((id) => exName(id).toLowerCase()).join(' and ')} added at the end`);
  let text = `${focus.name} focus: ${bits.length ? bits.join(', ') : 'nothing extra today'}.`;
  if (deload) text += ' Deload week, so no extra sets on the rest.';
  if (soreSkip) text += ' Sore muscles there don’t get extra work.';
  notes.push({ kind: 'focus', text });
}

/**
 * The same focus on your last 3 lifts: { streak, suggest } where suggest is the focus area you've done
 * the fewest sets for over the last week. Null otherwise.
 */
export function focusNudge(sessions, date) {
  const recent = done(sessions).filter((x) => x.date <= date).sort(byDateDesc).slice(0, 3);
  if (recent.length < 3) return null;
  const f = recent[0].check && recent[0].check.focus;
  if (!f || !recent.every((x) => x.check && x.check.focus === f)) return null;
  const per = setsPerMuscle(done(sessions).filter((x) => x.date >= addDays(date, -7) && x.date <= date));
  const least = FOCUS.filter((x) => x.id !== f)
    .map((x) => {
      const ms = x.parts.flatMap((p) => p.m);
      return { id: x.id, v: ms.reduce((t, m) => t + (per[m] || 0), 0) / ms.length };
    })
    .sort((a, b) => a.v - b.v)[0];
  return { streak: f, suggest: least.id };
}

/**
 * A new exercise added to a running workout (from Add exercise). Jumps get 3 × 3; anything else is
 * hypertrophy work, 3 sets (2 on a deload) in its usual range. Goes after everything else; its key's
 * index is past the day's slots, so swaps treat it as having no program slot.
 */
export function addedItem(exId, { session, sessions, settings = {} }) {
  const ex = EXERCISES[exId];
  const deload = !!session.deload;
  const items = session.items || [];
  const slots = (DAYS[session.day] || { slots: [] }).slots.length;
  const idx = Math.max(slots, ...items.map((x) => (Number(String(x.key).split('-')[0]) || 0) + 1));
  const jump = ex.kind === 'jump';
  const [lo, hi] = jump ? [3, 3] : FOCUS_REPS[exId] || (ex.kind === 'main' ? [6, 8] : [8, 12]);
  const kind = jump ? 'jump' : 'acc';
  const eq = pickEq(exId, { sessions, date: session.date, home: !!session.home });
  const target = targetFor({ exId, kind, lo, hi, date: session.date, deload, sessions, override: (settings.nextWeights || {})[exId], eq });
  return {
    key: `${idx}-${exId}`,
    slot: null,
    ex: exId,
    name: eqName(exId, eq),
    eq,
    kind,
    sets: deload ? 2 : 3,
    lo,
    hi,
    reps: kind === 'acc' ? target.reps : lo,
    w: target.w,
    base: target.w,
    tWhy: target.why || null,
    mult: 1,
    rir: jump ? null : 1,
    rest: jump ? 90 : lo >= 10 ? 60 : 90,
    ss: null,
    perSide: !!ex.perSide,
    measure: ex.measure || 'Height',
    jumpW: !!ex.jumpW,
    noMeasure: !!ex.noMeasure,
    unit: ex.unit || 'reps',
    inc: eqInc(exId, eq),
    bw: !!ex.bw,
    assist: !!ex.assist,
    cue: ex.cue,
    lastBest: target.lastBest,
    skipped: null,
    added: true,
    why: [target.why, 'Added by you'].filter(Boolean),
    log: [],
  };
}

/**
 * Swaps one exercise in a running workout for another (picked from swapOptions). Keeps the slot's
 * place, rest and superset; sets and reps follow the new exercise's job: a main lift in the main slot
 * keeps the week's scheme, anything else there becomes 3 × 6–8, and jumps keep their sets.
 * The target weight comes from the new exercise's own history.
 */
export function swapItem(it, newId, { session, sessions, settings = {} }) {
  const ex = EXERCISES[newId];
  const index = Number(String(it.key).split('-')[0]) || 0;
  const slot = (DAYS[session.day] && DAYS[session.day].slots[index]) || {};
  const deload = !!session.deload;
  const phase = PHASES[session.week] || PHASES[1];
  const kind = ex.kind === 'jump' ? 'jump' : slot.main && ex.kind === 'main' ? 'main' : 'acc';
  let { sets, lo, hi } = it;
  if (kind !== it.kind) {
    if (kind === 'main') {
      [sets, lo] = phase.main;
      hi = lo;
      if (deload) sets = Math.ceil(sets / 2);
    } else if (slot.main) {
      sets = deload ? 2 : 3;
      lo = 6;
      hi = 8;
    } else {
      sets = deload ? Math.ceil(slot.sets / 2) : slot.sets || 3;
      lo = slot.lo || 8;
      hi = slot.hi || 12;
    }
  }
  const eq = pickEq(newId, { sessions, date: session.date, home: !!session.home });
  const target = targetFor({ exId: newId, kind, lo, hi, date: session.date, deload, sessions, override: (settings.nextWeights || {})[newId], eq });
  const from = it.swappedFrom || it.ex;
  const why = [];
  if (target.why) why.push(target.why);
  if (newId !== from) why.push(`Swapped in for ${exName(from).toLowerCase()}`);
  return {
    ...it,
    key: `${index}-${newId}`,
    ex: newId,
    name: eqName(newId, eq),
    eq,
    kind,
    sets,
    lo,
    hi,
    reps: kind === 'acc' ? target.reps : lo,
    w: target.w,
    base: target.w,
    tWhy: target.why || null,
    mult: 1,
    rir: kind === 'main' ? 2 : kind === 'acc' ? 1 : null,
    perSide: !!ex.perSide,
    measure: ex.measure || 'Height',
    jumpW: !!ex.jumpW,
    noMeasure: !!ex.noMeasure,
    unit: ex.unit || 'reps',
    inc: eqInc(newId, eq),
    bw: !!ex.bw,
    assist: !!ex.assist,
    cue: ex.cue,
    lastBest: target.lastBest,
    skipped: null,
    swappedFrom: newId === from ? null : from,
    why,
    log: [],
  };
}

/**
 * Switches an exercise in a running workout to dumbbells, a barbell or the cable. Keeps its sets,
 * reps and any easing for soreness; the weight comes from that equipment's own history, or is
 * converted from what you've done with the others. Logged sets go (they were the other equipment).
 */
export function setEquip(it, eq, { session, sessions, settings = {} }) {
  const target = targetFor({ exId: it.ex, kind: it.kind, lo: it.lo, hi: it.hi, date: session.date, deload: !!session.deload, sessions, override: (settings.nextWeights || {})[it.ex], eq });
  const inc = eqInc(it.ex, eq);
  const w = target.w != null && it.mult < 1 ? roundTo(target.w * it.mult, inc) : target.w;
  const why = (it.why || []).filter((x) => x !== it.tWhy);
  if (target.why) why.unshift(target.why);
  return { ...it, eq, name: eqName(it.ex, eq), inc, w, base: target.w, tWhy: target.why || null, reps: it.kind === 'acc' ? target.reps : it.lo, why, log: [] };
}

/** What each piece of equipment would start at for this item: [{ eq, w }]. */
export function eqOptions(it, { session, sessions, settings = {} }) {
  const e = equipFor(it.ex);
  if (!e) return [];
  return e.options.map((eq) => {
    if (eq === itemEq(it)) return { eq, w: it.w };
    const t = targetFor({ exId: it.ex, kind: it.kind, lo: it.lo, hi: it.hi, date: session.date, deload: !!session.deload, sessions, override: null, eq });
    return { eq, w: t.w != null && it.mult < 1 ? roundTo(t.w * it.mult, eqInc(it.ex, eq)) : t.w };
  });
}

/**
 * The weight (and, for hypertrophy work, the reps) to aim for, from your history.
 *   main lifts:  same scheme as last time → +5 lb if every rep was there with 2+ in the tank, the same
 *                weight if you missed reps or went to failure, 5% less if you missed reps on 2+ sets.
 *                New scheme (4 × 5 → 5 × 3) → worked out from your estimated max.
 *                Deload → the same weight as your last normal week.
 *   hypertrophy: hit the top of the range on every set → add weight and start at the bottom of the range;
 *                otherwise same weight, one more rep than your worst set.
 */
export function targetFor({ exId, kind, lo, hi, date, deload, sessions, override, eq }) {
  const ex = EXERCISES[exId];
  const e = equipFor(exId);
  if (e && !eq) eq = e.def;
  const inc = e ? eqInc(exId, eq) : ex.inc || 5;
  const every = historyOf(sessions, exId, date).filter((h) => !(h.date === date && !h.session.finishedAt));
  // Only this equipment's sets count: dumbbell weights say nothing direct about the bar.
  const hist = e ? every.filter((h) => itemEq(h.item) === eq) : every;
  if (kind === 'jump') {
    const heights = hist.flatMap((h) => h.item.log.map((x) => Number(x.h) || 0));
    if (ex.jumpW) {
      // Weighted jumps: same weight as last time (speed matters more than load, so you set the jumps up).
      const lastLog = hist[0] && hist[0].item.log.slice(-1)[0];
      return { w: lastLog && lastLog.w != null ? Number(lastLog.w) : null, reps: 3, lastBest: null };
    }
    return { w: null, reps: 3, lastBest: heights.length ? Math.max(...heights) : null };
  }
  if (override != null && override !== '') return { w: Number(override), reps: lo, why: 'Weight set by you' };
  const normal = hist.filter((h) => !h.deload);
  const last = normal[0] || hist[0];
  if (!last && e && every.length) {
    // Never done it this way: convert from the most recent way you have done it.
    const src = every.find((h) => !h.deload) || every[0];
    const srcEq = itemEq(src.item);
    const r = eqRatios(sessions, date);
    const max = convertW(bestE1(src.item), srcEq, eq, e.n, r);
    const reps = lo;
    const w = roundTo(weightFor(max, reps, 2), inc);
    const ww = workingWeight(src.item);
    const srcReps = Math.max(...src.item.log.map((x) => x.reps || 0));
    return { w, reps, why: `Converted from your ${EQUIP[srcEq].name.toLowerCase()} sets (${ww} ${eqWord(srcEq, e.n)} × ${srcReps})${r.learned[eq === 'db' ? srcEq : eq] ? ', using your own ratio' : ''}` };
  }
  if (!last) return { w: ex.bw ? 0 : null, reps: lo, why: ex.bw ? null : ex.assist ? 'First time: pick enough help to get the reps' : 'First time: pick a starting weight' };

  const it = last.item;
  const lastW = it.mult && it.mult < 1 && it.base != null ? it.base : workingWeight(it);
  const sameWeek = weekStart(last.date) === weekStart(date);

  if (deload || sameWeek) return { w: lastW, reps: kind === 'acc' ? it.reps || lo : lo };

  if (kind === 'main') {
    const lastReps = it.lo;
    if (lastReps !== lo) {
      // Best of your last few normal weeks, skipping days that were eased for soreness or your back.
      const pool = normal.slice(0, 3).filter((h) => !(h.item.mult < 1));
      const max = Math.max(...(pool.length ? pool : normal.slice(0, 1)).map((h) => bestE1(h.item)));
      const w = roundTo(weightFor(max, lo, 2), inc);
      return { w, reps: lo, why: `New scheme: worked out from your estimated max (${Math.round(max)} lb)` };
    }
    const sets = it.log;
    const misses = sets.filter((x) => x.reps < lastReps).length;
    const minRir = Math.min(...sets.map((x) => (x.rir == null ? 2 : x.rir)));
    const eased = it.mult && it.mult < 1;
    if (misses >= 2) return { w: roundTo(lastW * 0.95, inc), reps: lo, why: 'Missed reps last time: 5% lighter' };
    if (misses || minRir < 2 || eased || sets.length < Math.min(it.sets, 3)) return { w: lastW, reps: lo, why: 'Same weight: own it before adding more' };
    return { w: lastW + inc, reps: lo, why: `+${inc} lb: every rep last time with 2+ in the tank` };
  }

  // Hypertrophy: double progression.
  const sets = it.log;
  const top = it.hi || hi;
  const allTop = sets.length >= Math.min(it.sets || 1, 3) && sets.every((x) => x.reps >= top);
  if (allTop && ex.assist) {
    // Assisted: progress means less help. At zero help it's a real pull-up.
    if (lastW <= inc) return { w: 0, reps: lo, why: 'No help needed: time to swap to real pull-ups in Plan' };
    return { w: lastW - inc, reps: lo, why: `${inc} lb less help: top of the range on every set` };
  }
  if (allTop) return { w: lastW + inc, reps: lo, why: `+${inc} lb: top of the range on every set` };
  const worst = Math.min(...sets.map((x) => x.reps));
  return { w: lastW, reps: Math.max(lo, Math.min(hi, worst + 1)) };
}

/* ---------- Which day is next ---------- */

/**
 * Lift days finished in the week of `date`, and the first one not done yet (null when the week's are).
 * Uses the split in `settings` (2, 3 or 4 days). Lifts from another split this week still count toward
 * the total, so switching mid-week doesn't hand you extra days.
 */
export function nextDay(sessions, date, settings) {
  const ws = weekStart(date);
  const ids = dayIds(settings);
  const week = done(sessions).filter((s) => weekStart(s.date) === ws);
  const doneThisWeek = new Set(week.map((s) => s.day));
  const next = week.length >= ids.length ? null : ids.find((d) => !doneThisWeek.has(d)) || null;
  const liftedYesterday = done(sessions).some((s) => s.date === addDays(date, -1));
  const liftedToday = done(sessions).some((s) => s.date === date);
  return { next, doneThisWeek, count: week.length, total: ids.length, liftedYesterday, liftedToday };
}

/* ---------- Weekly totals ---------- */

/** Sets per muscle in a list of sessions: a full set for main muscles, half for the secondary ones. */
export function setsPerMuscle(sessions) {
  const out = Object.fromEntries(MUSCLES.map((m) => [m.id, 0]));
  for (const s of done(sessions)) {
    for (const it of s.items || []) {
      if (it.kind === 'jump') continue;
      const ex = EXERCISES[it.ex];
      const n = (it.log || []).length;
      if (!ex || !n) continue;
      ex.muscles.forEach((m) => (out[m] += n));
      (ex.also || []).forEach((m) => (out[m] += n / 2));
    }
  }
  return out;
}

export function weekSummary({ date, sessions, cardio, goal = 150 }) {
  const ws = weekStart(date);
  const we = addDays(ws, 6);
  const inWeek = (d) => d >= ws && d <= we;
  const lifts = done(sessions).filter((s) => inWeek(s.date));
  const c = cardio.filter((x) => inWeek(x.date));
  const z2 = c.filter((x) => x.type === 'zone2' || x.type === 'walk').reduce((t, x) => t + (Number(x.min) || 0), 0);
  const hard = c.filter((x) => (CARDIO_TYPES.find((t) => t.id === x.type) || {}).hard).length;
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(ws, i);
    return {
      date: d,
      lift: lifts.find((s) => s.date === d) || null,
      cardio: c.filter((x) => x.date === d),
    };
  });
  return { ws, we, lifts, z2, z2Goal: goal, hard, days, muscles: setsPerMuscle(lifts) };
}

/* ---------- Records ---------- */

/** Personal records set in a session: a new best estimated max for an exercise. */
export function prsIn(session, sessions) {
  const out = [];
  for (const it of session.items || []) {
    if (it.kind === 'jump') {
      const h = Math.max(0, ...(it.log || []).map((x) => Number(x.h) || 0));
      if (!h) continue;
      const before = historyOf(sessions.filter((s) => s.id !== session.id), it.ex, session.date)
        .flatMap((x) => x.item.log.map((l) => Number(l.h) || 0));
      if (before.length && h > Math.max(...before)) out.push({ ex: it.ex, text: `${exName(it.ex)}: ${h} in`, value: h });
      continue;
    }
    if (it.bw || it.assist) continue;
    const best = bestE1(it);
    if (!best) continue;
    // Records are per equipment: a barbell set doesn't beat your dumbbell best, or the other way round.
    const before = historyOf(sessions.filter((s) => s.id !== session.id), it.ex, session.date)
      .filter((x) => itemEq(x.item) === itemEq(it))
      .map((x) => bestE1(x.item));
    if (before.length && best > Math.max(...before) + 0.5) {
      const top = (it.log || []).reduce((a, x) => (e1rm(x.w, x.reps, x.rir) > e1rm(a.w, a.reps, a.rir) ? x : a), it.log[0]);
      out.push({ ex: it.ex, eq: it.eq || null, text: `${it.name || exName(it.ex)}: ${top.w} × ${top.reps}`, value: Math.round(best) });
    }
  }
  return out;
}

/** Estimated max over time for one exercise: [{ date, v }] oldest first. */
export function e1Series(sessions, exId) {
  // Sets done with other equipment are converted to the usual one, so the line stays comparable.
  const e = equipFor(exId);
  const r = e ? eqRatios(sessions) : null;
  return historyOf(sessions, exId)
    .map((h) => ({ date: h.date, v: Math.round(e ? convertW(bestE1(h.item), itemEq(h.item), e.def, e.n, r) : bestE1(h.item)) }))
    .filter((p) => p.v > 0)
    .reverse();
}

/* ---------- Soreness patterns ---------- */

/** Muscles you rated sore (2+) before most sessions in the last two weeks. */
export function sorePatterns(sessions, date) {
  const from = addDays(date, -14);
  const recent = done(sessions).filter((s) => s.date > from && s.check && s.check.sore);
  if (recent.length < 3) return [];
  return MUSCLES.map((m) => {
    const n = recent.filter((s) => (Number(s.check.sore[m.id]) || 0) >= 2).length;
    return { id: m.id, name: m.name, n, of: recent.length };
  }).filter((x) => x.n / x.of >= 0.6);
}

/* ---------- Body ---------- */

/** Average of weigh-ins in the 7 days ending on `date` (null if none). */
export function avg7(weighs, date) {
  const from = addDays(date, -6);
  const w = weighs.filter((x) => x.date >= from && x.date <= date).map((x) => Number(x.lb)).filter(Boolean);
  return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null;
}

export function latestWeight(weighs, settings) {
  const last = [...weighs].sort((a, b) => b.date.localeCompare(a.date))[0];
  return last ? Number(last.lb) : Number(settings.bodyweight) || 0;
}

export const proteinTarget = (weight, perLb = 0.8) => Math.round((Number(weight) || 0) * (Number(perLb) || 0.8) / 5) * 5;

/** How the weekly weight change compares with the 0.25–0.5 lb a week target. */
export function weightTrend(weighs, date) {
  const now = avg7(weighs, date);
  const then = avg7(weighs, addDays(date, -7));
  if (now == null || then == null) return { now, rate: null, verdict: null };
  const rate = now - then;
  const verdict =
    rate > 0.75 ? { tone: 'neg', text: 'Gaining faster than ~0.5 lb a week. Trim a snack or a sugary drink.' }
    : rate >= 0.15 ? { tone: 'pos', text: 'Right on target for adding muscle. Keep eating like this.' }
    : rate > -0.15 ? { tone: '', text: 'Holding steady. If it stays flat 2–3 weeks, add a snack.' }
    : { tone: 'neg', text: 'Trending down. Add a snack or a shake if you’re trying to build.' };
  return { now, rate, verdict };
}
