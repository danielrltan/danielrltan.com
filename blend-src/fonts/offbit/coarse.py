import io
import json
import math
import subprocess
import sys
import unicodedata
from pathlib import Path

import numpy as np
from fontTools.misc.roundTools import otRound
from fontTools.otlLib.builder import buildPairPosClassesSubtable, buildPairPosGlyphsSubtable, buildValue
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import ttProgram
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphCoordinates

HERE = Path(__file__).resolve().parent
LATTICE = HERE / "overrides" / "coarse.json"
TTF = HERE / "wide" / "ttf"
WOFF2 = HERE / "wide" / "woff2"
REPORT = HERE / "wide" / "coarse-report.json"

P = 80
BASE_Y = 70
S0 = 95
STEM = 47
S_MIN = 40
CLAMP = 0.10
NO_LOWER_CLAMP = ("W",)
SB_OVERRIDE = {"I": (47, 48), "i": (47, 48), "T": (47, 48), "k": (47, 48), "v": (47, 48), "y": (47, 48), "z": (47, 48), "l": (47, 27), "lslash": (47, 27), "comma": (-43, 37), "semicolon": (-43, 37)}
STEM_SIDE = {"L": "left", "J": "right"}

KERN_TARGET = 95
KERN_ONSET = 105
KERN_MIN = 10
KERN_CLEAR = 47
KERN_MIN_GAP = 40
KERN_FLOOR = -2 * P
PUNCT = frozenset((
    "hyphen", "endash", "emdash", "period", "comma", "colon", "semicolon", "ellipsis", "periodcentered", "bullet",
    "quotesingle", "quotedbl", "quoteleft", "quoteright", "quotedblleft", "quotedblright", "asterisk", "plus",
    "numbersign", "slash", "exclam", "question", "parenleft", "parenright", "ampersand", "at", "percent",
))
TAIL_LEFT = ("l", "lacute", "uni013C", "lslash", "fl", "f_f_l")
TAIL_GAP = 133
TAIL_CLEAR = 75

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

VERSION = "1.100"
REVISION = 1.1

BOLD = "OffBit-DotBold"
FACES = ((BOLD, 1.0), ("OffBit-Dot", 0.82))

COMPOSED = {
    "fi": ["f", "i"],
    "fl": ["f", "l"],
    "f_f": ["f", "f"],
    "f_f_i": ["f", "f", "i"],
    "f_f_l": ["f", "f", "l"],
    "IJ": ["I", "J"],
    "ij": ["i", "j"],
}
ALIASES = {"f.ss01": "f", "g.ss01": "g", "t.ss01": "t", "Q.ss01": "Q", "R.ss01": "R", "kgreenlandic": "k"}
DOTLESS = {"dotlessi": "i", "uni0237": "j"}
SPECIAL = {"Ldot": ("L", "middot"), "ldot": ("l", "middot")}

MARK_OF = {
    "\u0300": "grave",
    "\u0301": "acute",
    "\u0302": "circumflex",
    "\u0303": "tilde",
    "\u0304": "macron",
    "\u0306": "breve",
    "\u0307": "dotaccent",
    "\u0308": "dieresis",
    "\u030a": "ring",
    "\u030b": "hungarumlaut",
    "\u030c": "caron",
    "\u0326": "commaaccent",
    "\u0327": "cedilla",
    "\u0328": "ogonek",
}
COMMA_FOR_CEDILLA = set("GKLNRTklnrt")
CARON_VERTICAL = set("dlLt")

TOP_MARKS = {
    "grave": ((-1, 7), (0, 6)),
    "acute": ((1, 7), (0, 6)),
    "circumflex": ((0, 7), (-1, 6), (1, 6)),
    "caron": ((-1, 7), (1, 7), (0, 6)),
    "tilde": ((-1, 7), (0, 7), (2, 7), (-2, 6), (0, 6), (1, 6)),
    "tildenarrow": ((0, 7), (1, 7), (-1, 6), (0, 6)),
    "macron": ((-1, 6), (0, 6), (1, 6)),
    "breve": ((-1, 7), (1, 7), (-1, 6), (0, 6), (1, 6)),
    "dotaccent": ((0, 6),),
    "dieresis": ((-1, 6), (1, 6)),
    "ring": ((-0.5, 7), (0.5, 7), (-0.5, 6), (0.5, 6)),
    "hungarumlaut": ((0, 7), (2, 7), (-1, 6), (1, 6)),
    "turnedcomma": ((-1, 7), (0, 6)),
}
BOTTOM_MARKS = {
    "cedilla": ((0, -1), (-1, -2), (0, -2)),
    "commaaccent": ((0, -1), (-1, -2)),
}
OGONEK = ((-1, -1), (-1, -2), (0, -2))
SIDE_ROWS = {"caronvertical": (5, 6), "middot": (3,)}
SIDE_ROWS_FOR = {("t", "caronvertical"): (6, 7)}

BAND = 10
BAND_BASE = -400
NBANDS = 150
ANG = np.arange(48) * (2 * math.pi / 48)


def read_sources():
    raw = {}
    for name, _ in FACES:
        path = TTF / f"{name}.ttf"
        if not path.exists():
            raise SystemExit(f"{path} is missing; run wide.py first")
        raw[name] = path.read_bytes()
        if abs(load(raw, name)["head"].fontRevision - 1.0) > 1e-3:
            raise SystemExit(f"{path} is already a lattice build; run wide.py again first")
    return raw


def load(raw, name):
    return TTFont(io.BytesIO(raw[name]), recalcTimestamp=False)


def dot_template(radius):
    k = radius / math.cos(math.pi / 8)
    pts = []
    for q in range(4):
        a0 = -q * math.pi / 2
        pts.append((radius * math.cos(a0), radius * math.sin(a0), 1))
        for s in (1, 3):
            a = a0 - s * math.pi / 8
            pts.append((k * math.cos(a), k * math.sin(a), 0))
    return [(otRound(x), otRound(y), f) for x, y, f in pts]


def make_glyph(contours):
    g = Glyph()
    if not contours:
        g.numberOfContours = 0
        return g
    coords, flags, ends = [], [], []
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


def cells_of(rec):
    out = []
    top = rec["top"]
    for k, row in enumerate(rec["rows"]):
        for c, ch in enumerate(row):
            if ch == "#":
                out.append((c, top - k))
    return out


def ncols_of(rec):
    return max(len(r) for r in rec["rows"])


def half_up(x):
    return int(math.floor(x + 0.5))


def half_down(x):
    return int(math.ceil(x - 0.5))


def old_contours(font, name):
    glyf = font["glyf"]
    coords, ends, flags = glyf[name].getCoordinates(glyf)
    out = []
    start = 0
    for e in ends:
        out.append(tuple((otRound(coords[i][0]), otRound(coords[i][1]), flags[i] & 1) for i in range(start, e + 1)))
        start = e + 1
    return out


def contour_signs(glyf, name):
    g = glyf[name]
    if not g.isComposite():
        return [1] * max(g.numberOfContours, 0)
    out = []
    for c in g.components:
        t = getattr(c, "transform", None)
        det = 1 if t is None else t[0][0] * t[1][1] - t[0][1] * t[1][0]
        out += [s if det > 0 else -s for s in contour_signs(glyf, c.glyphName)]
    return out


def reverse_contour(ct):
    i = next(j for j, p in enumerate(ct) if p[2])
    rot = list(ct[i:]) + list(ct[:i])
    return [rot[0]] + rot[:0:-1]


def flat_contours(font, name):
    cts = old_contours(font, name)
    signs = contour_signs(font["glyf"], name)
    if len(signs) != len(cts):
        raise SystemExit("contour count mismatch while flattening " + name)
    return [list(ct) if s > 0 else reverse_contour(ct) for ct, s in zip(cts, signs)]


def old_bounds(font, name):
    glyf = font["glyf"]
    g = glyf[name]
    g.recalcBounds(glyf)
    return g.xMin, g.xMax


def spacing(coarse, base, s0):
    hmtx_old = base["hmtx"]
    adv, lsb, rule = {}, {}, {}
    for n in sorted(coarse):
        nc = ncols_of(coarse[n])
        old = hmtx_old[n][0]
        if n in SB_OVERRIDE:
            left, right = SB_OVERRIDE[n]
            adv[n] = nc * P + left + right
            lsb[n] = left
            rule[n] = "override"
            continue
        lo = math.ceil((1 - CLAMP) * old - nc * P)
        hi = math.floor((1 + CLAMP) * old - nc * P)
        want = s0 if n in NO_LOWER_CLAMP else max(s0, lo)
        s = max(min(want, hi), S_MIN)
        adv[n] = nc * P + s
        side = STEM_SIDE.get(n)
        if side == "left":
            lsb[n] = min(STEM, s)
        elif side == "right":
            lsb[n] = s - min(STEM, s)
        else:
            lsb[n] = s // 2
        if n in NO_LOWER_CLAMP and s0 < lo:
            rule[n] = "S0, lower clamp waived"
        elif s == s0:
            rule[n] = "S0"
        elif s == S_MIN and want > hi:
            rule[n] = "S_MIN floor over upper clamp"
        elif s == hi:
            rule[n] = "upper clamp"
        else:
            rule[n] = "lower clamp"
    return adv, lsb, rule


def accent_specs(font, lattice):
    cmap = font.getBestCmap()
    specs = {}
    for u in sorted(cmap):
        g = cmap[u]
        if g in lattice or g in specs:
            continue
        if g in SPECIAL:
            base, mark = SPECIAL[g]
            specs[g] = {"base": base, "mark": mark, "kind": "side"}
            continue
        nfd = unicodedata.normalize("NFD", chr(u))
        if len(nfd) != 2 or not ("A" <= nfd[0] <= "Z" or "a" <= nfd[0] <= "z"):
            continue
        mark = MARK_OF.get(nfd[1])
        if mark is None:
            continue
        b = nfd[0]
        if mark == "cedilla" and b == "g":
            mark, kind = "turnedcomma", "top"
        elif mark == "cedilla" and b in COMMA_FOR_CEDILLA:
            mark, kind = "commaaccent", "bottom"
        elif mark == "caron" and b in CARON_VERTICAL:
            mark, kind = "caronvertical", "side"
        elif mark in BOTTOM_MARKS:
            kind = "bottom"
        elif mark == "ogonek":
            kind = "ogonek"
        else:
            kind = "top"
        base = cmap.get(ord(b))
        if kind == "top" and b in "ij":
            base = {"i": "dotlessi", "j": "uni0237"}[b]
        specs[g] = {"base": base, "mark": mark, "kind": kind}
    return specs


def build_accent(spec, cells, adv, lsb):
    base = spec["base"]
    bc = cells[base]
    kind, mark = spec["kind"], spec["mark"]
    top_row = max(r for _, r in bc)
    out = list(bc)
    a = adv[base]
    if kind == "top":
        if top_row >= 5:
            return None
        body = [c for c, r in bc if 0 <= r <= 4]
        anchor = half_up((min(body) + max(body)) / 2)
        if mark == "tilde" and max(body) == min(body):
            mark = "tildenarrow"
        out += [(anchor + dc, r) for dc, r in TOP_MARKS[mark]]
    elif kind == "bottom":
        foot = [c for c, r in bc if r == 0]
        anchor = half_down((min(foot) + max(foot)) / 2)
        out += [(anchor + dc, r) for dc, r in BOTTOM_MARKS[mark]]
    elif kind == "ogonek":
        anchor = max(c for c, r in bc if r == 0)
        out += [(anchor + dc, r) for dc, r in OGONEK]
    else:
        rows = SIDE_ROWS_FOR.get((base, mark), SIDE_ROWS[mark])
        near = [c for c, r in bc if r in rows]
        col = max(near) + 2
        out += [(col, r) for r in rows]
        grow = max(c for c, _ in out) - max(c for c, _ in bc)
        if grow > 0:
            a += grow * P
    return {"cells": out, "adv": a, "lsb": lsb[base]}


def dot_centers(cells, x0):
    return [(x0 + c * P + P / 2, BASE_Y + r * P + P / 2) for (c, r) in cells]


def glyph_circles(cells, lsb, extra):
    out = [(x, y, P / 2) for x, y in dot_centers(cells, lsb)]
    for ct in extra:
        xs = [p[0] for p in ct]
        ys = [p[1] for p in ct]
        out.append(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(max(xs) - min(xs), max(ys) - min(ys)) / 2))
    return out


def band_profile(circles):
    lo = np.full(NBANDS, np.inf)
    hi = np.full(NBANDS, -np.inf)
    for cx, cy, r in circles:
        xs = np.concatenate([cx + r * np.cos(ANG), [cx]])
        ys = np.concatenate([cy + r * np.sin(ANG), [cy]])
        b = np.floor(ys / BAND).astype(int) - BAND_BASE // BAND
        np.minimum.at(lo, b, xs)
        np.maximum.at(hi, b, xs)
    return lo, hi


def clearance_need(cA, allc, starts, offset, clear):
    dx0 = cA[:, 0][:, None] - allc[:, 0][None, :] - offset
    dy = allc[:, 1][None, :] - cA[:, 1][:, None]
    D = cA[:, 2][:, None] + allc[:, 2][None, :] + clear
    m = np.abs(dy) < D
    val = np.where(m, dx0 + np.sqrt(np.where(m, D * D - dy * dy, 0.0)), -np.inf)
    return np.maximum.reduceat(val.max(axis=0), starts)


def row_need(cA, allc, starts, offset, gap):
    dx0 = cA[:, 0][:, None] - allc[:, 0][None, :] - offset
    same = np.abs(allc[:, 1][None, :] - cA[:, 1][:, None]) < 1
    val = np.where(same, dx0 + cA[:, 2][:, None] + allc[:, 2][None, :] + gap, -np.inf)
    return np.maximum.reduceat(val.max(axis=0), starts)


def ink_box(circles):
    if not circles:
        return None
    return min(x - r for x, _, r in circles), max(x + r for x, _, r in circles)


def lattice_kerning(names, circles, adv, served, slack=2):
    n = len(names)
    profs = [band_profile(circles[g]) for g in names]
    box = {g: ink_box(circles[g]) for g in names}
    LO = np.stack([p[0] for p in profs])
    allc = np.array([c for g in names for c in circles[g]], dtype=float)
    counts = [len(circles[g]) for g in names]
    starts = np.concatenate([[0], np.cumsum(counts)[:-1]]).astype(int)
    kern = {}
    for i, g1 in enumerate(names):
        hiA = profs[i][1]
        idx = np.nonzero(np.isfinite(hiA))[0]
        best = np.full(n, np.inf)
        for db in range(-slack, slack + 1):
            j = idx + db
            ok = (j >= 0) & (j < NBANDS)
            vals = LO[:, j[ok]] - hiA[idx[ok]][None, :]
            best = np.minimum(best, vals.min(axis=1))
        g0 = best + adv[g1]
        cA = np.array(circles[g1], dtype=float)
        kE = clearance_need(cA, allc, starts, adv[g1], KERN_CLEAR)
        tail = g1 in TAIL_LEFT
        if tail:
            kR = row_need(cA, allc, starts, adv[g1], TAIL_GAP)
            kT = np.where(np.isfinite(kR), np.maximum(kR, clearance_need(cA, allc, starts, adv[g1], TAIL_CLEAR)), np.inf)
        for j2, g2 in enumerate(names):
            g = g0[j2]
            k0 = 0
            if np.isfinite(g) and g > KERN_ONSET:
                k0 = int(round(KERN_TARGET - g))
            k = max(k0, min(served.get((g1, g2), 0), KERN_FLOOR))
            if np.isfinite(kE[j2]):
                k = max(k, int(math.ceil(kE[j2] - 1e-9)))
            if tail and np.isfinite(kT[j2]):
                k = min(k, int(math.ceil(kT[j2] - 1e-9)))
            if (g1 in PUNCT or g2 in PUNCT) and box[g1] and box[g2]:
                k = max(k, min(0, int(math.ceil(box[g1][1] + KERN_CLEAR - adv[g1] - box[g2][0] - 1e-9))))
            if -KERN_MIN < k < 0:
                k = 0
            if k != 0:
                kern[(g1, g2)] = k
    return kern


def ink_elements(glyf, name):
    coords, ends, _ = glyf[name].getCoordinates(glyf)
    out = []
    start = 0
    for e in ends:
        pts = [(coords[i][0], coords[i][1]) for i in range(start, e + 1)]
        start = e + 1
        xs = [x for x, _ in pts]
        ys = [y for _, y in pts]
        w = max(xs) - min(xs)
        if len(pts) == 12 and abs(w - (max(ys) - min(ys))) <= 2:
            out.append(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, w / 2))
            continue
        for i, (x0, y0) in enumerate(pts):
            x1, y1 = pts[(i + 1) % len(pts)]
            for t in range(8):
                out.append((x0 + (x1 - x0) * t / 8, y0 + (y1 - y0) * t / 8, 0.0))
    return np.array(out, dtype=float).reshape(-1, 3)


def mixed_needs(font, lattice):
    glyf = font["glyf"]
    hmtx = font["hmtx"]
    marks = font["GDEF"].table.GlyphClassDef.classDefs
    names = [g for g in font.getGlyphOrder() if not g.startswith(".") and marks.get(g) != 3 and glyf[g].numberOfContours]
    ink = {g: ink_elements(glyf, g) for g in names}
    sides = {True: [g for g in names if g not in lattice], False: [g for g in names if g in lattice]}
    stacked = {}
    for side, group in sides.items():
        counts = [len(ink[g]) for g in group]
        stacked[side] = (group, np.concatenate([ink[g] for g in group]), np.concatenate([[0], np.cumsum(counts)[:-1]]).astype(int))
    need = {}
    for g1 in names:
        group, allc, starts = stacked[g1 in lattice]
        kE = clearance_need(ink[g1], allc, starts, hmtx[g1][0], KERN_MIN_GAP)
        for g2, v in zip(group, kE):
            if np.isfinite(v):
                need[(g1, g2)] = int(math.ceil(v - 1e-9))
    return need


def read_kern(font):
    pairs = {}
    for lk in font["GPOS"].table.LookupList.Lookup:
        if lk.LookupType != 2:
            continue
        for st in lk.SubTable:
            if st.Format != 1 or st.ValueFormat1 != 4 or st.ValueFormat2 != 0:
                raise SystemExit("only glyph-pair XAdvance kerning is handled")
            for g1, ps in zip(st.Coverage.glyphs, st.PairSet):
                for pv in ps.PairValueRecord:
                    pairs[(g1, pv.SecondGlyph)] = pv.Value1.XAdvance
    return pairs


def write_kern(font, pairs, lattice):
    lookups = [lk for lk in font["GPOS"].table.LookupList.Lookup if lk.LookupType == 2]
    if len(lookups) != 1:
        raise SystemExit("expected one pair-kerning lookup")
    lk = lookups[0]
    gmap = font.getReverseGlyphMap()
    names = sorted(lattice)
    inner = {k: v for k, v in pairs.items() if k[0] in lattice and k[1] in lattice and v != 0}
    outer = {k: v for k, v in pairs.items() if not (k[0] in lattice and k[1] in lattice) and v != 0}
    left, right = {}, {}
    for g in names:
        left.setdefault(tuple(inner.get((g, h), 0) for h in names), []).append(g)
        right.setdefault(tuple(inner.get((h, g), 0) for h in names), []).append(g)
    lcls = [tuple(v) for k, v in sorted(left.items(), key=lambda t: t[1]) if any(k)]
    rcls = [tuple(v) for k, v in sorted(right.items(), key=lambda t: t[1]) if any(k)]
    classed = {}
    for c1 in lcls:
        for c2 in rcls:
            v = inner.get((c1[0], c2[0]), 0)
            if v:
                classed[(c1, c2)] = (buildValue({"XAdvance": v}), None)
    subtables = []
    if outer:
        data = {k: (buildValue({"XAdvance": v}), None) for k, v in sorted(outer.items())}
        subtables.append(buildPairPosGlyphsSubtable(data, gmap, valueFormat1=4, valueFormat2=0))
    if classed:
        subtables.append(buildPairPosClassesSubtable(classed, gmap, valueFormat1=4, valueFormat2=0))
    lk.SubTable = subtables
    lk.SubTableCount = len(subtables)
    return len(lcls), len(rcls)


def cap_accent_extras(font, specs_old, lattice_cells, lattice_lsb):
    extras = {}
    failed = []
    for g in sorted(specs_old):
        base = specs_old[g]
        top = max(y for ct in old_contours(font, base) for _, y, _ in ct)
        pool = [ct for ct in old_contours(font, g) if min(y for _, y, _ in ct) > top]
        if not pool:
            failed.append(g)
            continue
        xs = [x for x, _ in dot_centers(lattice_cells[base], lattice_lsb[base])]
        new_mid = (min(xs) + max(xs)) / 2
        o0, o1 = old_bounds(font, base)
        dx = otRound(new_mid - (o0 + o1) / 2)
        extras[g] = [[(x + dx, y, f) for x, y, f in ct] for ct in pool]
    return extras, failed


def finish_tables(font):
    font["OS/2"].recalcAvgCharWidth(font)
    font["head"].fontRevision = REVISION
    for rec in font["name"].names:
        if rec.nameID in (3, 5):
            s = rec.toUnicode()
            if "Version 1.000" in s:
                rec.string = s.replace("Version 1.000", "Version " + VERSION)


def build_face(raw, name, ratio, geo, extras, lat_kern):
    font = load(raw, name)
    glyf = font["glyf"]
    hmtx = font["hmtx"]
    order = font.getGlyphOrder()
    lattice = set(geo)

    def uses_lattice(g):
        gl = glyf[g]
        if not gl.isComposite():
            return False
        return any(c.glyphName in lattice or uses_lattice(c.glyphName) for c in gl.components)

    decomposed = []
    flat = {}
    for g in order:
        if g in lattice or not glyf[g].isComposite() or not uses_lattice(g):
            continue
        flat[g] = flat_contours(font, g)
        decomposed.append(g)
    for g in decomposed:
        glyf[g] = make_glyph(flat[g])
        glyf[g].recalcBounds(glyf)

    old_kern = read_kern(font)

    tpl = dot_template(P * ratio / 2)
    for n in sorted(geo):
        rec = geo[n]
        cs = dot_centers(rec["cells"], rec["lsb"])
        ordered = sorted(((otRound(x), otRound(y)) for x, y in cs), key=lambda t: (-t[1], t[0]))
        contours = [[(cx + x, cy + y, f) for x, y, f in tpl] for cx, cy in ordered]
        contours += [list(ct) for ct in extras.get(n, [])]
        glyf[n] = make_glyph(contours)
        glyf[n].recalcBounds(glyf)
        hmtx[n] = (rec["adv"], glyf[n].xMin if glyf[n].numberOfContours else 0)

    need = mixed_needs(font, lattice)
    new_kern = dict(lat_kern)
    relaxed = []
    for (g1, g2), k in sorted(old_kern.items()):
        a, b = g1 in lattice, g2 in lattice
        if a and b:
            continue
        nk = max(k, need.get((g1, g2), k))
        if nk != k:
            relaxed.append([g1, g2, k, nk])
        new_kern[(g1, g2)] = nk
    added = []
    for pair, k in sorted(need.items()):
        if k > 0 and pair not in old_kern:
            new_kern[pair] = k
            added.append([pair[0], pair[1], k])
    classes = write_kern(font, new_kern, lattice)
    finish_tables(font)

    WOFF2.mkdir(parents=True, exist_ok=True)
    ttf = TTF / f"{name}.ttf"
    font.save(ttf)
    subprocess.run([sys.executable, "-m", "fontTools.subset", str(ttf)] + SUBSET_ARGS + [f"--output-file={WOFF2 / f'{name}.woff2'}"], check=True)
    added.sort(key=lambda t: (-t[2], t[0], t[1]))
    return {"kernPairs": sum(1 for v in new_kern.values() if v), "kernClasses": list(classes), "mixedRelaxed": relaxed, "mixedAdded": len(added),
            "mixedAddedLargest": added[:20], "decomposed": decomposed, "xAvgCharWidth": font["OS/2"].xAvgCharWidth}


def main():
    s0 = S0
    data = json.loads(LATTICE.read_text())["lattice"]
    raw = read_sources()
    fonts = {name: load(raw, name) for name, _ in FACES}
    base = fonts[BOLD]
    order = set(base.getGlyphOrder())

    adv, lsb, rule = spacing(data, base, s0)
    cells = {n: cells_of(data[n]) for n in data}
    method = {n: "drawn" for n in data}

    for n, srcg in sorted(ALIASES.items()):
        if n in order and n not in data:
            cells[n], adv[n], lsb[n], method[n] = list(cells[srcg]), adv[srcg], lsb[srcg], "copy of " + srcg
    for n, srcg in sorted(DOTLESS.items()):
        if n not in order:
            continue
        cells[n] = [c for c in cells[srcg] if c[1] <= 4]
        adv[n], lsb[n], method[n] = adv[srcg], lsb[srcg], srcg + " without its dot"

    comp_pairs = sorted({(p[i], p[i + 1]) for p in COMPOSED.values() for i in range(len(p) - 1)})
    comp_names = sorted({g for pr in comp_pairs for g in pr})
    served = read_kern(base)
    k0 = lattice_kerning(comp_names, {g: glyph_circles(cells[g], lsb[g], []) for g in comp_names}, adv, served)

    geo = {n: {"cells": cells[n], "adv": adv[n], "lsb": lsb[n]} for n in sorted(cells)}
    for lig in sorted(COMPOSED):
        if lig not in order:
            continue
        parts = COMPOSED[lig]
        x = 0
        cs = []
        for i, p in enumerate(parts):
            cs += [(c + (x + lsb[p]) / P, r) for c, r in cells[p]]
            x += adv[p]
            if i + 1 < len(parts):
                x += k0.get((p, parts[i + 1]), 0)
        geo[lig] = {"cells": cs, "adv": x, "lsb": 0}
        method[lig] = " + ".join(parts)

    specs = accent_specs(base, set(geo))
    old_method = {}
    for g in sorted(specs):
        rec = build_accent(specs[g], cells, adv, lsb)
        if rec is None:
            old_method[g] = specs[g]["base"]
            geo[g] = {"cells": list(cells[specs[g]["base"]]), "adv": adv[specs[g]["base"]], "lsb": lsb[specs[g]["base"]]}
            method[g] = specs[g]["base"] + " + old " + specs[g]["mark"]
        else:
            geo[g] = {"cells": rec["cells"], "adv": rec["adv"], "lsb": rec["lsb"]}
            method[g] = specs[g]["base"] + " + lattice " + specs[g]["mark"]

    extras = {}
    failed = {}
    for name, _ in FACES:
        extras[name], failed[name] = cap_accent_extras(fonts[name], old_method, cells, lsb)
    for g in sorted(set(failed[BOLD]) | set(failed[FACES[1][0]])):
        geo.pop(g)
        method[g] = "kept old drawing"

    names = sorted(geo)
    per_face = []
    for name, _ in FACES:
        circles = {g: glyph_circles(geo[g]["cells"], geo[g]["lsb"], extras[name].get(g, [])) for g in names}
        per_face.append(lattice_kerning(names, circles, {g: geo[g]["adv"] for g in names}, served))
    lat_kern = {}
    for pair in sorted(set().union(*per_face)):
        v = max(k.get(pair, 0) for k in per_face)
        if v:
            lat_kern[pair] = v

    report = {"S0": s0, "pitch": P, "faces": {}, "glyphs": {}, "derived": {}}
    for name, ratio in FACES:
        info = build_face(raw, name, ratio, geo, extras[name], lat_kern)
        info["dotDiameter"] = round(P * ratio, 2)
        report["faces"][name] = info
        print(name, "dot", round(P * ratio, 2), "kern pairs", info["kernPairs"], "mixed relaxed", len(info["mixedRelaxed"]),
              "decomposed", len(info["decomposed"]), "xAvgCharWidth", info["xAvgCharWidth"])

    for n in sorted(data):
        old = base["hmtx"][n][0]
        a = geo[n]["adv"]
        report["glyphs"][n] = {"cols": ncols_of(data[n]), "S": a - ncols_of(data[n]) * P, "lsb": geo[n]["lsb"], "adv": a,
                               "oldAdv": old, "pct": round(100.0 * (a - old) / old, 1), "rule": rule[n]}
    for n in sorted(geo):
        if n in data:
            continue
        old = base["hmtx"][n][0]
        report["derived"][n] = {"from": method[n], "adv": geo[n]["adv"], "oldAdv": old,
                                "pct": round(100.0 * (geo[n]["adv"] - old) / old, 1)}
    report["keptOld"] = sorted(g for g, m in method.items() if m == "kept old drawing")
    report["latticeKern"] = {"pairs": len(lat_kern), "negative": sum(1 for v in lat_kern.values() if v < 0),
                             "positive": sum(1 for v in lat_kern.values() if v > 0)}
    REPORT.write_text(json.dumps(report, indent=1, sort_keys=True) + "\n")
    print("lattice glyphs", len(geo), "lattice kern", report["latticeKern"])


if __name__ == "__main__":
    main()
