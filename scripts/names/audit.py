# Dev tool: lists the game member names the mod's source uses that a name table doesn't resolve
# (renamed, but not in the table). Some hits are the mod's own field names that happen to match.
#   python -I scripts/names/audit.py src/renderer align.json old-level.json,old-menu.json new-level.json,new-menu.json
import json, re, os, sys
src=sys.argv[1]; table=json.load(open(sys.argv[2]))['names']
olds=[json.load(open(f))['classes'] for f in sys.argv[3].split(',')]
news=[json.load(open(f))['classes'] for f in sys.argv[4].split(',')]
def names(C):
    s=set()
    for c in C.values():
        s.update(c['own']); s.update(c['statics'])
        for v in c['inst']: s.update(v['keys'])
    return s
O=set().union(*map(names,olds)); N=set().union(*map(names,news))
used={}
for root,_,fs in os.walk(src):
    for f in fs:
        if not f.endswith('.js'): continue
        t=open(os.path.join(root,f),encoding='utf-8').read()
        for m in re.finditer(r'(?:\.|\[\')([A-Za-z_][A-Za-z0-9_]*)', t):
            used.setdefault(m.group(1),set()).add(os.path.relpath(os.path.join(root,f),src))
        for m in re.finditer(r"'([A-Za-z_][A-Za-z0-9_]*)'", t):
            used.setdefault(m.group(1),set()).add(os.path.relpath(os.path.join(root,f),src))
game=sorted(n for n in used if n in O)
unres=[n for n in game if n not in N and n not in table]
ren=[n for n in game if n in table]
print(len(game),'game names used by the mod;',len(ren),'renamed and known;',len(unres),'unresolved')
for n in unres: print('  ',n,sorted(used[n])[:4])
