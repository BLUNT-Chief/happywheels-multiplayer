// Dev tool, evaluated inside the game page through the dev bridge (never shipped):
//   node scripts/dev-eval.js scripts/names/dump-build.js > old-or-new.json
// Records the shape of every class the game's webpack modules export (prototype and static member
// names, in definition order) and, for every class instance reachable from those statics, the
// instance's own field names (in assignment order) with the type of each value.
// Two dumps of builds that differ only in member names line up position by position; see
// align-builds.js.
const D = window.__hwmpDev || (window.__hwmp && { libs: window.__hwmp.libs });
if (!D || !D.libs || !D.libs.modules) throw new Error('dev hooks not available');
const extraRoots = (window.__hwmpDumpRoots || []).filter(Boolean);

const SKIP_STATIC = new Set(['length', 'name', 'prototype', 'arguments', 'caller']);
const classRef = new Map(); // class function -> stable id
const classes = {};
let anon = 0;

for (const [id, mod] of D.libs.modules) {
  const exp = mod && mod.exports;
  if (!exp || (typeof exp !== 'object' && typeof exp !== 'function')) continue;
  let keys;
  try { keys = Object.keys(exp); } catch { continue; }
  const entries = keys.map((k) => { try { return [k, exp[k]]; } catch { return [k, null]; } });
  if (typeof exp === 'function') entries.push(['.', exp]);
  for (const [k, v] of entries) {
    if (typeof v === 'function' && v.prototype && !classRef.has(v)) classRef.set(v, `${id}/${k}`);
  }
}

function refOf(fn) {
  if (!classRef.has(fn)) classRef.set(fn, `anon${anon++}:${fn.name || ''}`);
  return classRef.get(fn);
}

// The mod's own additions are not part of the game: its wrappers stand for the function they wrap,
// and the names it adds (markers, aliases) are left out.
const unwrap = (f) => (typeof f === 'function' && f.__hwmpOrig ? unwrap(f.__hwmpOrig) : f);
const isAlias = (d) => !!(d && d.get && d.get.__hwmpAlias);
const ours = (n) => n.startsWith('__hwmp');

/** The names a getter reads from `this`, run on a stand-in object that records them (first 3). */
function getterReads(get, proto) {
  const out = [];
  const probe = new Proxy(Object.create(proto), {
    get(t, k) { if (typeof k === 'string' && out.length < 3) out.push(k); return undefined; },
    set() { return true; },
    has() { return false; },
  });
  try { get.call(probe); } catch {}
  return out;
}

function describeClass(fn) {
  const ref = refOf(fn);
  if (classes[ref]) return classes[ref];
  const P = fn.prototype;
  const own = [];
  const arity = [];
  for (const n of Object.getOwnPropertyNames(P)) {
    if (n === 'constructor' || ours(n)) continue;
    const d = Object.getOwnPropertyDescriptor(P, n);
    if (isAlias(d)) continue;
    own.push(n);
    arity.push(d && typeof d.value === 'function' ? unwrap(d.value).length : d && (d.get || d.set) ? 'acc' : 'val');
  }
  const statics = Object.getOwnPropertyNames(fn).filter((n) => !SKIP_STATIC.has(n) && !ours(n) && !isAlias(Object.getOwnPropertyDescriptor(fn, n)));
  const parentFn = Object.getPrototypeOf(P) && Object.getPrototypeOf(P).constructor;
  const statTypes = statics.map((n) => { try { return typeOf(fn[n]); } catch { return '?'; } });
  // What each getter reads from `this`: a getter that kept its name pairs up its backing field
  // (get levelVersion() { return this._levelVersion }) between builds.
  const reads = own.map((n) => {
    const d = Object.getOwnPropertyDescriptor(P, n);
    return d && d.get ? getterReads(d.get, P) : null;
  });
  const c = classes[ref] = { own, arity, reads, statics, statTypes, len: fn.length, src: Function.prototype.toString.call(fn).length, parent: null, inst: [] };
  if (parentFn && parentFn !== Object && parentFn.prototype) c.parent = describeClass(parentFn) && refOf(parentFn);
  return c;
}
for (const fn of [...classRef.keys()]) describeClass(fn);

// ---- instances --------------------------------------------------------------------------------
const isDom = (o) => (typeof Node !== 'undefined' && o instanceof Node) || o === window || (typeof Event !== 'undefined' && o instanceof Event);
function typeOf(v) {
  if (v === null) return 'null';
  const t = typeof v;
  if (t === 'function') return v.prototype && classRef.has(v) ? `class:${classRef.get(v)}` : 'fn';
  if (t !== 'object') return t;
  if (Array.isArray(v)) return 'array';
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return 'bytes';
  if (v instanceof Map) return 'map';
  if (v instanceof Set) return 'set';
  const ctor = Object.getPrototypeOf(v) && Object.getPrototypeOf(v).constructor;
  if (!ctor || ctor === Object) return 'object';
  return ctor.prototype ? `inst:${refOf(ctor)}` : 'object';
}

const seen = new WeakSet();
const queue = [];
const enqueue = (v) => { if (v && (typeof v === 'object' || typeof v === 'function') && !seen.has(v)) { seen.add(v); queue.push(v); } };
// Extra roots first (a running session, characters), so they fit in the budget.
for (const r of extraRoots) enqueue(r);
for (const fn of classRef.keys()) enqueue(fn);

let visited = 0;
const BUDGET = 400000;
while (queue.length && visited < BUDGET) {
  const o = queue.shift();
  visited++;
  try {
    if (typeof o === 'function') {
      if (!o.prototype) continue;
      for (const n of Object.getOwnPropertyNames(o)) { if (SKIP_STATIC.has(n)) continue; try { enqueue(o[n]); } catch {} }
      continue;
    }
    if (isDom(o) || ArrayBuffer.isView(o) || o instanceof ArrayBuffer || o instanceof Promise) continue;
    if (Array.isArray(o)) { for (let i = 0; i < Math.min(o.length, 64); i++) enqueue(o[i]); continue; }
    if (o instanceof Map) { let i = 0; for (const [k, v] of o) { if (i++ > 64) break; enqueue(k); enqueue(v); } continue; }
    if (o instanceof Set) { let i = 0; for (const v of o) { if (i++ > 64) break; enqueue(v); } continue; }
    const proto = Object.getPrototypeOf(o);
    const ctor = proto && proto.constructor;
    // Leave out the mod's markers and the wrappers it put over a prototype method (event hooks).
    const keys = Object.keys(o).filter((k) => {
      if (ours(k)) return false;
      try { const v = o[k]; return !(typeof v === 'function' && v.__hwmpOrig && proto && k in proto); } catch { return true; }
    });
    if (ctor && ctor !== Object && ctor.prototype) {
      const c = describeClass(ctor);
      const sig = keys.join(',');
      let variant = c.inst.find((x) => x.sig === sig);
      if (!variant && c.inst.length < 6) c.inst.push(variant = { sig, keys, types: keys.map((k) => { try { return typeOf(o[k]); } catch { return '?'; } }), n: 0 });
      if (variant) variant.n++;
    }
    for (const k of keys) { try { enqueue(o[k]); } catch {} }
  } catch {}
}
for (const c of Object.values(classes)) for (const v of c.inst) delete v.sig;

return JSON.stringify({ visited, classCount: Object.keys(classes).length, classes });
