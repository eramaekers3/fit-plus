import { Fragment } from 'react';
import { useSettings } from '../store.js';
import { PHASES, EXERCISES, dayLabel, exName } from '../lib/program.js';
import { weekInfo } from '../lib/engine.js';
import { todayISO } from '../lib/dates.js';
import { daySlots, changeSets, toggleLink, clearEdits, hasEdits } from '../lib/dayedits.js';
import { haptic } from '../lib/haptics.js';
import { Icon, Sheet } from './ui.jsx';

/** Change a program day for good: sets for each exercise, and which neighbors are a superset. */
export default function DayEditor({ day, onClose }) {
  const s = useSettings();
  const phase = weekInfo(todayISO(), s.programStart).phase || PHASES[1];
  const slots = daySlots(day, s, phase);
  const name = (ex) => exName((s.swaps || {})[ex] || ex);
  return (
    <Sheet title={`Edit ${dayLabel(day)}`} onClose={onClose}>
      <p className="sheet-sub">Changes every {dayLabel(day)} from now on. Tap the link between two exercises to make or split a superset.</p>
      <ol className="de-list">
        {slots.map((x, i) => {
          const next = slots[i + 1];
          const linked = !!(next && x.ss && x.ss === next.ss);
          return (
            <Fragment key={x.ex}>
              <li className={x.ss ? 'in-ss' : ''}>
                <span className="de-name">{name(x.ex)}<small>{x.ss ? `Superset ${x.ss}` : x.main ? 'Main lift' : EXERCISES[x.ex].kind === 'jump' ? 'Jump' : ''}</small></span>
                <SetCount n={x.sets} name={name(x.ex)} min={1} onChange={(by) => changeSets(s, day, x.ex, by)} />
              </li>
              {next && (
                <li className="de-join">
                  <button className={linked ? 'on' : ''} aria-pressed={linked} onClick={() => { toggleLink(s, day, slots, i); haptic('tick'); }} aria-label={`${linked ? 'Split' : 'Superset'} ${name(x.ex)} and ${name(next.ex)}`}>
                    <Icon name="link" size={15} /> {linked ? 'Superset' : ''}
                  </button>
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
      {phase.deload && <p className="muted small">This is a deload week, so today’s workout still does about half of these.</p>}
      <div className="btn-row">
        <button className="btn" onClick={onClose}>Done</button>
        {hasEdits(s, day) && <button className="btn ghost" onClick={() => clearEdits(s, day)}>Back to the original</button>}
      </div>
    </Sheet>
  );
}

/** − 3 sets + */
export function SetCount({ n, name, min = 1, onChange }) {
  const go = (by) => {
    onChange(by);
    haptic('tick');
  };
  return (
    <span className="set-ct" role="group" aria-label={`Sets of ${name}`}>
      <button onClick={() => go(-1)} disabled={n <= min} aria-label={`One set fewer of ${name}`}><Icon name="minus" size={16} /></button>
      <b>{n}<small> set{n === 1 ? '' : 's'}</small></b>
      <button onClick={() => go(1)} disabled={n >= 12} aria-label={`One more set of ${name}`}><Icon name="plus" size={16} /></button>
    </span>
  );
}
