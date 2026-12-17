// A workout drawn as its sets: one mark per set, grouped by exercise, taller for the main lift.
// Before you start it shows what's coming; during the workout the marks light up as you log.
import { useSkin } from '../lib/theme.js';

const KIND = { main: 'a main lift', jump: 'jumps', acc: 'accessory work' };

const marks = (items) =>
  items
    .filter((it) => !it.skipped)
    .map((it) => ({ key: it.key, name: it.name, kind: it.kind, sets: Math.max(it.sets, (it.log || []).length), done: (it.log || []).length }));

/** Mist: upright bars along the bottom of the card. */
export function SetBars({ items, live = false }) {
  const list = marks(items);
  return (
    <div className={`sb${live ? ' live' : ''}`} role="img" aria-label={label(list, live)}>
      {list.map((x) => (
        <span key={x.key} className={`sb-x k-${x.kind}`} style={{ flexGrow: x.sets }}>
          {Array.from({ length: x.sets }, (_, i) => <i key={i} className={i < x.done ? 'on' : ''} />)}
        </span>
      ))}
    </div>
  );
}

/** Glow: the same marks around a dial, with the words inside it. */
export function SetDial({ items, live = false, children }) {
  const list = marks(items);
  const gap = 0.9; // extra space between exercises, in marks
  const n = list.reduce((t, x) => t + x.sets, 0) + gap * Math.max(0, list.length - 1);
  const CX = 170, CY = 168;
  let at = 0;
  const lines = [];
  for (const x of list) {
    for (let i = 0; i < x.sets; i++, at++) {
      const a = Math.PI * (1 - (at + 0.5) / n);
      const [r0, r1] = x.kind === 'main' ? [130, 160] : [138, 153];
      lines.push(
        <line
          key={`${x.key}-${i}`} className={`k-${x.kind}${i < x.done ? ' on' : ''}`}
          x1={CX + r0 * Math.cos(a)} y1={CY - r0 * Math.sin(a)} x2={CX + r1 * Math.cos(a)} y2={CY - r1 * Math.sin(a)}
        />
      );
    }
    at += gap;
  }
  return (
    <div className={`sd${live ? ' live' : ''}`}>
      <svg viewBox="0 0 340 176" role="img" aria-label={label(list, live)}>{lines}</svg>
      <div className="sd-in">{children}</div>
    </div>
  );
}

const label = (list, live) => {
  const total = list.reduce((t, x) => t + x.sets, 0);
  return live ? `${list.reduce((t, x) => t + x.done, 0)} of ${total} sets done` : `${total} sets: ${list.map((x) => `${x.sets} of ${x.name} (${KIND[x.kind] || 'work'})`).join(', ')}`;
};

/** Whichever one fits the look. */
export function WorkoutShape({ items, live, children }) {
  const skin = useSkin();
  if (skin === 'glow') return <SetDial items={items} live={live}>{children}</SetDial>;
  return <><div className="ws-text">{children}</div><SetBars items={items} live={live} /></>;
}
