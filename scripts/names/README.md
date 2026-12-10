# Renamed game members: building `src/renderer/names.table.js`

Happy Wheels 1.99.3 renamed the members of its classes and of Box2D's to short `$$` names. The mod
keeps using the original names, through the alias layer in `src/renderer/names.js`, and needs a
table of what each renamed member used to be. These dev tools work that table out from the game
itself, by comparing a build with the original names (1.99.2) to the renamed build.

If a future update renames things again, the same steps apply. Use the last build that works as
"old" and the new one as "new".

## Getting the old build

In the Steam console (`steam://open/console`):
`download_depot 4705510 4705511 <manifest>`. 1.99.2 is manifest `491856728672780704`. Steam puts it
in `steamapps\content\app_4705510\depot_4705511`.

## Steps

Each dump is made in a running dev build of the mod: `electron . --hwmp-dev` with `HWMP_MULTI=1`,
`HWMP_OFFSCREEN=1` and `HWMP_PROFILE=<n>`. To run against a build other than the installed one,
also set `HWMP_GAME_DIR=<folder>`.

1. **Dump each build**, at the main menu and in a level:
   ```
   node scripts/dev-eval.js scripts/names/dump-build.js > X-menu.json
   node scripts/dev-eval.js scripts/names/dump-roots.js      # loads level 1, spawns every character
   node scripts/dev-eval.js scripts/names/dump-build.js > X-level.json
   ```
   On a renamed build, the mod first needs enough of the table to load a level: generate a first
   table from the menu dumps (steps 3 and 4), rebuild, then dump in a level.
2. **Line up the library code** (Box2D and the rest of `dependencies.js`, which is minified but
   not obfuscated), token by token:
   ```
   python -I scripts/names/tokalign.py <old dependencies.js> <new dependencies.js> deps-align.json
   ```
3. **Line up the dumps**: classes by their member lists, fields by position, getters by the fields
   they read.
   ```
   node scripts/names/align-builds.js old-level.json,old-menu.json new-level.json,new-menu.json align.json
   ```
   `node scripts/names/align-builds.js a.json a.json` is a self-test and must find 0 names.
4. **Write the table.** A name is kept only if every source that has it agrees:
   ```
   node scripts/names/make-table.js --names align.json,deps-align.json --new new-level.json,new-menu.json
   ```
5. **Check what the mod uses that's still unresolved**. Some hits are the mod's own field names.
   ```
   python -I scripts/names/audit.py src/renderer align.json old-level.json,old-menu.json new-level.json,new-menu.json
   ```
6. **Rebuild** with `node scripts/build-renderer.js` and test.

When building the 1.99.3 table, steps 2 and 3 agreed on every one of the 996 names they both found.
