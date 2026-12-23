import { useMemo, useState } from 'react';
import { addDays, fmt, fmtDur, parse, todayISO } from '../lib/dates.js';
import { useHealthDays, useHealthSync, useHealthWorkouts, useWeighIns } from '../lib/lifestyle.js';
import { quickLog } from '../lib/open.js';
import CardStack from '../components/CardStack.jsx';
import SleepCard from '../components/SleepCard.jsx';
import WeightSheet from '../components/WeightSheet.jsx';

/** Progress → Body: sleep score, weight and steps in detail. All of it is shared with lifestyle+. */
export default function BodyView() {
  const weights = useWeighIns();
  const today = todayISO();
  const ws = useMemo(() => [...weights].sort((a, b) => a.date.localeCompare(b.date)), [weights]);
  const last = ws.at(-1);
  // Daily weight swings a few pounds with water and food, so the 7-day average is the number to watch.
  const avgOver = (from, to) => {
    const xs = ws.filter((w) => w.date >= from && w.date <= to);
    return xs.length ? xs.reduce((a, w) => a + w.lbs, 0) / xs.length : null;
  };
  const avgNow = avgOver(addDays(today, -6), today);
  const avgPrev = avgOver(addDays(today, -13), addDays(today, -7));
  const delta = avgNow !== null && avgPrev !== null ? avgNow - avgPrev : null;
  const [weightOpen, setWeightOpen] = useState(false);

  return (
    <>
      <header className="page-head">
        <h1>Body</h1>
        {!ws.length && <p>Sleep, weight and steps, shared with lifestyle+.</p>}
      </header>
      <CardStack
        page="body"
        cards={[
          { id: 'sleep', title: 'Sleep', node: <SleepCard /> },
          {
            id: 'weight',
            title: 'Weight',
            node: (
              <section className="card wt-card" aria-labelledby="wt-h">
                <div className="card-head"><h2 id="wt-h">Weight</h2><button className="mini" onClick={() => quickLog('weight')}>Weigh in</button></div>
                <button className="sl-open wt-open" onClick={() => setWeightOpen(true)} aria-label="Open weight in detail">
                  <div className="hero-row compact">
                    <div>
                      <div className="label">Latest</div>
                      <div className="big">
                        {last ? last.lbs.toFixed(1) : '—'}
                        <span> lb</span>
                      </div>
                    </div>
                    {avgNow !== null && (
                      <div className="right">
                        <div className="label">7-day average</div>
                        <div className="delta">{avgNow.toFixed(1)} lb</div>
                        {delta !== null && (
                          <div className="label wt-change">{delta > 0 ? '▲ ' : delta < 0 ? '▼ ' : ''}{Math.abs(delta).toFixed(1)} lb vs. last week</div>
                        )}
                      </div>
                    )}
                  </div>
                  <WeightChart all={ws} today={today} />
                  <p className="card-sub wt-legend">
                    <span><i className="lg-dot" aria-hidden="true" /> weigh-in</span>
                    <span><i className="lg-line" aria-hidden="true" /> 7-day average</span>
                  </p>
                </button>
                {weightOpen && <WeightSheet onClose={() => setWeightOpen(false)} />}
              </section>
            ),
          },
          { id: 'health', title: 'Steps and activity', node: <HealthCard today={today} /> },
        ]}
      />
    </>
  );
}

/**
 * The last 30 days of weigh-ins (or less, if that's all there is, so a new history isn't squeezed into
 * one corner). Dots are single days; the line is the average of each day's previous 7 days of weigh-ins.
 */
function WeightChart({ all, today }) {
  const from = addDays(today, -29);
  const points = all.filter((w) => w.date >= from);
  if (points.length < 2) return <p className="empty">Log a few weigh-ins to see your trend.</p>;
  const avg = points.map((p) => {
    const xs = all.filter((w) => w.date <= p.date && w.date > addDays(p.date, -7));
    return xs.reduce((a, w) => a + w.lbs, 0) / xs.length;
  });
  const vals = points.map((p) => p.lbs).concat(avg);
  const lo = Math.floor(Math.min(...vals) - 0.5);
  const hi = Math.ceil(Math.max(...vals) + 0.5);
  const start = points[0].date < addDays(today, -6) ? points[0].date : addDays(today, -6);
  const W = 340, H = 112, L = 34, R = 14, T = 8, B = 20;
  const x0 = parse(start).getTime();
  const span = Math.max(1, parse(today).getTime() - x0);
  const x = (d) => L + (W - L - R) * ((parse(d).getTime() - x0) / span);
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const ticks = [lo, (lo + hi) / 2, hi];
  const last = points.at(-1);
  return (
    <svg className="chart wt-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weight since ${fmt(start, { month: 'short', day: 'numeric' })}: weigh-ins and 7-day average`}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end">{+v.toFixed(1)}</text>
        </g>
      ))}
      <polyline className="trend" points={points.map((p, i) => `${x(p.date)},${y(avg[i])}`).join(' ')} />
      {points.map((p) => <circle key={p.date} cx={x(p.date)} cy={y(p.lbs)} r="3" className="dot" />)}
      <circle cx={x(last.date)} cy={y(last.lbs)} r="4.5" className="latest" />
      <text x={L} y={H - 5}>{fmt(start, { month: 'short', day: 'numeric' })}</text>
      <text x={W - R} y={H - 5} textAnchor="end">Today</text>
    </svg>
  );
}

function HealthCard({ today }) {
  const health = useHealthDays();
  const hw = useHealthWorkouts();
  const sync = useHealthSync();
  const byDate = useMemo(() => Object.fromEntries(health.map((h) => [h.date, h])), [health]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const workouts = useMemo(() => [...hw].sort((a, b) => b.start.localeCompare(a.start)).slice(0, 5), [hw]);

  if (!health.length && !hw.length) {
    return (
      <section className="card" aria-labelledby="ah-h">
        <div className="card-head"><h2 id="ah-h">Apple Health</h2></div>
        <p className="empty" style={{ marginTop: 0 }}>
          Steps, sleep and workouts from Apple Health will show here. Set it up in lifestyle+ (Settings → Apple Health).
        </p>
      </section>
    );
  }

  const maxSteps = Math.max(10000, ...days.map((d) => (byDate[d] && byDate[d].steps) || 0));
  const withSteps = days.filter((d) => byDate[d] && byDate[d].steps);
  const avgSteps = withSteps.length ? Math.round(withSteps.reduce((a, d) => a + byDate[d].steps, 0) / withSteps.length) : 0;
  const withSleep = days.filter((d) => byDate[d] && byDate[d].sleepMin);
  const avgSleep = withSleep.length ? Math.round(withSleep.reduce((a, d) => a + byDate[d].sleepMin, 0) / withSleep.length) : 0;

  return (
    <section className="card" aria-labelledby="ah-h">
      <div className="card-head">
        <h2 id="ah-h">Steps and activity</h2>
        {sync && sync.at && (
          <span className="meta">
            Updated {new Date(sync.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </span>
        )}
      </div>
      <div className="health-week" role="table" aria-label="Steps and sleep, last 7 days">
        {days.map((d) => {
          const h = byDate[d] || {};
          return (
            <div key={d} className={`hd${d === today ? ' today' : ''}`} role="row">
              <div className="hd-bar" aria-hidden="true">
                <i style={{ height: `${Math.min(100, ((h.steps || 0) / maxSteps) * 100)}%` }} />
              </div>
              <b role="cell">{h.steps ? `${(h.steps / 1000).toFixed(1)}k` : '—'}</b>
              <span role="cell">{h.sleepMin ? fmtDur(h.sleepMin) : '—'}</span>
              <span className="hd-day">{fmt(d, { weekday: 'narrow' })}</span>
            </div>
          );
        })}
      </div>
      <div className="health-legend">
        <span>Bars and top number: steps{avgSteps ? ` · avg ${avgSteps.toLocaleString()}` : ''}</span>
        <span>Below: sleep{avgSleep ? ` · avg ${fmtDur(avgSleep)}` : ''}</span>
      </div>
      {workouts.length > 0 && (
        <ul className="rows" style={{ marginTop: 10 }}>
          {workouts.map((w) => (
            <li key={w.id} className="row">
              <span className="row-title"><b>{w.type}</b> <span className="muted">· {fmtDur(w.minutes)}</span></span>
              <span className="meta">{w.date === today ? 'Today' : fmt(w.date, { month: 'short', day: 'numeric' })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
