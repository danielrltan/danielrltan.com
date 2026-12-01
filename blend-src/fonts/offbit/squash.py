import sys
from pathlib import Path

from fontTools.misc.roundTools import otRound
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables
from fontTools.ttLib.tables.otBase import ValueRecord

K = 0.8
HERE = Path(__file__).resolve().parent
FACES = ["OffBit-Bold", "OffBit-Regular", "OffBit-DotBold", "OffBit-Dot"]


def cap_height(font):
    cap = getattr(font["OS/2"], "sCapHeight", 0)
    if cap:
        return cap
    glyf = font["glyf"]
    h = glyf[font.getBestCmap()[ord("H")]]
    h.recalcBounds(glyf)
    return h.yMax


def squash_y(y, c):
    return c + K * (y - c)


def squash_glyphs(font, c):
    glyf = font["glyf"]
    for name in font.getGlyphOrder():
        glyph = glyf[name]
        if glyph.isComposite():
            for comp in glyph.components:
                yy = comp.transform[1][1] if hasattr(comp, "transform") else 1
                comp.y = otRound(K * comp.y + (1 - K) * c * (1 - yy))
        elif glyph.numberOfContours > 0:
            coords = glyph.coordinates
            for i, (x, y) in enumerate(coords):
                coords[i] = (x, otRound(squash_y(y, c)))


def squash_layout(obj, c, seen):
    if id(obj) in seen:
        return
    seen.add(id(obj))
    if isinstance(obj, otTables.Anchor):
        obj.YCoordinate = otRound(squash_y(obj.YCoordinate, c))
        return
    if isinstance(obj, ValueRecord):
        for attr in ("YPlacement", "YAdvance"):
            if hasattr(obj, attr):
                setattr(obj, attr, otRound(K * getattr(obj, attr)))
        return
    if isinstance(obj, (list, tuple)):
        for item in obj:
            squash_layout(item, c, seen)
    elif isinstance(obj, otTables.BaseTable):
        for value in vars(obj).values():
            squash_layout(value, c, seen)


def squash(src, dst):
    font = TTFont(src, recalcTimestamp=False)
    c = cap_height(font) / 2
    squash_glyphs(font, c)
    for tag in ("GPOS", "GDEF"):
        if tag in font:
            font[tag].table.ensureDecompiled(recurse=True)
            squash_layout(font[tag].table, c, set())
    os2 = font["OS/2"]
    for attr in ("sCapHeight", "sxHeight"):
        if getattr(os2, attr, 0):
            setattr(os2, attr, otRound(squash_y(getattr(os2, attr), c)))
    font.save(dst)


def main(out_dir):
    out_dir.mkdir(parents=True, exist_ok=True)
    for face in FACES:
        squash(HERE / f"{face}.ttf", out_dir / f"{face}.ttf")
        print(out_dir / f"{face}.ttf")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "squashed")
