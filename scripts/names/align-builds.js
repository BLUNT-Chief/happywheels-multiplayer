'use strict';
// Dev tool: works out which names a Happy Wheels update renamed, from two dumps made with
// dump-build.js (one of a build with the original names, one of the renamed build).
//   node scripts/names/align-builds.js old.json new.json [out.json]
//   (several dumps of one build, say in the menu and in a level: old-menu.json,old-level.json)
//
// The renaming is global and one-to-one (every use of a name becomes the same new name), and it
// leaves everything else alone, so the two builds have the same classes with the same members in
// the same order. Member lists are lined up around the names both builds share ("anchors"); a
// stretch between two anchors that has the same length in both builds pairs up position by position.
// Instance fields are paired the same way, and the classes of their values pair up the classes that
// aren't exported. Every pair is a vote; a name is only accepted when its votes agree.

const fs = require('node:fs');

const [oldFile, newFile, outFile] = process.argv.slice(2);
if (!oldFile || !newFile) { console.error('usage: align-builds.js old.json new.json [out.json]'); process.exit(2); }
/** Reads one or more dumps of the same build (comma-separated) and merges their instance shapes. */
function load(files) {
  const out = {};
  files.split(',').forEach((f, fi) => {
    // Classes nothing exports are numbered per dump: keep each dump's apart.
    const fix = (ref) => (typeof ref === 'string' && ref.startsWith('anon') ? `anon${fi}.${ref.slice(4)}` : ref);
    const fixType = (t) => t.replace(/^(inst|class):(.*)$/, (m, kind, ref) => `${kind}:${fix(ref)}`);
    const raw = JSON.parse(fs.readFileSync(f, 'utf8')).classes;
    const classes = {};
    for (const [ref, c] of Object.entries(raw)) {
      c.parent = fix(c.parent);
      for (const v of c.inst) v.types = v.types.map(fixType);
      if (c.statTypes) c.statTypes = c.statTypes.map(fixType);
      classes[fix(ref)] = c;
    }
    for (const [ref, c] of Object.entries(classes)) {
      const have = out[ref];
      if (!have) { out[ref] = c; continue; }
      for (const v of c.inst) if (!have.inst.some((x) => x.keys.join() === v.keys.join())) have.inst.push(v);
    }
  });
  return out;
}
const OLD = load(oldFile);
const NEW = load(newFile);

const votes = new Map(); // original -> Map(renamed -> count)
const vote = (o, n, w = 1) => {
  if (o === n) return;
  let m = votes.get(o);
  if (!m) votes.set(o, (m = new Map()));
  m.set(n, (m.get(n) || 0) + w);
};
const isRenamed = (n) => typeof n === 'string' && n.startsWith('$$');

/** Lines two name lists up around the names they share: { anchors, pairs: [[i, j], ...] }. */
function alignIdx(a, b) {
  // Longest common subsequence of names present in both lists (shared names keep their place).
  const inB = new Set(b);
  const A = a.map((x, i) => [x, i]).filter(([x]) => inB.has(x) && !isRenamed(x));
  const inA = new Set(a);
  const B = b.map((x, i) => [x, i]).filter(([x]) => inA.has(x) && !isRenamed(x));
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i][0] === B[j][0] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const anchors = [[-1, -1]];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (A[i][0] === B[j][0]) { anchors.push([A[i][1], B[j][1]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  anchors.push([a.length, b.length]);
  const pairs = [];
  const gaps = []; // stretches of different lengths: something was added or removed there
  for (let k = 0; k + 1 < anchors.length; k++) {
    const [a0, b0] = anchors[k], [a1, b1] = anchors[k + 1];
    if (a1 - a0 !== b1 - b0) { gaps.push([a0 + 1, a1, b0 + 1, b1]); continue; }
    for (let t = 1; t < a1 - a0; t++) pairs.push([a0 + t, b0 + t]);
  }
  return { anchors: anchors.length - 2, pairs, gaps };
}

/**
 * For a stretch where one build has a few more entries: every way of picking which entries are the
 * extra ones that leaves each remaining pair with the same kind of value, and only the pairs all of
 * those ways agree on.
 */
function gapPairs([a0, a1, b0, b1], same) {
  const la = a1 - a0, lb = b1 - b0;
  const d = Math.abs(la - lb);
  if (!la || !lb || d > 3 || Math.max(la, lb) > 14) return [];
  const long = Math.max(la, lb);
  let common = null;
  const pick = (start, left, skip) => {
    if (left === 0) {
      const ps = [];
      for (let i = 0, j = 0; i < long; i++) {
        if (skip.includes(i)) continue;
        const [x, y] = la > lb ? [a0 + i, b0 + j] : [a0 + j, b0 + i];
        if (!same(x, y)) return;
        ps.push(`${x},${y}`);
        j++;
      }
      common = common ? common.filter((p) => ps.includes(p)) : ps;
      return;
    }
    for (let i = start; i < long; i++) pick(i + 1, left - 1, [...skip, i]);
  };
  pick(0, d, []);
  return (common || []).map((p) => p.split(',').map(Number));
}
const align = (a, b) => alignIdx(a, b).pairs.map(([i, j]) => [a[i], b[j]]);

/**
 * How well two member lists match, or null if they can't be the same class: lists of about the same
 * length that line up around their shared names, where every other position pairs an original name
 * with a renamed one (taking the same number of arguments, for methods).
 */
function listScore(a, b, ar, br) {
  if (!a.length && !b.length) return { anchors: 0, paired: 0 };
  if (Math.abs(a.length - b.length) > Math.max(2, Math.round(0.15 * Math.max(a.length, b.length)))) return null;
  const { anchors, pairs, gaps } = alignIdx(a, b);
  for (const [i, j] of pairs) {
    if (!isRenamed(b[j])) return null;
    if (ar && String(ar[i]) !== String(br[j])) return null;
  }
  // Stretches where one side has a few more entries still count up to the shorter side.
  const inGaps = gaps.reduce((n, [a0, a1, b0, b1]) => n + Math.min(a1 - a0, b1 - b0), 0);
  if (anchors + pairs.length + inGaps < 0.75 * Math.max(a.length, b.length)) return null;
  return { anchors, paired: pairs.length };
}

// ---- classes --------------------------------------------------------------------------------------
const classPairs = new Map(); // old ref -> new ref
const pending = [];
const pairedBy = new Map(); // old ref -> how it was paired (for checking the result)
let pairing = 'shape';
const pairClass = (o, n) => {
  if (!OLD[o] || !NEW[n] || classPairs.has(o)) return;
  // Paired through a field or a parent: their member lists must still be able to be the same class
  // (a field can hold different things at different times, e.g. PIXI's parent).
  if (pairing !== 'shape' && !compatible(OLD[o], NEW[n])) return;
  classPairs.set(o, n);
  pairedBy.set(o, pairing);
  pending.push([o, n]);
};
// Module ids and export names change from build to build, so classes pair up by shape: members and
// statics that line up (see listScore), with the same number of constructor arguments counting in
// favour. A class only pairs if exactly one class fits it best, both ways round.
function compatible(co, cn) {
  if (!co.own.length && !cn.own.length && !co.statics.length && !cn.statics.length) return co.len === cn.len;
  return !!listScore(co.own, cn.own, co.arity, cn.arity) && !!listScore(co.statics, cn.statics);
}
function similarity(co, cn) {
  const o = listScore(co.own, cn.own, co.arity, cn.arity);
  if (!o) return null;
  const s = listScore(co.statics, cn.statics);
  if (!s) return null;
  const anchors = o.anchors + s.anchors;
  const paired = o.paired + s.paired;
  // Nothing but renamed names to go on is too weak to tell small classes apart.
  if (!anchors && paired < 3) return null;
  return anchors * 2 + paired + (co.len === cn.len ? 1 : 0);
}
{
  const olds = Object.entries(OLD).filter(([ref, c]) => !ref.startsWith('anon') && (c.own.length || c.statics.length));
  const best = new Map(); // old ref -> [score, new ref, ambiguous]
  for (const [ref, cn] of Object.entries(NEW)) {
    if (ref.startsWith('anon') || (!cn.own.length && !cn.statics.length)) continue;
    let top = -1, pick = null, tie = false;
    for (const [o, co] of olds) {
      if (Math.abs(co.own.length - cn.own.length) > 6 || Math.abs(co.statics.length - cn.statics.length) > 6) continue;
      const sc = similarity(co, cn);
      if (sc == null) continue;
      if (sc > top) { top = sc; pick = o; tie = false; } else if (sc === top) tie = true;
    }
    if (!pick || tie) continue;
    const prev = best.get(pick);
    if (!prev || top > prev[0]) best.set(pick, [top, ref, false]);
    else if (top === prev[0]) prev[2] = true; // two new classes fit the same old one equally well
  }
  for (const [o, [, n, ambiguous]] of best) if (!ambiguous) pairClass(o, n);
}

const typeClass = (t) => (typeof t === 'string' && (t.startsWith('inst:') || t.startsWith('class:')) ? t.slice(t.indexOf(':') + 1) : null);
let fieldPairs = 0;
while (pending.length) {
  const [o, n] = pending.shift();
  const co = OLD[o], cn = NEW[n];
  pairing = `parent of ${o}`;
  if (co.parent && cn.parent) pairClass(co.parent, cn.parent);
  pairing = `field of ${o}`;
  // Members and statics: shared by every instance, so a strong vote.
  // A plain name opposite a different one, or a method opposite one with a different number of
  // arguments: this class changed there, so its list can't be trusted.
  const kind = (t) => String(t).split(':')[0];
  for (const [a, b, ta, tb] of [[co.own, cn.own, co.arity, cn.arity], [co.statics, cn.statics, co.statTypes, cn.statTypes]]) {
    const { pairs, gaps } = alignIdx(a, b);
    if (pairs.some(([i, j]) => !isRenamed(b[j]) || (ta && tb && kind(ta[i]) !== kind(tb[j])))) continue;
    for (const [i, j] of pairs) vote(a[i], b[j], 3);
    if (ta && tb) {
      const same = (i, j) => isRenamed(b[j]) && !isRenamed(a[i]) && String(ta[i]) !== 'undefined' && kind(ta[i]) === kind(tb[j]);
      for (const g of gaps) for (const [i, j] of gapPairs(g, same)) { vote(a[i], b[j], 2); pairs.push([i, j]); }
    }
    // Statics holding instances (Box2D keeps shared scratch objects there) pair up their classes.
    if (ta === co.statTypes && ta && tb) {
      for (const [i, j] of pairs) { const x = typeClass(ta[i]), y = typeClass(tb[j]); if (x && y) pairClass(x, y); }
      a.forEach((nm, i) => { const j = b.indexOf(nm); if (j < 0 || isRenamed(nm)) return; const x = typeClass(ta[i]), y = typeClass(tb[j]); if (x && y) pairClass(x, y); });
    }
  }
  // Getters that pair up (same name, or paired by position): the fields they read pair up too.
  if (co.reads && cn.reads) {
    const { pairs: own } = alignIdx(co.own, cn.own);
    const both = [...own];
    co.own.forEach((nm, i) => { const j = cn.own.indexOf(nm); if (j >= 0) both.push([i, j]); });
    for (const [i, j] of both) {
      const ra = co.reads[i], rb = cn.reads[j];
      if (!ra || !rb || ra.length !== rb.length) continue;
      ra.forEach((x, k) => { if (!isRenamed(x) && isRenamed(rb[k])) vote(x, rb[k], 2); });
    }
  }
  // Instance fields: every pair of variants with about the same number of fields (an update can add
  // one), lined up like member lists, uneven stretches settled by the kinds of their values.
  for (const vo of co.inst) {
    for (const vn of cn.inst) {
      if (Math.abs(vo.keys.length - vn.keys.length) > 3) continue;
      const { anchors, pairs, gaps } = alignIdx(vo.keys, vn.keys);
      // Two different shapes of the same class (fields set conditionally) can line up by accident:
      // a real match only ever pairs an original name with a renamed one, holding the same kind of value.
      const fits = (i, j) => !isRenamed(vo.keys[i]) && isRenamed(vn.keys[j]) && kind(vo.types[i]) === kind(vn.types[j]);
      if (pairs.some(([i, j]) => !fits(i, j))) continue;
      const all = [...pairs];
      for (const g of gaps) all.push(...gapPairs(g, fits));
      if (anchors + all.length < Math.min(vo.keys.length, vn.keys.length) - 3) continue;
      for (const [i, j] of all) {
        const x = vo.keys[i], y = vn.keys[j];
        vote(x, y, 1);
        fieldPairs++;
        const ti = typeClass(vo.types[i]);
        const tn = typeClass(vn.types[j]);
        if (ti && tn) pairClass(ti, tn);
      }
      // Shared field names whose values are instances also pair up their classes.
      const idx = new Map(vn.keys.map((k, i) => [k, i]));
      vo.keys.forEach((k, i) => {
        if (!idx.has(k)) return;
        const ti = typeClass(vo.types[i]);
        const tn = typeClass(vn.types[idx.get(k)]);
        if (ti && tn) pairClass(ti, tn);
      });
    }
  }
}

// ---- decide ---------------------------------------------------------------------------------------
const names = {};
const conflicts = [];
const taken = new Map(); // renamed -> original
const ranked = [...votes.entries()].map(([o, m]) => {
  const opts = [...m.entries()].sort((x, y) => y[1] - x[1]);
  return { o, opts, total: opts.reduce((s, x) => s + x[1], 0) };
}).sort((x, y) => y.total - x.total);
for (const { o, opts, total } of ranked) {
  const [best, w] = opts[0];
  if (!isRenamed(best)) { if (opts.length > 1 || w > 0) conflicts.push({ original: o, why: 'paired with a different plain name', opts }); continue; }
  if (w < total * 0.8) { conflicts.push({ original: o, why: 'votes disagree', opts }); continue; }
  if (taken.has(best)) { conflicts.push({ original: o, why: `${best} already belongs to ${taken.get(best)}`, opts }); continue; }
  taken.set(best, o);
  names[o] = best;
}
const sorted = Object.fromEntries(Object.entries(names).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const result = { classesPaired: classPairs.size, fieldPairs, names: sorted, conflicts, pairs: Object.fromEntries(classPairs), pairedBy: Object.fromEntries(pairedBy) };
const json = JSON.stringify(result, null, 1);
if (outFile) fs.writeFileSync(outFile, json);
console.log(`classes paired: ${classPairs.size}, renamed names found: ${Object.keys(sorted).length}, conflicts: ${conflicts.length}`);
if (!outFile) console.log(json);
