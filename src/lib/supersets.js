// Supersets are exercises that share a letter (item.ss). These work on a workout's items and on a
// program day's slots alike: anything with an `ss`.

/** The first letter no superset is using. */
export const freeLetter = (list) => {
  const used = new Set(list.map((x) => x.ss).filter(Boolean));
  return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((l) => !used.has(l)) || 'Z';
};

/** An exercise left alone isn't a superset, and the ones in a superset sit together (after its first). */
export function tidy(list) {
  const size = {};
  for (const x of list) if (x.ss) size[x.ss] = (size[x.ss] || 0) + 1;
  const clean = list.map((x) => (x.ss && size[x.ss] < 2 ? { ...x, ss: null } : x));
  const out = [];
  const placed = new Set();
  for (const x of clean) {
    if (!x.ss) out.push(x);
    else if (!placed.has(x.ss)) {
      placed.add(x.ss);
      out.push(...clean.filter((y) => y.ss === x.ss));
    }
  }
  return out;
}

/** Tidies, and letters the supersets A, B, C… in order. For after a change. */
export function reletter(list) {
  const names = {};
  return tidy(list).map((x) => (x.ss ? { ...x, ss: (names[x.ss] ??= String.fromCharCode(65 + Object.keys(names).length)) } : x));
}

/** Puts a in a superset with b, joining b's if it's already in one. */
export function link(list, isA, isB) {
  const b = list.find(isB);
  const ss = b.ss || freeLetter(list);
  return reletter(list.map((x) => (isA(x) || isB(x) ? { ...x, ss } : x)));
}

/** Takes one exercise out of its superset. */
export const unlink = (list, isA) => reletter(list.map((x) => (isA(x) ? { ...x, ss: null } : x)));

/**
 * Which set comes next in a superset: the first exercise with the fewest sets done that still has some left.
 * Null when the superset is finished.
 */
export function nextInSuperset(list, ss) {
  const left = list.filter((x) => x.ss === ss && !x.skipped && (x.log || []).length < x.sets);
  return left.reduce((a, x) => (!a || (x.log || []).length < (a.log || []).length ? x : a), null);
}
