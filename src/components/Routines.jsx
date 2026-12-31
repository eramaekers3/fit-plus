import { useEffect, useMemo, useState } from 'react';
import { useSettings, saveSettings } from '../store.js';
import { useSessions } from '../lib/data.js';
import { todayISO } from '../lib/dates.js';
import { MUSCLES, READY_SECS } from '../lib/stretch.js';
import { PRESETS, ACTIVITIES, presetItems, routineMeta, routineSecs, buildAdaptive, logRoutine } from '../lib/routines.js';
import { STRETCHES } from '../lib/stretches.js';
import { toggleFavorite, useFavorites, useVariety } from '../lib/variety.js';
import { haptic } from '../lib/haptics.js';
import { toast } from '../lib/toast.js';
import { Icon, Sheet } from './ui.jsx';
import { setPushTimers, clearPushTimers } from '../lib/push.js';
import { useSkin } from '../lib/theme.js';
import { describeRoutine, useLiveRoutine } from '../lib/liveRoutine.js';
import { isNative } from '../lib/native.js';

const clock = (secs) => {
  const s = Math.max(0, Math.ceil(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const dur = (secs) => (secs >= 60 ? `${String(Math.round(secs / 30) / 2).replace('.5', '½')} min` : `${secs} sec`);
export const holdText = (s) => s.reps || (s.sides ? `${dur(s.secs)} each side` : dur(s.secs));
const KIND = { warm: 'Warm-up', stretch: 'Stretch' };
const PLURAL = { warm: 'moves', stretch: 'stretches' };
/** Mist and Glow color a routine by its kind (the same colors as Today's cards); Classic uses each routine's own hue. */
const kc = (kind) => (kind === 'warm' ? 'k-rt' : 'k-st');
const minsOf = (items) => Math.max(1, Math.round(routineSecs(items) / 60));

/* ---------- The shape of a routine (Mist and Glow) ---------- */

/** Every hold in order: a two-sided stretch is two holds. */
const holdsOf = (items) => items.flatMap((s, i) => (s.sides ? [{ i, secs: s.secs }, { i, secs: s.secs }] : [{ i, secs: s.secs }]));

/**
 * Mist: a bar for every hold, as tall as it is long, grouped by move.
 * `done`: holds finished; `f`: how far into the next one (the player). Without them it's a preview.
 */
export function RoutineBars({ items, done = null, f = 0, mini = false }) {
  const holds = holdsOf(items);
  const top = Math.max(...holds.map((h) => h.secs), 1);
  const live = done != null;
  return (
    <div className={`rb${live ? ' live' : ''}${mini ? ' mini' : ''}`} aria-hidden="true">
      {items.map((s, i) => (
        <span key={`${s.id}-${i}`} className="rb-x" style={{ flexGrow: s.sides ? 2 : 1 }}>
          {holds.map((h, k) => (h.i === i ? (
            <i key={k} className={live && k < done ? 'on' : ''} style={{ height: `${28 + (72 * h.secs) / top}%`, '--f': live && k === done ? f : 0 }} />
          ) : null))}
        </span>
      ))}
    </div>
  );
}

/**
 * Glow: the routine as ticks around a dial, one about every 5 seconds of holding, with a gap between
 * moves. `full` draws the whole circle (the player); otherwise it's the top half, like the workout card.
 * `t`: seconds of holding done so far (the player).
 */
export function RoutineDial({ items, t = null, full = false, children }) {
  const holds = holdsOf(items);
  const ticks = [];
  holds.forEach((h, k) => {
    const n = Math.max(2, Math.round(h.secs / 5));
    for (let j = 0; j < n; j++) ticks.push({ k, i: h.i, from: (h.secs * j) / n, len: h.secs / n, first: j === 0 });
  });
  const gap = 1.2; // extra room between moves, in ticks
  const moves = new Set(holds.map((h) => h.i)).size;
  const span = ticks.length + gap * Math.max(0, moves - 1);
  const W = 340, CX = W / 2, CY = full ? W / 2 : 168;
  const R = full ? [146, 162] : [138, 153];
  let at = 0;
  let prev = null;
  let before = 0; // seconds of holds before this tick's hold
  const starts = [];
  holds.reduce((a, h) => (starts.push(a), a + h.secs), 0);
  const lines = ticks.map((x, n) => {
    if (prev != null && x.i !== prev) at += gap;
    prev = x.i;
    before = starts[x.k];
    const u = (at + 0.5) / span;
    at++;
    const a = full ? Math.PI / 2 - u * 2 * Math.PI : Math.PI * (1 - u);
    const end = before + x.from + x.len;
    const on = t != null && t >= end - 0.01;
    const now = t != null && !on && t > before + x.from;
    return (
      <line key={n} className={`${on ? 'on' : ''}${now ? ' now' : ''}`}
        x1={CX + R[0] * Math.cos(a)} y1={CY - R[0] * Math.sin(a)} x2={CX + R[1] * Math.cos(a)} y2={CY - R[1] * Math.sin(a)} />
    );
  });
  return (
    <div className={`rd${t != null ? ' live' : ''}${full ? ' full' : ''}`}>
      <svg viewBox={`0 0 ${W} ${full ? W : 176}`} aria-hidden="true">{lines}</svg>
      <div className="rd-in">{children}</div>
    </div>
  );
}

/** Whichever fits the look, with the words: Mist puts them above the bars, Glow inside the dial. */
function RoutineShape({ items, children }) {
  const skin = useSkin();
  if (skin === 'glow') return <RoutineDial items={items}>{children}</RoutineDial>;
  return <><div className="ws-text">{children}</div><RoutineBars items={items} /></>;
}

/* ---------- Favorites ---------- */

/** Tap to favorite a stretch. It counts from tomorrow, so what you're doing now stays put. */
export function FavButton({ stretch, size = 22, small = false }) {
  const on = useFavorites().has(stretch.id);
  return (
    <button
      type="button"
      className={`fav-btn${on ? ' on' : ''}${small ? ' sm' : ''}`}
      aria-pressed={on}
      aria-label={`Favorite ${stretch.name}`}
      onClick={() => haptic(toggleFavorite(stretch.id) ? 'success' : 'tick')}
    >
      <Icon name="heart" size={size} />
    </button>
  );
}

/** Your favorites, so you can take one off without waiting for it to come up. */
function FavoriteList() {
  const favs = useFavorites();
  // Ones you un-heart here stay until the sheet closes, in case it was a slip.
  const [shown] = useState(() => STRETCHES.filter((s) => favs.has(s.id)));
  if (!shown.length) return null;
  return (
    <div className="rt-group">
      <div className="rt-label">Your favorites</div>
      <ul className="st-list fav-list">
        {shown.map((s) => (
          <li key={s.id}>
            <span className="st-name">{s.name}</span>
            <span className="st-hold">{Object.keys(s.t).slice(0, 1).map((m) => MUSCLES[m])}</span>
            <FavButton stretch={s} size={19} small />
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- The card: build your own, or pick one ---------- */

/** Warm-ups and stretches on Today and Train. Evenings open on stretches, the rest of the day on warm-ups. */
export default function RoutinesCard({ kind: startKind = null }) {
  const [kind, setKind] = useState(startKind || (new Date().getHours() >= 17 ? 'stretch' : 'warm'));
  const [open, setOpen] = useState(null); // a preset
  const [adapt, setAdapt] = useState(false);
  const list = PRESETS.filter((p) => p.kind === kind);
  const variety = useVariety(todayISO());

  return (
    <section className="card rt-card" aria-labelledby="rt-h">
      <div className="card-head">
        <h2 id="rt-h">Warm-ups &amp; stretches</h2>
        <div className="seg rt-seg" role="group" aria-label="Kind">
          {['warm', 'stretch'].map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k); haptic('tick'); }}>{KIND[k]}</button>
          ))}
        </div>
      </div>
      <AdaptButton kind={kind} onClick={() => setAdapt(true)} />
      <RoutineTiles list={list} onPick={setOpen} />
      {open && <RoutineSheet routine={{ ...open, items: presetItems(open, variety) }} onClose={() => setOpen(null)} />}
      {adapt && <AdaptiveSheet kind={kind} onClose={() => setAdapt(false)} />}
    </section>
  );
}

function AdaptButton({ kind, onClick }) {
  return (
    <button className="rt-adapt" onClick={onClick}>
      <span className="rt-adapt-ic"><Icon name="spark" size={20} /></span>
      <span className="rt-adapt-txt">
        <b>Build my {kind === 'warm' ? 'warm-up' : 'stretch'}</b>
        <span>Rate what’s sore or tight; it still covers the essentials.</span>
      </span>
      <Icon name="right" size={18} />
    </button>
  );
}

function RoutineTiles({ list, onPick }) {
  const skin = useSkin();
  const variety = useVariety(todayISO());
  const groups = [
    ['activity', 'For an activity'],
    ['sore', 'For sore or tight spots'],
  ];
  return groups.map(([cat, label]) => {
    const items = list.filter((p) => p.cat === cat);
    if (!items.length) return null;
    return (
      <div key={cat} className="rt-group">
        <div className="rt-label">{label}</div>
        <div className="rt-row">
          {items.map((p, i) => {
            const moves = presetItems(p, variety);
            return (
            <button key={p.id} className="rt-tile" style={{ '--hue': p.hue, '--i': i }} onClick={() => { haptic('tick'); onPick(p); }}>
              <span className="rt-tile-ic"><Icon name={p.icon} size={18} /></span>
              <b>{p.name}</b>
              {skin && <RoutineBars items={moves} mini />}
              <span className="rt-tile-meta">{routineMeta(moves, p.kind)}</span>
            </button>
            );
          })}
        </div>
      </div>
    );
  });
}

/** Every preset of one kind in a sheet (from the workout's warm-up card or tonight's stretch). */
export function LibrarySheet({ kind, onClose, onWarmDone, prefillSore }) {
  const [open, setOpen] = useState(null);
  const variety = useVariety(todayISO());
  const [adapt, setAdapt] = useState(false);
  return (
    <Sheet title={kind === 'warm' ? 'Pick a warm-up' : 'Pick a stretch'} onClose={onClose}>
      <AdaptButton kind={kind} onClick={() => setAdapt(true)} />
      <RoutineTiles list={PRESETS.filter((p) => p.kind === kind)} onPick={setOpen} />
      {kind === 'stretch' && <FavoriteList />}
      {open && <RoutineSheet routine={{ ...open, items: presetItems(open, variety) }} onClose={() => setOpen(null)} onWarmDone={onWarmDone} />}
      {adapt && <AdaptiveSheet kind={kind} prefillSore={prefillSore} onClose={() => setAdapt(false)} onWarmDone={onWarmDone} />}
    </Sheet>
  );
}

/* ---------- One routine: preview, then play ---------- */

export function RoutineSheet({ routine, onClose, onWarmDone }) {
  const [playing, setPlaying] = useState(false);
  const skin = useSkin();
  const { kind, items, hue = '#ffcf5c' } = routine;
  return (
    <Sheet title={KIND[kind]} onClose={onClose}>
      {skin ? (
        <div className={`rh ${kc(kind)}`} style={{ '--hue': hue }}>
          <div className="wh-top">
            <span className="rh-kind"><span className="rh-ic"><Icon name={routine.icon || 'spark'} size={14} /></span>{routine.cat === 'sore' ? 'For sore or tight spots' : 'For an activity'}</span>
            <span>{items.length} {PLURAL[kind]}</span>
          </div>
          <RoutineShape items={items}>
            <b className="wh-title">{routine.name}</b>
            <span className="wh-num">{minsOf(items)}<small> min</small></span>
            <span className="wh-sub">{routine.blurb}</span>
          </RoutineShape>
        </div>
      ) : (
      <div className="rt-hero" style={{ '--hue': hue }}>
        <span className="rt-hero-ic"><Icon name={routine.icon || 'spark'} size={24} /></span>
        <div>
          <h3>{routine.name}</h3>
          <p>{routine.blurb}</p>
        </div>
      </div>
      )}
      <RoutineList items={items} kind={kind} />
      <button className="btn wide st-go rt-go" style={{ '--hue': hue }} onClick={() => setPlaying(true)}>
        <Icon name="play" size={18} /> Start · {Math.max(1, Math.round(routineSecs(items) / 60))} min
      </button>
      {playing && (
        <RoutinePlayer
          items={items}
          kind={kind}
          title={routine.name}
          hue={hue}
          onClose={() => { setPlaying(false); onClose(); }}
          onFinish={(did) => {
            const covered = logRoutine({ kind, name: routine.name, items: did });
            if (kind === 'warm' && onWarmDone) onWarmDone(covered);
          }}
        />
      )}
    </Sheet>
  );
}

/** A small heart next to a favorite's name in a list. */
export const FavMark = () => <span className="fav-mark" role="img" aria-label="Favorite"><Icon name="heart" size={13} /></span>;

function RoutineList({ items, kind }) {
  const favs = useFavorites();
  return (
    <ol className={`st-list rt-list${kind === 'warm' ? ' warm' : ''}`}>
      {items.map((s) => (
        <li key={s.id}>
          <span className="st-name">{s.name}{s.covers && kind === 'warm' ? <i className="rt-ess" title="Part of your program warm-up" /> : null}{kind === 'stretch' && favs.has(s.id) && <FavMark />}</span>
          <span className="st-hold">{holdText(s)}</span>
        </li>
      ))}
    </ol>
  );
}

/* ---------- Adaptive ---------- */

const RATE = { sore: ['—', 'Mild', 'Sore', 'Very'], tight: ['—', 'A bit', 'Tight', 'Very'] };
const LENGTHS = { warm: [5, 8, 12], stretch: [5, 10, 15] };

/** Today's soreness from the body check, if you've done one. */
function useTodaySore() {
  const sessions = useSessions();
  return useMemo(() => {
    const today = todayISO();
    const s = sessions.filter((x) => x.date === today && x.check && x.check.sore).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0];
    return s ? { ...s.check.sore } : null;
  }, [sessions]);
}

export function AdaptiveSheet({ kind: startKind, onClose, prefillSore = null, activity: startActivity = null, onWarmDone }) {
  const s = useSettings();
  const mem = s.routineAdapt || {};
  const todaySore = useTodaySore();
  const [kind, setKind] = useState(startKind);
  const [mode, setMode] = useState('sore');
  const [sore, setSore] = useState(() => prefillSore || todaySore || {});
  const [tight, setTight] = useState(() => mem.tight || {});
  const [activity, setActivity] = useState(startActivity || mem.activity || 'lift');
  const [mins, setMins] = useState(() => (mem.mins && mem.mins[startKind]) || (startKind === 'warm' ? 8 : 10));
  const [playing, setPlaying] = useState(false);
  const fromCheck = !!(prefillSore || todaySore);
  const variety = useVariety(todayISO());

  // Tightness, activity and length carry over to next time (tightness tends to stick around; soreness is today's).
  const remember = (changes) => saveSettings({ routineAdapt: { ...mem, ...changes } });

  const plan = useMemo(() => buildAdaptive({ kind, sore, tight, mins, activity, variety }), [kind, sore, tight, mins, activity, variety]);
  const vals = mode === 'sore' ? sore : tight;
  const tap = (m) => {
    const v = ((Number(vals[m]) || 0) + 1) % 4;
    const next = { ...vals, [m]: v };
    if (!v) delete next[m];
    if (mode === 'sore') setSore(next);
    else {
      setTight(next);
      remember({ tight: next });
    }
    haptic('tick');
  };
  const skin = useSkin();
  const name = kind === 'warm' ? `Your warm-up · ${ACTIVITIES.find((a) => a.id === activity)?.name.toLowerCase()}` : 'Your stretch';
  const hue = kind === 'warm' ? '#ffcf5c' : '#bba9ff';

  return (
    <Sheet title={kind === 'warm' ? 'Build my warm-up' : 'Build my stretch'} onClose={onClose}>
      <div className="seg rt-seg wide-seg" role="group" aria-label="Kind">
        {['warm', 'stretch'].map((k) => (
          <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k); setMins((mem.mins && mem.mins[k]) || (k === 'warm' ? 8 : 10)); haptic('tick'); }}>{KIND[k]}</button>
        ))}
      </div>

      <div className="rt-step">
        <div className="rt-step-head">
          <b>How do you feel?</b>
          <div className="seg rt-mode" role="group" aria-label="Rating">
            <button aria-pressed={mode === 'sore'} onClick={() => setMode('sore')}>Sore</button>
            <button aria-pressed={mode === 'tight'} onClick={() => setMode('tight')}>Tight</button>
          </div>
        </div>
        <p className="muted small rt-hint">
          {mode === 'sore'
            ? fromCheck ? 'Filled in from today’s body check. Tap to change.' : 'Tap a muscle to rate it 0–3.'
            : 'Tightness is remembered for next time.'}
        </p>
        <div className={`sore-grid rt-grid mode-${mode}`}>
          {Object.entries(MUSCLES).map(([id, label]) => {
            const v = Number(vals[id]) || 0;
            const other = Number((mode === 'sore' ? tight : sore)[id]) || 0;
            return (
              <button key={id} className={`sore-chip s${v}`} onClick={() => tap(id)} aria-label={`${label}: ${mode} ${v}`}>
                <b>{label}</b>
                <span className="sore-dots" aria-hidden="true">{[1, 2, 3].map((d) => <i key={d} className={v >= d ? 'on' : ''} />)}</span>
                <span className="sore-word">
                  {v ? RATE[mode][v] : '—'}
                  {other > 0 && <em className={`rt-other ${mode === 'sore' ? 'tight' : 'sore'}`}>{mode === 'sore' ? 'tight' : 'sore'} {other}</em>}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {kind === 'warm' && (
        <div className="rt-step">
          <b>Warming up for</b>
          <div className="chips">
            {ACTIVITIES.map((a) => (
              <button key={a.id} className="chip" aria-pressed={activity === a.id} onClick={() => { setActivity(a.id); remember({ activity: a.id }); haptic('tick'); }}>{a.name}</button>
            ))}
          </div>
        </div>
      )}

      <div className="rt-step">
        <b>About</b>
        <div className="chips">
          {LENGTHS[kind].map((m) => (
            <button key={m} className="chip" aria-pressed={mins === m} onClick={() => { setMins(m); remember({ mins: { ...(mem.mins || {}), [kind]: m } }); haptic('tick'); }}>{m} min</button>
          ))}
        </div>
      </div>

      <div className={`rt-built ${kc(kind)}`} style={{ '--hue': hue }}>
        {skin && (
          <RoutineShape items={plan.items}>
            <b className="wh-title">{kind === 'warm' ? 'Your warm-up' : 'Your stretch'}</b>
            <span className="wh-num">{minsOf(plan.items)}<small> min</small></span>
            <span className="wh-sub">{plan.items.length} {PLURAL[kind]}</span>
          </RoutineShape>
        )}
        <div className="rt-built-head">
          {!skin && <b>{routineMeta(plan.items, kind)}</b>}
          <div className="st-focus">
            {plan.focus.length ? plan.focus.map((f) => <span key={f} className="st-tag">{f}</span>) : <span className="muted small">Nothing rated: a balanced {kind === 'warm' ? 'warm-up' : 'stretch'}</span>}
          </div>
        </div>
        {plan.notes.map((n) => <p key={n} className="adj-note">{n}</p>)}
        <RoutineList items={plan.items} kind={kind} />
        <p className="muted small rt-legend">{kind === 'warm' ? <><i className="rt-ess" /> part of your program warm-up</> : 'Hamstrings, hip flexors and low back are in every time.'}</p>
      </div>

      <button className="btn wide st-go rt-go" style={{ '--hue': hue }} onClick={() => setPlaying(true)}>
        <Icon name="play" size={18} /> Start · {Math.round(plan.secs / 60)} min
      </button>
      {playing && (
        <RoutinePlayer
          items={plan.items}
          kind={kind}
          title={name}
          hue={hue}
          onClose={() => { setPlaying(false); onClose(); }}
          onFinish={(did) => {
            const covered = logRoutine({ kind, name, items: did });
            if (kind === 'warm' && onWarmDone) onWarmDone(covered);
          }}
        />
      )}
    </Sheet>
  );
}

/* ---------- The player ---------- */

/** The notification for the start of a step (or the end, when there's no step): short, what to do first. */
function stepNote(st, kind, total) {
  if (!st) return { title: kind === 'warm' ? 'Warm-up done' : 'Stretch done', body: `${Math.round(total / 60)} min` };
  const amount = st.s.reps ? `${st.s.reps}` : `${st.s.secs}s`;
  if (st.kind === 'hold') {
    const side = st.label.startsWith('Side') ? ` · ${st.label.toLowerCase()}` : '';
    return { title: `${kind === 'warm' ? 'Start' : 'Hold'} ${st.s.name}`, body: `${amount}${side}` };
  }
  if (st.label === 'Switch sides') return { title: 'Switch sides', body: `${st.s.name} · side 2` };
  return { title: 'Rest', body: `Next: ${st.s.name}` };
}

/** The timeline: get ready, go (side 1), switch, go (side 2), next… */
function stepsOf(items, kind) {
  const out = [];
  const go = kind === 'warm' ? 'Go' : 'Hold';
  items.forEach((s, i) => {
    out.push({ kind: 'ready', s, i, secs: READY_SECS, label: i === 0 ? 'Get ready' : 'Next up' });
    if (s.sides) {
      out.push({ kind: 'hold', s, i, secs: s.secs, label: 'Side 1' });
      out.push({ kind: 'ready', s, i, secs: READY_SECS, label: 'Switch sides' });
      out.push({ kind: 'hold', s, i, secs: s.secs, label: 'Side 2' });
    } else out.push({ kind: 'hold', s, i, secs: s.secs, label: go });
  });
  return out;
}

/**
 * Plays a routine with a timer per move. `onFinish(items)` runs once when the last move ends.
 * Used by every warm-up and stretch, tonight's included.
 *
 * It runs on the real clock, not on ticks: iPhone freezes the page when the screen locks or you
 * switch apps, so the routine keeps going anyway and catches up when you come back. While the
 * app is out of sight, each step (rest, what's next, switch sides, done) arrives as a notification.
 */
export function RoutinePlayer({ items: given, kind = 'stretch', title, hue, onClose, onFinish, finishText }) {
  // What you started is what you finish, even if a sync changes the plan behind it.
  const [items] = useState(given);
  const steps = useMemo(() => stepsOf(items, kind), [items, kind]);
  // When each step starts, in seconds from the start of the routine.
  const starts = useMemo(() => {
    let t = 0;
    return steps.map((st) => {
      const a = t;
      t += st.secs;
      return a;
    });
  }, [steps]);
  const total = useMemo(() => steps.reduce((a, st) => a + st.secs, 0), [steps]);
  const [start, setStart] = useState(() => Date.now()); // when step 1 began, moved by pauses and skips
  const [pausedAt, setPausedAt] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [finished, setFinished] = useState(false);
  const paused = pausedAt != null;

  const elapsed = ((paused ? pausedAt : now) - start) / 1000;
  let at = 0;
  while (at + 1 < steps.length && starts[at + 1] <= elapsed) at++;
  const left = Math.max(0, starts[at] + steps[at].secs - elapsed);
  const over = elapsed >= total;

  // Keep the screen on (iOS 16.4+; ignored where unsupported).
  useEffect(() => {
    let lock = null;
    const get = () => navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {});
    get();
    const vis = () => document.visibilityState === 'visible' && get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      lock?.release().catch(() => {});
    };
  }, []);

  // The iPhone app's Lock Screen and Dynamic Island play along, and can pause and skip.
  const routine = useMemo(() => describeRoutine({ steps, items, kind, note: (st) => stepNote(st, kind, total) }), [steps, items, kind, total]);
  const sync = useLiveRoutine({
    routine,
    start,
    pausedAt,
    finished,
    apply: (s, p) => {
      setStart(s);
      setPausedAt(p);
      setNow(Date.now());
    },
  });

  // The clock.
  useEffect(() => {
    if (paused || finished) return undefined;
    let last = Date.now();
    let asking = false;
    const id = setInterval(() => {
      const t = Date.now();
      if (asking) return;
      // The page was frozen: hear what changed on the Lock Screen before deciding where we are.
      if (isNative && t - last > 1200) {
        asking = true;
        sync().finally(() => {
          asking = false;
          last = Date.now();
          setNow(last);
        });
        return;
      }
      last = t;
      setNow(t);
    }, 200);
    return () => clearInterval(id);
  }, [paused, finished, sync]);

  // A buzz when each step starts, and a tick for the last three seconds of a hold.
  const whole = Math.ceil(left);
  useEffect(() => {
    if (document.visibilityState === 'visible' && !finished) haptic(steps[at].kind === 'hold' ? 'success' : 'tick');
  }, [at, steps, finished]);
  useEffect(() => {
    if (steps[at].kind === 'hold' && whole <= 3 && whole > 0 && !paused && document.visibilityState === 'visible') haptic('tick');
  }, [whole, at, steps, paused]);

  // The end.
  useEffect(() => {
    if (!over || finished) return;
    setFinished(true);
    onFinish && onFinish(items);
    haptic('big');
    toast(kind === 'warm' ? 'Warmed up. Go get it.' : 'Stretch done.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over, finished]);

  // Out of sight (locked, another app): every step still to come is sent as a notification.
  // Back in the app: they're taken back, and the screen and haptics take over again.
  useEffect(() => {
    const plan = () => {
      if (document.visibilityState === 'visible' || paused || finished) return clearPushTimers('st');
      const t = (Date.now() - start) / 1000;
      const list = [];
      for (let k = 0; k <= steps.length; k++) {
        if (k < steps.length && starts[k] <= t) continue;
        const atMs = start + (k < steps.length ? starts[k] : total) * 1000;
        list.push({ at: atMs, ...stepNote(steps[k], kind, total), url: '/#today' });
      }
      return setPushTimers('st', list);
    };
    plan();
    document.addEventListener('visibilitychange', plan);
    return () => document.removeEventListener('visibilitychange', plan);
  }, [start, paused, finished, steps, starts, total, kind]);
  useEffect(() => () => void clearPushTimers('st'), []);

  const go = (n) => {
    if (n >= steps.length) {
      setStart(Date.now() - total * 1000);
      setPausedAt(null);
      setNow(Date.now());
      return;
    }
    const i = Math.max(0, n);
    const t = Date.now();
    setStart(t - starts[i] * 1000);
    setNow(t);
    if (paused) setPausedAt(t);
  };

  const toggle = () => {
    const t = Date.now();
    if (paused) {
      setStart((s0) => s0 + (t - pausedAt));
      setPausedAt(null);
      setNow(t);
    } else setPausedAt(t);
    haptic('tick');
  };

  const skin = useSkin();
  const style = hue ? { '--rc': hue } : undefined;
  const step = steps[at];
  const next = items[step.i + 1];
  const remaining = Math.max(0, total - elapsed);
  const pct = Math.min(1, Math.max(0, 1 - left / step.secs));

  if (skin) {
    // How much holding is done: whole holds, the one under way, and seconds in.
    const holdsDone = steps.slice(0, at).filter((x) => x.kind === 'hold').length;
    const holdSecs = steps.slice(0, at).reduce((t, x) => t + (x.kind === 'hold' ? x.secs : 0), 0);
    const inHold = step.kind === 'hold' ? step.secs - left : 0;
    const allDone = holdsOf(items).length;
    const totalHold = holdsOf(items).reduce((t, h) => t + h.secs, 0);
    if (finished) {
      return (
        <Sheet title={KIND[kind]} onClose={onClose} top>
          <div className={`rp rp-done ${kc(kind)}`}>
            {skin === 'glow' ? (
              <RoutineDial items={items} t={totalHold} full><Icon name={kind === 'warm' ? 'bolt' : 'moon'} size={40} /></RoutineDial>
            ) : (
              <RoutineBars items={items} done={allDone} />
            )}
            <h2 className="rp-title">Done.</h2>
            <div className="rp-stats">
              <span><b>{Math.max(1, Math.round(total / 60))}</b>min</span>
              <span><b>{items.length}</b>{PLURAL[kind]}</span>
            </div>
            <p className="rp-sub">{finishText || (title ? `${title}.` : '')}</p>
            <button className="btn wide" onClick={onClose}>Close</button>
          </div>
        </Sheet>
      );
    }
    const targets = Object.keys(step.s.t || {}).slice(0, 3).map((m) => MUSCLES[m]).filter(Boolean).join(' · ');
    const time = (
      <>
        <span className="rp-time" role="timer" aria-live="off">{clock(left)}</span>
        {step.s.reps && <span className="rp-reps">{step.s.reps}{step.s.sides ? ' per side' : ''}</span>}
      </>
    );
    return (
      <Sheet title={title || KIND[kind]} onClose={onClose} top>
        <div className={`rp ${kc(kind)}${step.kind === 'ready' ? ' ready' : ''}${paused ? ' paused' : ''}`}>
          <div className="rp-top">
            <span className="rp-phase">{paused ? 'Paused' : step.label}</span>
            <span>{step.i + 1} of {items.length}</span>
          </div>
          <div className="rp-name">
            <div>
              <h2 className="rp-title" key={step.i}>{step.s.name}</h2>
              {targets && <div className="rp-targets">{targets}</div>}
            </div>
            {kind === 'stretch' && <FavButton key={step.s.id} stretch={step.s} />}
          </div>
          {skin === 'glow' ? (
            <RoutineDial items={items} t={holdSecs + inHold} full>{time}</RoutineDial>
          ) : (
            <>
              <div className="rp-clock">{time}</div>
              <RoutineBars items={items} done={holdsDone} f={step.kind === 'hold' ? pct : 0} />
            </>
          )}
          <p className="rp-cue">{step.s.cue}</p>
          <div className="rp-nav">
            <button className="rp-round" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Back"><Icon name="left" size={20} /></button>
            <button className="btn" onClick={toggle}><Icon name={paused ? 'play' : 'pause'} size={18} /> {paused ? 'Resume' : 'Pause'}</button>
            <button className="rp-round" onClick={() => go(at + 1)} aria-label="Skip"><Icon name="right" size={20} /></button>
          </div>
          <p className="rp-next">
            <span className="rp-up">{next ? <>Next: <b>{next.name}</b></> : 'Last one'}</span>
            <span>{clock(remaining)} left</span>
          </p>
        </div>
      </Sheet>
    );
  }

  if (finished) {
    return (
      <Sheet title={KIND[kind]} onClose={onClose} top>
        <div className="st-player st-finish rt-finish" style={style}>
          <Icon name={kind === 'warm' ? 'bolt' : 'moon'} size={36} />
          <h2>Done.</h2>
          <p className="muted">{finishText || `${title ? `${title}: ` : ''}${items.length} ${kind === 'warm' ? 'moves' : 'stretches'}, ${Math.round(total / 60)} minutes.`}</p>
          <button className="btn wide" onClick={onClose}>Close</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={title || KIND[kind]} onClose={onClose} top>
      <div className={`st-player rt-player${hue ? ' tinted' : ''}${step.kind === 'ready' ? ' ready' : ''}${paused ? ' paused' : ''}`} style={style}>
        <div className="st-dots" aria-label={`${step.i + 1} of ${items.length}`}>
          {items.map((s, i) => <i key={s.id} className={i < step.i ? 'done' : i === step.i ? 'on' : ''} />)}
        </div>
        <div className="eyebrow st-phase">{step.label}</div>
        <h2 className="st-title" key={`${step.i}`}>{step.s.name}</h2>
        <div className="st-targets">{Object.keys(step.s.t).slice(0, 3).map((m) => MUSCLES[m]).filter(Boolean).join(' · ')}</div>
        {kind === 'stretch' && <FavButton key={step.s.id} stretch={step.s} />}
        <div className="st-ring" style={{ '--p': pct }} role="timer" aria-live="off">
          <span className="st-time">{clock(left)}</span>
        </div>
        {step.s.reps && <div className="rt-reps">{step.s.reps}{step.s.sides ? ' per side' : ''}</div>}
        <p className="st-cue">{step.s.cue}</p>
        <div className="st-nav">
          <button className="btn ghost" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Back"><Icon name="left" size={18} /></button>
          <button className="btn" onClick={toggle}><Icon name={paused ? 'play' : 'pause'} size={18} /> {paused ? 'Resume' : 'Pause'}</button>
          <button className="btn ghost" onClick={() => go(at + 1)} aria-label="Skip"><Icon name="right" size={18} /></button>
        </div>
        <p className="muted small st-next">
          {next ? <>Next: <b>{next.name}</b> · </> : <>Last one · </>}
          {clock(remaining)} left
        </p>
      </div>
    </Sheet>
  );
}
