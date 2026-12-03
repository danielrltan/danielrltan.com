import json
from pathlib import Path

from fontTools.ttLib import TTFont

OUT = Path(__file__).resolve().parent / "bitmaps"
FACES = ["OffBit-Regular", "OffBit-Bold", "OffBit-Dot", "OffBit-DotBold"]
SOLID = {"OffBit-Dot": "OffBit-Regular", "OffBit-DotBold": "OffBit-Bold"}


def load(face):
    return json.loads((OUT / f"{face}.json").read_text())


def main():
    data = {f: load(f) for f in FACES}
    for face, d in data.items():
        q = d["metrics"]["pitch"]
        font = TTFont(d["source"])
        glyf = font["glyf"]
        gdef = font["GDEF"].table.GlyphClassDef.classDefs
        for name, rec in d["glyphs"].items():
            g = glyf[name]
            if g.numberOfContours != 0:
                g.recalcBounds(glyf)
                rec["xMinUnits"] = g.xMin
                rec["boundsUnits"] = [g.xMin, g.yMin, g.xMax, g.yMax]
            if name in gdef:
                rec["gdefClass"] = gdef[name]
        for name, rec in d["glyphs"].items():
            g = rec.get("grid")
            if g and g["originY"] > g["pitch"] / 2:
                g["originY"] = round(g["originY"] - g["pitch"], 3)
                bm = rec.get("bitmap")
                if bm:
                    bm["top"] += 1
                    bm["bottom"] += 1
        if face in SOLID:
            s = data[SOLID[face]]
            rec = d["glyphs"].get("Dcroat")
            if rec and rec.get("contours") == s["glyphs"]["Dcroat"].get("contours") and rec.get("verify", {}).get("mismatch"):
                rec["drawnAs"] = "square"
                rec["sourceIssue"] = f"outline is solid squares, identical to {SOLID[face]} Dcroat; the dot version is missing in the source"
                rec["verifyAsDots"] = rec["verify"]
                rec["verify"] = dict(s["glyphs"]["Dcroat"]["verify"], mode="square")
        for name, rec in d["glyphs"].items():
            issues = []
            if rec.get("grid"):
                issues.append(f"drawn on its own grid, pitch {rec['grid']['pitch']} units")
            if rec.get("driftUnits", 0) > 3.6:
                issues.append(f"coordinates drift up to {rec['driftUnits']} units from the grid")
            if rec.get("kind") == "composite" and not rec.get("aligned"):
                offs = [f"{c['glyph']} at {c['dx']},{c['dy']} px" for c in rec["components"] if not c.get("aligned")]
                issues.append("component off the pixel grid: " + "; ".join(offs))
            if rec.get("kind") != "empty" and abs(rec["advance"] - rec["advanceCells"]) > 0.06:
                issues.append(f"advance {rec['advance']} px is not a whole number of pixels")
            if rec.get("kind") == "empty" and rec["advanceUnits"] and abs(rec["advance"] - rec["advanceCells"]) > 0.06:
                issues.append(f"advance {rec['advance']} px is not a whole number of pixels")
            if rec.get("sourceIssue"):
                issues.append(rec["sourceIssue"])
            if "xMinUnits" in rec and rec["xMinUnits"] != rec["lsbUnits"]:
                issues.append(f"hmtx lsb is {rec['lsbUnits']} but the outline starts at x {rec['xMinUnits']}; browsers draw it {rec['xMinUnits'] - rec['lsbUnits']} units left of its outline position")
            if rec.get("gdefClass") == 3:
                issues.append("GDEF mark class: shaped with zero advance and pulled left by its advance when used alone")
            if rec.get("verify", {}).get("mismatch"):
                issues.append("does not round trip")
            if face in SOLID:
                diff = d.get("compareWithSolid", {}).get("glyphDifferences", {}).get(name)
                if diff and diff.get("real"):
                    issues.append("differs from " + SOLID[face])
            else:
                for dface, sface in SOLID.items():
                    if sface == face:
                        diff = data[dface].get("compareWithSolid", {}).get("glyphDifferences", {}).get(name)
                        if diff and diff.get("real"):
                            issues.append("differs from " + dface)
            if issues:
                rec["issues"] = issues
            elif "issues" in rec:
                del rec["issues"]
        d["irregular"] = {n: r["issues"] for n, r in d["glyphs"].items() if r.get("issues")}
    for face, d in data.items():
        (OUT / f"{face}.json").write_text(json.dumps(d, indent=1, ensure_ascii=False))
        print(face, "irregular glyphs", len(d["irregular"]))


if __name__ == "__main__":
    main()
