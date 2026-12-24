import { useEffect, useMemo, useRef, useState } from 'react';
import { LOOKS } from '../lib/theme.js';
import CustomizePage from './CustomizeSheet.jsx';
import { Icon, Sheet } from './ui.jsx';
import {
  useSettings, saveSettings, useSyncStatus, sync, signIn, signUp, signOut, clearSample, eraseAll, recentlyDeleted, putMany,
} from '../store.js';
import { toast } from '../lib/toast.js';
import { weekStart, minToLabel } from '../lib/dates.js';
import { ask, isNative } from '../lib/native.js';
import { enablePush, disablePush, sendTestPush, usePushState } from '../lib/push.js';
import { DEFAULT_NOTIFY } from '../../api/_push-core.js';
import { settingsVersions, recentChanges, restoreVersion, settingsSummary, kindName, labelOf, exportBackup } from '../lib/history.js';
import { SplitPick } from '../views/PlanView.jsx';

/**
 * Settings is a short menu; each row opens a page in the same sheet, with Back in the corner.
 * Changing the page moves the sheet back to its top.
 */
export default function SettingsSheet({ onClose }) {
  const s = useSettings();
  const st = useSyncStatus();
  const [page, setPage] = useState(null);
  const top = useRef(null);
  const signedIn = !!st.email;
  const go = (p) => {
    setPage(p);
    const sheet = top.current && top.current.closest('.sheet');
    if (sheet) sheet.scrollTop = 0;
  };

  const n = { ...DEFAULT_NOTIFY, ...(s.notify || {}) };
  const reminders = ['rest', 'lift', 'stretch', 'weigh'].filter((k) => n[k]).length;
  const PAGES = [
    { id: 'look', icon: 'sun', title: 'Look', note: `${LOOKS.find((l) => l.id === s.look)?.name}, colors, fonts and Today cards` },
    { id: 'notifications', icon: 'bell', title: 'Notifications', note: reminders ? `${reminders} reminder${reminders === 1 ? '' : 's'} on` : 'Off' },
    { id: 'program', icon: 'plan', title: 'Program and body', note: 'Lift days, body weight and weekly goals' },
    { id: 'backup', icon: 'back', title: 'Backup and data', note: 'History, backups and erase' },
  ];
  const here = PAGES.find((p) => p.id === page);

  return (
    <Sheet title={here ? here.title : 'Settings'} onClose={onClose} onBack={here && (() => go(null))}>
      <div ref={top} key={page || 'menu'} className="set-page">
        {!here && (
          <>
            <Account st={st} />
            <ul className="set-menu">
              {PAGES.map((p) => (
                <li key={p.id}>
                  <button onClick={() => go(p.id)}>
                    <Icon name={p.icon} size={21} />
                    <span><b>{p.title}</b><small>{p.note}</small></span>
                    <Icon name="right" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {page === 'look' && <CustomizePage />}
        {page === 'notifications' && <NotifySection signedIn={signedIn} />}
        {page === 'program' && <ProgramSection />}
        {page === 'backup' && (
          <>
            <HistorySection signedIn={signedIn} />
            <DataSection s={s} />
          </>
        )}
      </div>
    </Sheet>
  );
}

function Account({ st }) {
  return (
    <section className="set-sec">
      {st.state === 'local' ? (
        <p className="muted">
          Sync isn’t set up yet, so everything saves on this device only. Add your Supabase keys to the <code>.env</code> file (or Vercel) to sync between your phone and laptop. The README walks through it.
        </p>
      ) : st.email ? (
        <>
          <p>Signed in as <b>{st.email}</b></p>
          <p className="muted small">
            {st.state === 'syncing' && 'Syncing…'}
            {st.state === 'synced' && st.lastSynced && `Synced at ${new Date(st.lastSynced).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
            {st.state === 'offline' && 'Offline. Changes will sync when you reconnect.'}
            {st.state === 'error' && `Sync failed: ${st.error}`}
          </p>
          <div className="btn-row">
            <button className="btn ghost" onClick={() => sync()}>Sync now</button>
            <button className="btn ghost" onClick={() => signOut()}>Sign out</button>
          </div>
        </>
      ) : (
        <AuthForm />
      )}
    </section>
  );
}

function DataSection({ s }) {
  const [confirmErase, setConfirmErase] = useState(false);
  return (
    <section className="set-sec">
      <h3>Data</h3>
      <div className="btn-row">
        {s.sample && (
          <button className="btn ghost" onClick={() => { clearSample(); toast('Sample data cleared'); }}>Clear sample data</button>
        )}
        <button
          className={`btn ${confirmErase ? 'danger' : 'ghost'}`}
          onClick={() => {
            if (!confirmErase) return setConfirmErase(true);
            eraseAll();
            setConfirmErase(false);
            toast('Everything erased');
          }}
        >
          {confirmErase ? 'Tap again to erase everything' : 'Erase all data'}
        </button>
      </div>
    </section>
  );
}

function AuthForm() {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ err: true, text: e.message || 'Something went wrong. Check your connection and try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="auth" onSubmit={(e) => { e.preventDefault(); run(() => signIn(email, pw)); }}>
      <p className="muted small">Sign in to sync between devices. Sample data stays behind on this device.</p>
      <input className="input" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input className="input" type="password" autoComplete="current-password" placeholder="Password (6+ characters)" minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} required />
      <div className="btn-row">
        <button className="btn" disabled={busy}>Sign in</button>
        <button
          type="button"
          className="btn ghost"
          disabled={busy || !email || pw.length < 6}
          onClick={() =>
            run(async () => {
              const needsConfirm = await signUp(email, pw);
              if (needsConfirm) setMsg({ text: 'Check your email and confirm your account, then sign in here.' });
            })
          }
        >
          Create account
        </button>
      </div>
      {msg && <p className={msg.err ? 'err' : 'muted small'}>{msg.text}</p>}
    </form>
  );
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DOW_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const timeOptions = (fromH, toH) => Array.from({ length: (toH - fromH) * 4 + 1 }, (_, i) => fromH * 60 + i * 15);
// A real iPhone switch: it taps when you flip it.
const sw = { switch: '' };

/** In the iPhone app: finished workouts go to Apple Health. iOS keeps the on/off switch. */
function SaveToHealth() {
  const [state, setState] = useState('');
  useEffect(() => {
    ask('workout.state').then(setState, () => {});
  }, []);
  if (!state || state === 'unavailable') return null;
  return (
    <>
      {state === 'off' && (
        <div className="btn-row">
          <button className="btn ghost" onClick={() => ask('workout.connect').then(setState, () => {})}>Save workouts to Apple Health</button>
        </div>
      )}
      <p className="muted small">
        {state === 'on' ? 'Finished workouts save to Apple Health, unless your watch already recorded one.' : state === 'denied' ? 'Apple Health is off for fit+. Turn it on in the Health app: your picture → Apps → fit+.' : 'Skips any your watch already recorded.'}
      </p>
    </>
  );
}

function NotifySection({ signedIn }) {
  const s = useSettings();
  const n = { ...DEFAULT_NOTIFY, ...(s.notify || {}) };
  const setN = (changes) => saveSettings({ notify: { ...n, ...changes } });
  const [state, refresh] = usePushState();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = (fn, done) => async () => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      if (done) toast(done);
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
    refresh();
  };
  const time = (key, label, from, to) => (
    <select className="input" value={n[key]} onChange={(e) => setN({ [key]: +e.target.value })} aria-label={label}>
      {timeOptions(from, to).map((m) => <option key={m} value={m}>{minToLabel(m)}</option>)}
    </select>
  );
  const day = (key, label) => (
    <select className="input" value={n[key]} onChange={(e) => setN({ [key]: +e.target.value })} aria-label={label}>
      {DOW_LONG.map((d, i) => <option key={d} value={i + 1}>{d}s</option>)}
    </select>
  );

  return (
    <section className="set-sec">
      {state === 'install' && (
        <p className="muted small">On iPhone, notifications only work from the Home Screen app. In Safari, tap <b>Share → Add to Home Screen</b>, open fit+ from there, then come back here.</p>
      )}
      {state === 'unsupported' && <p className="muted small">This browser can’t receive notifications.</p>}
      {state === 'blocked' && <p className="muted small">Notifications are blocked for fit+. Turn them on in iPhone <b>Settings → Notifications → fit+</b>, then reopen the app.</p>}
      {(state === 'off' || state === 'on') && !signedIn && <p className="muted small">Sign in on the main Settings page first, so notifications can reach this phone.</p>}
      {(state === 'off' || state === 'on') && signedIn && (
        <div className="btn-row" style={{ marginTop: 0 }}>
          {state === 'off' ? (
            <button className="btn" onClick={run(enablePush, 'Notifications on for this phone')} disabled={busy}>Turn on for this phone</button>
          ) : (
            <>
              <button className="btn ghost" onClick={run(sendTestPush, 'Test sent')} disabled={busy}>Send a test</button>
              <button className="btn ghost" onClick={run(disablePush, 'Notifications off for this phone')} disabled={busy}>Turn off</button>
            </>
          )}
        </div>
      )}
      {err && <p className="err">{err}</p>}

      {isNative && <SaveToHealth />}

      <div className="toggles">
        <label className="toggle">
          <input type="checkbox" {...sw} checked={n.rest} onChange={(e) => setN({ rest: e.target.checked })} />
          <span>When rest is up (buzzes even with the phone locked)</span>
        </label>
        <label className="toggle">
          <input type="checkbox" {...sw} checked={n.sound} onChange={(e) => setN({ sound: e.target.checked })} />
          <span>Chime in the app when rest is up</span>
        </label>
        <label className="toggle">
          <input type="checkbox" {...sw} checked={n.lift} onChange={(e) => setN({ lift: e.target.checked })} />
          <span>Lift-day morning reminder</span>
          {time('liftAt', 'Lift-day reminder time', 5, 11)}
        </label>
        <label className="toggle">
          <input type="checkbox" {...sw} checked={n.liftLead} disabled={!n.lift} onChange={(e) => setN({ liftLead: e.target.checked })} />
          <span>And 30 min before the planned lift</span>
        </label>
        <label className="toggle">
          <input type="checkbox" {...sw} checked={n.stretch} onChange={(e) => setN({ stretch: e.target.checked })} />
          <span>Nightly stretch (skipped once it’s done)</span>
          {time('stretchAt', 'Stretch reminder time', 19, 23)}
        </label>
        <label className="toggle">
          <input type="checkbox" {...sw} checked={n.weigh} onChange={(e) => setN({ weigh: e.target.checked })} />
          <span>Weekly weigh-in</span>
          {day('weighDay', 'Weigh-in day')}
          {time('weighAt', 'Weigh-in time', 5, 11)}
        </label>
      </div>
    </section>
  );
}

function DaysPick({ label, k, hint }) {
  const s = useSettings();
  const on = s[k] || [];
  return (
    <div className="f full">
      {label}
      <div className="chips dow-chips">
        {DOW.map((d, i) => (
          <button key={d} type="button" className="chip" aria-pressed={on.includes(i + 1)} onClick={() => saveSettings({ [k]: on.includes(i + 1) ? on.filter((x) => x !== i + 1) : [...on, i + 1].sort() })}>{d}</button>
        ))}
      </div>
      <span className="f-hint">{hint}</span>
    </div>
  );
}

function ProgramSection() {
  const s = useSettings();
  const field = (key, label, hint, step) => (
    <label className="f">
      {label}
      <input className="input" inputMode="decimal" step={step} value={s[key] ?? ''} onChange={(e) => saveSettings({ [key]: e.target.value })} onBlur={() => saveSettings({ [key]: Number(s[key]) || 0 })} />
      {hint && <span className="f-hint">{hint}</span>}
    </label>
  );
  return (
    <section className="set-sec">
      <div className="form-grid">
        <label className="f full">
          Week 1 starts
          <input className="input" type="date" value={s.programStart || ''} onChange={(e) => saveSettings({ programStart: e.target.value ? weekStart(e.target.value) : '' })} />
          <span className="f-hint">Always a Monday. The 8 weeks repeat after week 8.</span>
        </label>
        <div className="f full">
          Lift days a week
          <SplitPick hint={false} />
          <span className="f-hint">2, 3 or 4. Each has its own workouts; weights carry over.</span>
        </div>
        <div className="toggles f full">
          <label className="toggle">
            <input type="checkbox" {...sw} checked={s.habitTimes !== false} onChange={(e) => saveSettings({ habitTimes: e.target.checked })} />
            <span>Plan lifts at your usual time (after 2 of 3 weeks at about the same time on that weekday)</span>
          </label>
        </div>
        <DaysPick label="Days you can lift" k="liftDays" hint="The week plan on Today puts lifts on these days, never two leg days in a row." />
        <DaysPick label="Basketball days" k="bballDays" hint="Counts as your hard session." />
        {field('bodyweight', 'Body weight (lb)', 'Used until you log a weigh-in')}
        {field('proteinPerLb', 'Protein g per lb', '0.7–1; 0.8 is plenty')}
        {field('zone2Goal', 'Zone 2 min / week', 'Galpin: about 150')}
      </div>
      {(Object.keys(s.swaps || {}).length > 0 || Object.keys(s.nextWeights || {}).length > 0) && (
        <div className="btn-row">
          {Object.keys(s.swaps || {}).length > 0 && <button className="btn ghost" onClick={() => { saveSettings({ swaps: {} }); toast('Swaps cleared'); }}>Clear exercise swaps</button>}
          {Object.keys(s.nextWeights || {}).length > 0 && <button className="btn ghost" onClick={() => { saveSettings({ nextWeights: {} }); toast('Weights back to automatic'); }}>Clear set weights</button>}
        </div>
      )}
    </section>
  );
}

const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function HistorySection({ signedIn }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [tick, setTick] = useState(0);
  const fileRef = useRef(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recentlyDeleted reads the store directly
  const deleted = useMemo(() => (open ? recentlyDeleted() : []), [open, tick]);

  useEffect(() => {
    if (!open || !signedIn) return;
    let live = true;
    setErr('');
    Promise.all([settingsVersions(), recentChanges()])
      .then(([settings, changes]) => live && setData({ settings, changes }))
      .catch((e) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [open, signedIn]);

  const restore = (key, v, msg) => {
    if (confirm !== key) return setConfirm(key);
    restoreVersion(v);
    setConfirm(null);
    setTick((t) => t + 1);
    toast(msg);
  };
  const btn = (key, v, msg) => (
    <button className={`mini${confirm === key ? ' sun' : ''}`} onClick={() => restore(key, v, msg)}>
      {confirm === key ? 'Tap to restore' : 'Restore'}
    </button>
  );

  const importFile = async (file) => {
    try {
      const body = JSON.parse(await file.text());
      const recs = (body.records || []).filter((r) => r && r.id && r.kind && r.data && !r.deleted && r.kind !== 'settings');
      if (!recs.length) throw new Error('Nothing to restore in that file.');
      putMany(recs.map((r) => [r.kind, { ...r.data, id: r.id }]));
      toast(`Restored ${recs.length} things from the backup`);
    } catch (e) {
      toast(e.message || 'That file couldn’t be read.');
    }
  };

  return (
    <section className="set-sec">
      <h3>History, backup & export</h3>
      <p className="muted small">Put back a deleted workout or an earlier version of anything, or save a backup file.</p>
      <div className="btn-row">
        <button className="btn ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide history' : 'Show history'}</button>
        <button className="btn ghost" onClick={() => exportBackup().catch((e) => toast(e.message))}>Save a backup</button>
        <button className="btn ghost" onClick={() => fileRef.current && fileRef.current.click()}>Restore a backup</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files[0] && importFile(e.target.files[0])} />
      </div>
      {open && (
        <div className="history">
          {signedIn && (
            <>
              <h4>Earlier settings</h4>
              {err ? (
                <p className="err">{err}</p>
              ) : !data ? (
                <p className="muted small">Loading…</p>
              ) : data.settings.length === 0 ? (
                <p className="muted small">No earlier versions yet. They’re kept from now on, for 90 days.</p>
              ) : (
                <ul className="hist-list">
                  {data.settings.map((v) => (
                    <li key={v.hid}>
                      <span><b>{when(v.updated_at)}</b><span className="muted small">{settingsSummary(v.data)}</span></span>
                      {btn(`s${v.hid}`, v, 'Settings restored')}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          <h4>Recently deleted</h4>
          {deleted.length === 0 ? (
            <p className="muted small">Nothing deleted.</p>
          ) : (
            <ul className="hist-list">
              {deleted.map((r) => (
                <li key={r.id}>
                  <span><b>{labelOf(r.data)}</b><span className="muted small">{kindName(r.kind)} · deleted {when(r.updated_at)}</span></span>
                  {btn(`d${r.id}`, r, `${kindName(r.kind)} restored`)}
                </li>
              ))}
            </ul>
          )}

          {signedIn && data && data.changes.length > 0 && (
            <>
              <h4>Earlier versions</h4>
              <ul className="hist-list">
                {data.changes.map((v) => (
                  <li key={v.hid}>
                    <span><b>{labelOf(v.data)}</b><span className="muted small">{kindName(v.kind)}{v.deleted ? ' (deleted)' : ''} · as of {when(v.updated_at)}</span></span>
                    {btn(`c${v.hid}`, { ...v, deleted: false }, `${kindName(v.kind)} put back`)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
