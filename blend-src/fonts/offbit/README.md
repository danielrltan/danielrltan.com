# Offbit font files

The site serves the `.woff2` files (`src/index.css`, and the Bold preload in
`index.html`). The `.ttf` files are the Power Type sources they are built
from; nothing links to them.

The served faces are vertically compressed to 80% so their proportions match
the body face (Zalando Sans SemiExpanded): `squash.py` scales every outline
by 0.8 about half the cap height, so capitals keep their optical centre.
Advance widths, kerning, ascender, descender, line gap and names are kept, so
line boxes and text widths are the same as the uncompressed sources. Only
`sCapHeight` (700 -> 630) and `sxHeight` (500 -> 470) change. The Dot faces get
the same plain scale, so their dots become slightly flattened ellipses that
still touch.

The TTFs are mostly TrueType hinting, which a pixel face doesn't need, so the
WOFF2s keep every glyph and drop the hints (Bold: 343 KB TTF -> 21 KB). The
build is two steps, run from this folder:

```sh
pip install fonttools brotli
python3 squash.py
for f in OffBit-Bold OffBit-Regular OffBit-DotBold OffBit-Dot; do
  pyftsubset squashed/$f.ttf --unicodes='*' --glyphs='*' --layout-features='*' \
    --name-IDs='*' --name-languages='*' --notdef-outline --no-hinting \
    --flavor=woff2 --output-file=../../../public/fonts/offbit/$f.woff2
done
rm -r squashed
```

`squash.py` writes the compressed TTFs to `squashed/` (or to the folder given
as its first argument) and keeps the source timestamps, so the build is
reproducible byte for byte.
