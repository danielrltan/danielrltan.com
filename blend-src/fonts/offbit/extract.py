import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont

SRC = Path(__file__).resolve().parent
OUT = Path(__file__).resolve().parent / "bitmaps"
FACES = ["OffBit-Regular", "OffBit-Bold", "OffBit-Dot", "OffBit-DotBold"]
PAIR = {"OffBit-Dot": "OffBit-Regular", "OffBit-DotBold": "OffBit-Bold"}
BULGE = 1.065


class FlatPen(BasePen):
    def __init__(self, glyphSet, steps=6):
        super().__init__(glyphSet)
        self.contours = []
        self.cur = None
        self.steps = steps

    def _moveTo(self, pt):
        self.cur = [tuple(pt)]

    def _lineTo(self, pt):
        self.cur.append(tuple(pt))

    def _qCurveToOne(self, p1, p2):
        p0 = self.cur[-1]
        for k in range(1, self.steps + 1):
            t = k / self.steps
            u = 1 - t
            self.cur.append((u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
                             u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]))

    def _curveToOne(self, p1, p2, p3):
        p0 = self.cur[-1]
        for k in range(1, self.steps + 1):
            t = k / self.steps
            u = 1 - t
            self.cur.append((u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
                             u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]))

    def _closePath(self):
        if self.cur and len(self.cur) > 1:
            self.contours.append(self.cur)
        self.cur = None

    _endPath = _closePath


def edges_of(contours):
    segs = []
    for c in contours:
        a = np.array(c, dtype=float)
        b = np.roll(a, -1, axis=0)
        segs.append(np.hstack([a, b]))
    if not segs:
        return np.zeros((0, 4))
    return np.vstack(segs)


def inside(E, P):
    res = np.zeros(len(P), dtype=bool)
    if len(E) == 0 or len(P) == 0:
        return res
    x0, y0, x1, y1 = E[:, 0], E[:, 1], E[:, 2], E[:, 3]
    step = max(1, 4000000 // max(1, len(E)))
    for s in range(0, len(P), step):
        px = P[s:s + step, 0][:, None]
        py = P[s:s + step, 1][:, None]
        isl = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)
        up = (y0 <= py) & (y1 > py) & (isl > 0)
        dn = (y0 > py) & (y1 <= py) & (isl < 0)
        res[s:s + step] = (up.sum(1) - dn.sum(1)) != 0
    return res


def grid_residual(vals, q, o):
    if len(vals) == 0:
        return 0.0
    t = (np.asarray(vals, dtype=float) - o) / q
    return float(np.max(np.abs(t - np.round(t))) * q)


def edge_values(contours, dot):
    xs, ys = [], []
    for c in contours:
        a = np.array(c)
        if dot:
            xs += [a[:, 0].min(), a[:, 0].max()]
            ys += [a[:, 1].min(), a[:, 1].max()]
        else:
            xs += list(a[:, 0])
            ys += list(a[:, 1])
    return xs, ys


def raw_edge_values(glyph, dot):
    xs, ys = [], []
    s = 0
    for e in glyph.endPtsOfContours:
        pts = glyph.coordinates[s:e + 1]
        s = e + 1
        cx = [x for x, y in pts]
        cy = [y for x, y in pts]
        if dot:
            if max(cx) - min(cx) < 44 or max(cy) - min(cy) < 44:
                continue
            xs += [min(cx), max(cx)]
            ys += [min(cy), max(cy)]
        else:
            xs += cx
            ys += cy
    return xs, ys


def cell_bitmap(E, contours, q, ox, oy):
    a = np.vstack([np.array(c) for c in contours])
    c0 = math.floor((a[:, 0].min() - ox) / q) - 1
    c1 = math.ceil((a[:, 0].max() - ox) / q) + 1
    r0 = math.floor((a[:, 1].min() - oy) / q) - 1
    r1 = math.ceil((a[:, 1].max() - oy) / q) + 1
    cols = np.arange(c0, c1)
    rows = np.arange(r0, r1)
    cc, rr = np.meshgrid(cols, rows)
    P = np.stack([ox + (cc.ravel() + 0.5) * q, oy + (rr.ravel() + 0.5) * q], axis=1)
    on = inside(E, P)
    cells = [(int(c), int(r)) for c, r, v in zip(cc.ravel(), rr.ravel(), on) if v]
    return cells


def encode(cells):
    if not cells:
        return None
    cs = [c for c, r in cells]
    rs = [r for c, r in cells]
    left, right, bottom, top = min(cs), max(cs), min(rs), max(rs)
    s = set(cells)
    rows = []
    for r in range(top, bottom - 1, -1):
        rows.append("".join("#" if (c, r) in s else "." for c in range(left, right + 1)))
    return {"left": left, "top": top, "bottom": bottom, "width": right - left + 1,
            "height": top - bottom + 1, "count": len(cells), "rows": rows}


def decode(bm):
    if not bm:
        return []
    out = []
    for i, row in enumerate(bm["rows"]):
        r = bm["top"] - i
        for j, ch in enumerate(row):
            if ch == "#":
                out.append((bm["left"] + j, r))
    return out


def verify(E, contours, centers, q, dot, tol, lattice_origin):
    if not contours and len(centers) == 0:
        return {"checked": 0, "mismatch": 0}
    a = np.vstack([np.array(c) for c in contours]) if contours else np.array(centers)
    pts = [a]
    if len(centers):
        pts.append(np.array(centers) - q / 2)
        pts.append(np.array(centers) + q / 2)
    allp = np.vstack(pts)
    lo = allp.min(0) - q
    hi = allp.max(0) + q
    step = q / 6
    ox, oy = lattice_origin
    gx0 = ox + (math.floor((lo[0] - ox) / q)) * q + step / 2
    gy0 = oy + (math.floor((lo[1] - oy) / q)) * q + step / 2
    xs = np.arange(gx0, hi[0], step)
    ys = np.arange(gy0, hi[1], step)
    XX, YY = np.meshgrid(xs, ys)
    P = np.stack([XX.ravel(), YY.ravel()], axis=1)
    orig = inside(E, P)
    h = q / 2
    if len(centers):
        C = np.array(centers, dtype=float)
        dmin = np.full(len(P), np.inf)
        for s in range(0, len(C), 256):
            dx = np.abs(P[:, 0][:, None] - C[s:s + 256, 0][None, :])
            dy = np.abs(P[:, 1][:, None] - C[s:s + 256, 1][None, :])
            d = np.sqrt(dx * dx + dy * dy) if dot else np.maximum(dx, dy)
            dmin = np.minimum(dmin, d.min(1))
    else:
        dmin = np.full(len(P), np.inf)
    if dot:
        sure_in = dmin < h - tol
        sure_out = dmin > h * BULGE + tol
    else:
        sure_in = dmin < h - tol
        sure_out = dmin > h + tol
    bad_in = orig & sure_out
    bad_out = (~orig) & sure_in
    mism = int(bad_in.sum() + bad_out.sum())
    out = {"checked": int((sure_in | sure_out).sum()), "mismatch": mism}
    if mism:
        bad = P[bad_in | bad_out]
        out["firstBad"] = [[round(float(x), 1), round(float(y), 1)] for x, y in bad[:5]]
    return out


def fit_grid(xs, ys, dot, thresh=3.6):
    xs = np.asarray(xs, dtype=float)
    ys = np.asarray(ys, dtype=float)
    best = None
    for q in np.arange(44.0, 66.0, 0.01):
        offs = np.arange(0, q, 0.25)
        tx = (xs[None, :] - offs[:, None]) / q
        rx = (np.abs(tx - np.round(tx)) * q).max(1)
        ty = (ys[None, :] - offs[:, None]) / q
        ry = (np.abs(ty - np.round(ty)) * q).max(1)
        ix = int(rx.argmin())
        iy = int(ry.argmin())
        r = max(rx[ix], ry[iy])
        if best is None or r < best[0] - 1e-9:
            best = (r, float(q), float(offs[ix]), float(offs[iy]))
    out = {"pitch": round(best[1], 3), "originX": best[2], "originY": best[3], "residual": round(best[0], 2)}
    if best[0] > thresh:
        out["poorFit"] = True
    return out


def quadrant_signature(pts, flags):
    n = len(pts)
    xs = [x for x, y in pts]
    ys = [y for x, y in pts]
    cx = (min(xs) + max(xs)) / 2
    cy = (min(ys) + max(ys)) / 2
    on_idx = [i for i in range(n) if flags[i]]
    quads = {}
    for k, i in enumerate(on_idx):
        j = on_idx[(k + 1) % len(on_idx)]
        offs = [(i + m) % n for m in range(1, (j - i) % n)]
        if not offs:
            continue
        mx = sum(pts[o][0] for o in offs) / len(offs)
        my = sum(pts[o][1] for o in offs) / len(offs)
        name = ("N" if my > cy else "S") + ("E" if mx > cx else "W")
        quads[name] = quads.get(name, 0) + len(offs)
    return "".join(f"{k}{quads.get(k, 0)}" for k in ("NE", "NW", "SW", "SE"))


def analyse(face):
    path = SRC / f"{face}.ttf"
    font = TTFont(path)
    dot = "Dot" in face
    glyf = font["glyf"]
    hm = font["hmtx"]
    gs = font.getGlyphSet()
    order = font.getGlyphOrder()
    cap = font["OS/2"].sCapHeight
    q = cap / 13
    ox, oy = q / 2, 0.0
    rev = defaultdict(list)
    for t in font["cmap"].tables:
        if t.isUnicode():
            for u, g in t.cmap.items():
                if u not in rev[g]:
                    rev[g].append(u)
    for g in rev:
        rev[g].sort()

    shape_stats = Counter()
    shape_examples = {}
    square_sizes = Counter()
    dot_sizes = Counter()
    merged_by_glyph = {}
    for gn in order:
        g = glyf[gn]
        if g.isComposite() or g.numberOfContours <= 0:
            continue
        s = 0
        merged = 0
        for e in g.endPtsOfContours:
            pts = list(g.coordinates[s:e + 1])
            fl = [g.flags[j] & 1 for j in range(s, e + 1)]
            s = e + 1
            xs = [x for x, y in pts]
            ys = [y for x, y in pts]
            w = max(xs) - min(xs)
            h = max(ys) - min(ys)
            single = abs(w - q) <= 4 and abs(h - q) <= 4
            if dot:
                if single:
                    dot_sizes[(w, h)] += 1
                    sig = f"{len(pts)}pts {quadrant_signature(pts, fl)}"
                    shape_stats[sig] += 1
                    if sig not in shape_examples:
                        x0 = min(xs)
                        y0 = min(ys)
                        shape_examples[sig] = {"glyph": gn, "points": [[x - x0, y - y0, f] for (x, y), f in zip(pts, fl)]}
                else:
                    merged += 1
            else:
                if len(pts) == 4 and all(fl) and single:
                    square_sizes[(w, h)] += 1
        if merged:
            merged_by_glyph[gn] = merged

    recs = {}
    drift_of = {}

    def simple_record(gn):
        pen = FlatPen(gs)
        gs[gn].draw(pen)
        contours = pen.contours
        E = edges_of(contours)
        g = glyf[gn]
        xs, ys = raw_edge_values(g, dot)
        drift = max(grid_residual(xs, q, ox), grid_residual(ys, q, oy))
        grid = None
        gq, gox, goy = q, ox, oy
        if drift > 12:
            fit = fit_grid(xs, ys, dot)
            grid = fit
            gq, gox, goy = fit["pitch"], fit["originX"], fit["originY"]
            drift = fit["residual"]
        cells = cell_bitmap(E, contours, gq, gox, goy)
        centers = [(gox + (c + 0.5) * gq, goy + (r + 0.5) * gq) for c, r in cells]
        tol = max(3.6, drift + 1.2) if not dot else max(2.6, drift + 1.2)
        v = verify(E, contours, centers, gq, dot, tol, (gox, goy))
        return cells, grid, drift, v, len(contours)

    for gn in order:
        g = glyf[gn]
        adv, lsb = hm[gn]
        rec = {"gid": order.index(gn), "unicodes": rev.get(gn, []),
               "advanceUnits": adv, "lsbUnits": lsb,
               "advance": round(adv / q, 3), "advanceCells": int(round(adv / q)),
               "lsb": round(lsb / q, 3)}
        if g.isComposite():
            rec["kind"] = "composite"
            comps = []
            for c in g.components:
                d = {"glyph": c.glyphName, "dxUnits": int(c.x), "dyUnits": int(c.y),
                     "dx": round(c.x / q, 3), "dy": round(c.y / q, 3)}
                if hasattr(c, "transform"):
                    d["transform"] = [[round(float(v), 5) for v in row] for row in c.transform]
                comps.append(d)
            rec["components"] = comps
        elif g.numberOfContours <= 0:
            rec["kind"] = "empty"
        else:
            rec["kind"] = "simple"
        recs[gn] = rec

    for gn in order:
        rec = recs[gn]
        if rec["kind"] != "simple":
            continue
        cells, grid, drift, v, nc = simple_record(gn)
        rec["contours"] = nc
        if dot and gn in merged_by_glyph:
            rec["mergedDotContours"] = merged_by_glyph[gn]
        if grid:
            rec["grid"] = grid
        rec["driftUnits"] = round(drift, 2)
        rec["bitmap"] = encode(cells)
        rec["verify"] = v
        drift_of[gn] = drift

    for gn in order:
        rec = recs[gn]
        if rec["kind"] != "composite":
            continue
        pen = FlatPen(gs)
        gs[gn].draw(pen)
        contours = pen.contours
        E = edges_of(contours)
        elements = []
        aligned = True
        cdrift = 0.0
        same_grid = True
        for comp in rec["components"]:
            base = recs[comp["glyph"]]
            if base.get("grid"):
                same_grid = False
            bq = base.get("grid", {}).get("pitch", q)
            box = base.get("grid", {}).get("originX", ox)
            boy = base.get("grid", {}).get("originY", oy)
            T = comp.get("transform", [[1, 0], [0, 1]])
            for c, r in decode(base.get("bitmap")):
                x = box + (c + 0.5) * bq
                y = boy + (r + 0.5) * bq
                X = T[0][0] * x + T[1][0] * y + comp["dxUnits"]
                Y = T[0][1] * x + T[1][1] * y + comp["dyUnits"]
                elements.append((X, Y))
            cdrift = max(cdrift, drift_of.get(comp["glyph"], 0))
            fx = comp["dxUnits"] / q
            fy = comp["dyUnits"] / q
            comp["dxCells"] = int(round(fx))
            comp["dyCells"] = int(round(fy))
            comp["offGridUnits"] = [round((fx - round(fx)) * q, 1), round((fy - round(fy)) * q, 1)]
            if abs(fx - round(fx)) * q > 4.5 or abs(fy - round(fy)) * q > 4.5:
                aligned = False
                comp["aligned"] = False
            else:
                comp["aligned"] = True
        rec["aligned"] = aligned and same_grid
        rec["placed"] = sorted([round((x - ox) / q - 0.5, 3), round((y - oy) / q - 0.5, 3)] for x, y in elements)
        tol = max(3.6 if not dot else 2.6, cdrift + 1.2 + 4.5)
        v = verify(E, contours, elements, q, dot, tol, (ox, oy))
        rec["verify"] = v
        rec["contours"] = len(contours)
        if rec["aligned"]:
            cells = cell_bitmap(E, contours, q, ox, oy)
            centers = [(ox + (c + 0.5) * q, oy + (r + 0.5) * q) for c, r in cells]
            v2 = verify(E, contours, centers, q, dot, max(3.6 if not dot else 2.6, cdrift + 1.2 + 4.5), (ox, oy))
            rec["bitmap"] = encode(cells)
            rec["verifyFlat"] = v2
            exp = sorted(set((int(round((x - ox) / q - 0.5)), int(round((y - oy) / q - 0.5))) for x, y in elements))
            if exp != sorted(set(cells)):
                rec["flatDiffersFromComponents"] = True
        else:
            rec["bitmap"] = None

    for gn, rec in recs.items():
        bm = rec.get("bitmap")
        if bm:
            rec["inkLeft"] = round(rec.get("grid", {}).get("originX", ox) / rec.get("grid", {}).get("pitch", q) + bm["left"], 3) if not rec.get("grid") else round((rec["grid"]["originX"] + bm["left"] * rec["grid"]["pitch"]) / q, 3)
            rec["rsb"] = round(rec["advance"] - (rec["inkLeft"] + bm["width"] * rec.get("grid", {}).get("pitch", q) / q), 3)

    gpos = font["GPOS"].table
    kern = []
    for lk in gpos.LookupList.Lookup:
        for st in lk.SubTable:
            if st.Format == 1:
                for g1, ps in zip(st.Coverage.glyphs, st.PairSet):
                    for pvr in ps.PairValueRecord:
                        val = getattr(pvr.Value1, "XAdvance", 0) if pvr.Value1 is not None else 0
                        px = val / q
                        kern.append({"left": g1, "right": pvr.SecondGlyph, "units": val,
                                     "px": round(px, 3), "cells": int(round(px)),
                                     "offGridUnits": round((px - round(px)) * q, 1)})
    kern_info = {"lookupType": 2, "format": 1, "classes": False,
                 "lookupFlag": gpos.LookupList.Lookup[0].LookupFlag,
                 "valueFormat1": gpos.LookupList.Lookup[0].SubTable[0].ValueFormat1,
                 "valueFormat2": gpos.LookupList.Lookup[0].SubTable[0].ValueFormat2,
                 "features": sorted(set(fr.FeatureTag for fr in gpos.FeatureList.FeatureRecord)),
                 "scripts": [sr.ScriptTag for sr in gpos.ScriptList.ScriptRecord],
                 "pairCount": len(kern),
                 "offGridPairs": sum(1 for k in kern if abs(k["offGridUnits"]) > 3.6),
                 "pairs": kern}

    gsub = font["GSUB"].table
    feats = defaultdict(set)
    for fr in gsub.FeatureList.FeatureRecord:
        feats[fr.FeatureTag].update(fr.Feature.LookupListIndex)
    gsub_out = {}
    for tag, idxs in sorted(feats.items()):
        items = []
        for li in sorted(idxs):
            lk = gsub.LookupList.Lookup[li]
            for st in lk.SubTable:
                n = st.__class__.__name__
                if n == "SingleSubst":
                    items += [{"type": "single", "in": a, "out": b} for a, b in st.mapping.items()]
                elif n == "AlternateSubst":
                    items += [{"type": "alternate", "in": a, "out": b} for a, b in st.alternates.items()]
                elif n == "LigatureSubst":
                    for first, ligs in st.ligatures.items():
                        for lg in ligs:
                            items.append({"type": "ligature", "in": [first] + list(lg.Component), "out": lg.LigGlyph})
                else:
                    items.append({"type": n, "lookup": li})
        gsub_out[tag] = items

    os2 = font["OS/2"]
    hh = font["hhea"]
    head = font["head"]

    def rows(v):
        return round(v / q, 3)

    def top_of(name):
        bm = recs[name].get("bitmap")
        return bm["top"] + 1 if bm else None

    def bottom_of(name):
        bm = recs[name].get("bitmap")
        return bm["bottom"] if bm else None

    cm = font.getBestCmap()
    measured = {
        "capHeightRows": top_of(cm[ord("H")]),
        "xHeightRows": top_of(cm[ord("x")]),
        "ascenderRows": {c: top_of(cm[ord(c)]) for c in "bdfhklt"},
        "descenderRows": {c: bottom_of(cm[ord(c)]) for c in "gjpqy"},
        "accentTopRows": {c: top_of(cm[ord(c)]) for c in "ÉÅÖ"},
        "figureHeightRows": top_of(cm[ord("0")]),
    }
    metrics = {
        "unitsPerEm": head.unitsPerEm,
        "pitch": q, "pitchFraction": [cap, 13],
        "gridOriginX": ox, "gridOriginY": oy,
        "measured": measured,
        "os2": {"sCapHeight": [os2.sCapHeight, rows(os2.sCapHeight)], "sxHeight": [os2.sxHeight, rows(os2.sxHeight)],
                "sTypoAscender": [os2.sTypoAscender, rows(os2.sTypoAscender)],
                "sTypoDescender": [os2.sTypoDescender, rows(os2.sTypoDescender)],
                "sTypoLineGap": [os2.sTypoLineGap, rows(os2.sTypoLineGap)],
                "usWinAscent": [os2.usWinAscent, rows(os2.usWinAscent)],
                "usWinDescent": [os2.usWinDescent, rows(os2.usWinDescent)],
                "usWeightClass": os2.usWeightClass, "usWidthClass": os2.usWidthClass,
                "fsSelection": os2.fsSelection},
        "hhea": {"ascent": [hh.ascent, rows(hh.ascent)], "descent": [hh.descent, rows(hh.descent)],
                 "lineGap": [hh.lineGap, rows(hh.lineGap)]},
        "headBBox": {"units": [head.xMin, head.yMin, head.xMax, head.yMax],
                     "rows": [rows(head.xMin), rows(head.yMin), rows(head.xMax), rows(head.yMax)]},
    }
    names = {}
    for r in font["name"].names:
        if r.platformID == 3:
            names[str(r.nameID)] = r.toUnicode()
    if dot:
        pixel = {"kind": "dot", "diameterUnits": q, "diameterOverPitch": 1.0,
                 "measuredSizeCounts": {f"{w}x{h}": c for (w, h), c in dot_sizes.most_common(12)},
                 "outline": "TrueType quadratic; each quadrant is one quadratic segment (control at the corner of the bounding square) or two (two off-curve points with an implied on-curve point); the signature lists off-curve points per quadrant NE NW SW SE",
                 "shapeVariants": [{"signature": k, "count": c, "example": shape_examples[k]} for k, c in shape_stats.most_common()],
                 "glyphsWithMergedDotContours": merged_by_glyph}
    else:
        pixel = {"kind": "square", "sideUnits": q,
                 "measuredSquareContourSizes": {f"{w}x{h}": c for (w, h), c in square_sizes.most_common(10)},
                 "outline": "straight-line polygons; Regular mostly one 4-point contour per pixel, Bold mostly whole runs merged into larger polygons"}
    return {"face": face, "source": str(path), "names": names, "metrics": metrics, "pixel": pixel,
            "glyphOrder": order, "glyphs": recs, "kerning": kern_info, "gsub": gsub_out}


def element_keys(rec, q, ox, oy):
    keys = set()
    if rec.get("kind") == "composite":
        for x, y in rec.get("placed", []):
            keys.add((round(x * 4) / 4, round(y * 4) / 4))
        return keys
    g = rec.get("grid")
    for c, r in decode(rec.get("bitmap")):
        if g:
            x = (g["originX"] + (c + 0.5) * g["pitch"] - ox) / q - 0.5
            y = (g["originY"] + (r + 0.5) * g["pitch"] - oy) / q - 0.5
            keys.add((round(x * 4) / 4, round(y * 4) / 4))
        else:
            keys.add((float(c), float(r)))
    return keys


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    data = {}
    for face in FACES:
        d = analyse(face)
        data[face] = d
        bad = [g for g, r in d["glyphs"].items() if r.get("verify", {}).get("mismatch")]
        print(face, "glyphs", len(d["glyphs"]), "verify failures", len(bad), bad[:20])
    for dface, sface in PAIR.items():
        q0 = data[dface]["metrics"]["pitch"]
        ox0 = data[dface]["metrics"]["gridOriginX"]
        oy0 = data[dface]["metrics"]["gridOriginY"]
        dg = data[dface]["glyphs"]
        sg = data[sface]["glyphs"]
        diffs = {}
        for gn in dg:
            a, b = dg[gn], sg.get(gn)
            if b is None:
                diffs[gn] = "missing in solid"
                continue
            out = []
            minor = []
            for k in ("kind", "unicodes"):
                if a.get(k) != b.get(k):
                    out.append({"field": k, "dot": a.get(k), "solid": b.get(k)})
            for k in ("advanceUnits", "lsbUnits"):
                if a.get(k) != b.get(k):
                    if abs(a[k] - b[k]) > 4:
                        out.append({"field": k, "dot": a.get(k), "solid": b.get(k)})
                    else:
                        minor.append({"field": k, "dot": a.get(k), "solid": b.get(k)})
            if a["kind"] == "composite":
                ca = [(c["glyph"], c["dxUnits"], c["dyUnits"], json.dumps(c.get("transform"))) for c in a["components"]]
                cb = [(c["glyph"], c["dxUnits"], c["dyUnits"], json.dumps(c.get("transform"))) for c in b.get("components", [])]
                if ca != cb:
                    big = len(ca) != len(cb) or any(x[0] != y[0] or x[3] != y[3] or abs(x[1] - y[1]) > 4 or abs(x[2] - y[2]) > 4 for x, y in zip(ca, cb))
                    (out if big else minor).append({"field": "components", "dot": ca, "solid": cb})
            ea = element_keys(a, q0, ox0, oy0)
            eb = element_keys(b, q0, ox0, oy0)
            if ea != eb:
                out.append({"field": "pixels", "onlyInDot": sorted(ea - eb), "onlyInSolid": sorted(eb - ea)})
            if out or minor:
                diffs[gn] = {"real": out, "minorUnitNoise": minor}
        ka = {(k["left"], k["right"]): k["units"] for k in data[dface]["kerning"]["pairs"]}
        kb = {(k["left"], k["right"]): k["units"] for k in data[sface]["kerning"]["pairs"]}
        kd = {"onlyInDot": sorted([list(k) + [ka[k]] for k in ka.keys() - kb.keys()]),
              "onlyInSolid": sorted([list(k) + [kb[k]] for k in kb.keys() - ka.keys()]),
              "differentValue": sorted([list(k) + [ka[k], kb[k]] for k in ka.keys() & kb.keys() if ka[k] != kb[k]])}
        data[dface]["compareWithSolid"] = {"solidFace": sface, "glyphDifferences": diffs, "kerningDifferences": kd}
        print(dface, "vs", sface, "glyph diffs", len([g for g, v in diffs.items() if v["real"]]), "kern only dot", len(kd["onlyInDot"]), "only solid", len(kd["onlyInSolid"]), "diff", len(kd["differentValue"]))
    for face, d in data.items():
        with open(OUT / f"{face}.json", "w") as fh:
            json.dump(d, fh, indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
