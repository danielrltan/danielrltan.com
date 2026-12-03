# Offbit font files

The site serves the `.woff2` files in `public/fonts/offbit/` (`src/index.css`,
and the Bold preload in `index.html`). The `.ttf` files are the Power Type
sources they are built from; nothing links to them.

The served faces are a wide cut redrawn from the sources by `wide.py`. Every
glyph sits on a square grid with a pitch of 560/13 = 43.08 font units, so the
Dot faces draw round dots of one size (diameter equal to the pitch, as in the
sources, so neighbours touch) and the solid faces draw square pixels. Glyphs
have about 1.25 times as many columns as the sources: stems keep their pixel
thickness and counters, bars and diagonals get longer. Caps run from 70 to 630
units and the drawn x-height top is 501, where the earlier 80% vertical squash
put them, so line boxes and vertical offsets did not change. Ascender,
descender, line gap, cmap, GSUB, GDEF, the kerning pairs and family names are
the sources'. Kerning values are derived again from the wide shapes: each pair
keeps the source clearance plus the 0.25 px every letter pair gets, in whole
new pixels. `sCapHeight` is 630, `sxHeight` 470 and `xAvgCharWidth` is
recomputed. Name IDs 3 and 4 end in " Wide". Hinting is dropped.

`wide.py` widens each glyph with a seam algorithm, then replaces every glyph
listed in `overrides/*.json` with the bitmap given there (format in
`overrides/README.md`). Most letters, figures, accents and symbols have
hand-drawn overrides; symmetric accents are centred exactly on their base. The
Dot faces draw the same bitmaps as the solid faces (the one exception is the
DotBold `uni21C4` arrowheads, as in the sources), every dot with the same
outline. To change a glyph, edit its entry and rebuild.

The build runs from this folder:

    pip install fonttools brotli numpy
    python3 extract.py
    python3 postprocess.py
    python3 wide.py
    cp wide/woff2/*.woff2 ../../../public/fonts/offbit/

`extract.py` reads the TTFs into pixel bitmaps in `bitmaps/` (a few minutes);
`postprocess.py` adds outline bounds and GDEF classes; `wide.py` writes
`wide/ttf`, `wide/woff2`, `wide/bitmaps` (new and old rows for every glyph)
and `wide/report.json`. The build is reproducible byte for byte.
