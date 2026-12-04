# Offbit font files

The site serves the `.woff2` files in `public/fonts/offbit/` (`src/index.css`,
and the Bold preload in `index.html`). The `.ttf` files are the Power Type
sources they are built from; nothing links to them.

Two scripts redraw the sources. `wide.py` builds a wide cut of all four faces;
the solid faces (Offbit Regular and Bold) are served as it writes them.
`coarse.py` then redraws the two Dot faces (Offbit Dot and Dot Bold) on a
coarser lattice with larger dots, so the dots read as dots at heading sizes.

## Wide cut (`wide.py`)

Every glyph sits on a square grid with a pitch of 560/13 = 43.08 font units,
so the solid faces draw square pixels (and the wide Dot faces, before
`coarse.py`, round dots of one size). Glyphs have about 1.25 times as many
columns as the sources: stems keep their pixel thickness and counters, bars
and diagonals get longer. Caps run from 70 to 630 units and the drawn x-height
top is 501, where the earlier 80% vertical squash put them, so line boxes and
vertical offsets did not change. Ascender, descender, line gap, cmap, GSUB,
GDEF, the kerning pairs and family names are the sources'. Kerning values are
derived again from the wide shapes: each pair keeps the source clearance plus
the 0.25 px every letter pair gets, in whole new pixels. `sCapHeight` is 630,
`sxHeight` 470 and `xAvgCharWidth` is recomputed. Name IDs 3 and 4 end in
" Wide". Hinting is dropped.

`wide.py` widens each glyph with a seam algorithm, then replaces every glyph
listed in `overrides/*.json` with the bitmap given there (format in
`overrides/README.md`). Most letters, figures, accents and symbols have
hand-drawn overrides; symmetric accents are centred exactly on their base. The
wide Dot faces draw the same bitmaps as the solid faces (the one exception is
the DotBold `uni21C4` arrowheads, as in the sources), every dot with the same
outline. To change a glyph, edit its entry and rebuild.

## Dot lattice (`coarse.py`)

`coarse.py` reads `wide/ttf/OffBit-DotBold.ttf`, `wide/ttf/OffBit-Dot.ttf`
and `overrides/coarse.json`, and overwrites those two `.ttf` files and their
`wide/woff2` files. It does not touch the solid faces. It stops if a Dot file
is already a lattice build, so run `wide.py` again before running it a second
time.

The lattice pitch is 80 units (0.08 em, against 43.08 in the wide cut), with
one round dot per lattice point. Row 0 sits on the baseline row and row k is
centred at 110 + 80k units: caps and figures use rows 0 to 6 (ink 70 to 630,
as in the wide cut), x-height letters rows 0 to 4 (top 470, against 501 in the
solid faces) and descenders rows -1 and -2 (bottom -90). Dot Bold dots are 80
units across, so neighbouring dots touch. Lattice glyphs in Dot (weight 400)
use the same centres, advances and lattice kerning as Dot Bold, with dots of
65.6 units (0.82 of the pitch), so their ink sits 7.2 units inside Dot Bold's
(caps 77 to 623). The site sets
Offbit Dot only at weight 700.

`overrides/coarse.json` holds the drawn glyphs under a `lattice` key: one
entry per glyph name with `top` (the row of the first string) and `rows`
(strings of `#` for a dot and `.` for none, top row first). `wide.py` reads
only `glyphs` lists, so it skips this file. The 92 drawn glyphs are A to Z,
a to z, `a.ss01`, `Lslash`, `lslash`, the figures and the common punctuation
and symbols. From them the script derives:

* `f.ss01`, `g.ss01`, `t.ss01`, `Q.ss01`, `R.ss01` and `kgreenlandic` as
  copies, and dotless i and j without the dot;
* `fi`, `fl`, `f_f`, `f_f_i`, `f_f_l`, `IJ` and `ij` from their parts plus the
  kerning between the parts, so ligated and unligated text set the same;
* accented Latin letters: marks above x-height letters on rows 6 and 7,
  marks below on rows -1 and -2, and side marks (the vertical caron on d, l, L
  and t, the middle dot on L and l) beside the base. Capitals and ascender
  letters with a mark above keep the wide cut accent outlines, moved by the
  change in the base's ink centre, because a lattice mark above row 6, with
  an empty row between, would rise past the 750 unit ascent.

All other glyphs (Cyrillic, Greek, arrows and the rest) keep the wide cut
drawing. Composites that used a redrawn glyph (`uni042F`, `uni0406`,
`uni0408`) are flattened to their wide cut outlines.

Spacing: the advance is the ink columns times 80 plus 95 units of side
bearing, split evenly. The side bearing is clamped so the advance stays within
10% of the wide cut Dot Bold advance, and is never under 40. `I`, `i`, `T`,
`k`, `v`, `y` and `z` use 47 and 48 outside the clamp; `l` and `lslash` 47 and
27; `comma` and `semicolon` -43 and 37; `W` is exempt from the lower clamp;
`L` and `J` keep 47 on the stem side.

Kerning between lattice glyphs is derived from the dot positions: pairs with a
horizontal gap over 105 units are closed to 95, never by more than two columns
(160) unless the wide cut kern for the pair was tighter, then opened until
every pair of dots is at least 47 apart. After a glyph that ends in the `l`
tail (`l`, `lacute`, `uni013C`, `lslash`, `fl`, `f_f_l`) a looser pair is
closed until dots on the same row are 133 apart or any two dots are 75 apart,
whichever comes first. When either glyph is punctuation or a symbol, the kern
is raised so the two ink boxes stay 47 apart, but this rule never makes a kern
positive. Negative values under 10 are dropped. The lattice kerning is
measured with Dot Bold's dot size and the larger value of the two faces' accent
outlines is kept, so both faces share one lattice table. Kerning between a
lattice glyph and a wide cut glyph is measured for each face separately: the
pair keeps its wide cut kern, loosened where the two would come closer than 40
units, and such a pair with no kern gets one when they would come closer than
40.

Both Dot faces are version 1.100 (head revision 1.1, name IDs 3 and 5), with
`xAvgCharWidth` recomputed. The woff2 files use the same packaging options as
`wide.py`. The script writes `wide/coarse-report.json` with the advance rule
for every drawn glyph, the derived glyphs and the kerning counts.

## Build

The build runs from this folder:

    pip install fonttools==4.69.1 brotli==1.2.1 numpy==2.4.6
    python3 extract.py
    python3 postprocess.py
    python3 wide.py
    python3 coarse.py
    cp wide/woff2/*.woff2 ../../../public/fonts/offbit/

`extract.py` reads the TTFs into pixel bitmaps in `bitmaps/` (a few minutes);
`postprocess.py` adds outline bounds and GDEF classes; `wide.py` writes
`wide/ttf`, `wide/woff2`, `wide/bitmaps` (new and old rows for every glyph)
and `wide/report.json`; `coarse.py` replaces the Dot files in `wide/ttf` and
`wide/woff2`. `wide/report.json` compares each face with the served file, so
its advance changes for the Dot faces are the difference between the wide cut
and the served lattice build. With the versions pinned above the build is
reproducible byte for byte.
