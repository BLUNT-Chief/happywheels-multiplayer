# Dev tool (see README.md). Token-level alignment of two minified builds of the same library code. Anchors are tokens that are
# identical and unique on both sides (patience-diff style); between consecutive anchors, stretches
# with the same shape pair up token by token, others are split again on anchors unique within them.
# Property names after "." vote for original -> renamed.
import re, sys, json, collections, bisect
TOK = re.compile(r'''\$*[A-Za-z_$][\w$]*|\d[\w.]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\s+|.''', re.S)
IDENT = re.compile(r'\$*[A-Za-z_$]')

def toks(path):
    s = open(path, encoding='utf-8', errors='replace').read()
    return [m.group(0) for m in TOK.finditer(s) if not m.group(0).isspace()]

def shape(t):
    if IDENT.match(t): return 'I'
    if t[0] in '"\'': return 'S'
    if t[0].isdigit(): return 'N'
    return t

A = toks(sys.argv[1]); B = toks(sys.argv[2])
SA = [shape(t) for t in A]; SB = [shape(t) for t in B]
print('tokens', len(A), len(B), file=sys.stderr)
votes = collections.defaultdict(collections.Counter)
matched = [0]

def lis(pairs):
    # pairs sorted by a; longest increasing subsequence in b
    tails, idx, prev = [], [], [None] * len(pairs)
    for k, (_, b) in enumerate(pairs):
        i = bisect.bisect_left(tails, b)
        if i == len(tails): tails.append(b); idx.append(k)
        else: tails[i] = b; idx[i] = k
        prev[k] = idx[i - 1] if i else None
    out = []
    k = idx[-1] if idx else None
    while k is not None: out.append(pairs[k]); k = prev[k]
    return out[::-1]

def pair_equal(a0, b0, n):
    matched[0] += n
    for k in range(1, n):
        if A[a0 + k - 1] == '.' and SA[a0 + k] == 'I':
            votes[A[a0 + k]][B[b0 + k]] += 1

def align(a0, a1, b0, b1, depth=0):
    if a1 <= a0 or b1 <= b0: return
    if a1 - a0 == b1 - b0 and SA[a0:a1] == SB[b0:b1]:
        pair_equal(a0, b0, a1 - a0); return
    if depth > 6: return
    ca = collections.Counter(A[a0:a1]); cb = collections.Counter(B[b0:b1])
    posb = {}
    for j in range(b0, b1):
        t = B[j]
        if cb[t] == 1 and ca.get(t) == 1: posb[t] = j
    anchors = [(i, posb[A[i]]) for i in range(a0, a1) if A[i] in posb]
    if not anchors:
        # Same-shape prefix and suffix still line up.
        n = 0
        while a0 + n < a1 and b0 + n < b1 and SA[a0 + n] == SB[b0 + n]: n += 1
        if n: pair_equal(a0, b0, n)
        m = 0
        while a1 - m - 1 >= a0 + n and b1 - m - 1 >= b0 + n and SA[a1 - m - 1] == SB[b1 - m - 1]: m += 1
        if m: pair_equal(a1 - m, b1 - m, m)
        return
    chain = lis(anchors)
    pa, pb = a0, b0
    for (i, j) in chain:
        align(pa, i, pb, j, depth + 1)
        matched[0] += 1
        pa, pb = i + 1, j + 1
    align(pa, a1, pb, b1, depth + 1)

sys.setrecursionlimit(10000)
align(0, len(A), 0, len(B))
print('matched tokens', matched[0], file=sys.stderr)
names = {}; unclear = {}
for a, c in votes.items():
    (b, n), tot = c.most_common(1)[0], sum(c.values())
    if a == b and n == tot: continue
    if n >= 0.9 * tot and b.startswith('$$') and not a.startswith('$$'): names[a] = b
    else: unclear[a] = c.most_common(4)
# One renamed name for one original only.
owner = collections.defaultdict(list)
for a, b in names.items(): owner[b].append(a)
for b, os_ in owner.items():
    if len(os_) > 1:
        for a in os_: unclear[a] = votes[a].most_common(4); names.pop(a, None)
json.dump({'names': names, 'unclear': unclear}, open(sys.argv[3], 'w'), indent=1)
print('renamed', len(names), 'unclear', len(unclear), file=sys.stderr)
