import { useMemo, useState } from 'react';
import { useSettings, saveSettings } from '../store.js';
import { useSessions } from '../lib/data.js';
import { prescribe, weekInfo, historyOf, e1rm } from '../lib/engine.js';
import { DAYS, dayIds, splitOf, SPLITS, PHASES, WARMUP, BACK_RULES, ALTERNATIVES, EXERCISES, dayLabel, exName, muscleName, EQUIP, equipFor, itemEq } from '../lib/program.js';
import { todayISO, fmt, addDays, weekStart } from '../lib/dates.js';
import { openExercise } from '../lib/open.js';
import { rx, splitRx } from './TrainView.jsx';
import { StartCard } from './TodayView.jsx';
import { Icon, Sheet } from '../components/ui.jsx';
import { useSkin } from '../lib/theme.js';
import DayEditor from '../components/DayEditor.jsx';
import CardStack from '../components/CardStack.jsx';
import { toast } from '../lib/toast.js';
import { haptic } from '../lib/haptics.js';

export default function PlanView() {
  const s = useSettings();
  const today = todayISO();
  const wk = weekInfo(today, s.programStart);
  return (
    <>
      <header className="page-head">
        <div className="eyebrow">The plan</div>
        <h1>8-week Galpin</h1>
        <p>{SPLIT_INTRO[splitOf(s)]}</p>
      </header>
      <SplitPick />
      {!s.programStart && <StartCard />}
      <CardStack
        page="plan"
        cards={[
          { id: 'weeks', title: 'The 8 weeks', node: <Weeks wk={wk} /> },
          ...dayIds(s).map((d) => ({ id: d, title: dayLabel(d), node: <DayCard day={d} /> })),
          { id: 'warm', title: 'Warm-up', node: <Warm /> },
          { id: 'rules', title: 'How it adjusts', node: <Rules /> },
          { id: 'back', title: 'Back rules', node: <BackRules /> },
        ]}
      />
    </>
  );
}

const SPLIT_INTRO = {
  2: 'Two full-body lifts a week: jumps first while you’re fresh, then the heavy lifts, then hypertrophy work. Zone 2 and basketball between.',
  3: 'Three full-body lifts a week: jumps first while you’re fresh, then one heavy lift, then hypertrophy work. Zone 2 and basketball between.',
  4: 'Four lifts a week, lower / upper / lower / upper: jumps on lower days, one heavy lift a day, then hypertrophy work. Zone 2 and basketball between.',
};

/** 2, 3 or 4 lift days a week. Weights carry over: every split uses the same exercises. */
export function SplitPick({ hint = true }) {
  const s = useSettings();
  const cur = splitOf(s);
  return (
    <div className="split-pick">
      <div className="seg split-seg" role="group" aria-label="Lift days per week">
        {[2, 3, 4].map((n) => (
          <button key={n} aria-pressed={cur === n} onClick={() => { if (n !== cur) { saveSettings({ split: n }); haptic('tick'); toast(`${SPLITS[n].name} a week`); } }}>
            {SPLITS[n].name}
          </button>
        ))}
      </div>
      {hint && <p className="muted small">{SPLITS[cur].blurb} Weights carry over when you switch.</p>}
    </div>
  );
}

function Weeks({ wk }) {
  const s = useSettings();
  const [editing, setEditing] = useState(false);
  const skin = useSkin();
  const startOf = (w) => (s.programStart ? addDays(s.programStart, (w - 1) * 7 + (wk.block > 1 ? (wk.block - 1) * 56 : 0)) : null);
  return (
    <section className="card">
      <div className="card-head">
        <h2>The 8 weeks</h2>
        {s.programStart && <button className="mini" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Start date'}</button>}
      </div>
      {editing && (
        <div className="inline" style={{ marginBottom: 10 }}>
          <input className="input" type="date" value={s.programStart} onChange={(e) => e.target.value && saveSettings({ programStart: weekStart(e.target.value) })} />
          <button className="btn ghost" onClick={() => { saveSettings({ programStart: '' }); setEditing(false); }}>Clear</button>
        </div>
      )}
      {skin ? <WeekMap wk={wk} startOf={startOf} /> : <ol className="week-list">
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((w) => {
          const p = PHASES[w];
          const start = startOf(w);
          return (
            <li key={w} className={`wk-row${wk.week === w ? ' now' : ''}${p.deload ? ' dl' : ''}${wk.week != null && w < wk.week ? ' past' : ''}`}>
              <span className="wk-n">{w}</span>
              <span className="row-title">
                <b>{p.name}</b>
                <span className="muted small">{p.note}</span>
              </span>
              {start && w > 0 && <span className="meta">{fmt(start, { month: 'short', day: 'numeric' })}</span>}
            </li>
          );
        })}
      </ol>}
    </section>
  );
}

// How hard each week is on the main lifts, for the bars below (deloads drop; weeks 5 to 7 go heavier).
const EFFORT = [0.2, 0.5, 0.58, 0.66, 0.3, 0.78, 0.88, 1, 0.34];

/** The 8 weeks as bars, with the one you tap explained underneath. */
function WeekMap({ wk, startOf }) {
  const [pick, setPick] = useState(null);
  const at = pick ?? wk.week ?? 1;
  const p = PHASES[at];
  const start = at > 0 ? startOf(at) : null;
  return (
    <>
      <div className="wm" role="group" aria-label="Weeks">
        {EFFORT.map((h, w) => (
          <button key={w} className={`${wk.week != null && w < wk.week ? 'past' : w === wk.week ? 'now' : ''}${PHASES[w].deload ? ' dl' : ''}`} aria-pressed={at === w} aria-label={`Week ${w}: ${PHASES[w].name}`} onClick={() => { setPick(w); haptic('tick'); }}>
            <span><i style={{ height: `${h * 100}%` }} /></span><b>{w}</b>
          </button>
        ))}
      </div>
      <div className="wm-note"><b>{p.name}{start ? <small>{fmt(start, { month: 'short', day: 'numeric' })}</small> : null}</b><p>{p.note}</p></div>
    </>
  );
}

function DayCard({ day }) {
  const s = useSettings();
  const sessions = useSessions();
  const today = todayISO();
  const plan = useMemo(() => prescribe({ day, date: today, sessions, settings: s }), [day, today, sessions, s]);
  const skin = useSkin();
  const [editing, setEditing] = useState(false);
  const edit = <button className="mini" onClick={() => setEditing(true)} aria-label={`Edit sets and supersets for ${dayLabel(day)}`}>Edit</button>;
  const editor = editing && <DayEditor day={day} onClose={() => setEditing(false)} />;
  if (skin) {
    return (
      <section className="card">
        <div className="card-head"><h2>{DAYS[day].short}</h2><span className="meta">{dayLabel(day)}</span>{edit}</div>
        <ol className="tp-list">
          {plan.items.map((it) => {
            const [sets, load] = splitRx(it);
            return (
              <li key={it.key} className={`k-${it.kind}${it.ss ? ' ss' : ''}`}>
                <button onClick={() => openExercise(it.ex)}>
                  <span className="tp-n">{it.name}<small>{sets} · rest {Math.round((it.rest / 60) * 10) / 10} min{it.ss ? ` · superset ${it.ss}` : ''}{s.swaps && s.swaps[it.slot] ? ' · swapped' : ''}</small></span>
                  {load && <b className={/\d/.test(load) ? '' : 'word'}>{load}</b>}
                </button>
              </li>
            );
          })}
        </ol>
        {editor}
      </section>
    );
  }
  return (
    <section className="card">
      <div className="card-head"><h2>{dayLabel(day)} · {DAYS[day].short}</h2><span className="meta">next time</span>{edit}</div>
      <p className="card-sub">{DAYS[day].name}</p>
      <ul className="rows">
        {plan.items.map((it) => (
          <li key={it.key} className="row">
            {it.ss ? <span className="ss-tag">{it.ss}</span> : <span className="ss-tag blank" />}
            <button className="task-open row-title hist-open" onClick={() => openExercise(it.ex)}>
              <b>{it.name}</b>
              <span className="muted small">{rx(it)} · rest {Math.round(it.rest / 60 * 10) / 10} min{s.swaps && s.swaps[it.slot] ? ' · swapped' : ''}</span>
            </button>
            <Icon name="right" size={16} />
          </li>
        ))}
      </ul>
      {editor}
    </section>
  );
}

function Warm() {
  return (
    <section className="card">
      <div className="card-head"><h2>Warm-up</h2><span className="meta">every lift day · ~10 min</span></div>
      <p className="card-sub">The McGill “big 3” switch on the muscles that brace your spine before you load it.</p>
      <ol className="steps">
        {WARMUP.map((w) => <li key={w.id}><b>{w.text}</b> — {w.detail}</li>)}
      </ol>
      <p className="muted small">Quick sessions (~6 min): {WARMUP.filter((w) => w.quick).map((w) => w.text.toLowerCase()).join(', ')}.</p>
    </section>
  );
}

function Rules() {
  return (
    <section className="card">
      <div className="card-head"><h2>How it adjusts</h2></div>
      <ul className="rule-list">
        <li><b>Main lifts:</b> every rep with 2+ in the tank → +5 lb next week. Missed reps or hit failure → same weight. Missed reps on 2+ sets → 5% lighter. Weeks 5–7 switch to 5 × 3, worked out from your estimated max.</li>
        <li><b>Hypertrophy:</b> top of the rep range on every set → add weight (5 lb dumbbells, 10 lb machines) and start back at the bottom. Otherwise same weight, one more rep.</li>
        <li><b>Deloads (weeks 4 and 8):</b> half the sets, same weights, jumps 2 × 3.</li>
        <li><b>Soreness 2 (sore):</b> one set fewer; main lifts aim for 3 in the tank. <b>3 (very sore):</b> hypertrophy for that muscle is skipped; main lift 10% lighter.</li>
        <li><b>Sore legs or basketball yesterday:</b> half the jump sets.</li>
        <li><b>Sore low back:</b> front squat becomes split squats, trap bar 15% lighter.</li>
        <li><b>Back over 3/10 last session:</b> lower-body main lift 10% lighter next time.</li>
        <li><b>Under 6 hours of sleep:</b> it offers the minimum session (jumps + main lift).</li>
        <li><b>Soreness never holds back progress:</b> next week’s weights come from what you actually lifted.</li>
      </ul>
    </section>
  );
}

function BackRules() {
  return (
    <section className="card">
      <div className="card-head"><h2>Back rules</h2></div>
      <ul className="rule-list">
        {BACK_RULES.map((r) => <li key={r}>{r}</li>)}
      </ul>
    </section>
  );
}

/* ---------- One exercise: swap it, set its next weight, see its history ---------- */

export function ExerciseSheet({ exId, onClose }) {
  const s = useSettings();
  const sessions = useSessions();
  const ex = EXERCISES[exId];
  // Which program slot this exercise fills (itself, or the one it stands in for).
  const saved = s.swaps || {};
  const slot = Object.keys(saved).find((k) => saved[k] === exId) || Object.keys(ALTERNATIVES).find((k) => k === exId) || exId;
  const options = [...new Set([slot, ...(ALTERNATIVES[slot] || []), saved[slot]].filter(Boolean))];
  const hist = useMemo(() => historyOf(sessions, exId).slice(0, 6), [sessions, exId]);
  const override = (s.nextWeights || {})[exId];
  const [w, setW] = useState(override ?? '');
  if (!ex) return null;

  const setSwap = (id) => {
    const swaps = { ...(s.swaps || {}) };
    if (id === slot) delete swaps[slot];
    else swaps[slot] = id;
    saveSettings({ swaps });
    toast(id === slot ? `Back to ${exName(slot)}` : `${exName(slot)} → ${exName(id)}`);
    onClose();
  };
  const saveW = () => {
    const nw = { ...(s.nextWeights || {}) };
    if (w === '' || w == null) delete nw[exId];
    else nw[exId] = Number(w);
    saveSettings({ nextWeights: nw });
    toast(w === '' ? 'Back to automatic' : `Next time: ${w} lb`);
  };

  return (
    <Sheet title={ex.name} onClose={onClose}>
      <p className="sheet-sub">
        {ex.kind === 'main' ? 'Main lift' : ex.kind === 'jump' ? 'Power' : 'Hypertrophy'} · {ex.muscles.map(muscleName).join(', ')}
        {ex.also ? ` (+ ${ex.also.map(muscleName).join(', ').toLowerCase()})` : ''}
      </p>
      {ex.cue && <p className="ex-cue">{ex.cue}</p>}

      {options.length > 1 && (
        <>
          <h3 className="sub-h">Use</h3>
          <div className="chips">
            {options.map((id) => (
              <button key={id} className="chip" aria-pressed={((s.swaps || {})[slot] || slot) === id} onClick={() => setSwap(id)}>
                <Icon name="swap" size={14} /> {exName(id)}
              </button>
            ))}
          </div>
        </>
      )}

      {ex.kind !== 'jump' && (
        <>
          <h3 className="sub-h">Next weight</h3>
          <p className="muted small">Worked out from your last session. Set one here to override it once (a starting weight, or after a break).</p>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); saveW(); }}>
            <input className="input num-in" inputMode="decimal" placeholder="lb" value={w} onChange={(e) => setW(e.target.value.replace(/[^\d.]/g, ''))} />
            <button className="btn">{w === '' ? 'Use automatic' : 'Set'}</button>
          </form>
        </>
      )}

      <h3 className="sub-h">Recent</h3>
      {hist.length === 0 ? (
        <p className="empty">Not done yet.</p>
      ) : (
        <ul className="rows">
          {hist.map((h) => {
            const best = Math.max(0, ...h.item.log.map((l) => e1rm(Number(l.w) || 0, l.reps, l.rir)));
            return (
              <li key={h.session.id + h.item.key} className="row">
                <span className="row-title">
                  <b>{fmt(h.date, { month: 'short', day: 'numeric' })}{h.deload ? ' · deload' : ''}{equipFor(exId) ? ` · ${EQUIP[itemEq(h.item)].short}` : ''}</b>
                  <span className="muted small">{h.item.log.map((l) => (ex.kind === 'jump' ? `${l.reps}${l.w ? ` × ${l.w} lb` : ''}${l.h ? `@${l.h}″` : ''}` : `${l.w}×${l.reps}${l.rir != null ? ` (${l.rir})` : ''}`)).join(', ')}</span>
                </span>
                {best > 0 && !ex.bw && !ex.assist && <span className="meta">~{Math.round(best)}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
