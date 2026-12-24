import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { get, put, patch, remove, useSettings, saveSettings, SETTINGS_ID } from '../store.js';
import { useSessions, useCardio, useOpenSession } from '../lib/data.js';
import { prescribe, weekInfo, nextDay, prsIn, swapItem, setEquip, eqOptions, focusNudge, addedItem } from '../lib/engine.js';
import { EXERCISES, DAYS, dayIds, MUSCLES, warmupFor, WARM_MIN, isQuick, dayLabel, exName, muscleName, swapOptions, EQUIP, eqUnit, equipFor, itemEq, FOCUS, focusOf } from '../lib/program.js';
import { todayISO, addDays, fmt } from '../lib/dates.js';
import { newId } from '../lib/ids.js';
import { startRest, stopRest } from '../lib/rest.js';
import { tell } from '../lib/native.js';
import { useTimeLeft, useWorkoutLength } from '../lib/pace.js';
import { haptic } from '../lib/haptics.js';
import { scrollToTop, scrollByY } from '../lib/scroller.js';
import { cheer } from '../lib/cheer.js';
import { toast } from '../lib/toast.js';
import { open } from '../lib/open.js';
import { link, unlink, tidy, nextInSuperset } from '../lib/supersets.js';
import { changeSets, keepSupersets } from '../lib/dayedits.js';
import DayEditor, { SetCount } from '../components/DayEditor.jsx';
import { Icon, Sheet } from '../components/ui.jsx';
import { WorkoutShape } from '../components/WorkoutShape.jsx';
import { useSkin } from '../lib/theme.js';
import RoutinesCard, { AdaptiveSheet, LibrarySheet } from '../components/Routines.jsx';
import { StartCard } from './TodayView.jsx';

export default function TrainView() {
  const open = useOpenSession();
  if (open && open.status === 'check') return <BodyCheck session={open} />;
  if (open) return <Workout session={open} />;
  return <Picker />;
}

/* ---------- Choosing a day ---------- */

export function startSession(day, sessions, cardio, home = false, length = 'quick') {
  const date = todayISO();
  const yesterday = addDays(date, -1);
  const bball = cardio.some((c) => c.date === yesterday && c.type === 'bball');
  // Carry over last time's ratings as a starting point? No: soreness is today's, so start at zero.
  const s = put('session', {
    id: newId(),
    day,
    date,
    status: 'check',
    home: !!home,
    check: { sore: {}, bball, sleep: '' },
    minimal: false,
    length: length === 'full' ? 'full' : 'quick',
    items: [],
    warm: {},
    createdAt: new Date().toISOString(),
  });
  haptic('tick');
  return s;
}

function Picker() {
  const s = useSettings();
  const sessions = useSessions();
  const cardio = useCardio();
  const today = todayISO();
  const wk = weekInfo(today, s.programStart);
  const nd = useMemo(() => nextDay(sessions, today, s), [sessions, today, s]);
  const [pick, setPick] = useState(null);
  const ids = dayIds(s);
  const day = (pick && ids.includes(pick) ? pick : null) || nd.next || ids[0];
  const home = s.where === 'home';
  const preview = useMemo(() => prescribe({ day, date: today, sessions, settings: s, home }), [day, today, sessions, s, home]);
  const skin = useSkin();
  const quick = isQuick(null, s);
  const length = useWorkoutLength(preview.items, quick);
  const shown = preview.items.filter((it) => !it.skipped);
  const optional = preview.items.filter((it) => it.skipped);
  const lengthSeg = (
    <div className="seg length-seg" role="group" aria-label="Workout length">
      {[['quick', 'Quick · ~50 min'], ['full', 'Full']].map(([id, label]) => (
        <button key={id} aria-pressed={(quick ? 'quick' : 'full') === id} onClick={() => { saveSettings({ length: id }); haptic('tick'); }}>{label}</button>
      ))}
    </div>
  );
  const optLine = optional.length > 0 && <p className="muted small">Left out of the quick version: {optional.map((it) => it.name.toLowerCase()).join(', ')}. Switch to Full or tap “Do it anyway” mid-workout.</p>;
  const [editing, setEditing] = useState(false);
  const editor = editing && <DayEditor day={day} onClose={() => setEditing(false)} />;
  const start = () => startSession(day, sessions, cardio, home, quick ? 'quick' : 'full');
  const tip = nd.liftedToday ? 'You already lifted today. Another session would cut into recovery.' : nd.liftedYesterday ? 'You lifted yesterday. Keep a day between lifts if you can — today is a good zone 2 day.' : '';

  if (skin) {
    const notes = preview.notes.filter((n) => n.kind === 'week' || n.kind === 'home');
    return (
      <>
        <header className="page-head tp-head">
          <h1>Train</h1>
          <div className="seg" role="group" aria-label="Where you're lifting">
            {[['gym', 'Gym'], ['home', 'Home']].map(([id, label]) => (
              <button key={id} aria-pressed={(s.where || 'gym') === id} onClick={() => { saveSettings({ where: id }); haptic('tick'); }}>{label}</button>
            ))}
          </div>
        </header>
        {lengthSeg}
        {!s.programStart && <StartCard />}
        <div className="tp-days" role="group" aria-label="Lift day">
          {ids.map((d) => (
            <button key={d} aria-pressed={day === d} onClick={() => { setPick(d); haptic('tick'); }}>
              <span>{dayLabel(d)}{nd.doneThisWeek.has(d) && <Icon name="check" size={15} />}</span>
              <b>{DAYS[d].short.split(' · ').at(-1)}</b>
            </button>
          ))}
        </div>
        {tip && <p className="banner">{tip}</p>}
        <section className="card tp">
          <WorkoutShape items={preview.items}>
            <b className="wh-num">{preview.items.filter((it) => !it.skipped).reduce((t, it) => t + it.sets, 0)}<small> sets</small></b>
            <span className="wh-sub">{shown.length} exercises, about {length}</span>
          </WorkoutShape>
          <button className="btn wide big-btn" onClick={start}>Start {dayLabel(day)}{home ? ' at home' : ''}</button>
          <p className="muted small center-text">First a quick body check; the workout adjusts to it.</p>
          <button className="mini de-open" onClick={() => setEditing(true)}><Icon name="link" size={14} /> Edit sets and supersets</button>
          <ol className="tp-list">
            {shown.map((it) => {
              const [plan, load] = splitRx(it);
              return (
                <li key={it.key} className={`k-${it.kind}${it.ss ? ' ss' : ''}`}>
                  <span className="tp-n">{it.name}<small>{plan}{it.ss ? ` · superset ${it.ss}` : ''}</small></span>
                  {load && <b className={/\d/.test(load) ? '' : 'word'}>{load}</b>}
                </li>
              );
            })}
          </ol>
          {optLine}
          {notes.map((n) => <p key={n.text} className="muted small">{n.text}</p>)}
        </section>
        <RoutinesCard kind="warm" />
        {editor}
      </>
    );
  }

  return (
    <>
      <header className="page-head">
        <div className="eyebrow">{wk.week == null ? 'Train' : wk.week === 0 ? 'Week 0 · Baseline' : `Week ${wk.week} · ${wk.phase.name}`}</div>
        <h1>{nd.next ? `${dayLabel(day)}` : pick ? dayLabel(day) : 'Lifts done'}</h1>
        <p>{nd.next || pick ? DAYS[day].name : `All ${nd.total} lift days are done this week. Zone 2 or basketball today.`}</p>
      </header>

      {!s.programStart && <StartCard />}

      {nd.liftedToday && <p className="banner">You already lifted today. Another session would cut into recovery.</p>}
      {!nd.liftedToday && nd.liftedYesterday && (
        <p className="banner">You lifted yesterday. Keep a day between lifts if you can — today is a good zone 2 day.</p>
      )}

      <div className={`seg day-seg n${ids.length}`} role="group" aria-label="Lift day">
        {ids.map((d) => (
          <button key={d} aria-pressed={day === d} onClick={() => setPick(d)}>
            {dayLabel(d)}{nd.doneThisWeek.has(d) ? ' ✓' : ''}
          </button>
        ))}
      </div>

      <div className="seg where-seg" role="group" aria-label="Where you're lifting">
        {[['gym', 'Gym'], ['home', 'Home']].map(([id, label]) => (
          <button key={id} aria-pressed={(s.where || 'gym') === id} onClick={() => { saveSettings({ where: id }); haptic('tick'); }}>
            {label}
          </button>
        ))}
      </div>

      {lengthSeg}

      <section className="card">
        <div className="card-head">
          <h2>{DAYS[day].short}{home ? ' · home' : ''}</h2>
          <button className="mini" onClick={() => setEditing(true)} aria-label={`Edit sets and supersets for ${dayLabel(day)}`}>Edit</button>
          <span className="meta">~{length}</span>
        </div>
        <ul className="rows preview-rows">
          {shown.map((it) => (
            <li key={it.key} className="row">
              {it.ss ? <span className="ss-tag">{it.ss}</span> : <span className="ss-tag blank" />}
              <span className="row-title">{it.name}</span>
              <span className="meta">{rx(it)}</span>
            </li>
          ))}
        </ul>
        {optLine}
        {preview.notes.filter((n) => n.kind === 'week' || n.kind === 'home').map((n) => <p key={n.text} className="muted small">{n.text}</p>)}
        <button className="btn wide big-btn" onClick={start}>
          Start {dayLabel(day)}{home ? ' at home' : ''}
        </button>
        <p className="muted small center-text">First you’ll rate soreness, sleep and basketball. The workout adjusts to it.</p>
      </section>

      <RoutinesCard kind="warm" />
      {editor}
    </>
  );
}

/** "4 × 5 · 225 lb" */
export function rx(it) {
  const reps = it.kind === 'acc' && it.lo !== it.hi ? `${it.reps}` : `${it.lo}`;
  const unit = it.unit === 'm' ? ' m' : '';
  const side = it.perSide ? '/side' : '';
  const w = it.kind === 'jump' ? (it.jumpW ? (it.w != null ? ` · ${it.w} lb` : ' · pick weight') : '') : it.bw ? (it.w ? ` · +${it.w} lb` : ' · bodyweight') : it.assist ? (it.w != null ? ` · ${it.w} lb help` : ' · pick help') : it.w != null ? ` · ${it.w} lb` : ' · pick weight';
  return `${it.sets} × ${reps}${unit}${side}${w}`;
}

/** "4 × 5 · 225 lb" → ["4 × 5", "225 lb"] */
export const splitRx = (it) => {
  const [plan, ...rest] = rx(it).split(' · ');
  return [plan, rest.join(' · ')];
};

/* ---------- Body check ---------- */

const SORE = ['None', 'Mild', 'Sore', 'Very sore'];

function BodyCheck({ session }) {
  const s = useSettings();
  const sessions = useSessions();
  const check = useMemo(() => session.check || { sore: {} }, [session.check]);
  const set = (changes) => patch(session.id, { check: { ...check, ...changes } });
  const setMinimal = (v) => patch(session.id, { minimal: v });
  const lengthNow = session.minimal ? 'minimal' : isQuick(session, s) ? 'quick' : 'full';
  const setLength = (v) => { patch(session.id, v === 'minimal' ? { minimal: true } : { minimal: false, length: v }); haptic('tick'); };
  const plan = useMemo(
    () => prescribe({ day: session.day, date: session.date, sessions, settings: s, check, minimal: session.minimal, home: !!session.home, length: session.length }),
    [session.day, session.date, session.minimal, session.length, session.home, sessions, s, check]
  );
  const nudge = useMemo(() => focusNudge(sessions, session.date), [sessions, session.date]);
  const focus = check.focus || null;
  const changed = plan.items.filter((it) => it.why.some((w) => !w.startsWith('+') && !w.startsWith('Same') && !w.startsWith('New') && !w.startsWith('Weight set') && !w.startsWith('First') && !w.startsWith('Missed')) || it.skipped);

  const go = () => {
    patch(session.id, {
      status: 'active',
      week: plan.week,
      block: plan.block,
      deload: plan.deload,
      notes: plan.notes.map((n) => n.text),
      items: plan.items,
      startedAt: new Date().toISOString(),
    });
    haptic('success');
    scrollToTop();
  };

  return (
    <>
      <header className="page-head">
        <div className="eyebrow">{dayLabel(session.day)}{session.home ? ' · home' : ''} · body check</div>
        <h1>How do you feel?</h1>
        <p>Tap a muscle to rate it. Soreness changes today’s sets, not your progression.</p>
      </header>

      <section className="card">
        <div className="card-head"><h2>Soreness</h2><span className="meta">tap to cycle 0–3</span></div>
        <div className="sore-grid">
          {MUSCLES.map((m) => {
            const v = Number(check.sore[m.id]) || 0;
            return (
              <button
                key={m.id}
                className={`sore-chip s${v}`}
                onClick={() => set({ sore: { ...check.sore, [m.id]: (v + 1) % 4 } })}
                aria-label={`${m.name}: ${SORE[v]}`}
              >
                <b>{m.name}</b>
                <span className="sore-dots" aria-hidden="true">{[1, 2, 3].map((d) => <i key={d} className={v >= d ? 'on' : ''} />)}</span>
                <span className="sore-word">{SORE[v]}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Focus</h2><span className="meta">optional</span></div>
        <div className="chips focus-chips">
          <button className="chip" aria-pressed={!focus} onClick={() => { set({ focus: null }); haptic('tick'); }}>Balanced</button>
          {FOCUS.map((f) => (
            <button key={f.id} className="chip" aria-pressed={focus === f.id} onClick={() => { set({ focus: focus === f.id ? null : f.id }); haptic('tick'); }}>
              {f.name}
            </button>
          ))}
        </div>
        <p className="muted small focus-hint">Jumps and the main lift stay the same. Extra sets go to that area’s hypertrophy work.</p>
        {nudge && focus !== nudge.suggest && (
          <p className="adj-note k-focus">
            {focusOf(nudge.streak).name} was your focus the last 3 lifts. {focusOf(nudge.suggest).name} has had the least work this week.
            <button className="mini sun" onClick={() => { set({ focus: nudge.suggest }); haptic('tick'); }}>Try it</button>
          </p>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h2>Recovery</h2></div>
        <label className="toggle">
          <span><Icon name="ball" size={16} /> Played basketball yesterday</span>
          <input type="checkbox" {...{ switch: '' }} checked={!!check.bball} onChange={(e) => set({ bball: e.target.checked })} />
        </label>
        <div className="toggle sleep-row">
          <span><Icon name="moon" size={16} /> Sleep last night</span>
          <div className="chips">
            {[5, 6, 7, 8, 9].map((h) => (
              <button key={h} className="chip" aria-pressed={Number(check.sleep) === h} onClick={() => set({ sleep: Number(check.sleep) === h ? '' : h })}>
                {h === 5 ? '≤5' : h === 9 ? '9+' : h} h
              </button>
            ))}
          </div>
        </div>
        <div className="toggle length-row">
          <span><Icon name="clock" size={16} /> Length</span>
          <div className="chips">
            {[['minimal', 'Minimum'], ['quick', 'Quick'], ['full', 'Full']].map(([id, label]) => (
              <button key={id} className="chip" aria-pressed={lengthNow === id} onClick={() => setLength(id)}>{label}</button>
            ))}
          </div>
        </div>
        <p className="muted small">{lengthNow === 'minimal' ? 'Jumps and the main lift only (~35 min).' : lengthNow === 'quick' ? 'About 50 min: shorter warm-up, 2 sets of hypertrophy work, shorter rests.' : 'The program as written: every set and exercise (~75–90 min).'}</p>
      </section>

      <section className="card adjust-card">
        <div className="card-head"><h2>Today’s changes</h2><span className="meta">{plan.week != null ? `Week ${plan.week}` : ''}</span></div>
        {plan.notes.length === 0 && changed.length === 0 ? (
          <p className="muted">Nothing to change. The workout runs as planned.</p>
        ) : (
          <>
            {plan.notes.map((n) => (
              <p key={n.text} className={`adj-note k-${n.kind}`}>
                {n.text}
                {n.offerMinimal && <button className="mini sun" onClick={() => setMinimal(true)}>Use it</button>}
              </p>
            ))}
            <ul className="rows">
              {changed.map((it) => (
                <li key={it.key} className="row adj-row">
                  <span className="row-title"><b>{it.name}</b><span className="muted small">{it.skipped ? `Skipped · ${it.skipped}` : it.why.filter((w) => !w.startsWith('+')).join(' · ')}</span></span>
                  <span className="meta">{it.skipped ? '—' : rx(it)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <div className="btn-row stack-row">
        <button className="btn big-btn" onClick={go}>Start lifting</button>
        <button className="btn ghost" onClick={() => remove(session.id)}>Cancel</button>
      </div>
    </>
  );
}

/* ---------- The workout ---------- */

function Workout({ session }) {
  const skin = useSkin();
  const time = useTimeLeft(session);
  const [finishing, setFinishing] = useState(false);
  const [warmSheet, setWarmSheet] = useState(null); // 'adapt' | 'pick'
  const items = session.items || [];
  const doneSets = items.reduce((t, it) => t + (it.log || []).length, 0);
  const totalSets = items.filter((it) => !it.skipped).reduce((t, it) => t + it.sets, 0);
  const warm = session.warm || {};

  // The warm-up starts open and folds itself once you log your first set. Tapping its title overrides that.
  const started = doneSets > 0;
  const [warmFresh] = useState(() => !Object.keys(session.warm || {}).length);
  const [warmPick, setWarmOpen] = useState(null);
  const warmOpen = warmPick ?? (warmFresh && !started);
  useEffect(() => setWarmOpen(null), [started]);
  // Folding it shortens the page above the exercise you're on, so scroll by the same amount to hold your place.
  const warmCard = useRef(null);
  const warmWas = useRef({ height: 0, started, auto: false });
  useLayoutEffect(() => {
    const was = warmWas.current;
    const height = warmCard.current.offsetHeight;
    let auto = started && (was.auto || !was.started); // your first set is in and it hasn't folded yet
    if (auto && !warmOpen) {
      if (height < was.height) scrollByY(height - was.height);
      auto = false;
    }
    warmWas.current = { height, started, auto };
  });
  const quick = !session.minimal && session.length === 'quick'; // workouts from before quick sessions keep the full warm-up
  const WARMUP = warmupFor(quick);
  const warmDone = WARMUP.filter((w) => warm[w.id]).length;

  // A guided warm-up ticks the checklist lines it covered (the two ramp-up sets are still yours to do).
  const markWarm = (covered) => {
    const next = { ...(session.warm || {}) };
    covered.forEach((id) => (next[id] = true));
    patch(session.id, { warm: next });
    if (WARMUP.every((x) => next[x.id])) setWarmOpen(false);
  };

  const updItem = (key, fn) => patch(session.id, { items: (session.items || []).map((it) => (it.key === key ? fn(it) : it)) });
  const [adding, setAdding] = useState(false);
  const removeItem = (it) => {
    const n = (it.log || []).length;
    if (n && !window.confirm(`Remove ${it.name} and the ${n} set${n > 1 ? 's' : ''} you logged?`)) return;
    // A superset partner left on its own isn't a superset any more (tidy sees to that).
    patch(session.id, { items: tidy((session.items || []).filter((x) => x.key !== it.key)) });
    haptic('tick');
    toast(`Removed ${it.name}`);
  };

  // Exercises start folded. The one you're on (both halves of a superset, and anything you've
  // started but not finished) opens by itself; tap any header to open or fold it yourself.
  const [opened, setOpened] = useState({}); // key -> true/false, set by tapping
  const live = items.filter((x) => !x.skipped && (x.log || []).length < x.sets);
  const first = live[0];
  const current = new Set(
    live.filter((x) => x === first || (first && first.ss && x.ss === first.ss) || (x.log || []).length > 0).map((x) => x.key)
  );
  const isOpen = (key) => opened[key] ?? current.has(key);

  return (
    <>
      {skin ? (
        <section className="card wh live tw">
          <div className="wh-top"><span>{dayLabel(session.day)}{session.week ? ` · week ${session.week}` : ''}{session.deload ? ' · deload' : ''}{session.minimal ? ' · minimum' : session.length === 'quick' ? ' · quick' : ''}{session.home ? ' · home' : ''}</span><span>{items.filter((x) => !x.skipped && (x.log || []).length >= x.sets).length} of {items.filter((x) => !x.skipped).length} exercises</span></div>
          <WorkoutShape items={items} live>
            <b className="wh-title">{DAYS[session.day].short}</b>
            <span className="wh-num">{doneSets}<small> of {totalSets} sets</small></span>
            {time && <span className="wh-sub">~{time.left} left · done near {time.at}</span>}
          </WorkoutShape>
        </section>
      ) : (
      <>
      <header className="dayhead">
        <div>
          <div className="eyebrow">{session.week === 0 ? 'Week 0' : session.week ? `Week ${session.week}` : ''}{session.deload ? ' · deload' : ''}{session.minimal ? ' · minimum' : session.length === 'quick' ? ' · quick' : ''}{session.home ? ' · home' : ''}</div>
          <h1>
            {dayLabel(session.day)}
            <span>{DAYS[session.day].name}</span>
          </h1>
        </div>
        <div className="set-count">
          <b>{doneSets}<small>/{totalSets}</small></b>
          <span>sets</span>
        </div>
      </header>
      <div className="progress-line" aria-hidden="true"><i style={{ width: `${totalSets ? (doneSets / totalSets) * 100 : 0}%` }} /></div>
      {time && <p className="muted small time-left">~{time.left} left · done near {time.at}</p>}
      </>
      )}

      {(session.notes || []).length > 0 && (
        <section className="card adjust-card compact">
          {(session.notes || []).map((t) => <p key={t} className="adj-note">{t}</p>)}
        </section>
      )}

      <section ref={warmCard} className={`card warm-card${warmOpen ? '' : ' shut'}`}>
        <div className="card-head" onClick={() => setWarmOpen(!warmOpen)} role="button" tabIndex={0}>
          <h2>Warm-up</h2>
          <span className="meta">{warmDone === WARMUP.length ? 'Done ✓' : `${warmDone}/${WARMUP.length} · ~${WARM_MIN[quick ? 'quick' : 'full']} min`}</span>
        </div>
        {warmOpen && (
          <div className="warm-guided">
            <button className="mini sun" onClick={() => setWarmSheet('adapt')}><Icon name="spark" size={14} /> Build from body check</button>
            <button className="mini" onClick={() => setWarmSheet('pick')}>Pick a routine</button>
          </div>
        )}
        {warmOpen && (
          <ul className="rows">
            {WARMUP.map((w) => (
              <li key={w.id} className="row">
                <button
                  className={`check${warm[w.id] ? ' on' : ''}`}
                  aria-label={`${w.text} done`}
                  onClick={() => {
                    const next = { ...warm, [w.id]: !warm[w.id] };
                    patch(session.id, { warm: next });
                    if (WARMUP.every((x) => next[x.id])) {
                      haptic('success');
                      setWarmOpen(false);
                    }
                  }}
                >
                  {warm[w.id] && <Icon name="check" size={16} />}
                </button>
                <span className="row-title">{w.text}</span>
                <span className="meta">{w.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {warmSheet === 'adapt' && (
        <AdaptiveSheet kind="warm" activity="lift" prefillSore={(session.check && session.check.sore) || {}} onClose={() => setWarmSheet(null)} onWarmDone={markWarm} />
      )}
      {warmSheet === 'pick' && (
        <LibrarySheet kind="warm" prefillSore={(session.check && session.check.sore) || {}} onClose={() => setWarmSheet(null)} onWarmDone={markWarm} />
      )}

      {items.map((it) => (
        <ExerciseCard
          key={it.key}
          it={it}
          session={session}
          updItem={updItem}
          onRemove={() => removeItem(it)}
          open={isOpen(it.key)}
          onHold={() => setOpened((o) => ({ ...o, [it.key]: true }))}
          onToggle={() => { setOpened((o) => ({ ...o, [it.key]: !isOpen(it.key) })); haptic('tick'); }}
        />
      ))}

      <button className="btn ghost wide add-ex-btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Add exercise</button>
      {adding && <AddSheet session={session} onClose={() => setAdding(false)} />}

      <button className="btn wide big-btn" onClick={() => setFinishing(true)}>
        {doneSets >= totalSets ? 'Finish workout' : `Finish early (${doneSets}/${totalSets} sets)`}
      </button>
      <button className="link-btn center-link" onClick={() => {
        if (doneSets && !window.confirm('Throw away this workout and its sets?')) return;
        stopRest();
        remove(session.id);
      }}>Discard workout</button>

      {finishing && <FinishSheet session={session} onClose={() => setFinishing(false)} />}
    </>
  );
}

/** What comes after logging this set, for the rest timer. */
function nextUp(session, it, setIdx) {
  const items = session.items.filter((x) => !x.skipped);
  if (it.ss) {
    // The set just logged isn't in `session` yet, so count it here.
    const n = nextInSuperset(items.map((x) => (x.key === it.key ? { ...x, log: Array(setIdx + 1).fill(0) } : x)), it.ss);
    if (n) return `${n.name} · set ${(n.log || []).length + 1} of ${n.sets}`;
  }
  if (setIdx + 1 < it.sets) return `${it.name} · set ${setIdx + 2} of ${it.sets}`;
  const after = items.slice(items.findIndex((x) => x.key === it.key) + 1).find((x) => (x.log || []).length < x.sets);
  return after ? `${after.name} · set ${(after.log || []).length + 1} of ${after.sets}` : '';
}

function ExerciseCard({ it, session, updItem, onRemove, open: isOpen, onToggle, onHold }) {
  const s = useSettings();
  const sessions = useSessions();
  const log = it.log || [];
  const doneAll = log.length >= it.sets;
  const [editing, setEditing] = useState(null); // index of a logged set being changed
  const [swapping, setSwapping] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [reps, setReps] = useState(null);
  const [h, setH] = useState('');
  const curReps = reps ?? it.reps;
  const isMain = it.kind === 'main';
  const skin = useSkin(); // Mist and Glow put the weight, reps and reps-left buttons together in one panel
  const dots = skin && <span className="ex-dots" aria-hidden="true">{Array.from({ length: Math.max(it.sets, log.length) }, (_, i) => <i key={i} className={i < log.length ? 'on' : ''} />)}</span>;

  const setW = (w) => updItem(it.key, (x) => ({ ...x, w: Math.max(0, w) }));

  const logSet = (rir, el) => {
    const idx = log.length;
    const entry = it.kind === 'jump' ? { reps: it.reps, h: h ? Number(h) : null, ...(it.jumpW ? { w: it.w ?? 0 } : {}) } : { w: it.w ?? 0, reps: curReps, rir };
    updItem(it.key, (x) => ({ ...x, log: [...(x.log || []), { ...entry, at: new Date().toISOString() }] }));
    setReps(null);
    setH('');
    const finished = idx + 1 >= it.sets;
    if (finished) {
      haptic('success');
      cheer(el, { text: 'Done', sub: it.name });
    }
    startRest(it.rest, it.name, nextUp(session, it, idx));
  };

  const fixSet = (i, changes) => updItem(it.key, (x) => ({ ...x, log: x.log.map((l, j) => (j === i ? { ...l, ...changes } : l)) }));
  const dropSet = (i) => {
    updItem(it.key, (x) => ({ ...x, log: x.log.filter((_, j) => j !== i) }));
    setEditing(null);
  };

  // More or fewer sets today, with a tap to make it stick. Taking away a set that's already logged can be undone.
  const day = dayLabel(session.day);
  const inDay = it.slot && DAYS[session.day].slots.some((x) => x.ex === it.slot);
  const addSets = (by) => {
    const before = it;
    const sets = Math.max(1, it.sets + by);
    const lost = Math.max(0, log.length - sets);
    const adj = (it.adj || 0) + by;
    updItem(it.key, (x) => ({ ...x, sets, adj, log: (x.log || []).slice(0, sets) }));
    setEditing(null);
    onHold(); // taking the last open set away finishes the exercise; don't fold it under your finger
    if (lost) toast('Removed a logged set', { label: 'Undo', run: () => editItems(session.id, (list) => list.map((x) => (x.key === it.key ? before : x))) });
    else if (inDay && adj)
      toast(`${sets} set${sets === 1 ? '' : 's'} today`, {
        label: `Do this every ${day}`,
        run: () => {
          changeSets(get(SETTINGS_ID) || {}, session.day, it.slot, adj);
          editItems(session.id, (list) => list.map((x) => (x.key === it.key ? { ...x, adj: 0 } : x)));
          toast(`Saved for every ${day}`);
        },
      });
  };
  const removeLogged = (i) => {
    const before = it;
    updItem(it.key, (x) => ({ ...x, sets: Math.max(1, x.sets - 1), log: x.log.filter((_, j) => j !== i) }));
    setEditing(null);
    toast('Set removed', { label: 'Undo', run: () => editItems(session.id, (list) => list.map((x) => (x.key === it.key ? before : x))) });
  };
  const partners = it.ss ? session.items.filter((x) => x.ss === it.ss && x.key !== it.key) : [];
  const pairSheet = pairing && <SupersetSheet it={it} session={session} onClose={() => setPairing(false)} />;

  const swapSheet = swapping && <SwapSheet it={it} session={session} updItem={updItem} onClose={() => setSwapping(false)} />;

  // Dumbbell / barbell / cable, each with the weight it would start at.
  const curEq = itemEq(it);
  const eqOpts = useMemo(() => (curEq && isOpen ? eqOptions(it, { session, sessions, settings: s }) : []), [it, curEq, isOpen, session, sessions, s]);
  const pickEq = (eq) => {
    if (eq === curEq) return;
    if (log.length && !window.confirm(`Switch to ${EQUIP[eq].name.toLowerCase()}? The ${log.length} set${log.length > 1 ? 's' : ''} you logged go.`)) return;
    updItem(it.key, (x) => setEquip(x, eq, { session, sessions, settings: s }));
    haptic('tick');
  };
  const unit = it.bw ? 'lb added' : it.assist ? 'lb help' : curEq ? eqUnit(curEq, eqN(it)) : `lb${it.perSide ? ' each' : ''}`;

  if (it.skipped) {
    return (
      <section className="card ex-card skipped">
        <div className="card-head">
          <h3 className="ex-name">{it.name}</h3>
          <span className="meta">Skipped · {it.skipped}</span>
        </div>
        <div className="btn-row">
          <button className="mini" onClick={() => updItem(it.key, (x) => ({ ...x, skipped: null }))}>Do it anyway</button>
          <button className="mini" onClick={() => setSwapping(true)}><Icon name="swap" size={14} /> Swap it</button>
          <button className="mini danger-mini" onClick={onRemove}><Icon name="trash" size={14} /> Remove</button>
        </div>
        {swapSheet}
      </section>
    );
  }

  if (!isOpen) {
    return (
      <section className={`card ex-card folded k-${it.kind}${doneAll ? ' all-done' : ''}`}>
        <button className="ex-fold-head" onClick={onToggle} aria-expanded="false">
          <span className="ex-title">
            {it.ss && <span className="ss-tag">{it.ss}</span>}
            <span className="ex-fold-text">
              <b className="ex-name">{it.name}</b>
              <span className="muted small">{rx(it)}</span>
            </span>
          </span>
          <span className="ex-fold-side">
            {dots}
            <span className="meta">{doneAll ? 'Done ✓' : log.length ? `${log.length}/${it.sets}` : `${it.sets} sets`}</span>
            <Icon name="down" size={16} />
          </span>
        </button>
      </section>
    );
  }

  const weightRow = (it.kind !== 'jump' || it.jumpW) && !doneAll && (
    <div className="weight-row">
      <button className="icon-btn" aria-label={`${it.inc} lb lighter`} onClick={() => setW((it.w ?? 0) - it.inc)}><Icon name="minus" /></button>
      <label className="weight-box">
        <input
          className="weight-in"
          inputMode="decimal"
          value={it.w ?? ''}
          placeholder={it.bw ? '0' : 'lb'}
          onChange={(e) => updItem(it.key, (x) => ({ ...x, w: e.target.value === '' ? null : Number(e.target.value.replace(/[^\d.]/g, '')) }))}
          aria-label="Weight in pounds"
        />
        <span>{unit}</span>
      </label>
      <button className="icon-btn" aria-label={`${it.inc} lb heavier`} onClick={() => setW((it.w ?? 0) + it.inc)}><Icon name="plus" /></button>
    </div>
  );

  return (
    <section className={`card ex-card k-${it.kind}${doneAll ? ' all-done' : ''}`}>
      <div className="ex-head" onClick={onToggle} role="button" tabIndex={0} aria-expanded="true">
        <div className="ex-title">
          {it.ss && <span className="ss-tag">{it.ss}</span>}
          <h3 className="ex-name">{it.name}</h3>
        </div>
        <span className="ex-side">
          <span className="meta">{doneAll ? 'Done ✓' : `rest ${Math.floor(it.rest / 60)}:${String(it.rest % 60).padStart(2, '0')}`}</span>
          <span className="fold-chev"><Icon name="down" size={16} /></span>
        </span>
      </div>
      <p className="ex-rx">
        <b>{it.sets} × {it.kind === 'acc' && it.lo !== it.hi ? `${it.lo}–${it.hi}` : it.lo}{it.unit === 'm' ? ' m' : ''}{it.perSide ? ' per side' : ''}</b>
        {it.kind === 'acc' && it.lo !== it.hi && <span> · aim for {it.reps}</span>}
        {it.rir != null && <span> · {it.rir === 1 ? '1–2' : it.rir === 2 ? '2–3' : it.rir} in the tank</span>}
      </p>
      {eqOpts.length > 0 && !doneAll && (
        <div className="eq-seg" role="group" aria-label="Equipment">
          {eqOpts.map((o) => (
            <button key={o.eq} aria-pressed={curEq === o.eq} onClick={() => pickEq(o.eq)}>
              <b>{EQUIP[o.eq].short}</b>
              <span>{o.w != null ? `${o.w} lb` : 'new'}</span>
            </button>
          ))}
        </div>
      )}
      {it.why.length > 0 && <p className="ex-why">{it.why.join(' · ')}</p>}
      {it.cue && <p className="ex-cue">{it.cue}</p>}

      {!skin && weightRow}
      {it.kind === 'jump' && it.lastBest ? <p className="muted small">Best so far: {it.lastBest} in</p> : null}

      <ol className="sets">
        {log.map((l, i) => (
          <li key={i} className="set done-set">
            <button className="set-line" onClick={() => setEditing(editing === i ? null : i)} aria-expanded={editing === i}>
              <span className="set-n">{i + 1}</span>
              <span className="set-what">
                {it.kind === 'jump' ? `${l.reps} jumps${l.w ? ` · ${l.w} lb` : ''}${l.h ? ` · ${l.h} in` : ''}` : `${it.bw && !l.w ? 'BW' : `${l.w} lb`} × ${l.reps}${it.unit === 'm' ? ' m' : ''}`}
              </span>
              {it.kind !== 'jump' && <span className={`rir-tag r${Math.min(4, l.rir)}`}>{l.rir >= 4 ? '4+' : l.rir} left</span>}
              <Icon name="check" size={16} />
            </button>
            {editing === i && (
              <div className="set-edit">
                {it.kind !== 'jump' && (
                  <>
                    <Stepper label="lb" value={l.w} step={it.inc} onChange={(v) => fixSet(i, { w: v })} />
                    <Stepper label={it.unit === 'm' ? 'm' : 'reps'} value={l.reps} step={it.unit === 'm' ? 5 : 1} onChange={(v) => fixSet(i, { reps: v })} />
                    <RirChips value={l.rir} onPick={(r) => fixSet(i, { rir: r })} />
                  </>
                )}
                <div className="btn-row">
                  <button className="mini" onClick={() => setEditing(null)}>Done</button>
                  <button className="mini" onClick={() => dropSet(i)}>Not done yet</button>
                  <button className="mini danger-mini" onClick={() => removeLogged(i)}>Remove set</button>
                </div>
              </div>
            )}
          </li>
        ))}
        {!doneAll && (
          <li className="set current-set">
            {skin && <p className="cs-top">Set {log.length + 1} of {it.sets}</p>}
            {skin && weightRow}
            <div className="set-line now">
              <span className="set-n">{log.length + 1}</span>
              {it.kind === 'jump' ? (
                <>
                  <span className="set-what">{it.reps} jumps{it.perSide ? ' per leg' : ''}, full reset each rep</span>
                </>
              ) : (
                <Stepper label={it.unit === 'm' ? 'm' : 'reps'} value={curReps} step={it.unit === 'm' ? 5 : 1} onChange={setReps} />
              )}
            </div>
            {it.kind === 'jump' ? (
              <div className="jump-log">
                {!it.noMeasure && <input className="input h-in" inputMode="decimal" placeholder={`${it.measure || 'Height'} (in, optional)`} value={h} onChange={(e) => setH(e.target.value.replace(/[^\d.]/g, ''))} />}
                <button className="btn" onClick={(e) => logSet(null, e.currentTarget)}>Log set</button>
              </div>
            ) : it.w == null && !it.bw ? (
              <p className="hint">{it.assist ? `Pick enough help above to get ${it.reps} reps with 1–2 left. Less help is harder.` : `Pick a starting weight above: one you could do for ${it.reps} with ${isMain ? '2–3' : '1–2'} reps left.`}</p>
            ) : (
              <>
                <p className="rir-q">Reps left in the tank? Tap to log the set.</p>
                <RirChips onPick={(r, el) => logSet(r, el)} target={it.rir} />
              </>
            )}
          </li>
        )}
      </ol>
      <div className="ex-actions">
        <SetCount n={it.sets} name={it.name} onChange={addSets} />
        <button className={`mini ss-btn${it.ss ? ' on' : ''}`} onClick={() => setPairing(true)} aria-label={it.ss ? `Superset with ${partners.map((x) => x.name).join(' and ')}. Change it` : `Make ${it.name} a superset`}>
          <Icon name="link" size={14} /> Superset{it.ss ? ` ${it.ss}` : ''}
        </button>
        {!doneAll && (
          <button className="mini" aria-label={`Swap ${it.name}`} onClick={() => setSwapping(true)}><Icon name="swap" size={14} /> Swap</button>
        )}
        <button className="mini danger-mini" aria-label={`Remove ${it.name}`} onClick={onRemove}><Icon name="trash" size={14} /> Remove</button>
      </div>
      {swapSheet}
      {pairSheet}
    </section>
  );
}

/** How many dumbbells an item uses (for "lb each"). */
const eqN = (it) => (equipFor(it.ex) || { n: 1 }).n;

/** Changes a workout's items from outside a render (toast buttons), working from what's saved now. */
const editItems = (id, fn) => {
  const cur = get(id);
  if (cur) patch(id, { items: fn(cur.items || []) });
};

/* ---------- Supersets mid-workout ---------- */

function SupersetSheet({ it, session, onClose }) {
  const items = session.items || [];
  const isIt = (x) => x.key === it.key;
  const with_ = it.ss ? items.filter((x) => x.ss === it.ss && !isIt(x)) : [];
  const others = items.filter((x) => !isIt(x) && !x.skipped && (x.log || []).length < x.sets && !with_.includes(x));
  const day = dayLabel(session.day);

  const save = (next, text) => {
    patch(session.id, { items: next });
    haptic('tick');
    toast(text, {
      label: `Do this every ${day}`,
      run: () => {
        keepSupersets(get(SETTINGS_ID) || {}, session.day, next);
        toast(`Saved for every ${day}`);
      },
    });
    onClose();
  };

  return (
    <Sheet title="Superset" onClose={onClose}>
      {it.ss ? (
        <>
          <p className="sheet-sub"><b className="ink">{it.name}</b> is back to back with {with_.map((x) => x.name).join(' and ')}.</p>
          <button className="btn wide ghost ss-split" onClick={() => save(unlink(items, isIt), 'Superset split')}>
            {with_.length > 1 ? `Take ${it.name} out` : 'Split up this superset'}
          </button>
          {others.length > 0 && <h3 className="sub-h">Or add another exercise to it</h3>}
        </>
      ) : (
        <p className="sheet-sub">Pick what to do back to back with <b className="ink">{it.name}</b>. They’ll sit next to each other in the workout.</p>
      )}
      <ul className="rows swap-list">
        {others.length === 0 && !it.ss && <li className="row muted">No other exercises left today.</li>}
        {others.map((x) => (
          <li key={x.key} className="row">
            <button
              className="task-open row-title swap-opt"
              onClick={() => save(it.ss ? link(items, (y) => y.key === x.key, isIt) : link(items, isIt, (y) => y.key === x.key), 'Superset made')}
            >
              <b>{x.name}</b>
              <span className="muted small">{rx(x)}{x.ss ? ` · in superset ${x.ss}${it.ss ? ', moves to this one' : ', joins it'}` : ''}</span>
            </button>
            <Icon name="link" size={16} />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/* ---------- Adding an exercise mid-workout ---------- */

function AddSheet({ session, onClose }) {
  const s = useSettings();
  const sessions = useSessions();
  const home = !!session.home;
  const [muscle, setMuscle] = useState(null); // null: lifts for any muscle; 'jump': jumps
  const inToday = new Set((session.items || []).map((x) => x.ex));
  const options = useMemo(() => {
    const here = Object.entries(EXERCISES).filter(([, ex]) => (home ? !ex.gym : !ex.homeOnly));
    const list = muscle === 'jump'
      ? here.filter(([, ex]) => ex.kind === 'jump')
      : here.filter(([, ex]) => ex.kind !== 'jump' && (!muscle || ex.muscles.includes(muscle)))
          .sort(([, a], [, b]) => (muscle ? (b.muscles[0] === muscle) - (a.muscles[0] === muscle) : 0));
    return list.map(([id]) => id).sort((a, b) => inToday.has(a) - inToday.has(b));
  }, [home, muscle, session.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (id) => {
    const it = addedItem(id, { session, sessions, settings: s });
    patch(session.id, { items: [...(session.items || []), it] });
    haptic('tick');
    toast(`Added ${exName(id)}`);
    onClose();
  };

  return (
    <Sheet title="Add exercise" onClose={onClose}>
      <p className="sheet-sub muted small">Goes at the end of today’s workout{home ? ', from what’s at home' : ''}.</p>
      <div className="chips swap-muscles">
        <button className="chip" aria-pressed={!muscle} onClick={() => setMuscle(null)}>Any</button>
        {MUSCLES.filter((m) => m.id !== 'lowback').map((m) => (
          <button key={m.id} className="chip" aria-pressed={muscle === m.id} onClick={() => setMuscle(m.id)}>{m.name}</button>
        ))}
        <button className="chip" aria-pressed={muscle === 'jump'} onClick={() => setMuscle('jump')}>Jumps</button>
      </div>
      <ul className="rows swap-list">
        {options.length === 0 && <li className="row muted">Nothing {home ? 'at home ' : ''}for that yet.</li>}
        {options.map((id) => {
          const ex = EXERCISES[id];
          return (
            <li key={id} className="row">
              <button className="task-open row-title swap-opt" onClick={() => pick(id)}>
                <b>{ex.name}</b>
                <span className="muted small">
                  {ex.muscles.map(muscleName).join(', ')}
                  {inToday.has(id) ? ' · already in today’s workout' : ''}
                </span>
              </button>
              <Icon name="plus" size={16} />
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

/* ---------- Swapping an exercise mid-workout ---------- */

function SwapSheet({ it, session, updItem, onClose }) {
  const s = useSettings();
  const sessions = useSessions();
  const home = !!session.home;
  const from = it.swappedFrom || it.ex; // what the program had here
  const own = (EXERCISES[from] || EXERCISES[it.ex]).muscles;
  const jump = it.kind === 'jump';
  const [muscles, setMuscles] = useState(own);
  const [keep, setKeep] = useState(false);
  const same = muscles.length === own.length && muscles.every((m) => own.includes(m));
  const inToday = new Set((session.items || []).filter((x) => x.key !== it.key && !x.skipped).map((x) => x.ex));
  const options = useMemo(() => swapOptions(it.ex, { muscles, home }), [it.ex, muscles, home]);
  const logged = (it.log || []).length;

  const pick = (id) => {
    if (logged && !window.confirm(`Drop the ${logged} set${logged > 1 ? 's' : ''} you logged of ${it.name}?`)) return;
    updItem(it.key, (x) => swapItem(x, id, { session, sessions, settings: s }));
    if (keep && it.slot) {
      const field = home ? 'homeSwaps' : 'swaps';
      const next = { ...(s[field] || {}) };
      if (id === it.slot) delete next[it.slot];
      else next[it.slot] = id;
      saveSettings({ [field]: next });
    }
    haptic('tick');
    toast(keep ? `${exName(id)} from now on${home ? ' at home' : ''}` : `Swapped in ${exName(id)}`);
    onClose();
  };

  return (
    <Sheet title={`Swap ${it.name}`} onClose={onClose}>
      {it.swappedFrom && (
        <button className="btn ghost wide swap-back" onClick={() => pick(it.swappedFrom)}>
          <Icon name="left" size={16} /> Back to {exName(it.swappedFrom)}
        </button>
      )}

      {jump ? (
        <p className="sheet-sub muted small">Other jumps{home ? ' that stay low for the home ceiling' : ''}.</p>
      ) : (
        <>
          <h3 className="sub-h">Muscle</h3>
          <div className="chips swap-muscles">
            <button className="chip" aria-pressed={same} onClick={() => setMuscles(own)}>Same as {exName(from)}</button>
            {MUSCLES.filter((m) => m.id !== 'lowback').map((m) => (
              <button key={m.id} className="chip" aria-pressed={!same && muscles.length === 1 && muscles[0] === m.id} onClick={() => setMuscles([m.id])}>
                {m.name}
              </button>
            ))}
          </div>
        </>
      )}

      <ul className="rows swap-list">
        {options.length === 0 && <li className="row muted">Nothing {home ? 'at home ' : ''}for that muscle yet.</li>}
        {options.map((id) => {
          const ex = EXERCISES[id];
          return (
            <li key={id} className="row">
              <button className="task-open row-title swap-opt" onClick={() => pick(id)}>
                <b>{ex.name}</b>
                <span className="muted small">
                  {ex.muscles.map(muscleName).join(', ')}
                  {ex.kind === 'main' ? ' · main lift' : ''}
                  {inToday.has(id) ? ' · already in today’s workout' : ''}
                </span>
              </button>
              <Icon name="right" size={16} />
            </li>
          );
        })}
      </ul>

      {it.slot && (
        <label className="toggle keep-toggle">
          <span>Use it every time{home ? ' at home' : ' at the gym'} <span className="muted small">— otherwise just today</span></span>
          <input type="checkbox" {...{ switch: '' }} checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        </label>
      )}
    </Sheet>
  );
}

export function Stepper({ label, value, step = 1, onChange }) {
  const v = Number(value) || 0;
  return (
    <span className="stepper num-step">
      <button className="icon-btn sm" aria-label={`Less ${label}`} onClick={() => onChange(Math.max(0, v - step))}><Icon name="minus" size={16} /></button>
      <b>{v}<small> {label}</small></b>
      <button className="icon-btn sm" aria-label={`More ${label}`} onClick={() => onChange(v + step)}><Icon name="plus" size={16} /></button>
    </span>
  );
}

function RirChips({ value, onPick, target }) {
  return (
    <div className="rir-chips" role="group" aria-label="Reps left in the tank">
      {[0, 1, 2, 3, 4].map((r) => (
        <button
          key={r}
          className={`rir-chip r${r}${target != null && (r === target || (target === 2 && r === 3) || (target === 1 && r === 2)) ? ' aim' : ''}`}
          aria-pressed={value === r}
          onClick={(e) => onPick(r, e.currentTarget)}
        >
          <b>{r === 4 ? '4+' : r}</b>
          <span>{r === 0 ? 'failure' : r === 4 ? 'easy' : 'left'}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- Finishing ---------- */

function FinishSheet({ session, onClose }) {
  const sessions = useSessions();
  const s = useSettings();
  const [pain, setPain] = useState(session.backPain ?? 0);
  const [trigger, setTrigger] = useState(session.trigger || '');
  const [notes, setNotes] = useState(session.text || '');
  const loggedItems = (session.items || []).filter((it) => (it.log || []).length);

  const save = (e) => {
    const finished = { ...session, status: 'done', backPain: pain, trigger: pain > 3 ? trigger : '', text: notes.trim(), finishedAt: new Date().toISOString() };
    const prs = prsIn(finished, sessions);
    patch(session.id, { status: 'done', backPain: pain, trigger: finished.trigger, text: finished.text, finishedAt: finished.finishedAt, prs });
    // In the iPhone app: to Apple Health, if that's on and your watch didn't already record it.
    if (session.startedAt) tell('workout.save', { id: session.id, title: dayLabel(session.day), start: Date.parse(session.startedAt), end: Date.parse(finished.finishedAt) });
    // A weight you set by hand in Plan is used once, then the engine takes over again.
    const used = new Set(loggedItems.map((it) => it.ex));
    const nw = { ...(s.nextWeights || {}) };
    let changed = false;
    for (const k of Object.keys(nw)) if (used.has(k)) { delete nw[k]; changed = true; }
    if (changed) saveSettings({ nextWeights: nw });
    stopRest();
    const sets = loggedItems.reduce((t, it) => t + it.log.length, 0);
    const volume = loggedItems.filter((it) => it.kind !== 'jump').reduce((t, it) => t + it.log.reduce((a, l) => a + (Number(l.w) || 0) * (l.reps || 0), 0), 0);
    const mins = session.startedAt ? Math.round((Date.now() - Date.parse(session.startedAt)) / 60000) : null;
    // The workout screen goes away once it's saved, so the summary opens as its own sheet.
    open('summary', session.id, { prs, sets, volume, mins, pain });
    haptic(prs.length ? 'big' : 'success');
    cheer(e.currentTarget, { text: prs.length ? `${prs.length} PR${prs.length > 1 ? 's' : ''}!` : 'Workout done', sub: dayLabel(session.day) });
  };

  return (
    <Sheet title="Finish workout" onClose={onClose}>
      <h3 className="sub-h">Back discomfort today</h3>
      <div className="pain-scale" role="group" aria-label="Back discomfort, 0 to 10">
        {Array.from({ length: 11 }, (_, i) => (
          <button key={i} className={`pain p${i <= 3 ? 'ok' : i <= 6 ? 'mid' : 'hi'}`} aria-pressed={pain === i} onClick={() => setPain(i)}>{i}</button>
        ))}
      </div>
      <p className="muted small">Up to 3 that settles by tomorrow is OK. Above that, the next lower-body lift starts lighter.</p>
      {pain > 3 && (
        <label className="f">
          What came right before it?
          <select className="input" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
            <option value="">Pick an exercise</option>
            {loggedItems.map((it) => <option key={it.key} value={it.ex}>{it.name}</option>)}
          </select>
        </label>
      )}
      <label className="f" style={{ marginTop: 12 }}>
        Notes
        <textarea className="input" rows={2} placeholder="How it felt, gym, anything to remember" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <button className="btn wide big-btn" onClick={save}>Save workout</button>
    </Sheet>
  );
}

/** Shown after saving a workout: sets, volume, time and any records. */
export function SummarySheet({ result, onClose }) {
  const pain = result.pain;
    return (
      <Sheet title="Nice work" onClose={onClose}>
        <div className="tiles tiles-3">
          <div className="tile"><span>Sets</span><b>{result.sets}</b></div>
          <div className="tile"><span>Volume</span><b>{result.volume >= 1000 ? `${(result.volume / 1000).toFixed(1)}k` : result.volume}</b></div>
          <div className="tile"><span>Minutes</span><b>{result.mins ?? '—'}</b></div>
        </div>
        {result.prs.length > 0 ? (
          <>
            <h3 className="sub-h">Personal records</h3>
            <ul className="rows pr-list">
              {result.prs.map((p) => <li key={p.ex} className="row"><Icon name="star" size={16} /><span className="row-title">{p.text}</span>{p.value && (EXERCISES[p.ex] || {}).kind !== 'jump' ? <span className="meta">est. max {p.value}</span> : null}</li>)}
            </ul>
          </>
        ) : (
          <p className="muted">No new records today. Next session’s weights are already worked out from what you just did.</p>
        )}
        {pain > 3 && <p className="adj-note k-back">Back at {pain}/10: next session’s lower-body main lift starts 10% lighter. If it’s sharp, lingers, or runs down a leg, see a physical therapist.</p>}
        <button className="btn wide" onClick={onClose}>Done</button>
      </Sheet>
    );
}

/** Past session details (from Progress or Today). */
export function SessionSheet({ id, sessions, onClose }) {
  const s = sessions.find((x) => x.id === id);
  const [confirm, setConfirm] = useState(false);
  if (!s) return null;
  const sore = Object.entries((s.check && s.check.sore) || {}).filter(([, v]) => v > 0);
  return (
    <Sheet title={`${dayLabel(s.day)} · ${fmt(s.date, { month: 'short', day: 'numeric' })}`} onClose={onClose}>
      <p className="sheet-sub">
        {s.week != null ? `Week ${s.week}${s.deload ? ' (deload)' : ''} · ` : ''}{DAYS[s.day].name}
        {s.backPain != null ? ` · back ${s.backPain}/10${s.trigger ? ` after ${exName(s.trigger)}` : ''}` : ''}
      </p>
      {(sore.length > 0 || focusOf(s.check && s.check.focus)) && (
        <div className="chips" style={{ marginBottom: 10 }}>
          {focusOf(s.check && s.check.focus) && <span className="chip focus-mini">{focusOf(s.check.focus).name} focus</span>}
          {sore.map(([m, v]) => <span key={m} className={`chip sore-mini s${v}`}>{MUSCLES.find((x) => x.id === m)?.name} {v}</span>)}
        </div>
      )}
      <ul className="rows">
        {(s.items || []).map((it) => (
          <li key={it.key} className="row hist-ex">
            <span className="row-title">
              <b>{it.name}</b>
              <span className="muted small">
                {it.skipped && !(it.log || []).length ? `Skipped · ${it.skipped}` : (it.log || []).map((l) => (it.kind === 'jump' ? `${l.reps}${l.h ? ` @${l.h}in` : ''}` : `${l.w}×${l.reps}${l.rir != null ? ` (${l.rir})` : ''}`)).join(', ') || 'Not done'}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {s.text && <p className="muted">“{s.text}”</p>}
      {(s.prs || []).length > 0 && <p className="hint">PRs: {s.prs.map((p) => p.text).join(' · ')}</p>}
      <div className="btn-row">
        <button className="btn ghost" onClick={onClose}>Close</button>
        <button className={`btn ${confirm ? 'danger' : 'ghost'}`} onClick={() => {
          if (!confirm) return setConfirm(true);
          remove(s.id);
          toast('Workout deleted');
          onClose();
        }}>{confirm ? 'Tap again to delete' : 'Delete'}</button>
      </div>
    </Sheet>
  );
}
