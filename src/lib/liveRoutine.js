// The iPhone app's Lock Screen card and Dynamic Island, during a stretch or warm-up. The phone runs the
// same clock from what's sent here, and keeps the card moving while the page is frozen. Pause, back and
// skip out there come back through `routine.now`. Does nothing in Safari, or in an older build of the app.
// ios/App/RoutineHub.swift is the other half.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, isNative, tell } from './native.js';

const amountOf = (s) => s.reps || `${s.secs}s${s.sides ? ' each side' : ''}`;

/** The line under the name: what to do now, then what comes after. */
function lineOf(st, items) {
  if (st.kind === 'ready') return st.label === 'Switch sides' ? 'Switch sides' : `${st.label} · ${amountOf(st.s)}`;
  const label = st.s.reps && !st.s.sides ? st.s.reps : st.label;
  if (st.label === 'Side 1') return 'Side 1 · then side 2';
  const next = items[st.i + 1];
  return `${label} · ${next ? `next: ${next.name}` : 'last one'}`;
}

/** The routine as the Lock Screen needs it. `note(step)` is the step's notification; `note()` the one at the end. */
export const describeRoutine = ({ steps, items, kind, note }) => {
  const done = note();
  return {
    kind,
    count: items.length,
    doneTitle: done.title,
    doneBody: `${items.length} ${kind === 'warm' ? 'moves' : 'stretches'} · ${done.body}`,
    steps: steps.map((st) => ({ name: st.s.name, line: lineOf(st, items), hold: st.kind === 'hold', secs: st.secs, i: st.i, ...note(st) })),
  };
};

/**
 * Shares a playing routine with the phone. `apply(start, pausedAt)` takes in a change made out there.
 * Returns `sync`, to ask for one before trusting the clock again after the page was frozen.
 */
export function useLiveRoutine({ routine, start, pausedAt, finished, apply }) {
  const [id] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const rev = useRef(0);
  const take = useRef(apply);
  useEffect(() => {
    take.current = apply;
  });

  const sync = useCallback(async () => {
    if (!isNative) return;
    const r = await ask('routine.now').catch(() => null);
    if (!r || r.id !== id || r.rev <= rev.current) return;
    rev.current = r.rev;
    take.current(r.start, r.paused ?? null);
  }, [id]);

  useEffect(() => {
    if (!isNative || finished) return;
    tell('routine.set', { routine: { ...routine, id, rev: rev.current, start, pausedAt } });
  }, [routine, id, start, pausedAt, finished]);

  useEffect(() => {
    if (!isNative) return undefined;
    const back = () => document.visibilityState === 'visible' && sync();
    window.addEventListener('plus:action', sync);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('plus:action', sync);
      document.removeEventListener('visibilitychange', back);
      tell('routine.set', { routine: null });
    };
  }, [sync]);

  return sync;
}

let cleared = false;
/** The app opened fresh: nothing is playing, so take down a card left from before. */
export function useClearRoutine() {
  useEffect(() => {
    if (!isNative || cleared) return undefined;
    // iOS can reload the page while it's locked. The card is still right then, so leave it until you're back.
    const clear = () => {
      if (cleared || document.visibilityState !== 'visible') return;
      cleared = true;
      tell('routine.set', { routine: null });
    };
    clear();
    document.addEventListener('visibilitychange', clear);
    return () => document.removeEventListener('visibilitychange', clear);
  }, []);
}
