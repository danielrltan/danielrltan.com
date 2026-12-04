# Overrides for the wide Offbit faces

`wide.py` widens every glyph with an algorithm, then replaces any glyph listed in a file in this folder with the
bitmap given here. Every `*.json` file in this folder is read, in file name order. If two entries name the same face
and glyph, the later one wins.

`coarse.json` is not a `wide.py` override. It holds the Offbit Dot lattice bitmaps that `coarse.py` reads (described
in `../README.md`) under a `lattice` key, so `wide.py`, which reads only `glyphs` lists, skips it.

## File format

A file is either a JSON list of entries or an object with a `glyphs` list:

```json
{
  "glyphs": [
    {
      "face": "Regular",
      "glyph": "K",
      "top": 12,
      "rows": [
        "#.........#",
        "#........#.",
        "#.......#..",
        "#......#...",
        "#.....#....",
        "#....#.....",
        "#..##......",
        "###.#......",
        "#....#.....",
        "#.....#....",
        "#......##..",
        "#........#.",
        "#.........#"
      ]
    }
  ]
}
```

| key | required | meaning |
| --- | --- | --- |
| `face` | yes | `Regular`, `Bold`, `Dot` or `DotBold` (see below) |
| `glyph` | yes | glyph name as in the font, for example `K`, `Eacute`, `uni0416`, `a.ss01` |
| `rows` | yes | the bitmap, top row first; every string has the same length; `#` is a pixel, `.` is empty; no other characters |
| `top` | no | row number of the first string; row 0 is the row that sits on the baseline, a capital fills rows 0 to 12, x-height letters rows 0 to 9, descenders go down to row -4; defaults to the top row of the source glyph |
| `lsb` | no | distance in new pixels from the glyph origin to the left edge of the first column of `rows`; defaults to the source left side bearing (27 units, 0.625 new pixels for almost every glyph) |
| `advance` | no | advance width in new pixels; defaults to `lsb` plus the number of columns plus the source right side bearing (again 0.625 new pixels for almost every glyph) |

Pixels are new pixels: the grid pitch is 560 / 13 = 43.077 font units both ways, and row 0 starts 70 units above the
baseline, so caps run from 70 to 630 units (the same place as the current squashed faces).

## Which faces an entry applies to

* `Regular` applies to OffBit-Regular and to OffBit-Dot.
* `Bold` applies to OffBit-Bold and to OffBit-DotBold.
* `Dot` applies to OffBit-Dot only and wins over a `Regular` entry for the same glyph.
* `DotBold` applies to OffBit-DotBold only and wins over a `Bold` entry for the same glyph.

The Dot faces draw the same bitmap with round dots, so one `Regular` or `Bold` entry normally fixes both faces of
that weight.

## Notes

* An entry for a composite glyph (an accented letter such as `Eacute`) turns it into a plain glyph drawn from the
  rows given. Usually it is better to fix the base glyph (`E`) or the accent (`acute.case`): every composite that
  uses it follows, and accents are re-centred over the corrected base automatically.
* The easiest starting point is the algorithmic result: `out/bitmaps/<face>.json` holds `rows` and `top` for every
  glyph (and `oldRows` and `oldTop`, the source bitmap), ready to copy into an entry and edit.
* After editing, run `python3 wide.py` from the parent folder. The report in `out/report.json` lists the glyphs
  that came from overrides under `summary.<face>.overridesApplied` and the file and entry each came from under
  `overrideSources`.
* A malformed entry stops the build with a message naming the file and entry number.

## What wide.py does after the overrides

* A composite that is not overridden keeps its components. If two components draw the same pixel (for example the
  bar of `dollar` over the `S`), the glyph is written as a plain glyph from the union of the pixels, so a Dot face
  never stacks two dots. These glyphs are listed under `summary.<face>.flattened` in `out/report.json`.
* In the Dot faces, a composite whose components and component bitmaps match the solid face of the same weight takes
  its offsets and advance from that solid face, so Regular and Dot (and Bold and DotBold) cannot drift apart by
  rounding. Listed under `summary.<face>.offsetsFromSolid`.
* Kerning is derived again from the wide bitmaps. For every source pair the build measures the source clearance in
  source pixels (same row, and diagonally adjacent rows) and sets the wide value to a whole number of new pixels so
  the wide clearance is the source clearance plus the 0.25 px that every unkerned letter pair also gets. Kerning is
  therefore never tighter than the source. Per pair data is under `kerning` in `out/report.json` as
  `[left, right, source value, new value, source gap, new gap, source diagonal gap, new diagonal gap]` (gaps in px).
* Every dot in the Dot faces uses the same integer outline (43 by 43 units).

## Accented letters

Symmetric accents (dieresis, circumflex, caron, macron, breve, tilde, ring, dot, cedilla) are drawn
exactly centred on the base. Where the base and the accent differ in width parity, the accented letter is an
override whose accent is one column narrower or wider than the accent glyph (Regular lowercase: 5 col circumflex,
caron, macron, breve and tilde, 3 col dieresis; Regular caps on 14 col bases such as O, `uni0419` and `uni040E`: 8
col circumflex, macron and breve, 10 col tilde, 4 col dieresis; Bold: 7 col circumflex and caron, 7 col macron and
breve on caps and on the 11 col `gbreve` and `uni0439`, 5 col dieresis on caps and on the 13 col `uni0451`, 9 col
tilde, 7 col ring, 3 by 2 dot). The Cyrillic `uni0401`, `uni0407`, `uni040E`, `uni0419`, `uni0439`, `uni0451`,
`uni0457` and `uni045E` follow the same rule, and Bold `uni0457` and `uni0407` put the stem under the middle of the
dieresis like `idieresis`. The comma below (`uni0326`) is placed with its stem on the base's centre
column; where that is impossible (a 2 px Bold stem on an odd base) the comma outline is centred instead. Acute and
grave stay half a pixel off centre where the accent and its base differ in parity, as a directional accent may
(Regular acute and grave on odd bases; the Bold 5 column cap acute and grave on the even 14 column caps). The double
acute is two copies of the face's acute stroke 4 columns apart (8 columns) on every letter; it is centred on the even
`O`, `o` and `u` (Bold) and half a pixel right of centre on the odd `U` (both weights) and Regular `u`, because a 7
column version makes the two strokes touch and a 9 column one opens a 3 px gap. Accents over a stem (`Jcircumflex`,
`hcircumflex`, `tcaron`) sit over the stem.
