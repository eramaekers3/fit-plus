// The iPhone app's widgets: tells them your next lift and how the week is going, whenever it changes.
// ios/Shared/FitWidgets.swift is the other half. Only mounted in the iPhone app (App.jsx).
import { useEffect, useMemo } from 'react';
import { useKind, useSettings } from '../store.js';
import { useCardio, useOpenSession, useSessions } from './data.js';
import { done, nextDay, prescribe } from './engine.js';
import { addDays, todayISO, weekStart } from './dates.js';
import { DAYS, dayLabel, isQuick } from './program.js';
import { useWorkoutLength } from './pace.js';
import { tell } from './native.js';

const plan = (it) => {
  const reps = `${it.sets} × ${Math.round(Number(it.reps) || 0)}${it.unit === 'm' ? ' m' : ''}`;
  return it.kind !== 'jump' && Number(it.w) > 0 ? `${reps} · ${it.w}` : reps;
};

/** What the widgets show. Pure, so it can be checked outside the app. */
export function snapshot({ today, sessions, cardio, weekplan, open, items, day, mins, nd, accent }) {
  const ws = weekStart(today);
  const planned = (weekplan && weekplan.days) || {};
  return {
    accent: accent || null,
    live: !!open,
    done: nd.count,
    total: nd.total,
    next: day && items ? { title: dayLabel(day), short: (DAYS[day] || {}).short || dayLabel(day), mins: open ? '' : mins, items: items.filter((it) => !it.skipped).map((it) => ({ name: it.name, plan: plan(it) })) } : null,
    days: Array.from({ length: 7 }, (_, i) => {
      const date = addDays(ws, i);
      const did = [...done(sessions).filter((s) => s.date === date).map(() => 'lift'), ...cardio.filter((c) => c.date === date).map((c) => c.type)];
      const lifted = did.includes('lift');
      return { date, done: did, plan: date < today ? [] : (planned[date] || []).filter((p) => !(lifted && p.type === 'lift')).map((p) => ({ type: p.type, label: p.label, start: p.start ?? null })) };
    }),
  };
}

export default function WidgetFeed() {
  const s = useSettings();
  const sessions = useSessions();
  const cardio = useCardio();
  const plans = useKind('weekplan');
  const open = useOpenSession();
  const today = todayISO();
  const nd = useMemo(() => nextDay(sessions, today, s), [sessions, today, s]);
  const day = open ? open.day : nd.next;
  const preview = useMemo(() => (!open && day ? prescribe({ day, date: today, sessions, settings: s, home: s.where === 'home' }) : null), [open, day, today, sessions, s]);
  const items = open ? open.items || [] : preview && preview.items;
  const mins = useWorkoutLength(open ? null : items, isQuick(null, s));
  const snap = JSON.stringify(snapshot({ today, sessions, cardio, weekplan: plans.find((p) => p.ws === weekStart(today)), open, items, day, mins, nd, accent: s.accent }));
  useEffect(() => {
    const t = setTimeout(() => tell('widget.set', { snap: JSON.parse(snap) }), 600); // let a burst of changes settle
    return () => clearTimeout(t);
  }, [snap]);
  return null;
}
