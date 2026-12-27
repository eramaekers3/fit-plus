import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useSettings, useSyncStatus, clearSample } from './store.js';
import { Icon, Toaster, LogoMark } from './components/ui.jsx';
import { DEFAULT_LOGO } from './lib/logo.js';
import { useTheme, useLogoIcon } from './lib/theme.js';
import { useSwipe } from './lib/swipe.js';
import { useOpenSheet, closeSheet, quickLog } from './lib/open.js';
import { useRest, addRest, stopRest, clock } from './lib/rest.js';
import { useSessions } from './lib/data.js';
import { scrollToTop } from './lib/scroller.js';
import { usePushKeepAlive } from './lib/push.js';
import { useLiveWorkout } from './lib/liveWorkout.js';
import { useClearRoutine } from './lib/liveRoutine.js';
import WidgetFeed from './lib/widget.js';
import { isNative } from './lib/native.js';
import TodayView from './views/TodayView.jsx';
import TrainView, { SessionSheet, SummarySheet } from './views/TrainView.jsx';
import FuelView from './views/FuelView.jsx';
import ProgressView from './views/ProgressView.jsx';
import PlanView, { ExerciseSheet } from './views/PlanView.jsx';
import QuickLog, { VertSheet } from './components/QuickLog.jsx';

// Settings opens now and then, so it loads separately (fetched in the background after start-up).
const loadSettings = () => import('./components/SettingsSheet.jsx');
const SettingsSheet = lazy(loadSettings);

const TABS = [
  { id: 'today', label: 'Today', View: TodayView },
  { id: 'train', label: 'Train', View: TrainView },
  { id: 'fuel', label: 'Fuel', View: FuelView },
  { id: 'progress', label: 'Progress', View: ProgressView },
  { id: 'plan', label: 'Plan', View: PlanView },
];

const tabFromHash = () => {
  const h = window.location.hash.slice(1);
  if (h === 'body') return 'progress'; // sleep, weight and steps live on the Progress tab
  return TABS.some((t) => t.id === h) ? h : 'today';
};

export default function App() {
  const [tab, setTab] = useState(tabFromHash);
  const tabRef = useRef(tab);
  const [enter, setEnter] = useState(0); // which side the new tab slides in from
  const pager = useRef(null);
  const [settings, setSettings] = useState(false);
  const s = useSettings();
  const sync = useSyncStatus();
  usePushKeepAlive(!!sync.email);
  useLiveWorkout();
  useClearRoutine();
  const sheet = useOpenSheet();
  const sessions = useSessions();
  useTheme();
  useLogoIcon();

  useEffect(() => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
    idle(() => loadSettings().catch(() => {}));
  }, []);

  useEffect(() => {
    const onHash = () => {
      // Home Screen shortcuts and notifications: …/#protein opens the protein log, …/#weigh the weigh-in.
      const quick = { '#protein': 'protein', '#weigh': 'weight' }[window.location.hash];
      if (quick) {
        history.replaceState(null, '', `#${tabRef.current}`);
        return quickLog(quick);
      }
      const next = tabFromHash();
      const idx = (id) => TABS.findIndex((t) => t.id === id);
      setEnter(Math.sign(idx(next) - idx(tabRef.current)));
      tabRef.current = next;
      setTab(next);
      scrollToTop();
    };
    if (window.location.hash === '#protein' || window.location.hash === '#weigh') onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // For a moment after a page appears, things already checked or picked don't replay their animations.
  const [settling, setSettling] = useState(true);
  useEffect(() => {
    setSettling(true);
    const t = setTimeout(() => setSettling(false), 450);
    return () => clearTimeout(t);
  }, [tab]);

  const go = (id) => {
    if (id === tab) return scrollToTop(true);
    const idx = (x) => TABS.findIndex((t) => t.id === x);
    setEnter(Math.sign(idx(id) - idx(tabRef.current)));
    tabRef.current = id;
    setTab(id);
    scrollToTop();
    history.pushState(null, '', `#${id}`);
  };
  useEffect(() => {
    const onGo = (e) => go(e.detail);
    window.addEventListener('fit:go', onGo);
    return () => window.removeEventListener('fit:go', onGo);
  });

  // Swipe anywhere on a page to move between tabs.
  const tabIdx = TABS.findIndex((t) => t.id === tab);
  useSwipe(pager, {
    can: (dir) => !!TABS[tabIdx + dir],
    onSwipe: (dir) => TABS[tabIdx + dir] && go(TABS[tabIdx + dir].id),
  });

  const { View } = TABS.find((t) => t.id === tab);
  const syncLabel = {
    local: 'This device only',
    'signed-out': 'Not signed in',
    syncing: 'Syncing',
    synced: 'Synced',
    offline: 'Offline',
    error: 'Sync problem',
  }[sync.state];
  const live = sessions.some((x) => x.status === 'active');

  return (
    <div className={`app${settling ? ' settling' : ''}`}>
      <div className="scroller">
      <div className="app-col">
      <header className="topbar">
        <div className="brand" aria-label="fit+">
          <span aria-hidden="true">fit</span>
          <LogoMark color={s.logoColor || DEFAULT_LOGO} />
        </div>
        <div className="top-right">
          <button className="sync-btn" onClick={() => setSettings(true)} aria-label={`Settings. ${syncLabel}`}>
            <span className={`sync-dot s-${sync.state}`} aria-hidden="true" />
            <span className="sync-text">{syncLabel}</span>
            <Icon name="settings" />
          </button>
        </div>
      </header>

      {s.sample && (
        <div className="banner">
          <span>You’re looking at sample data.</span>
          <button className="mini" onClick={clearSample}>Clear it</button>
        </div>
      )}

      <div className="pager app-pager" ref={pager}>
        <main className={`view${enter ? (enter > 0 ? ' enter-next' : ' enter-prev') : ''}`} key={tab}>
          <View />
        </main>
      </div>
      </div>
      </div>

      <div className="clock-shade" aria-hidden="true" />
      <RestBar />

      <div className="tabbar">
        <nav className="tabs" aria-label="Sections">
          {TABS.map((t) => (
            <button key={t.id} className="tab" aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)} aria-label={t.label}>
              <Icon name={t.id} size={22} />
              <span className="tab-l">{t.label}</span>
              {t.id === 'train' && live && <i className="tab-live" aria-label="Workout in progress" />}
            </button>
          ))}
        </nav>
        <button className="fab" onClick={() => quickLog('protein')} aria-label="Log protein, weight or cardio">
          <Icon name="plus" size={28} />
        </button>
      </div>

      {sheet && sheet.type === 'quick' && <QuickLog key={sheet.key} tab={sheet.preset} onClose={closeSheet} />}
      {sheet && sheet.type === 'session' && <SessionSheet key={sheet.key} id={sheet.id} sessions={sessions} onClose={closeSheet} />}
      {sheet && sheet.type === 'exercise' && <ExerciseSheet key={sheet.key} exId={sheet.id} onClose={closeSheet} />}
      {sheet && sheet.type === 'summary' && <SummarySheet key={sheet.key} result={sheet.preset} onClose={closeSheet} />}
      {sheet && sheet.type === 'vert' && <VertSheet key={sheet.key} onClose={closeSheet} />}
      <Suspense fallback={null}>{settings && <SettingsSheet onClose={() => setSettings(false)} />}</Suspense>
      <Toaster />
      {isNative && <WidgetFeed />}
    </div>
  );
}

/** The rest timer, docked above the tab bar while it runs. */
function RestBar() {
  const r = useRest();
  if (!r) return null;
  return (
    <div className={`rest-bar${r.left <= 10 ? ' ending' : ''}`} role="timer" aria-live="off">
      <div className="rest-fill" style={{ transform: `scaleX(${Math.min(1, r.p)})` }} aria-hidden="true" />
      <div className="rest-main">
        <b className="rest-clock">{clock(r.left)}</b>
        <span className="rest-next">{r.next ? `Next: ${r.next}` : 'Rest'}</span>
      </div>
      <button className="mini" onClick={() => addRest(30)}>+30s</button>
      <button className="mini" onClick={stopRest} aria-label="Skip rest"><Icon name="skip" size={14} /></button>
    </div>
  );
}
