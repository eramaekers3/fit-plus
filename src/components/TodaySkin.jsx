// Today's cards in Mist and Glow. Classic's are in views/TodayView.jsx; both use the same data.
import { useEffect, useMemo, useRef, useState } from 'react';
import { saveSettings, useSettings } from '../store.js';
import { useSessions, useCardio, useFood, useWeighs, useVerts, useOpenSession, useProteinTarget, logProtein, saveMeal } from '../lib/data.js';
import { prescribe, weekInfo, nextDay, weekSummary, weightTrend, avg7 } from '../lib/engine.js';
import { DAYS, dayIds, dayLabel, isQuick } from '../lib/program.js';
import { todayISO, addDays, fmt, minToLabel } from '../lib/dates.js';
import { goTab, quickLog, openVert, openSession } from '../lib/open.js';
import { markStretched, useStretch, useStretched, whyLine } from '../lib/stretch.js';
import { startSession, splitRx } from '../views/TrainView.jsx';
import { AdaptiveSheet, LibrarySheet, RoutinePlayer } from './Routines.jsx';
import { WorkoutShape } from './WorkoutShape.jsx';
import { Spark } from './Charts.jsx';
import { CountUp, Icon } from './ui.jsx';
import { useTimeLeft, useWorkoutLength } from '../lib/pace.js';
import { haptic } from '../lib/haptics.js';
import { cheer } from '../lib/cheer.js';
import { toast } from '../lib/toast.js';

const setsIn = (x) => (x.items || []).reduce((t, it) => t + (it.log || []).length, 0);

/* ---------- The header: the date, and where you are in the 8 weeks ---------- */

export function SkinHead({ today, wk }) {
  return (
    <header className="th">
      <h1>{fmt(today, { weekday: 'long' })}<span>{fmt(today, { month: 'short', day: 'numeric' })}</span></h1>
      {wk.week > 0 ? (
        <button className="th-wk" onClick={() => goTab('plan')} aria-label={`Week ${wk.week} of 8, ${wk.phase.name}. Open the plan`}>
          <b>Week {wk.week}<small> · {wk.phase.name}</small></b>
          <span className="th-pips" aria-hidden="true">
            {Array.from({ length: 8 }, (_, i) => <i key={i} className={`${i + 1 < wk.week ? 'past' : i + 1 === wk.week ? 'on' : ''}${i === 3 || i === 7 ? ' dl' : ''}`} />)}
          </span>
        </button>
      ) : wk.week === 0 ? <b className="th-soon">Week 1 in {wk.startsIn} day{wk.startsIn === 1 ? '' : 's'}</b> : null}
    </header>
  );
}

/* ---------- The workout ---------- */

export function WorkoutHero() {
  const s = useSettings();
  const sessions = useSessions();
  const cardio = useCardio();
  const open = useOpenSession();
  const today = todayISO();
  const nd = useMemo(() => nextDay(sessions, today, s), [sessions, today, s]);
  const todays = sessions.find((x) => x.date === today && x.status === 'done');
  const left = nd.next ? dayIds(s).filter((d) => !nd.doneThisWeek.has(d)) : [];
  const [pick, setPick] = useState(null);
  const day = pick && left.includes(pick) ? pick : nd.next;
  const home = s.where === 'home';
  const preview = useMemo(() => (day ? prescribe({ day, date: today, sessions, settings: s, home }) : null), [day, today, sessions, s, home]);

  const length = useWorkoutLength(preview && preview.items, isQuick(null, s));
  const time = useTimeLeft(open);

  if (open) {
    const total = (open.items || []).filter((it) => !it.skipped).reduce((t, it) => t + it.sets, 0);
    const sets = setsIn(open);
    return (
      <section className="card wh live">
        <div className="wh-top"><span className="live-dot">In progress</span><span>{time ? `About ${time.left} left` : dayLabel(open.day)}</span></div>
        {open.status === 'check' ? (
          <div className="ws-text"><b className="wh-title">{DAYS[open.day].short}</b><span className="wh-sub">Body check not finished yet</span></div>
        ) : (
          <WorkoutShape items={open.items} live>
            <b className="wh-title">{DAYS[open.day].short}</b>
            <span className="wh-num">{sets}<small> of {total} sets</small></span>
          </WorkoutShape>
        )}
        <button className="btn wide" onClick={() => goTab('train')}>Continue</button>
      </section>
    );
  }
  if (todays) {
    const prs = todays.prs || [];
    return (
      <section className="card wh">
        <div className="wh-top"><span className="wh-ok"><Icon name="check" size={15} /> Done today</span><span>{nd.count} of {nd.total} this week</span></div>
        <WorkoutShape items={todays.items || []} live>
          <b className="wh-title">{DAYS[todays.day].short}</b>
          <span className="wh-num">{setsIn(todays)}<small> sets</small></span>
        </WorkoutShape>
        {prs.length > 0 && <p className="wh-prs"><Icon name="star" size={15} /> {prs.map((p) => p.text).join(' · ')}</p>}
        <button className="btn ghost wide" onClick={() => openSession(todays.id)}>See the workout</button>
      </section>
    );
  }
  if (!nd.next) {
    return (
      <section className="card wh">
        <div className="wh-top"><span className="wh-ok"><Icon name="check" size={15} /> {nd.count} of {nd.total} this week</span></div>
        <div className="ws-text"><b className="wh-title">All {nd.total} lifts done</b><span className="wh-sub">Zone 2, basketball, or a long easy walk today.</span></div>
        <button className="btn wide" onClick={() => quickLog('cardio')}>Log cardio</button>
      </section>
    );
  }
  const main = preview.items.find((it) => it.kind === 'main') || preview.items[1];
  const [plan, weight] = splitRx(main);
  const load = /\d/.test(weight) ? weight : ''; // "pick weight" until there's one to show
  return (
    <section className="card wh">
      <div className="wh-top">
        <span>Up next · about {length}</span>
        <button className="wh-where" onClick={() => { saveSettings({ where: home ? 'gym' : 'home' }); haptic('tick'); }} aria-label={`Lifting at ${home ? 'home' : 'the gym'}. Tap to change`}>
          {home ? 'Home' : 'Gym'} <Icon name="swap" size={14} />
        </button>
      </div>
      <WorkoutShape items={preview.items}>
        <b className="wh-title">{DAYS[day].short}</b>
        <span className="wh-num">{load || plan}</span>
        <span className="wh-sub">{main.name}{load ? ` · ${plan}` : weight ? ` · ${weight}` : ''}</span>
      </WorkoutShape>
      <p className="wh-rest">{preview.items.filter((it) => it !== main && !it.skipped).map((it) => it.name).join(', ')}</p>
      {nd.liftedYesterday && <p className="wh-note">You lifted yesterday, so a zone 2 day would be better if you can.</p>}
      <div className={`wh-go${left.length > 2 ? ' many' : ''}`}>
        {left.length > 1 && (
          <div className="seg" role="group" aria-label="Lift day">
            {left.map((d) => <button key={d} aria-pressed={day === d} onClick={() => { setPick(d); haptic('tick'); }}>{dayLabel(d)}</button>)}
          </div>
        )}
        <button className="btn" onClick={() => { startSession(day, sessions, cardio, home, s.length); goTab('train'); }}>Start</button>
      </div>
    </section>
  );
}

/* ---------- The week: seven columns, tap one for its details ---------- */

/** "Day 2" → "2", "Lower 1" → "L1" */
const tiny = (label) => label.replace(/^Day /, '').replace(/^(\w)[a-z]+ (\d).*/, '$1$2').slice(0, 2);

const ICON = { lift: 'train', zone2: 'heart', walk: 'run', bball: 'ball', intervals: 'bolt', rest: 'moon' };

export function WeekCols({ plan: p, how, children }) {
  const s = useSettings();
  const sessions = useSessions();
  const cardio = useCardio();
  const today = todayISO();
  const w = useMemo(() => weekSummary({ date: today, sessions, cardio, goal: s.zone2Goal }), [today, sessions, cardio, s.zone2Goal]);
  const [pick, setPick] = useState(today);
  const d = p.days.find((x) => x.date === pick) || p.days.find((x) => x.today) || p.days[0];
  const total = dayIds(s).length;
  return (
    <section className="card wc">
      <div className="card-head">
        <h2>This week</h2>
        <button className="mini" onClick={() => quickLog('cardio')}><Icon name="plus" size={13} /> Cardio</button>
      </div>
      <div className="wc-days" role="group" aria-label="Days">
        {p.days.map((x) => {
          const all = [...x.done.map((i) => ({ ...i, ok: true })), ...x.plan];
          const at = x.plan.find((i) => i.start != null);
          return (
            <button key={x.date} className={`wc-d${x.today ? ' today' : ''}${x.past ? ' past' : ''}`} aria-pressed={d && x.date === d.date} onClick={() => { setPick(x.date); haptic('tick'); }}
              aria-label={`${fmt(x.date, { weekday: 'long' })}: ${all.map((i) => `${i.label}${i.ok ? ' done' : ''}`).join(', ') || 'nothing'}`}>
              <span className="wc-k">{fmt(x.date, { weekday: 'narrow' })}</span>
              <span className="wc-stack">
                {all.slice(0, 3).map((i, n) => (
                  <i key={n} className={`t-${i.type}${i.ok ? ' ok' : ''}`}>{i.type === 'lift' ? <b>{tiny(i.label)}</b> : <Icon name={ICON[i.type]} size={16} />}</i>
                ))}
                {!all.length && <i className="t-none" />}
              </span>
              <span className="wc-t">{at ? minToLabel(at.start) : ''}</span>
            </button>
          );
        })}
      </div>
      {d && (
        <div className="wc-pick">
          <b>{d.today ? 'Today' : fmt(d.date, { weekday: 'long' })}</b>
          <span className="pd-items">{children(d)}</span>
          {d.free != null && <span className="pd-free">{d.allDay.length ? '★ ' : ''}{d.free >= 60 ? `${Math.round(d.free / 60)}h` : `${d.free}m`} free</span>}
        </div>
      )}
      {p.notes.map((n) => <p key={n} className="plan-note">{n}</p>)}
      <details className="wc-how"><summary>How times are picked</summary>{how}</details>
      <div className="wc-goals">
        <Goal kind="lift" p={w.lifts.length / total} big={w.lifts.length} of={`/ ${total}`} name="Lifts" onClick={() => goTab('train')} />
        <Goal kind="zone2" p={w.z2 / (w.z2Goal || 1)} big={w.z2} of={`/ ${w.z2Goal} min`} name="Zone 2" onClick={() => quickLog('cardio')} />
        <Goal kind="bball" p={w.hard ? 1 : 0} big={w.hard} of="/ 1" name="Hoops or 4×4" onClick={() => quickLog('cardio')} />
      </div>
    </section>
  );
}

function Goal({ kind, p, big, of, name, onClick }) {
  return (
    <button className={`wc-goal t-${kind}`} style={{ '--p': Math.max(0, Math.min(1, p)) }} onClick={onClick} aria-label={`${name}: ${big} ${of}`}>
      <span className="wc-ring"><b>{big}</b></span>
      <span className="wc-words"><b>{big}<small> {of}</small></b><span>{name}</span><em>{of.replace('/', 'of')}</em></span>
    </button>
  );
}

/* ---------- Protein ---------- */

/** What you've eaten, one piece per entry, against the day's target. */
export function Meals({ list, target }) {
  const got = list.reduce((t, f) => t + (Number(f.g) || 0), 0);
  const top = Math.max(target, got, 1);
  return (
    <div className="ml" role="img" aria-label={`${got} of ${target} grams: ${list.map((f) => `${f.label || 'Protein'} ${f.g}`).join(', ') || 'nothing yet'}`}>
      {list.map((f) => <i key={f.id} style={{ width: `${((Number(f.g) || 0) / top) * 100}%` }}><b>{f.g}</b></i>)}
      {got < target && <span>{target - got} g to go</span>}
    </div>
  );
}

export function MealChips({ meals }) {
  const [custom, setCustom] = useState(false);
  return (
    <>
    <div className="mc-row">
      {meals.map((m) => (
        <button key={m.id} className="mc-add" onClick={(e) => { logProtein(m.g, m.name); haptic('success'); cheer(e.currentTarget, { text: `+${m.g} g` }); }} aria-label={`Log ${m.name}, ${m.g} grams`}>
          <b>+{m.g}</b><span>{m.name}</span>
        </button>
      ))}
      <button className="mc-add other" aria-pressed={custom} aria-expanded={custom} onClick={() => { setCustom(!custom); haptic('tick'); }}>
        <b><Icon name="plus" size={18} /></b><span>{custom ? 'Close' : 'Other'}</span>
      </button>
    </div>
    {custom && <CustomProtein onDone={() => setCustom(false)} />}
    </>
  );
}

/** Any amount, right on the card: grams, and what it was if you want to save it for one tap. */
export function CustomProtein({ onDone }) {
  const [g, setG] = useState('');
  const [label, setLabel] = useState('');
  const [keep, setKeep] = useState(false);
  const form = useRef(null);
  // Bring the whole panel into view once the keyboard is up.
  useEffect(() => {
    const t = setTimeout(() => form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 350);
    return () => clearTimeout(t);
  }, []);
  const n = Number(g) || 0;
  const name = label.trim();
  const step = (d) => { setG(String(Math.max(0, n + d) || '')); haptic('tick'); };
  const add = (e) => {
    e.preventDefault();
    if (!n) return;
    logProtein(n, name);
    if (keep && name) saveMeal(name, n);
    haptic('success');
    cheer(e.currentTarget.querySelector('.cp-log') || e.currentTarget, { text: `+${n} g` });
    toast(keep && name ? `Logged and saved “${name}”` : `${name || 'Protein'}: +${n} g`);
    onDone();
  };
  return (
    <form className="cp" ref={form} onSubmit={add}>
      <div className="cp-row">
        <button type="button" className="cp-step" aria-label="5 grams less" onClick={() => step(-5)} disabled={!n}><Icon name="minus" size={20} /></button>
        <label className="cp-g">
          <input inputMode="numeric" pattern="[0-9]*" placeholder="0" value={g} autoFocus aria-label="Grams of protein"
            onChange={(e) => setG(e.target.value.replace(/\D/g, '').slice(0, 3))} />
          <span>g</span>
        </label>
        <button type="button" className="cp-step" aria-label="5 grams more" onClick={() => step(5)}><Icon name="plus" size={20} /></button>
      </div>
      <div className="cp-quick" role="group" aria-label="Amounts">
        {[10, 15, 20, 30, 40, 50].map((x) => (
          <button type="button" key={x} aria-pressed={n === x} onClick={() => { setG(String(x)); haptic('tick'); }}>{x}</button>
        ))}
      </div>
      <input className="input cp-what" placeholder="What was it? (optional)" value={label} onChange={(e) => setLabel(e.target.value)} enterKeyHint="done" />
      {name && (
        <label className="toggle cp-keep"><span>Save “{name}” for one tap</span><input type="checkbox" {...{ switch: '' }} checked={keep} onChange={(e) => setKeep(e.target.checked)} /></label>
      )}
      <div className="cp-go">
        <button type="button" className="btn ghost" onClick={onDone}>Cancel</button>
        <button className="btn cp-log" disabled={!n}>{n ? `Log ${n} g` : 'Log'}</button>
      </div>
    </form>
  );
}

export function useTodayFood() {
  const food = useFood();
  const today = todayISO();
  return useMemo(() => food.filter((f) => f.date === today).sort((a, b) => (a.at || '').localeCompare(b.at || '')), [food, today]);
}

export function ProteinSkin() {
  const s = useSettings();
  const target = useProteinTarget();
  const list = useTodayFood();
  const got = list.reduce((t, f) => t + (Number(f.g) || 0), 0);
  const left = target - got;
  return (
    <section className="card pc">
      <div className="card-head">
        <h2>Protein</h2>
        <button className="mini" onClick={() => goTab('fuel')}>Details</button>
      </div>
      <div className="pc-num"><span className="big"><CountUp value={got} /><span> / {target} g</span></span><span className="pc-left">{left <= 0 ? 'Target hit' : left > 60 ? `about ${Math.ceil(left / 40)} meals left` : `${left} g to go`}</span></div>
      <Meals list={list} target={target} />
      <MealChips meals={(s.meals || []).slice(0, 6)} />
    </section>
  );
}

/* ---------- Small cards: weight, vertical, stretch, warm-ups ---------- */

export function WeightSkin({ half }) {
  const weighs = useWeighs();
  const today = todayISO();
  const todayW = weighs.find((x) => x.date === today);
  const t = useMemo(() => weightTrend(weighs, today), [weighs, today]);
  const a = avg7(weighs, today);
  const line = useMemo(() => {
    const from = addDays(today, -28);
    return weighs.filter((x) => x.date >= from).sort((x, y) => x.date.localeCompare(y.date)).map((x) => avg7(weighs, x.date));
  }, [weighs, today]);
  return (
    <section className="card tc k-wt">
      <div className="card-head"><h2>Weight</h2>{t.rate != null && <span className={`meta delta-s ${t.verdict.tone}`}>{t.rate >= 0 ? '+' : ''}{t.rate.toFixed(1)}</span>}</div>
      <div className="tc-big">{a ? a.toFixed(1) : '—'}<small> lb avg</small></div>
      <Spark values={line} />
      {!half && <p className="muted small">{t.verdict ? t.verdict.text : 'Weigh in each morning. The weekly average is what counts.'}</p>}
      <button className={`tc-btn${todayW ? ' ok' : ''}`} onClick={() => quickLog('weight')}>{todayW ? <><Icon name="check" size={16} /> {todayW.lb} today</> : 'Weigh in'}</button>
    </section>
  );
}

export function VertSkin({ half }) {
  const s = useSettings();
  const verts = useVerts();
  const today = todayISO();
  const wk = weekInfo(today, s.programStart);
  const sorted = [...verts].sort((x, y) => x.date.localeCompare(y.date));
  const base = sorted[0];
  const last = sorted.at(-1);
  const due = wk.week === 0 || wk.week === 8 || !base;
  const up = base ? last.vertical - base.vertical : 0;
  const retest = wk.week > 0 && wk.week < 8 && base ? fmt(addDays(wk.weekStart, (8 - wk.week) * 7 + 4), { month: 'short', day: 'numeric' }) : '';
  return (
    <section className="card tc k-vert">
      <div className="card-head"><h2>Vertical</h2>{sorted.length > 1 && <span className={`meta delta-s ${up >= 0 ? 'pos' : 'neg'}`}>{up >= 0 ? '+' : ''}{up.toFixed(1)}</span>}</div>
      <div className="tc-big">{base ? last.vertical : '—'}<small> in{sorted.length === 1 ? ' baseline' : ''}</small></div>
      <p className="tc-note">{wk.week === 8 ? 'Retest at the end of this week, rested.' : retest ? `Retest ${retest}` : base ? '' : half ? 'Best of 3 jumps before week 1' : 'Get your baseline before week 1: standing reach, then the best of 3 jumps. Video it.'}</p>
      <button className={`tc-btn${due ? ' due' : ''}`} onClick={openVert}>{due ? 'Test now' : 'Log a test'}</button>
    </section>
  );
}

export function StretchSkin({ date, half }) {
  const plan = useStretch(date);
  const done = useStretched(date);
  const [playing, setPlaying] = useState(false);
  const [picking, setPicking] = useState(false);
  const mins = Math.round(plan.secs / 60);
  return (
    <section className={`card tc k-st${done ? ' done' : ''}`}>
      <div className="card-head"><h2>{half ? 'Stretch' : 'Tonight’s stretch'}</h2><button className="tc-link" onClick={() => setPicking(true)} aria-label="Pick a different stretch"><Icon name="swap" size={17} /></button></div>
      <div className="tc-big">{mins}<small> min tonight</small></div>
      <p className="tc-note">{half ? plan.items.map((x) => x.name).join(', ') : `${whyLine(plan)} ${plan.items.map((x) => x.name).join(', ')}.`}</p>
      <button className={`tc-btn${done ? ' ok' : ''}`} onClick={() => setPlaying(true)}><Icon name={done ? 'check' : 'play'} size={16} /> {done ? 'Stretched' : 'Start'}</button>
      {playing && (
        <RoutinePlayer items={plan.items} kind="stretch" title="Tonight’s stretch" onClose={() => setPlaying(false)} onFinish={(did) => markStretched(date, did)} finishText={`${plan.items.length} stretches, ${mins} minutes. Lights out soon.`} />
      )}
      {picking && <LibrarySheet kind="stretch" onClose={() => setPicking(false)} />}
    </section>
  );
}

/** Half width: the two kinds, each one tap from building or picking a routine. */
export function RoutinesSkin() {
  const [sheet, setSheet] = useState(null); // ['adapt' | 'pick', kind]
  const close = () => setSheet(null);
  const evening = new Date().getHours() >= 17;
  return (
    <section className="card tc k-rt">
      <div className="card-head"><h2>Routines</h2></div>
      <div className="tc-list">
        {(evening ? ['stretch', 'warm'] : ['warm', 'stretch']).map((k) => (
          <button key={k} onClick={() => setSheet(['pick', k])}>{k === 'warm' ? 'Warm-ups' : 'Stretches'}<Icon name="right" size={16} /></button>
        ))}
      </div>
      <button className="tc-btn" onClick={() => setSheet(['adapt', evening ? 'stretch' : 'warm'])}><Icon name="spark" size={16} /> Build mine</button>
      {sheet && sheet[0] === 'pick' && <LibrarySheet kind={sheet[1]} onClose={close} />}
      {sheet && sheet[0] === 'adapt' && <AdaptiveSheet kind={sheet[1]} onClose={close} />}
    </section>
  );
}
