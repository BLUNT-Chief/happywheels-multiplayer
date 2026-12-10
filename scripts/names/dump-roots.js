// Dev tool, run in the game page before dump-build.js (node scripts/dev-eval.js scripts/names/dump-roots.js):
// loads level 1, spawns every character as a puppet and builds a level loader, so the dump sees
// the objects that only exist in a level. Uses the mod's own bridge, so it works on any build the
// mod runs on. Returns what it set up.
const b = window.__hwmp.bridge;
const G = window.__hwmp.Game;
if (!b.session || !b.session.character) await b.loadLevel(1, { characterIndex: 1 });
await new Promise((r) => setTimeout(r, 1500));
const made = [];
for (let i = 1; i <= 11; i++) {
  try { if (!b.puppets.get(`dump${i}`)) b.setPuppet(`dump${i}`, { characterIndex: i, hideVehicle: false, layout: [] }); } catch {}
  const p = b.puppets.get(`dump${i}`);
  made.push(p && p.character ? i : -i);
}
let loader = null;
try {
  const rec = new G.LevelData('1', 'dump', '1', 'dump', '5', '1', '1', '2020-01-01 00:00:00', '', '1', 1, 1, 1, '2020-01-01 00:00:00');
  loader = new G.ContentLoader(rec, 1, -1, false);
} catch (e) { made.push(`loader: ${e.message}`); }
const ctl = G.app && G.app.sessionController;
window.__hwmpDumpRoots = [b.session, b.session.character, G.app, ctl, loader, ...[...b.puppets.values()].map((p) => p.character)].filter(Boolean);
return JSON.stringify({ puppets: made, roots: window.__hwmpDumpRoots.length, loader: !!loader, controller: !!ctl });
