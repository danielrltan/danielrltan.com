import argparse
import json
import math
import subprocess
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fontTools.misc.roundTools import otRound
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import ttProgram
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphCoordinates

RATIO = 1.25
TARGET_BIAS = 0.2
W_WIDTH_SYM = 3.0

PARAMS = {
    False: {"thin": 1, "hv": 1, "hlen": 2},
    True: {"thin": 3, "hv": 2, "hlen": 4},
}

W_THICK = 14.0
W_BREAK = 6.0
W_KINK = 12.0
W_STEP = 1.0
W_BAL = 0.35
W_STEP_SHORT = 3.0
W_ZIG = 9.0
W_UNSTEP = 6.0
W_JOIN = 4.0
W_JOIN_SOFT = 0.6
W_EDGE = 0.2
W_MERGE = 8.0
W_THINJOIN = 3.0
W_MOVE = 0.06
ALPHA = 0.05
W_WIDTH = 8.0
W_CENTER_DUP = 14.0
W_REL = 2.0
W_JUNC = 9.0
W_REPEAT = 4.0
W_BREAK_DIAG = 3.0
W_CROSS = 1.5
W_EDGE_STACK = 2.0
W_THIN_OVERLAP = 4.5
W_SLIDE = 1.5
W_REPEAT_CHAIN = 2.5


def runs_of(row):
    out = []
    c = 0
    w = len(row)
    while c < w:
        if row[c]:
            s = c
            while c < w and row[c]:
                c += 1
            out.append((s, c - 1))
        else:
            c += 1
    return out


def linked(a, b):
    return b[0] <= a[1] + 1 and a[0] <= b[1] + 1


def mirror(grid):
    return [list(reversed(r)) for r in grid]


def is_symmetric(grid):
    return all(r == list(reversed(r)) for r in grid)


class Analysis:
    def __init__(self, grid, bold, inserted=None, stretched=None):
        self.grid = grid
        self.inserted = inserted
        self.stretched = stretched
        self.h = len(grid)
        self.w = len(grid[0]) if grid else 0
        p = PARAMS[bold]
        self.thin_w = p["thin"]
        self.hv = p["hv"]
        self.hlen_min = p["hlen"]
        self.bold = bold
        h, w = self.h, self.w
        self.runs = [runs_of(r) for r in grid]
        self.vlen = [[0] * w for _ in range(h)]
        for c in range(w):
            i = 0
            while i < h:
                if grid[i][c]:
                    s = i
                    while i < h and grid[i][c]:
                        i += 1
                    for k in range(s, i):
                        self.vlen[k][c] = i - s
                else:
                    i += 1
        self.run_at = [[-1] * w for _ in range(h)]
        for i in range(h):
            for k, (l, r) in enumerate(self.runs[i]):
                for c in range(l, r + 1):
                    self.run_at[i][c] = k
        self.links = []
        self.near = []
        for i in range(h - 1):
            lk = []
            nr = []
            for a, A in enumerate(self.runs[i]):
                for b, B in enumerate(self.runs[i + 1]):
                    if linked(A, B):
                        lk.append((a, b))
                    elif B[0] - A[1] <= 3 and A[0] - B[1] <= 3:
                        nr.append((a, b))
            self.links.append(lk)
            self.near.append(nr)
        self.thin = [[(r - l + 1) <= self.thin_w for (l, r) in rr] for rr in self.runs]
        self._chains()

    def horiz(self, i, c):
        if not self.grid[i][c]:
            return False
        k = self.run_at[i][c]
        l, r = self.runs[i][k]
        return self.vlen[i][c] <= self.hv and (r - l + 1) >= self.hlen_min

    def _chains(self):
        h = self.h
        down = [[[] for _ in rr] for rr in self.runs]
        up = [[[] for _ in rr] for rr in self.runs]
        for i in range(h - 1):
            for a, b in self.links[i]:
                down[i][a].append(b)
                up[i + 1][b].append(a)
        self.down = down
        self.up = up
        nxt = {}
        prv = {}
        for i in range(h - 1):
            for a, b in self.links[i]:
                if not (self.thin[i][a] and self.thin[i + 1][b]):
                    continue
                if len(down[i][a]) != 1 or len(up[i + 1][b]) != 1:
                    continue
                A = self.runs[i][a]
                B = self.runs[i + 1][b]
                if abs(B[0] - A[0]) > 1 or abs(B[1] - A[1]) > 1:
                    continue
                nxt[(i, a)] = (i + 1, b)
                prv[(i + 1, b)] = (i, a)
        self.chain_next = nxt
        self.chain_prev = prv
        self.chain_id = {}
        self.chains = []
        for i in range(h):
            for a in range(len(self.runs[i])):
                if not self.thin[i][a]:
                    continue
                key = (i, a)
                if key in prv:
                    continue
                seq = [key]
                while seq[-1] in nxt:
                    seq.append(nxt[seq[-1]])
                cid = len(self.chains)
                for k in seq:
                    self.chain_id[k] = cid
                steps = []
                for k in range(len(seq) - 1):
                    A = self.runs[seq[k][0]][seq[k][1]]
                    B = self.runs[seq[k + 1][0]][seq[k + 1][1]]
                    steps.append((B[0] + B[1]) - (A[0] + A[1]))
                signs = set(1 if s > 0 else -1 for s in steps if s != 0)
                upn = []
                for k in range(len(seq)):
                    if k > 0 and steps[k - 1] == 0:
                        upn.append(upn[-1] + 1)
                    else:
                        upn.append(1)
                dnn = [0] * len(seq)
                for k in range(len(seq) - 1, -1, -1):
                    if k < len(seq) - 1 and steps[k] == 0:
                        dnn[k] = dnn[k + 1] + 1
                    else:
                        dnn[k] = 1
                self.chains.append({"seq": seq, "steps": steps, "signs": signs, "up": upn, "dn": dnn})

    def chain_pos(self, i, a):
        cid = self.chain_id.get((i, a))
        if cid is None:
            return None, None
        ch = self.chains[cid]
        return ch, ch["seq"].index((i, a))


def shifted(run, q):
    l, r = run
    return (l + (1 if l >= q else 0), r + (1 if r >= q else 0))


def node_cost(an, i, q):
    g = an.grid[i]
    a = g[q - 1]
    b = g[q]
    if a and b:
        k = an.run_at[i][q]
        l, r = an.runs[i][k]
        L = r - l + 1
        sw = 2 if an.bold else 1
        if L >= (6 if an.bold else 4) and q - 1 >= l + sw and q <= r - sw:
            return W_REL / L
        if not (an.horiz(i, q - 1) or an.horiz(i, q)):
            return W_THICK
        cost = W_REL / L
        short = 3 if not an.bold else 5
        if L <= short and (an.vlen[i][q - 1] >= 6 or an.vlen[i][q] >= 6):
            cost += W_JUNC
        if an.inserted is not None:
            k_ins = sum(an.inserted[i][c] for c in range(l, r + 1))
            if k_ins and (L - k_ins) <= (2 if not an.bold else 3):
                cost += W_REPEAT * k_ins
        return cost
    return 0.0


def trans_cost(an, i, q, q2):
    cost = 0.0
    R1 = an.runs[i]
    R2 = an.runs[i + 1]
    if q != q2:
        g1 = an.grid[i]
        g2 = an.grid[i + 1]
        for c in range(min(q, q2), max(q, q2)):
            if g1[c] and g2[c] and an.vlen[i][c] >= 5:
                cost += W_KINK
                break
    for a, b in an.links[i]:
        A = R1[a]
        B = R2[b]
        A2 = shifted(A, q)
        B2 = shifted(B, q2)
        if (B2[0] - A2[0], B2[1] - A2[1]) == (B[0] - A[0], B[1] - A[1]):
            continue
        tA = an.thin[i][a]
        tB = an.thin[i + 1][b]
        if not linked(A2, B2):
            if tA and tB and an.chain_next.get((i, a)) == (i + 1, b):
                s = (B[0] + B[1]) - (A[0] + A[1])
                s2 = (B2[0] + B2[1]) - (A2[0] + A2[1])
                ch, k = an.chain_pos(i, a)
                if s != 0 and (s > 0) == (s2 > 0) and abs(s2) > abs(s) and len(ch["seq"]) >= 4 and len(ch["signs"]) == 1 \
                        and an.vlen[i][A[0]] < 4 and an.vlen[i + 1][B[0]] < 4:
                    u = k + 1
                    d = len(ch["seq"]) - k - 1
                    cost += W_BREAK_DIAG + W_BAL * abs(u - d) + chain_repeat(an, ch)
                    continue
            cost += W_BREAK
            continue
        if tA and tB:
            if an.chain_next.get((i, a)) == (i + 1, b):
                s = (B[0] + B[1]) - (A[0] + A[1])
                s2 = (B2[0] + B2[1]) - (A2[0] + A2[1])
                ch, k = an.chain_pos(i, a)
                if s == 0 and abs(s2) > 2:
                    cost += W_BREAK
                elif s == 0 and s2 != 0:
                    sg = 1 if s2 > 0 else -1
                    u = ch["up"][k]
                    d = ch["dn"][k + 1]
                    if u + d >= 5:
                        pass
                    elif not ch["signs"]:
                        cost += W_KINK if (u + d) >= 4 else W_STEP_SHORT
                    elif ch["signs"] == {sg}:
                        if u + d >= 6 and min(u, d) >= 3 and len(ch["steps"]) > 0 and sum(1 for x in ch["steps"] if x != 0) <= 1:
                            cost += W_KINK * 0.5
                        else:
                            cost += W_STEP + W_BAL * abs(u - d) + (1.5 if min(u, d) < 1 else 0.0) + chain_repeat(an, ch)
                    else:
                        cost += W_ZIG
                elif s != 0 and s2 == 0:
                    cost += W_UNSTEP
                elif abs(s2) > abs(s) and abs(s2) > 2:
                    cost += W_BREAK
                else:
                    cost += W_BREAK * 0.5
            else:
                cost += W_THINJOIN
        elif tA != tB:
            T, Wd, T2, Wd2 = (A, B, A2, B2) if tA else (B, A, B2, A2)
            ti = i if tA else i + 1
            if T[0] - Wd[0] > 1 and Wd[1] - T[1] > 1:
                lo_len = Wd[1] - Wd[0] + 1
                rel = ((T[0] + T[1]) / 2.0 + 0.5 - Wd[0]) / lo_len
                exp = Wd2[0] + rel * (Wd2[1] - Wd2[0] + 1)
                dev = abs((T2[0] + T2[1]) / 2.0 + 0.5 - exp)
                if dev > 0.75:
                    cost += W_SLIDE * (dev - 0.75)
            for e in (0, 1):
                old = T[e] - Wd[e]
                new = T2[e] - Wd2[e]
                if abs(old) <= 1 and new != old:
                    if old == 0 and an.vlen[ti][T[e]] >= 5:
                        pass
                    elif old == 0 and an.vlen[ti][T[e]] >= 3:
                        cost += W_KINK
                    elif abs(new) > 1 or (old != 0 and new != 0 and (old > 0) != (new > 0)):
                        cost += W_JOIN
                    else:
                        cost += W_JOIN_SOFT
        else:
            stacked = abs(B[0] - A[0]) <= 1 and abs(B[1] - A[1]) <= 1
            we = W_EDGE_STACK if stacked else W_EDGE
            if not stacked:
                S, Lg, S2, Lg2 = (A, B, A2, B2) if (A[1] - A[0]) < (B[1] - B[0]) else (B, A, B2, A2)
                lo_len = Lg[1] - Lg[0] + 1
                rel = ((S[0] + S[1]) / 2.0 + 0.5 - Lg[0]) / lo_len
                exp = Lg2[0] + rel * (Lg2[1] - Lg2[0] + 1)
                dev = abs((S2[0] + S2[1]) / 2.0 + 0.5 - exp)
                if dev > 0.5:
                    cost += W_SLIDE * (dev - 0.5)
            if B2[0] - A2[0] != B[0] - A[0]:
                cost += we
            if B2[1] - A2[1] != B[1] - A[1]:
                cost += we
            for o, n in ((B[1] - A[0], B2[1] - A2[0]), (A[1] - B[0], A2[1] - B2[0])):
                if o == n:
                    continue
                if o >= 0 and n < 0:
                    cost += W_THIN_OVERLAP
                elif o < 0 and n >= 0:
                    cost += W_CROSS
                elif o < 1 and n != o:
                    cost += W_CROSS
                elif o >= 1 and n < 1:
                    cost += W_THIN_OVERLAP
    for a, b in an.near[i]:
        A2 = shifted(R1[a], q)
        B2 = shifted(R2[b], q2)
        if linked(A2, B2):
            cost += W_MERGE
    return cost


def find_seam(an, target, qmax=None, extra_row_cost=None):
    h, w = an.h, an.w
    if w < 2:
        return None, math.inf, 0.0
    lo = 1
    hi = w - 1 if qmax is None else min(w - 1, qmax)
    if hi < lo:
        return None, math.inf, 0.0
    states = list(range(lo, hi + 1))
    INF = math.inf
    best = [dict() for _ in range(h)]
    back = [dict() for _ in range(h)]
    struct = [dict() for _ in range(h)]
    for q in states:
        nc = node_cost(an, 0, q)
        best[0][q] = nc + ALPHA * abs(q - target)
        struct[0][q] = nc
        back[0][q] = None
    for i in range(1, h):
        empty = not an.runs[i - 1] or not an.runs[i]
        for q in states:
            nc = node_cost(an, i, q)
            bv = INF
            bs = 0.0
            bq = None
            for q0 in states:
                if not empty and abs(q0 - q) > 2:
                    continue
                pv = best[i - 1][q0]
                if pv == INF:
                    continue
                tc = trans_cost(an, i - 1, q0, q) if not empty else 0.0
                v = pv + tc + W_MOVE * abs(q - q0)
                if v < bv - 1e-9:
                    bv = v
                    bs = struct[i - 1][q0] + tc
                    bq = q0
            best[i][q] = bv + nc + ALPHA * abs(q - target)
            struct[i][q] = bs + nc
            back[i][q] = bq
    endq = min(states, key=lambda q: (best[h - 1][q], abs(q - target)))
    total = best[h - 1][endq]
    s = struct[h - 1][endq]
    path = [endq]
    for i in range(h - 1, 0, -1):
        path.append(back[i][path[-1]])
    path.reverse()
    return path, total, s


def seam_struct_cost(an, path, dup=None):
    s = 0.0
    for i in range(an.h):
        if dup is not None:
            g = an.grid[i]
            if g[dup] and not (g[dup - 1] if dup > 0 else 0) and not (g[dup + 1] if dup + 1 < an.w else 0):
                s += W_CENTER_DUP
            elif g[dup] and not (an.horiz(i, dup)):
                s += W_CENTER_DUP * 0.5
        else:
            s += node_cost(an, i, path[i])
        if i > 0 and dup is None:
            s += trans_cost(an, i - 1, path[i - 1], path[i])
    return s


def apply_seam(grid, path, dup=None):
    out = []
    maps = []
    for i, row in enumerate(grid):
        q = path[i]
        if dup is not None:
            ins = row[dup]
        else:
            ins = 1 if (row[q - 1] and row[q]) else 0
        out.append(row[:q] + [ins] + row[q:])
        maps.append([c + (1 if c >= q else 0) for c in range(len(row))])
    return out, maps


class DSU:
    def __init__(self):
        self.p = {}

    def find(self, x):
        p = self.p
        p.setdefault(x, x)
        while p[x] != x:
            p[x] = p[p[x]]
            x = p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[ra] = rb


def components(grid):
    h = len(grid)
    w = len(grid[0]) if h else 0
    d = DSU()
    for i in range(h):
        for c in range(w):
            if not grid[i][c]:
                continue
            d.find((i, c))
            for di, dc in ((0, 1), (1, -1), (1, 0), (1, 1)):
                ii, cc = i + di, c + dc
                if 0 <= ii < h and 0 <= cc < w and grid[ii][cc]:
                    d.union((i, c), (ii, cc))
    return d


def count_components(grid):
    d = components(grid)
    return len(set(d.find(k) for k in list(d.p.keys())))


def count_holes(grid):
    h = len(grid)
    w = len(grid[0]) if h else 0
    H, W = h + 2, w + 2
    seen = [[False] * W for _ in range(H)]

    def on(i, c):
        if 1 <= i <= h and 1 <= c <= w:
            return grid[i - 1][c - 1]
        return 0

    n = 0
    for si in range(H):
        for sc in range(W):
            if seen[si][sc] or on(si, sc):
                continue
            n += 1
            stack = [(si, sc)]
            seen[si][sc] = True
            while stack:
                i, c = stack.pop()
                for di, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ii, cc = i + di, c + dc
                    if 0 <= ii < H and 0 <= cc < W and not seen[ii][cc] and not on(ii, cc):
                        seen[ii][cc] = True
                        stack.append((ii, cc))
    return n - 1


def hrun_len(grid, i, c):
    row = grid[i]
    if not row[c]:
        return 0
    l = c
    while l > 0 and row[l - 1]:
        l -= 1
    r = c
    while r + 1 < len(row) and row[r + 1]:
        r += 1
    return r - l + 1


def vrun_len(grid, i, c):
    if not grid[i][c]:
        return 0
    t = i
    while t > 0 and grid[t - 1][c]:
        t -= 1
    b = i
    while b + 1 < len(grid) and grid[b + 1][c]:
        b += 1
    return b - t + 1


def simple_removable(grid, i, c):
    h = len(grid)
    w = len(grid[0])
    nb = []
    for di in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if di == 0 and dc == 0:
                continue
            ii, cc = i + di, c + dc
            if 0 <= ii < h and 0 <= cc < w and grid[ii][cc]:
                nb.append((ii, cc))
    if len(nb) < 2:
        return False
    d = DSU()
    for p in nb:
        d.find(p)
    for a in nb:
        for b in nb:
            if a < b and abs(a[0] - b[0]) <= 1 and abs(a[1] - b[1]) <= 1:
                d.union(a, b)
    return len(set(d.find(p) for p in nb)) == 1


def fix_breaks(old, new, maps, bold):
    h = len(old)
    w = len(old[0])
    nw = len(new[0])
    d = components(new)
    added = []
    jogs = 0
    for i in range(h - 1):
        for c in range(w):
            if not old[i][c]:
                continue
            for dc in (-1, 0, 1):
                c2 = c + dc
                if not (0 <= c2 < w) or not old[i + 1][c2]:
                    continue
                x1 = maps[i][c]
                x2 = maps[i + 1][c2]
                if abs(x1 - x2) <= 1:
                    continue
                lo, hi = sorted((x1, x2))
                cols = list(range(lo + 1, hi))
                if all(new[i][cc] for cc in cols) or all(new[i + 1][cc] for cc in cols):
                    continue
                h1 = hrun_len(new, i, x1)
                h2 = hrun_len(new, i + 1, x2)
                v1 = vrun_len(new, i, x1)
                v2 = vrun_len(new, i + 1, x2)
                if h1 != h2:
                    row_pick = i if h1 > h2 else i + 1
                elif v1 != v2:
                    row_pick = i if v1 > v2 else i + 1
                else:
                    row_pick = i
                for cc in cols:
                    new[row_pick][cc] = 1
                    added.append((row_pick, cc))
                    d.find((row_pick, cc))
                    for di in (-1, 0, 1):
                        for dd in (-1, 0, 1):
                            ii, xx = row_pick + di, cc + dd
                            if 0 <= ii < h and 0 <= xx < nw and new[ii][xx]:
                                d.union((row_pick, cc), (ii, xx))
                jogs += 1
                if not bold and len(cols) == 1:
                    src = (i, x1) if row_pick == i else (i + 1, x2)
                    si, sc = src
                    vr = vrun_len(new, si, sc)
                    hr = hrun_len(new, si, sc)
                    if si == i:
                        endok = si + 1 >= h or not new[si + 1][sc]
                    else:
                        endok = si - 1 < 0 or not new[si - 1][sc]
                    if 2 <= vr <= 3 and hr == 2 and endok:
                        new[si][sc] = 0
                        if simple_removable(new, si, sc) and count_local_ok(new, si, sc):
                            jogs -= 1
                        else:
                            new[si][sc] = 1
                    d = components(new)
    return new, added, jogs


def count_local_ok(grid, i, c):
    h = len(grid)
    w = len(grid[0])
    for di in (-1, 0, 1):
        for dc in (-1, 0, 1):
            ii, cc = i + di, c + dc
            if (di or dc) and 0 <= ii < h and 0 <= cc < w and grid[ii][cc]:
                n = 0
                for dj in (-1, 0, 1):
                    for dk in (-1, 0, 1):
                        a, b = ii + dj, cc + dk
                        if (dj or dk) and 0 <= a < h and 0 <= b < w and grid[a][b]:
                            n += 1
                if n == 0:
                    return False
    return True


def compose(m1, m2):
    return [[m2[i][x] for x in row] for i, row in enumerate(m1)]


def symmetrize(grid):
    W = len(grid[0])
    half = W // 2
    out = []
    for row in grid:
        left = row[:half]
        mid = [row[half]] if W % 2 else []
        out.append(left + mid + list(reversed(left)))
    return out


def widen_grid(grid, bold, target_cols=None):
    h = len(grid)
    w = len(grid[0])
    identity = [list(range(w)) for _ in range(h)]
    info = {"w": w, "symmetric": False, "seams": [], "jogs": 0, "cost": 0.0}
    if target_cols is None:
        target_cols = w * RATIO + TARGET_BIAS
    estar = target_cols - w
    if w < 3 or estar < 0.5 or not any(any(r) for r in grid):
        info.update({"E": 0, "estar": estar, "wnew": w})
        return [r[:] for r in grid], identity, info
    sym = is_symmetric(grid) and w >= 3
    info["symmetric"] = sym
    cands = []
    if sym:
        evens = sorted(set([2 * math.floor(estar / 2), 2 * math.ceil(estar / 2)]))
        for e in evens:
            if e >= 0:
                cands.append(e)
        odds = sorted(set([2 * math.floor((estar - 1) / 2) + 1, 2 * math.ceil((estar - 1) / 2) + 1]))
        for e in odds:
            if e >= 1:
                cands.append(e)
    else:
        cands = sorted(set([math.floor(estar), math.ceil(estar)]))
    cands = sorted(set(c for c in cands if c >= 0 and abs(c - estar) <= 1.5))
    results = []
    for E in cands:
        res = run_plan(grid, bold, E, sym)
        if res is None:
            continue
        g2, m2, sc, seams, jogs = res
        if sym:
            total = sc + W_WIDTH_SYM * (E - (estar - TARGET_BIAS)) ** 2
        else:
            total = sc + W_WIDTH * (E - estar) ** 2
        results.append((total, -E, E, g2, m2, sc, seams, jogs))
    if not results:
        info.update({"E": 0, "estar": estar, "wnew": w})
        return [r[:] for r in grid], identity, info
    results.sort(key=lambda t: (round(t[0], 6), t[1]))
    total, _, E, g2, m2, sc, seams, jogs = results[0]
    info.update({"E": E, "estar": estar, "wnew": w + E, "cost": round(sc, 3), "seams": seams, "jogs": jogs,
                 "alternatives": [(r[2], round(r[0], 3)) for r in results]})
    return g2, m2, info


def chain_repeat(an, ch):
    if an.stretched is None:
        return 0.0
    for (ri, ra) in ch["seq"]:
        l, r = an.runs[ri][ra]
        if any(an.stretched[ri][c] for c in range(l, r + 1)):
            return W_REPEAT_CHAIN
    return 0.0


def stretched_chains(an, path):
    mark = [[0] * an.w for _ in range(an.h)]
    for i in range(an.h - 1):
        q, q2 = path[i], path[i + 1]
        if q == q2:
            continue
        for a, b in an.links[i]:
            if an.chain_next.get((i, a)) != (i + 1, b):
                continue
            A = an.runs[i][a]
            B = an.runs[i + 1][b]
            A2 = shifted(A, q)
            B2 = shifted(B, q2)
            if (B2[0] + B2[1]) - (A2[0] + A2[1]) != (B[0] + B[1]) - (A[0] + A[1]):
                ch, k = an.chain_pos(i, a)
                if ch is None or not ch["signs"]:
                    continue
                for (ri, ra) in ch["seq"]:
                    l, r = an.runs[ri][ra]
                    for c in range(l, r + 1):
                        mark[ri][c] = 1
    return mark


def merge_marks(a, b):
    return [[x or y for x, y in zip(ra, rb)] for ra, rb in zip(a, b)]


def carry_marks(marks, maps, new):
    out = []
    for i, row in enumerate(new):
        nr = [0] * len(row)
        for c, x in enumerate(maps[i]):
            nr[x] = marks[i][c]
        out.append(nr)
    return out


def carry_inserted(ins, maps, new):
    out = []
    for i, row in enumerate(new):
        nr = [1] * len(row)
        for c, x in enumerate(maps[i]):
            nr[x] = ins[i][c]
        out.append(nr)
    return out


def run_plan(grid, bold, E, sym):
    h = len(grid)
    w0 = len(grid[0])
    ins = [[0] * w0 for _ in range(h)]
    st = [[0] * w0 for _ in range(h)]
    cur = [r[:] for r in grid]
    maps = [list(range(w0)) for _ in range(h)]
    sc_total = 0.0
    seams = []
    jogs = 0
    if sym:
        pairs = E // 2
        center = E % 2
        for k in range(pairs):
            an = Analysis(cur, bold, ins, st)
            w = an.w
            t = (k + 0.5) / E * w0 + k
            qmax = w // 2
            path, total, s = find_seam(an, t, qmax=qmax)
            if path is None:
                return None
            sc_total += 2 * s
            g1, m1 = apply_seam(cur, path)
            mpath = [w - q + 1 for q in path]
            g2, mm = apply_seam(g1, mpath)
            mtot = compose(m1, mm)
            g2, added, jg = fix_breaks(cur, g2, mtot, bold)
            g2 = symmetrize(g2)
            jogs += jg
            maps = compose(maps, mtot)
            ins = carry_inserted(ins, mtot, g2)
            mk = stretched_chains(an, path)
            mk = merge_marks(mk, mirror(mk))
            st = carry_marks(merge_marks(st, mk), mtot, g2)
            cur = g2
            seams.append({"kind": "pair", "path": path, "cost": round(2 * s, 3)})
        if center:
            an = Analysis(cur, bold, ins, st)
            w = an.w
            if w % 2 == 0:
                q = w // 2
                path = [q] * h
                s = seam_struct_cost(an, path)
                g2, m1 = apply_seam(cur, path)
            else:
                m = w // 2
                path = [m + 1] * h
                s = seam_struct_cost(an, path, dup=m)
                g2, m1 = apply_seam(cur, path, dup=m)
            sc_total += s
            g2, added, jg = fix_breaks(cur, g2, m1, bold)
            g2 = symmetrize(g2)
            jogs += jg
            maps = compose(maps, m1)
            ins = carry_inserted(ins, m1, g2)
            st = carry_marks(st, m1, g2)
            cur = g2
            seams.append({"kind": "center", "path": path, "cost": round(s, 3)})
    else:
        for k in range(E):
            an = Analysis(cur, bold, ins, st)
            t = (k + 0.5) / E * w0 + k
            path, total, s = find_seam(an, t)
            if path is None:
                return None
            sc_total += s
            g2, m1 = apply_seam(cur, path)
            g2, added, jg = fix_breaks(cur, g2, m1, bold)
            jogs += jg
            maps = compose(maps, m1)
            ins = carry_inserted(ins, m1, g2)
            mk = stretched_chains(an, path)
            st = carry_marks(merge_marks(st, mk), m1, g2)
            cur = g2
            seams.append({"kind": "single", "path": path, "cost": round(s, 3)})
    return cur, maps, sc_total, seams, jogs


def grid_from_rows(rows, on="#"):
    return [[1 if ch == on else 0 for ch in r] for r in rows]


def rows_from_grid(grid):
    return ["".join("#" if v else "." for v in r) for r in grid]


def trim_grid(grid):
    h = len(grid)
    w = len(grid[0]) if h else 0
    cols = [c for c in range(w) if any(grid[i][c] for i in range(h))]
    if not cols:
        return grid, 0
    l, r = cols[0], cols[-1]
    return [row[l:r + 1] for row in grid], l


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
SRC = HERE
SERVED = REPO / "public" / "fonts" / "offbit"
BITMAPS = HERE / "bitmaps"
OVERRIDES = HERE / "overrides"
OUT = HERE / "wide"

FACES = [
    {"file": "OffBit-Regular", "key": "Regular", "weight": "Regular", "bold": False, "dot": False},
    {"file": "OffBit-Bold", "key": "Bold", "weight": "Bold", "bold": True, "dot": False},
    {"file": "OffBit-Dot", "key": "Dot", "weight": "Regular", "bold": False, "dot": True},
    {"file": "OffBit-DotBold", "key": "DotBold", "weight": "Bold", "bold": True, "dot": True},
]

OLD_PITCH = 700 / 13
NEW_PITCH = 560 / 13
BASE_Y = 70
CAP_HEIGHT = 630
X_HEIGHT = 470
ON = "#"
OFF = "."
FACE_KEYS = ("Regular", "Bold", "Dot", "DotBold")
USE_MY_METRICS = 0x0200
SUBSET_ARGS = [
    "--unicodes=*",
    "--glyphs=*",
    "--layout-features=*",
    "--name-IDs=*",
    "--name-languages=*",
    "--notdef-outline",
    "--no-hinting",
    "--flavor=woff2",
]


def widen_job(args):
    rows, bold = args
    grid = grid_from_rows(rows)
    g2, maps, info = widen_grid(grid, bold)
    flags = []
    if count_components(grid) != count_components(g2):
        flags.append("components changed")
    if count_holes(grid) != count_holes(g2):
        flags.append("counters changed")
    if info.get("symmetric") and not is_symmetric(g2):
        flags.append("symmetry lost")
    if info.get("jogs"):
        flags.append(f"{info['jogs']} jog(s) in diagonals")
    if info.get("cost", 0) >= 10:
        flags.append(f"high seam cost {info['cost']}")
    if abs(info.get("wnew", 0) - info["w"] * RATIO) >= 1.0:
        flags.append(f"width {info['wnew']} vs target {info['w'] * RATIO:.2f}")
    info.pop("seams", None)
    return rows_from_grid(g2), maps, info, flags


def load_overrides(folder):
    table = {}
    sources = {}
    if not folder.exists():
        return table, sources
    for path in sorted(folder.glob("*.json")):
        data = json.loads(path.read_text())
        entries = data.get("glyphs", []) if isinstance(data, dict) else data
        for n, e in enumerate(entries):
            where = f"{path.name} entry {n}"
            face = e.get("face")
            if face not in FACE_KEYS:
                raise SystemExit(f"{where}: face must be one of {', '.join(FACE_KEYS)}")
            glyph = e.get("glyph")
            if not isinstance(glyph, str) or not glyph:
                raise SystemExit(f"{where}: glyph name missing")
            rows = e.get("rows")
            if not isinstance(rows, list) or not rows or not all(isinstance(r, str) for r in rows):
                raise SystemExit(f"{where}: rows must be a non empty list of strings")
            width = len(rows[0])
            for r in rows:
                if len(r) != width:
                    raise SystemExit(f"{where}: all rows must have the same length")
                if set(r) - {ON, OFF}:
                    raise SystemExit(f"{where}: rows may only use '{ON}' and '{OFF}'")
            for k in ("lsb", "advance"):
                if k in e and not isinstance(e[k], (int, float)):
                    raise SystemExit(f"{where}: {k} must be a number of pixels")
            if "top" in e and not isinstance(e["top"], int):
                raise SystemExit(f"{where}: top must be an integer row")
            key = (face, glyph)
            table[key] = e
            sources[key] = where
    return table, sources


def resolve_override(table, face, glyph):
    if (face["key"], glyph) in table:
        return table[(face["key"], glyph)], face["key"]
    if face["dot"] and (face["weight"], glyph) in table:
        return table[(face["weight"], glyph)], face["weight"]
    return None, None


def mapped_center(maps, row, b, w_old, w_new):
    if maps is None:
        return b * (w_new / w_old) if w_old else b
    m = maps[row]
    w = len(m)
    if w == 1:
        return m[0] + 0.5 + (b - 0.5) * RATIO
    if b <= 0.5:
        return m[0] + 0.5 + (b - 0.5) * RATIO
    if b >= w - 0.5:
        return m[w - 1] + 0.5 + (b - (w - 0.5)) * RATIO
    c0 = int(b - 0.5)
    f = (b - 0.5) - c0
    return m[c0] + 0.5 + f * (m[c0 + 1] - m[c0])


def square_contours(cells, x0):
    edges = {}
    for (c, r) in cells:
        sq = [(c, r), (c, r + 1), (c + 1, r + 1), (c + 1, r)]
        for k in range(4):
            a = sq[k]
            b = sq[(k + 1) % 4]
            if (b, a) in edges:
                del edges[(b, a)]
            else:
                edges[(a, b)] = True
    out_of = {}
    for (a, b) in edges:
        out_of.setdefault(a, []).append(b)
    used = set()
    loops = []

    def turn(din, dout):
        cross = din[0] * dout[1] - din[1] * dout[0]
        dot = din[0] * dout[0] + din[1] * dout[1]
        if cross < 0:
            return 0
        if cross == 0 and dot > 0:
            return 1
        if cross > 0:
            return 2
        return 3

    for start in sorted(edges):
        if start in used:
            continue
        loop = [start[0]]
        e = start
        while True:
            used.add(e)
            a, b = e
            loop.append(b)
            cands = [x for x in out_of.get(b, []) if (b, x) not in used or (b, x) == start]
            if not cands:
                break
            din = (b[0] - a[0], b[1] - a[1])
            cands.sort(key=lambda x: turn(din, (x[0] - b[0], x[1] - b[1])))
            e = (b, cands[0])
            if e == start:
                break
        pts = loop[:-1]
        simp = []
        n = len(pts)
        for k in range(n):
            p0 = pts[k - 1]
            p1 = pts[k]
            p2 = pts[(k + 1) % n]
            if (p1[0] - p0[0]) * (p2[1] - p1[1]) - (p1[1] - p0[1]) * (p2[0] - p1[0]) != 0:
                simp.append(p1)
        loops.append(simp)
    contours = []
    for lp in loops:
        contours.append([(otRound(x0 + c * NEW_PITCH), otRound(BASE_Y + r * NEW_PITCH), 1) for (c, r) in lp])
    return contours


def dot_template(radius):
    k = radius / math.cos(math.pi / 8)
    pts = []
    for q in range(4):
        a0 = -q * math.pi / 2
        pts.append((radius * math.cos(a0), radius * math.sin(a0), 1))
        for s in (1, 3):
            a = a0 - s * math.pi / 8
            pts.append((k * math.cos(a), k * math.sin(a), 0))
    return [(otRound(0.5 + x), otRound(0.5 + y), f) for x, y, f in pts]


def dot_contour(cx, cy, template):
    ax = math.floor(cx)
    ay = math.floor(cy)
    return [(ax + x, ay + y, f) for x, y, f in template]


def make_glyph(contours):
    g = Glyph()
    if not contours:
        g.numberOfContours = 0
        return g
    coords = []
    flags = []
    ends = []
    for ct in contours:
        for x, y, f in ct:
            coords.append((x, y))
            flags.append(f)
        ends.append(len(coords) - 1)
    g.numberOfContours = len(contours)
    g.coordinates = GlyphCoordinates(coords)
    g.flags = bytearray(flags)
    g.endPtsOfContours = ends
    g.program = ttProgram.Program()
    g.program.fromBytecode(b"")
    return g


def outline_for(plan, dot, dot_ratio):
    cells = []
    rows = plan["rows"]
    top = plan["top"]
    for k, row in enumerate(rows):
        r = top - k
        for c, ch in enumerate(row):
            if ch == ON:
                cells.append((c, r))
    if not cells:
        return []
    if dot:
        tpl = dot_template(NEW_PITCH * dot_ratio / 2)
        return [dot_contour(plan["x0"] + (c + 0.5) * NEW_PITCH, BASE_Y + (r + 0.5) * NEW_PITCH, tpl) for (c, r) in sorted(cells, key=lambda t: (-t[1], t[0]))]
    return square_contours(cells, plan["x0"])


def old_extent(rec):
    b = rec.get("boundsUnits")
    if b:
        return b[0], b[2]
    return 0, 0


def plan_simple(name, rec, widened, override, face):
    adv_old = rec["advanceUnits"]
    xmin_old, xmax_old = old_extent(rec)
    rsb_old = adv_old - xmax_old
    bm = rec.get("bitmap")
    if override is not None:
        rows = list(override["rows"])
        top = override.get("top", bm["top"] if bm else len(rows) - 1)
        ncols = len(rows[0])
        x0 = override["lsb"] * NEW_PITCH if "lsb" in override else xmin_old
        if "advance" in override:
            adv = override["advance"] * NEW_PITCH
        elif adv_old == 0:
            adv = 0
        else:
            adv = x0 + ncols * NEW_PITCH + rsb_old
        return {"rows": rows, "top": top, "x0": x0, "adv": otRound(adv), "maps": None, "wold": bm["width"] if bm else ncols,
                "wnew": ncols, "source": "override", "info": {}, "flags": []}
    rows, maps, info, flags = widened
    ncols = len(rows[0])
    if adv_old == 0:
        center = (xmin_old + xmax_old) / 2
        x0 = center - ncols * NEW_PITCH / 2
        adv = 0
    else:
        x0 = xmin_old
        adv = x0 + ncols * NEW_PITCH + rsb_old
    return {"rows": rows, "top": bm["top"], "x0": x0, "adv": otRound(adv), "maps": maps, "wold": bm["width"],
            "wnew": ncols, "source": "widened", "info": info, "flags": list(flags)}


def plan_composite(name, rec, ttglyph, plans, data, accents="grid"):
    comps = ttglyph.components
    jcomps = rec["components"]
    counts = []
    for jc in jcomps:
        crec = data["glyphs"][jc["glyph"]]
        bm = crec.get("bitmap")
        counts.append(bm["count"] if bm else 0)
    base = max(range(len(jcomps)), key=lambda k: (counts[k], -k))
    bname = jcomps[base]["glyph"]
    bplan = plans[bname]
    brec = data["glyphs"][bname]
    b_xmin, b_xmax = old_extent(brec)
    bdx = jcomps[base]["dxUnits"]
    L_b = bdx + b_xmin
    R_b = bdx + b_xmax
    new_dx = {}
    notes = []
    tr0 = getattr(comps[base], "transform", None)
    if tr0 is not None and tr0[0][0] < 0:
        new_bdx = bdx + ((bplan["x0"] + bplan["wnew"] * NEW_PITCH) - b_xmax)
    else:
        new_bdx = bdx
    new_dx[base] = new_bdx
    L_b2 = new_bdx + bplan["x0"]
    R_b2 = L_b2 + bplan["wnew"] * NEW_PITCH
    if tr0 is not None and tr0[0][0] < 0:
        L_b2 = new_bdx - (bplan["x0"] + bplan["wnew"] * NEW_PITCH)
        R_b2 = new_bdx - bplan["x0"]
    bbm = brec.get("bitmap")
    b_top = bbm["top"] if bbm else 0
    b_bottom = bbm["bottom"] if bbm else 0
    for k, jc in enumerate(jcomps):
        if k == base:
            continue
        cname = jc["glyph"]
        cplan = plans[cname]
        crec = data["glyphs"][cname]
        c_xmin, c_xmax = old_extent(crec)
        dx = jc["dxUnits"]
        dy = jc["dyUnits"]
        L_c = dx + c_xmin
        R_c = dx + c_xmax
        wc2 = cplan["wnew"] * NEW_PITCH
        overlap = min(R_c, R_b) - max(L_c, L_b)
        if overlap > 0 or crec.get("gdefClass") == 3:
            xc = (L_c + R_c) / 2
            centered = abs(xc - (L_b + R_b) / 2) < 3
            if centered:
                nc = (L_b2 + R_b2) / 2
            else:
                b = (xc - L_b) / OLD_PITCH
                cbm = crec.get("bitmap")
                above = cbm is not None and (cbm["bottom"] + dy / OLD_PITCH) > (b_top + b_bottom) / 2
                row = 0 if above else len(bplan["rows"]) - 1
                if bplan["maps"] is None or not bbm:
                    mc = b * RATIO
                else:
                    mc = mapped_center(bplan["maps"], row, b, bbm["width"], bplan["wnew"])
                nc = L_b2 + mc * NEW_PITCH
            ndx = nc - (cplan["x0"] + wc2 / 2)
            off_old = (L_c - L_b) / OLD_PITCH
            if abs(off_old - round(off_old)) < 0.1 and not (centered and accents == "exact"):
                off_new = (ndx + cplan["x0"] - L_b2) / NEW_PITCH
                snapped = int((off_new + 0.5) // 1)
                if abs(off_new - snapped) > 0.01:
                    notes.append(f"{cname} snapped to the grid, {abs(off_new - snapped):.2f} px from exact centre")
                ndx = L_b2 + snapped * NEW_PITCH - cplan["x0"]
            elif centered:
                off_new = (ndx + cplan["x0"] - L_b2) / NEW_PITCH
                if abs(off_new - round(off_new)) > 0.01:
                    notes.append(f"{cname} centred off the grid by {abs(off_new - round(off_new)):.2f} px")
        elif L_c >= R_b - 1:
            ndx = R_b2 + (L_c - R_b) - cplan["x0"]
        else:
            ndx = L_b2 - (L_b - R_c) - (cplan["x0"] + wc2)
        new_dx[k] = ndx
    out = []
    for k, comp in enumerate(comps):
        jc = jcomps[k]
        dy_px = jc["dyUnits"] / OLD_PITCH
        if abs(dy_px - round(dy_px)) < 0.15:
            if abs(dy_px - round(dy_px)) > 0.05:
                notes.append(f"{jc['glyph']} moved {round(dy_px) - dy_px:+.3f} px vertically onto the grid")
            dy_px = round(dy_px)
        out.append((otRound(new_dx[k]), otRound(dy_px * NEW_PITCH)))
    return {"base": bname, "offsets": out, "notes": notes}


def plan_sig(p):
    return (tuple(p["rows"]), p["top"], round(p["x0"], 3), p["adv"])


def composite_pixels(g, plans):
    out = []
    for comp in g.components:
        p = plans.get(comp.glyphName)
        if p is None or hasattr(comp, "transform"):
            return None
        for k, row in enumerate(p["rows"]):
            r = p["top"] - k
            for c, ch in enumerate(row):
                if ch == ON:
                    out.append((p["x0"] + c * NEW_PITCH + comp.x, BASE_Y + r * NEW_PITCH + comp.y))
    return out


def flatten_plan(pixels):
    x0 = min(x for x, y in pixels)
    cells = set()
    dup = 0
    for x, y in pixels:
        fc = (x - x0) / NEW_PITCH
        fr = (y - BASE_Y) / NEW_PITCH
        if abs(fc - round(fc)) > 0.03 or abs(fr - round(fr)) > 0.03:
            return None, 0
        key = (round(fc), round(fr))
        if key in cells:
            dup += 1
        cells.add(key)
    if not dup:
        return None, 0
    c1 = max(c for c, r in cells)
    top = max(r for c, r in cells)
    bot = min(r for c, r in cells)
    rows = ["".join(ON if (c, r) in cells else OFF for c in range(c1 + 1)) for r in range(top, bot - 1, -1)]
    return {"rows": rows, "top": top, "x0": x0}, dup


class SegmentPen(BasePen):
    def __init__(self, glyphset):
        super().__init__(glyphset)
        self.segs = []
        self.cur = None
        self.start = None

    def _moveTo(self, pt):
        self.cur = pt
        self.start = pt

    def _lineTo(self, pt):
        self.segs.append((self.cur, pt))
        self.cur = pt

    def _qCurveToOne(self, p1, p2):
        p0 = self.cur
        for k in range(1, 9):
            t = k / 8
            u = 1 - t
            self._lineTo((u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]))

    def _curveToOne(self, p1, p2, p3):
        p0 = self.cur
        for k in range(1, 9):
            t = k / 8
            u = 1 - t
            self._lineTo((u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
                          u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]))

    def _closePath(self):
        if self.cur != self.start:
            self.segs.append((self.cur, self.start))
        self.cur = self.start

    def _endPath(self):
        self.cur = None


def row_spans(glyphset, name, pitch, base):
    pen = SegmentPen(glyphset)
    glyphset[name].draw(pen)
    spans = {}
    for (xa, ya), (xb, yb) in pen.segs:
        if ya == yb:
            continue
        lo, hi = min(ya, yb), max(ya, yb)
        for r in range(math.ceil((lo - base) / pitch - 0.5), math.floor((hi - base) / pitch - 0.5) + 1):
            yc = base + (r + 0.5) * pitch
            x = xa + (yc - ya) * (xb - xa) / (yb - ya)
            a, b = spans.get(r, (math.inf, -math.inf))
            spans[r] = (min(a, x), max(b, x))
    return spans


def pair_gaps(sl, sr, adv, kern, pitch):
    g0 = None
    g1 = None
    for r, (a, b) in sl.items():
        if r in sr:
            v = (adv + kern + sr[r][0] - b) / pitch
            g0 = v if g0 is None else min(g0, v)
        for rr in (r - 1, r + 1):
            if rr in sr:
                v = (adv + kern + sr[rr][0] - b) / pitch
                g1 = v if g1 is None else min(g1, v)
    return g0, g1


def snap_gap(g):
    return round(g) if abs(g - round(g)) < 0.05 else g


def pair_subtables(font):
    for lk in font["GPOS"].table.LookupList.Lookup:
        for st in lk.SubTable:
            if lk.LookupType == 9:
                st = st.ExtSubTable
            if getattr(st, "LookupType", lk.LookupType) != 2:
                continue
            if st.Format != 1:
                raise SystemExit("class based kerning (PairPos format 2) is not handled")
            yield st


def rederive_kerning(font, src):
    gw = font.getGlyphSet()
    gs = src.getGlyphSet()
    hw = font["hmtx"]
    hs = src["hmtx"]
    cw = {}
    cs = {}

    def spans_w(n):
        if n not in cw:
            cw[n] = row_spans(gw, n, NEW_PITCH, BASE_Y)
        return cw[n]

    def spans_s(n):
        if n not in cs:
            cs[n] = row_spans(gs, n, OLD_PITCH, 0)
        return cs[n]

    pairs = []
    for st in pair_subtables(font):
        cov = st.Coverage.glyphs
        for i, ps in enumerate(st.PairSet):
            left = cov[i]
            for pv in ps.PairValueRecord:
                v1 = pv.Value1
                if v1 is None or not hasattr(v1, "XAdvance"):
                    continue
                right = pv.SecondGlyph
                k_src = v1.XAdvance
                if k_src == 0:
                    pairs.append([left, right, 0, 0, None, None, None, None])
                    continue
                g0s, g1s = pair_gaps(spans_s(left), spans_s(right), hs[left][0], k_src, OLD_PITCH)
                g0w, g1w = pair_gaps(spans_w(left), spans_w(right), hw[left][0], 0, NEW_PITCH)
                bounds = []
                same_row = g0s is not None and g0w is not None
                if same_row:
                    bounds.append(g0w - snap_gap(g0s))
                if g1s is not None and g1w is not None:
                    bounds.append(g1w - (min(snap_gap(g1s), 0) if same_row else snap_gap(g1s)))
                if bounds:
                    m = math.floor(min(bounds) + 1e-6)
                else:
                    m = round(-k_src / OLD_PITCH)
                k_new = otRound(-m * NEW_PITCH)
                if k_src < 0:
                    k_new = min(k_new, 0)
                else:
                    k_new = max(k_new, 0)
                v1.XAdvance = k_new
                r0 = None if g0w is None else round(g0w + k_new / NEW_PITCH, 3)
                r1 = None if g1w is None else round(g1w + k_new / NEW_PITCH, 3)
                pairs.append([left, right, k_src, k_new, None if g0s is None else round(g0s, 3), r0,
                              None if g1s is None else round(g1s, 3), r1])
    return pairs


def build_face(face, data, widened, overrides, report, accents="grid", shared=None, kern_report=None):
    kern_report = {} if kern_report is None else kern_report
    font = TTFont(SRC / f"{face['file']}.ttf", recalcTimestamp=False)
    glyf = font["glyf"]
    hmtx = font["hmtx"]
    order = font.getGlyphOrder()
    dot_ratio = data["pixel"].get("diameterOverPitch", 1.0) if face["dot"] else 1.0
    plans = {}
    entries = {}
    for name in order:
        rec = data["glyphs"][name]
        ov, ovface = resolve_override(overrides, face, name)
        if rec["kind"] == "simple" or ov is not None:
            if rec["kind"] == "simple":
                key = (tuple(rec["bitmap"]["rows"]), face["bold"])
                w = widened[key]
            else:
                w = None
            plan = plan_simple(name, rec, w, ov, face)
            if ov is not None:
                plan["source"] = f"override ({ovface})"
            plans[name] = plan
    for name in order:
        rec = data["glyphs"][name]
        e = {"kind": rec["kind"], "advOld": rec["advanceUnits"]}
        if name in plans:
            p = plans[name]
            glyf[name] = make_glyph(outline_for(p, face["dot"], dot_ratio))
            e.update({"source": p["source"], "cols": [p["wold"], p["wnew"]], "adv": p["adv"], "flags": p["flags"]})
            if p["info"]:
                e.update({"E": p["info"].get("E"), "cost": p["info"].get("cost"), "symmetric": p["info"].get("symmetric")})
            hmtx[name] = (p["adv"], 0)
        elif rec["kind"] == "composite":
            g = glyf[name]
            pc = plan_composite(name, rec, g, plans, data, accents)
            names = [c.glyphName for c in g.components]
            sigs = [plan_sig(plans[n]) if n in plans else None for n in names]
            if shared is not None and not face["dot"]:
                shared.setdefault(face["weight"], {})[name] = {"comps": names, "sigs": sigs, "offsets": pc["offsets"]}
            twin = (shared or {}).get(face["weight"], {}).get(name) if face["dot"] else None
            if twin and twin["comps"] == names and twin["sigs"] == sigs and None not in sigs:
                if twin["offsets"] != pc["offsets"]:
                    pc["notes"].append(f"offsets taken from the solid face (own result was {pc['offsets']})")
                pc["offsets"] = twin["offsets"]
                e["offsetsFrom"] = "solid face"
            for comp, (x, y) in zip(g.components, pc["offsets"]):
                comp.x = x
                comp.y = y
            if hasattr(g, "program"):
                g.program = ttProgram.Program()
                g.program.fromBytecode(b"")
            e.update({"source": "composite", "base": pc["base"], "notes": pc["notes"], "offsets": pc["offsets"]})
            entries[name] = e
            continue
        else:
            hmtx[name] = (rec["advanceUnits"], 0)
            e.update({"source": "empty", "adv": rec["advanceUnits"]})
        entries[name] = e
    for name in order:
        rec = data["glyphs"][name]
        if name in plans or rec["kind"] != "composite":
            continue
        g = glyf[name]
        comps = g.components
        adv_old = rec["advanceUnits"]
        mm = [c for c in comps if c.flags & USE_MY_METRICS]
        g.recalcBounds(glyf)
        jb = rec.get("boundsUnits")
        if mm:
            adv = hmtx[mm[0].glyphName][0]
        elif adv_old == 0:
            adv = 0
        else:
            base = entries[name]["base"]
            bj = [c for c in rec["components"] if c["glyph"] == base][0]
            if abs(adv_old - data["glyphs"][base]["advanceUnits"]) <= 2 and bj["dxUnits"] == 0:
                adv = hmtx[base][0]
            elif jb:
                adv = otRound(g.xMax + (adv_old - jb[2]))
            else:
                adv = adv_old
        twin = (shared or {}).get(face["weight"], {}).get(name) if face["dot"] else None
        if entries[name].get("offsetsFrom") and twin and "adv" in twin:
            adv = twin["adv"]
        if shared is not None and not face["dot"] and name in shared.get(face["weight"], {}):
            shared[face["weight"]][name]["adv"] = adv
        hmtx[name] = (adv, 0)
        entries[name]["adv"] = adv
    for name in order:
        g = glyf[name]
        if name in plans or not g.isComposite():
            continue
        pix = composite_pixels(g, plans)
        if not pix:
            continue
        plan, dup = flatten_plan(pix)
        if plan is None:
            continue
        glyf[name] = make_glyph(outline_for(plan, face["dot"], dot_ratio))
        entries[name]["source"] = "composite, flattened"
        entries[name]["flattened"] = f"{dup} pixel(s) drawn by two components merged into one"
    for name in order:
        g = glyf[name]
        if g.numberOfContours != 0:
            g.recalcBounds(glyf)
            hmtx[name] = (hmtx[name][0], g.xMin)
        else:
            hmtx[name] = (hmtx[name][0], 0)
    for tag in ("fpgm", "prep", "cvt ", "DSIG", "hdmx", "LTSH", "VDMX"):
        if tag in font:
            del font[tag]
    maxp = font["maxp"]
    for attr in ("maxZones", "maxTwilightPoints", "maxStorage", "maxFunctionDefs", "maxInstructionDefs",
                 "maxStackElements", "maxSizeOfInstructions"):
        if hasattr(maxp, attr):
            setattr(maxp, attr, 1 if attr == "maxZones" else 0)
    src = TTFont(SRC / f"{face['file']}.ttf")
    kern_report[face["file"]] = rederive_kerning(font, src)
    os2 = font["OS/2"]
    os2.sCapHeight = CAP_HEIGHT
    os2.sxHeight = X_HEIGHT
    advs = [hmtx[n][0] for n in order if hmtx[n][0] > 0]
    os2.xAvgCharWidth = otRound(sum(advs) / len(advs))
    for rec in font["name"].names:
        if rec.nameID in (3, 4):
            s = rec.toUnicode()
            if not s.endswith(" Wide"):
                rec.string = s + " Wide"
    report[face["file"]] = entries
    return font


def write_woff2(ttf, woff2):
    cmd = [sys.executable, "-m", "fontTools.subset", str(ttf)] + SUBSET_ARGS + [f"--output-file={woff2}"]
    subprocess.run(cmd, check=True)


def served_advances(face):
    path = SERVED / f"{face['file']}.woff2"
    if not path.exists():
        return {}
    f = TTFont(path)
    src = TTFont(SRC / f"{face['file']}.ttf")
    order = f.getGlyphOrder()
    names = src.getGlyphOrder()
    if len(order) != len(names):
        return {}
    return {names[i]: f["hmtx"][order[i]][0] for i in range(len(order))}


def kern_summary(pairs):
    live = [p for p in pairs if p[2] != 0]
    gaps = [p[5] for p in live if p[5] is not None]
    return {
        "pairs": len(pairs),
        "changed": sum(1 for p in live if p[2] != p[3]),
        "dropped": sum(1 for p in live if p[3] == 0),
        "valuesPx": {str(round(v / NEW_PITCH, 2)): n for v, n in sorted(Counter(p[3] for p in live).items())},
        "sameRowGapPx": {str(v): n for v, n in sorted(Counter(round(g * 4) / 4 for g in gaps).items())},
        "minSameRowGapPx": min(gaps) if gaps else None,
        "minAdjacentRowGapPx": min((p[7] for p in live if p[7] is not None), default=None),
    }


def main():
    ap = argparse.ArgumentParser(description="Build the wide Offbit faces from the extracted bitmaps.")
    ap.add_argument("--overrides", default=str(OVERRIDES))
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--no-woff2", action="store_true")
    ap.add_argument("--accents", choices=["grid", "exact"], default="grid",
                    help="grid: an accent that sat on the pixel grid in the source stays on the grid (up to half a pixel off centre); "
                         "exact: every centred accent is centred exactly, even half a pixel off the grid")
    args = ap.parse_args()
    out = Path(args.out)
    (out / "ttf").mkdir(parents=True, exist_ok=True)
    (out / "woff2").mkdir(parents=True, exist_ok=True)
    (out / "bitmaps").mkdir(parents=True, exist_ok=True)
    overrides, ov_sources = load_overrides(Path(args.overrides))
    datas = {f["file"]: json.loads((BITMAPS / f"{f['file']}.json").read_text()) for f in FACES}
    jobs = {}
    for f in FACES:
        for name, rec in datas[f["file"]]["glyphs"].items():
            if rec["kind"] == "simple":
                jobs[(tuple(rec["bitmap"]["rows"]), f["bold"])] = True
    keys = list(jobs)
    with ProcessPoolExecutor(max_workers=args.jobs) as ex:
        results = list(ex.map(widen_job, [(list(k[0]), k[1]) for k in keys], chunksize=8))
    widened = dict(zip(keys, results))
    report = {}
    summary = {}
    shared = {}
    kerning = {}
    for f in FACES:
        data = datas[f["file"]]
        font = build_face(f, data, widened, overrides, report, args.accents, shared, kerning)
        ttf = out / "ttf" / f"{f['file']}.ttf"
        font.save(ttf)
        if not args.no_woff2:
            write_woff2(ttf, out / "woff2" / f"{f['file']}.woff2")
        served = served_advances(f)
        entries = report[f["file"]]
        built = TTFont(ttf)
        deltas = []
        for name, e in entries.items():
            adv_new = built["hmtx"][name][0]
            e["adv"] = adv_new
            if name in served:
                e["advServed"] = served[name]
                e["delta"] = adv_new - served[name]
                deltas.append(e["delta"])
        bm_out = {}
        for name in built.getGlyphOrder():
            e = entries[name]
            rec = data["glyphs"][name]
            item = {"kind": e["kind"], "source": e.get("source"), "advancePx": round(built["hmtx"][name][0] / NEW_PITCH, 3)}
            if "cols" in e:
                item["lsbPx"] = round(built["hmtx"][name][1] / NEW_PITCH, 3)
            bm_out[name] = item
        planned = {}
        for name in built.getGlyphOrder():
            rec = data["glyphs"][name]
            ov, ovface = resolve_override(overrides, f, name)
            if rec["kind"] == "simple" or ov is not None:
                if ov is not None:
                    rows = list(ov["rows"])
                    top = ov.get("top", rec["bitmap"]["top"] if rec.get("bitmap") else len(rows) - 1)
                else:
                    rows = widened[(tuple(rec["bitmap"]["rows"]), f["bold"])][0]
                    top = rec["bitmap"]["top"]
                bm_out[name].update({"top": top, "rows": rows, "oldRows": rec["bitmap"]["rows"] if rec.get("bitmap") else None,
                                     "oldTop": rec["bitmap"]["top"] if rec.get("bitmap") else None})
        (out / "bitmaps" / f"{f['file']}.json").write_text(json.dumps({"face": f["file"], "pitchUnits": NEW_PITCH,
                                                                         "baselineRowY": BASE_Y, "glyphs": bm_out}, indent=1))
        nz = [d for d in deltas if d != 0]
        summary[f["file"]] = {
            "glyphs": len(entries),
            "advanceDeltaUnits": {"min": min(deltas), "max": max(deltas), "mean": round(sum(deltas) / len(deltas), 2),
                                   "meanAbs": round(sum(abs(d) for d in deltas) / len(deltas), 2), "nonzero": len(nz)},
            "os2": {"sCapHeight": built["OS/2"].sCapHeight, "sxHeight": built["OS/2"].sxHeight,
                    "drawnXHeightTop": round(BASE_Y + 10 * NEW_PITCH, 1)},
            "overridesApplied": sorted(n for n, e in entries.items() if str(e.get("source", "")).startswith("override")),
            "flattened": sorted(n for n, e in entries.items() if e.get("flattened")),
            "offsetsFromSolid": sorted(n for n, e in entries.items() if e.get("offsetsFrom")),
            "xAvgCharWidth": built["OS/2"].xAvgCharWidth,
            "kerning": kern_summary(kerning[f["file"]]),
        }
        print(f["file"], json.dumps(summary[f["file"]]["advanceDeltaUnits"]), "->", ttf)
    (out / "report.json").write_text(json.dumps({"summary": summary, "glyphs": report, "kerning": kerning,
                                                  "overrideSources": {f"{k[0]}/{k[1]}": v for k, v in ov_sources.items()}},
                                                 indent=1, default=list))


if __name__ == "__main__":
    main()
