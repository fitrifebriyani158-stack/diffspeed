// A faster drop-in for makefun-diff 1.0.0: identical output, lower CPU time.
//
// Same rule as the house baseline's vendor/makefun-diff/index.js (make.fun's own MIT line
// diff, derived from jsdiff 9.0.0): common prefix, then the common suffix of what is left,
// then Myers's greedy search with make.fun's tie-break (the deletion when both candidates
// reach one point), following every run of equal lines as far as it goes, then the same
// patch assembly (3 context lines, change runs at most 6 kept lines apart sharing a hunk).
//
// Where it is faster: lines become integers through one Map (the hot comparisons are word
// compares, not string compares), the search keeps each depth's furthest-reaching points in
// a flat Int32Array row (no per-step objects), and the edit runs are reconstructed by
// walking the rows back, re-deriving each step's choice from the same values the forward
// pass compared.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

// ---------------------------------------------------------------- Myers's search, on integer line ids
//
// rows[d] holds, for every diagonal k with |k| <= d (k step 2), the furthest old-text
// position x reachable with d edits along k; -2 marks "no state on this diagonal". The slot
// for diagonal k at depth d is row[k + d], so in the previous row diagonal k - 1 sits at
// index k + d - 2 and diagonal k + 1 at index k + d.

const NONE = -2;

function editRuns(aIds, bIds) {
  const oldLen = aIds.length;
  const newLen = bIds.length;
  const maxEdit = oldLen + newLen;
  const rows = new Array(maxEdit + 1);
  let kFinal = 0;
  let xFinal = 0;

  // the root: the run of equal lines from the very start
  {
    const row = new Int32Array(1).fill(NONE);
    rows[0] = row;
    let oldPos = -1;
    let newPos = -1;
    while (oldPos + 1 < oldLen && newPos + 1 < newLen && aIds[oldPos + 1] === bIds[newPos + 1]) { oldPos++; newPos++; }
    row[0] = oldPos;
    if (oldPos + 1 >= oldLen && newPos + 1 >= newLen) return runsFrom(0, 0, oldPos);
  }
  for (let d = 1; d <= maxEdit; d++) {
    const prev = rows[d - 1];
    const row = new Int32Array(2 * d + 1).fill(NONE);
    rows[d] = row;
    let done = false;
    // edges first: k = -d has no deletion parent, k = d has no insertion parent
    {
      const a = prev[0];
      if (a !== NONE && a + d < newLen) {
        let oldPos = a;
        let newPos = a + d;
        while (oldPos + 1 < oldLen && newPos + 1 < newLen && aIds[oldPos + 1] === bIds[newPos + 1]) { oldPos++; newPos++; }
        row[0] = oldPos;
        if (oldPos + 1 >= oldLen && newPos + 1 >= newLen) { done = true; kFinal = -d; xFinal = oldPos; }
      }
    }
    if (!done) {
      for (let k = -d + 2; k <= d - 2; k += 2) {
        const base = k + d;
        const r = prev[base - 2];
        const a = prev[base];
        const canRemove = r !== NONE && r + 1 < oldLen;
        const canAdd = a !== NONE && a - k < newLen;
        if (!canRemove && !canAdd) continue;
        // make.fun's tie-break: the candidate further into the old text, the deletion on a tie
        const byDeletion = canRemove ? r + 1 : -2;
        const byInsertion = canAdd ? a : -2;
        let oldPos = byDeletion >= byInsertion ? byDeletion : byInsertion;
        let newPos = oldPos - k;
        while (oldPos + 1 < oldLen && newPos + 1 < newLen && aIds[oldPos + 1] === bIds[newPos + 1]) { oldPos++; newPos++; }
        row[base] = oldPos;
        if (oldPos + 1 >= oldLen && newPos + 1 >= newLen) { done = true; kFinal = k; xFinal = oldPos; break; }
      }
    }
    if (!done) {
      const r = prev[2 * (d - 1)];
      if (r !== NONE && r + 1 < oldLen) {
        let oldPos = r + 1;
        let newPos = oldPos - d;
        while (oldPos + 1 < oldLen && newPos + 1 < newLen && aIds[oldPos + 1] === bIds[newPos + 1]) { oldPos++; newPos++; }
        row[2 * d] = oldPos;
        if (oldPos + 1 >= oldLen && newPos + 1 >= newLen) { done = true; kFinal = d; xFinal = oldPos; }
      }
    }
    if (done) return runsFrom(d, kFinal, xFinal);
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');

  // ---- the edit runs, walked back through the stored rows
  function runsFrom(dFinal, kFinal, xFinal) {
    const runs = [];
    const pushKeep = (count) => { if (count > 0) runs.push({ kind: KEEP, count }); };
    const pushMove = (kind) => {
      const lastRun = runs.length - 1;
      if (lastRun >= 0 && runs[lastRun].kind === kind) runs[lastRun].count++;
      else runs.push({ kind, count: 1 });
    };
    // walk back: at (d, k) the state's furthest x; the parent is (d-1, k-1) on a deletion
    // or (d-1, k+1) on an insertion, chosen by the same comparison the forward pass made.
    // The keep (the move's trailing run of equal lines) is pushed before the move so the
    // final reverse puts each keep after its move.
    let x = xFinal;
    let k = kFinal;
    for (let d = dFinal; d > 0; d--) {
      const prev = rows[d - 1];
      const r = k + d - 2 >= 0 ? prev[k + d - 2] : NONE;
      const a = k + d <= 2 * (d - 1) ? prev[k + d] : NONE;
      const canRemove = r !== NONE && r + 1 < oldLen;
      const canAdd = a !== NONE && a - k < newLen;
      const byDeletion = canRemove ? r + 1 : -2;
      const byInsertion = canAdd ? a : -2;
      const from = byDeletion >= byInsertion ? byDeletion : byInsertion;
      const kind = byDeletion >= byInsertion ? DELETE : INSERT;
      pushKeep(x - from);
      pushMove(kind);
      x = kind === DELETE ? r : a;
      k = k + (kind === DELETE ? -1 : 1);
    }
    // the root's equal run
    pushKeep(x + 1);
    runs.reverse();
    return runs;
  }
}

// ---------------------------------------------------------------- the patch (the reference's own assembly)

function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // integer ids: equal lines share one id (same code units), so the search compares words
  const ids = new Map();
  const idOf = (line) => {
    let v = ids.get(line);
    if (v === undefined) { v = ids.size; ids.set(line, v); }
    return v;
  };
  const aIds = new Int32Array(n);
  for (let i = 0; i < n; i++) aIds[i] = idOf(a[i]);
  const bIds = new Int32Array(m);
  for (let i = 0; i < m; i++) bIds[i] = idOf(b[i]);

  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
