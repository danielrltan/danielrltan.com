# Design System: Cool retro-futurism

**This file mirrors the design rules encoded in `src/index.css :root`.**
Future Claude sessions: read both. `src/index.css :root` is the source of
truth; this `.md` is an indexable copy for grep / search. Corner radii are the
one exception: their tokens live in `src/styles/corners.css` (see **Corners
(G2)** below).

---

## Vibe

Retro-futurism. Apple/IBM mid-80s industrial design swatches, Teenage
Engineering spec sheets, NASA program documentation. Crisp, slightly
cold, technical. **Cool white surfaces, near-black ink, signature
orange accent.** That is the whole palette.

---

## Hard rules

1. **NO warm cream backgrounds. Ever.** If you see `#f4f1ea`,
   `#f8f6f3`, `#fbf8f4`, `#f8f5ee`, `#f4dec0`, `#fff8ec`, etc., it is
   a bug. Replace with `var(--bg-page)` or `var(--bg-surface)`.
2. **Use the tokens, not raw hex.** New UI pulls from `var(--*)` in
   `src/index.css :root`. Raw hex only when extending the system on
   purpose (and then add a token).
3. **Ink alphas: cool stack.** `rgba(13, 14, 16, ...)`. Legacy
   `rgba(26, 23, 20, ...)` (walnut) and `rgba(21, 23, 26, ...)` should
   be converted on sight.
4. **Orange `#ff4f00` (International Orange) is the only chromatic colour
   in UI.** This is now the brand accent, replacing the old `#e87040`
   terracotta. No teals, purples, secondary accents. White + ink + orange.
   Period.

---

## Tokens

### Surfaces

| Token | Hex | Use |
|---|---|---|
| `--bg-page` | `#eef0f3` | Cool off-white wrapper (body, app-wrapper) |
| `--bg-surface` | `#ffffff` | Pure white cards / panels |
| `--bg-deep` | `#d8dade` | Deeper cool grey (footer / out-of-grid bands) |

### Ink

| Token | Value | Use |
|---|---|---|
| `--ink` | `#0d0e10` | Primary text, near-black cool cast |
| `--ink-muted` | `rgba(13,14,16,0.62)` | Secondary text, meta |
| `--ink-faint` | `rgba(13,14,16,0.32)` | Low-emphasis |
| `--ink-hairline` | `rgba(13,14,16,0.10)` | Borders, dividers |

### Accent

| Token | Value | Use |
|---|---|---|
| `--accent` | `#ff4f00` | Base orange (International Orange): links, tags, highlights |
| `--accent-hot` | `#ff4f00` | Hover / active state |
| `--accent-tint` | `rgba(255,79,0,0.10)` | Soft fills (chip backplates, hover fills) |

Small accent text uses `--accent-text` (accent mixed 66% toward ink,
~5:1 on the page) and big display numbers `--accent-text-lg` (85%, ~3.4:1);
`--accent-deep` is the darkened orange for large display text.

### Legacy alias

`--wrapper-ink` aliases `--ink`. Prefer the new name in new CSS.

---

## Type

| Token | Family | Use |
|---|---|---|
| `--font-display` | Zalando Sans SemiExpanded | Headings, the loader count |
| `--font-body` | Zalando Sans SemiExpanded | Body copy (owner, 2026-12-01) |
| `--font-mono` | Zalando Sans SemiExpanded (no monospace face; tabular-nums on digit-only runs) | HUD labels, meta, tags |
| `--font-dot` | Offbit Dot | Section headings, About banner and name, work years (700 only) |
| `--font-pixel` | Offbit (solid) | Retro feel without dot rendering |

Zalando Sans SemiExpanded is the only sans on the public site. The admin page
(`admin.html`, `src/stats/stats.css`) uses Helvetica (Helvetica Neue, Helvetica,
then Arial) for text and Fragment Mono, a monospaced Helvetica built from
Nimbus Sans, for numbers, totals, dates and other readouts (owner,
2026-12-02). Fragment Mono has one weight: readouts are set at 400, and the
large totals and stat tiles at 700, which the browser synthesises (owner,
2026-12-02). The owner
retired the earlier display sans (2026-12-01); no stack names it, not even as
a fallback.

Offbit is served as a wide cut redrawn on a square pixel grid
(`blend-src/fonts/offbit/wide.py`), so pixels stay square while the proportions
sit close to the body face. Offbit Dot starts from the same cut and is redrawn
by `coarse.py` in the same folder on a coarser lattice, so the dots read as
dots at heading sizes: one round dot per point of an 80-unit lattice (0.08em,
against 0.043em in the wide cut). At weight 700, the only weight the site
sets, dots are 0.08em across and touch their neighbours; at 400 they are
0.0656em on the same centres. In Offbit and in Offbit Dot at 700, glyph
bottoms sit 0.07em above the baseline and cap tops at 0.63em, the same place as
the earlier 80% squash, so cap top and baseline placement are unchanged; the
smaller 400 dots sit 0.007em inside those lines. The Offbit Dot x-height is
0.47em (0.50em in Offbit) and its descenders reach 0.09em below the baseline.
Centre Offbit in boxes as before; when bottom-aligning it to a rule or to other
text, offset it by `.07em` of its own size (see `.ph-ctr` in
`src/phone/phone.css`).

Canvas text follows the same faces. The 3D honours plaques use `plaqueFont(px)`
in `podiumScene.ts` (body face, 600) for titles and Offbit Bold, lowercase, for
category labels; a podium title steps down to fit one line, to no less than
0.23 of the texture unit, and block titles wrap to at most two lines. Tower
blocks keep the metric in a fixed left column, so titles line up down the
tower; a leadership entry without a metric shows "VP" there. The jump menu label is the body face at 650 15px (13px on the compact
dial), and every section label fits the dial body's min-width, so the dial does
not change width between sections. Canvas text that depends on a web font
redraws on the FontFaceSet `loadingdone` event, so it does not stay on a
fallback face.

**Scale (long-form sections)**

| Token | Size |
|---|---|
| `--fs-mono` | `11px` |
| `--fs-meta` | `13px` |
| `--fs-sub` | `14px` |
| `--fs-body` | `16px` |
| `--fs-body-lg` | `17px` |

Section headers share `--hdr-num` (the tiny section number) and
`--hdr-title` (the giant pixel wordmark), set in `sections.css`.

Section headings are set in capitals (owner, 2026-12-04) with
`text-transform: uppercase`, so the markup and accessible names stay in
sentence case. Offbit Dot capitals are about 20% wider than its lowercase, so
`--hdr-title` is `clamp(40px, 10.5vw, 154px)` and `--hdr-title-mobile`
`clamp(34px, 10.4vw, 53px)`: the headings that use them keep the width they had
in lowercase. Projects, Experience and The trophy wall keep their own sizes
and are wider than before.

**HUD micro-scale:** `--text-base` 12.

**Labels: no tracked all-caps sans.** The owner rejected small uppercase,
letter-spaced sans labels (2026-10-05). Labels and eyebrows use the room
callout's voice: Offbit Bold, lowercase, `--fs-label` (16) or `--fs-label-sm`
(14), `letter-spacing: 0.01em`. Dates, roles and readouts use the body face
500 at `--fs-meta`, sentence case, no tracking. Big pixel display type
(section wordmarks, names, values) and the diegetic Mac CRT text keep their
caps. The terminal bitmap face is retired (owner, 2026-12-01): the Mac CRT
text and the orbiting tech-stack cards use the body face.

Zalando's `tnum` feature also swaps the word space for a figure-width space
(almost three times as wide), so `font-variant-numeric: tabular-nums` goes
only on elements that hold digits alone (a counter, a list number), never on
a line of words. Zalando is a wide face (cap height 0.72em, advance about
1.0 cap height per uppercase letter at 700), so a one-line label near its limit
needs room or a deliberate wrap (`text-wrap: balance`), not a smaller size.
Balancing will break a line after a hyphen, so a compound that must stay
whole gets a word joiner (U+2060) after its hyphen, as `NO_BREAK` does for
"OpenAI-backed" in `workData.ts`.

---

## Spacing / radii / motion

- **Spacing:** `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-4h` 20, `--space-5` 24, `--space-6` 32, `--space-7` 48, `--space-8` 64.
- **Radii:** the `--radius-*` scale in `src/styles/corners.css`, drawn as G2 squircle corners, plus `--radius-pill` and `--corner-pill` for buttons. Full rules in **Corners (G2)** and **Buttons are pills** below.
- **Easings:** `--ease-out` `cubic-bezier(0.22, 1, 0.36, 1)`, `--ease-soft` `cubic-bezier(0.2, 0.7, 0.2, 1)`.
- **Durations:** `--t-fast` 180ms, `--t-base` 280ms, `--t-slow` 540ms (full motion scale in **Motion** below).

---

## Component norms

### Button

Used by: the section dial, the brand tile, JumpToTop, the jump-menu close,
the Work résumé link, the theater and lightbox controls, the Mac CTA links,
the phone buttons and dock, the admin buttons, segmented controls, chips and
sidebar items, and the buttons drawn on the Mac CRT.

```css
background: var(--bg-surface);
border: 1px solid var(--ink-hairline);
border-radius: var(--radius-pill);
corner-shape: var(--corner-pill);
```

A button is a pill (radius half its height, fully round ends). A square
icon-only button is a circle (`border-radius: 50%; corner-shape: round`).
See **Buttons are pills** below.

### Tag

Static labels that are not clickable (project tags, the About status and
explore tags, the phone chips, the "current" badge on Work, the admin
`.chip.static` status tags and the `.sup-pad i` capability tags) keep a small
rounded rectangle:

```css
border-radius: var(--radius-xs);
```

The admin `.chip.static` and `.sup-pad i` rules also set `corner-shape:
squircle` explicitly, because they share selectors with pill rules that set
`--corner-pill`. A tag that wraps an inline link (the About "@ Ivey Business
School" chip) stays a tag; its link takes `outline-offset: 0` so the focus
ring stays inside the chip.

### Card

The warm orange-cast shadow is allowed.

```css
background: var(--bg-surface);
border: 1px solid var(--ink-hairline);
border-radius: var(--radius-lg);
box-shadow:
  0 1px 0 rgba(13, 14, 16, 0.04),
  0 24px 48px -32px rgba(194, 61, 0, 0.10);
```

Large cards (About bento, honours tiles) take `--radius-lg`; small cards,
panels and the Mac accordion take `--radius-md`.

---

## Corners (G2)

Owner direction (2026-12-03): every rounded corner on the site, the admin
page and the 3D models is G2, meaning curvature-continuous. A circular fillet
is only G1: its curvature jumps from 0 on the straight edge to 1/r at the
tangent point, and that jump reads as a visible kink in highlights. The
owner replaced the earlier "every surface is sharp-cornered" rule with this
system; do not reintroduce `border-radius: 0` on surfaces outside the
keep-square list below.

### One corner shape everywhere

The corner is a superellipse with exponent 4, `|x|^4 + |y|^4 = 1` inside an r
by r corner box. Its curvature is zero where it meets the straight edge and
peaks at about 2.5/r at 45 degrees. The same curve is used in every medium:

| Medium | How it is drawn |
|---|---|
| CSS | `border-radius` plus `corner-shape: squircle` (computed value `superellipse(2)`; superellipse(K) has exponent 2^K) |
| Canvas 2D | `g2RoundRectPath(ctx, x, y, w, h, r)` from `src/g2` |
| GLSL | `G2_GLSL`, `float g2RoundRect(vec2 p, vec2 halfSize, float r)` from `src/g2` |
| three.js geometry | `g2RoundedBox`, `g2PlaneGeometry`, `g2Extrude` from `src/g2` |
| Blender | plan outlines from `se_point` / `se_angles` with `n = 4`; bevel profile shape `2^(-2/n)` = 0.7071 |

Do not use `superellipse(3)` or above (exponent 8 and up looks almost square),
and never round a corner with `clip-path: inset(... round r)`: clip-path
ignores `corner-shape` and draws a circular corner.

A squircle with the same declared radius looks tighter than a circle (its 45
degree inset is 0.159r against 0.293r). To match an old circular radius by
eye, multiply it by about 1.84 (`G2_FROM_CIRCLE` in `src/g2/tokens.ts`; the
CSS tokens use 1.85).

### Tokens (`src/styles/corners.css`)

`src/main.tsx` and `src/stats/main.tsx` import `corners.css` before any other
stylesheet, so the public site, the phone site and the admin page share one
scale. Use the tokens; do not write raw px radii.

| Token | Fallback (round) | Squircle | Use |
|---|---|---|---|
| `--radius-2xs` | 2px | 4px | inline link focus rings, spine dots, chart bar caps, the relay pixel |
| `--radius-xs` | 4px | 7px | tags, chips, badges, footer links, small media inside padded cards |
| `--radius-sm` | 8px | 15px | buttons and icon buttons 32 to 48px tall, inputs, admin rows |
| `--radius-md` | 12px | 22px | 54px HUD chips, the dial, small cards and panels, the phone dock, admin cards |
| `--radius-lg` | 16px | 30px | large cards, the theater frame, the lightbox mat, the admin dialog and preview |
| `--radius-xl` | 24px | 44px | reserved |
| `--radius-pill` | 9999px | 9999px | buttons and every other capsule; always paired with `corner-shape: var(--corner-pill)` |

`--corner-pill` is `superellipse(1.3)`, the corner shape for every pill (see
**Buttons are pills**).

How it works:

- The base values are the visual radius drawn as an ordinary circular corner.
- Inside `@supports (corner-shape: squircle)` the tokens are raised by 1.85x
  and a zero-specificity rule, `:where(*), ::before, ::after { corner-shape:
  squircle }`, gives every element the squircle shape. It also reaches inline
  React radii. Elements with radius 0 are unaffected.
- Browsers without `corner-shape` (Safari, so every iPhone, and Firefox at
  the time of writing) ignore the `@supports` block and draw circular G1
  corners at the base values. Both modes look the same size. That fallback is
  accepted; do not polyfill it with clip-path or SVG masks.
- True circles keep `border-radius: 50%` and add `corner-shape: round` (a
  circle has constant curvature, so it is already continuous, and a rotating
  squircle spinner wobbles). Examples: the circular icon buttons, `.spinner`,
  `.adm-spin`, the map and live dots, the toggle knob.
- `.btn-pill` in `corners.css` is the same pair as a utility class for
  markup that has no stylesheet rule of its own. It is not called `.pill`
  because About already uses `.pill` for the static "@ Ivey Business School"
  tag.
- The admin Poddle notification replica (`.adm-nt` and its descendants) is
  pinned to `corner-shape: round` so it keeps matching the Poddle app.

### Nesting rule

A rounded box inside a rounded box shares the corner centre: inner radius =
outer radius minus the gap between the two edges (padding plus border).
Always write it with the tokens inside `calc()` so it holds in both squircle
and fallback modes, and floor it at a small token:

```css
border-radius: max(var(--radius-xs), calc(var(--radius-lg) - var(--card-pad) - 1px));
```

Outward rings (focus rings on a larger tap box, the theater corner ticks) use
outer = inner + gap. Current examples: `.about-portrait` (card radius minus
`--card-pad` minus the border), the lightbox photo (`--frame-pad`), the Mac
accordion button and video, the keypad contact chips, the admin `.seat`
inside `.court` (`--radius-md` minus 13px) and the theater ticks
(`--radius-lg` plus `--tick-off`). Pills nest by themselves: a pill inside a
pill (the admin `.seg` buttons, the phone dock cursor) is again half its own
height, and a circle inside a circle (`.hud-btn--compact` and its 34px face)
is concentric by construction. The phone dock pads its cursor equally above
and below (`--dock-pad-y`), so the cursor sits concentric with the dock's
round ends.

On desktop `.about-portrait` is vertically centred in its card, so only its
right edge sits at the card padding (its top gap is about 6px larger). Its
radius follows the right gap; a radius taken from the larger top gap would be
about 5px, which reads as a square photo.

Rows shorter than about 34px take `--radius-xs`, not `--radius-sm`: at 15px a
30px row turns into a flat-ended capsule (the admin `.loads-row`).

### Clipping

- Children that sit flush against a rounded edge need the parent to clip
  them. Use `overflow: clip`, never `hidden` (see sticky containment in
  **Seams**). An element's own outline and box-shadow are not clipped by its
  own overflow.
- An ancestor's clip also cuts its children's focus rings. Where rows inside
  a rounded card take focus, round the first and last rows instead of
  clipping the card (`.keypad-contact-chip`), or give the row an inset ring
  with a matching radius (`.mac-project-btn`).
- Replaced elements (`img`, `video`) clip their own content to their radius;
  no wrapper is needed. `.theater-video` takes `border-radius: inherit`
  because a clip on `.theater-frame` would cut off the ticks outside it.
- Keep squircle clips off containers of full-bleed per-frame canvases.

### What stays square

- Full-bleed bands and sections: section roots, `.section-transition`,
  `.hud-top-backing`, the footer band, the hero, the boot loader,
  `.scroll-cover`, the theater and lightbox backdrops, the jump-menu scrim,
  and on the phone `.ph-sec`, `.ph-sheet` and `.ph-win`. The theater frame
  also goes square at 899px and below, where it runs edge to edge.
- Full-bleed canvases and 3D stages, and their inset focus rings.
- Hairline rules and dividers.
- Pixel art and the pixel voice: Offbit glyphs, the phone zipper, dithers,
  the hero pixel iris, the Recents cell iris, chevrons, the cursors, the
  dial's pixel grid icon.
- On the Mac CRT: the title bar, the title underline, the blurb rule, the
  block cursor, the status strip and the bracket tags (they are text).
- Text-only elements (`.hobbies-label`). The jump-menu labels are text too,
  but they are buttons, so they carry a pill radius for their focus ring.

### Focus rings

Inline links inside a section get a 2px accent outline from
`.portfolio-section a:focus-visible`. Its `--radius-2xs` corner sits in a
separate zero-specificity rule, `:where(.portfolio-section a:focus-visible)`,
so any link with its own radius (the pill links, the About reach rows) keeps
its shape when focused. Do not put a `border-radius` on a broad
`:focus-visible` selector.

The Mac's screen-reader-only controls (the project nav and the
`.mac-detail-a11y` region with "Watch demo" and the project link) pop up as
fixed pills when they get keyboard focus. They sit at
`top: var(--top-strip-clear)`, below the HUD, because `main` is its own
stacking context under the HUD and a popup at the top edge hides behind the
brand tile. Their clipped container drops its `clip` while it holds focus
(`:focus-within`); its `overflow: hidden` still hides the rest of its content,
and the fixed popup is not clipped by it.

### Canvas-drawn UI

Canvas UI uses the same corner through `g2RoundRectPath`, and draws buttons
with `g2PillPath`, so it matches the DOM around it.

- Recents (`RecentsCanvas.tsx`): photo cards take `--radius-sm`
  (`--radius-xs` below 600px wide), scaled with each card's drawn size; the
  hover ring is concentric (card radius plus 1px) and drawn with the card's
  rotation; the label chip takes `--radius-xs`. The hit test (`insideHit`)
  uses the same rotated squircle, so the empty corners outside a card do not
  hover or open it. `cssG2Radius(cs, token, fallback)` reads a token and
  returns the canvas radius, multiplying by `G2_FROM_CIRCLE` where the
  browser has no `corner-shape` so the canvas matches the circular CSS
  fallback in size. The lightbox mat and photo are DOM (`photos.css`).
- Mac CRT (`MacintoshScene.tsx`): radii are canvas pixels on the 908 x 640
  screen texture, in `CRT_RADII` (`src/macintosh/macBeats.ts`). One texture
  pixel is about 1.14 CSS px at the landed close-up, so the values are the CSS
  tokens divided by 1.14: the `.rec` frame 26 (`--radius-lg`), the video
  panel and project image 19 (`--radius-md`), the list hover row 13
  (`--radius-sm`), list thumbnails 13 (`--radius-sm`, the same token as the
  Recents photos). BACK, the CTA, WATCH
  and OPEN are pills (`g2PillPath`). Corner ticks are drawn with
  `g2CornerTicks`, which strokes the rounded outline inside each corner box,
  so they bend with the corner like the theater ticks.
- The CRT picture itself is masked with `g2RoundRect` in the screen shader
  (radius `CRT_PIC_R`, 0.1 of the picture height, nested inside the 1.25in
  n 4.5 glass corner), and the overlay is `CRT_OVERSCAN` (1.04) larger than
  `macSpec.picture` so the UI fills more of the glass. The mask is taken in
  quad space before the barrel term, with half size `CRT_PIC_HALF` (the quad
  position that the barrel maps onto the texture edge), so its edge midpoints
  match the texture edge and its corners are not pulled in by the barrel.
  The masked picture sits inside the glass opening with a margin of 0.16in
  at the sides, 0.32in at the top and bottom and about 0.19in on the corner
  diagonal. Outside the texture the sampler clamps to the edge pixels, which
  are background.
- This picture mask is a separate layer from the glass mask mesh described
  under **Macintosh** below: the shader mask clips the lit picture inside the
  overlay, and the glass mask mesh fills the whole opening behind it.
- Both desktop cameras fit the screen to the viewport's height and width.
  The landed list camera moves back from `DOLLY_Z_CLOSE` when the overscanned
  picture would fill more than `LANDED_FILL_W` (0.86) of the width; the detail
  dolly frames `DETAIL_FILL` (0.9) of the unscaled picture height or
  `DETAIL_FILL_W` (0.92) of the overscanned width, whichever needs the longer
  distance. Landscape viewports wider than about 1.4:1 are unchanged; portrait
  desktop viewports (920 x 1000, 1024 x 1366) no longer clip the index column,
  the dates, BACK or the CTA. Both fits measure the picture at the apex of
  the domed glass. The picture edges sit 0.19 to 0.58in further back, so
  they project slightly smaller and only add margin.
- The shader bends the picture with a barrel term (`CRT_BARREL`, 0.12).
  `crtQuadToTex` and `crtTexToQuad` in `macBeats.ts` apply and invert it:
  the list hover test maps the pointer through it, and the DOM hotspots over
  the drawn buttons (`.mac-crt-close`, `.mac-crt-link`, `.mac-crt-video`)
  are placed through it, so hover, click and focus rings land on the drawn
  shapes. The close and link hotspots are pills with a `::before` that keeps
  the tap area at least 44 x 44 px.
- At detail zoom, `Scene` places each hotspot from that control's own
  texture rect (`projectTexRect`): the midpoint of each edge goes through
  `crtTexToQuad`, onto the dome (`glassSag`) and through the camera, and
  `ScreenRect` carries one pixel rect per control. Each box edge therefore
  meets the drawn edge at its midpoint at every viewport size; the CTA's
  right cap was measured within 1 px from 1024 x 700 to 2560 x 1440. A
  straight DOM box cannot follow the slant that the barrel and the dome give
  a control away from the centre, so along the straight part of the BACK and
  CTA pills the drawn strokes run up to about 4 px either side of the box
  edge at 1440 x 900 and up to about 6 px at 2560 x 1440.
- The projects.dir list layout lives in `crtListLayout` and is shared by the
  drawing and the hit test: the frame sits 2.4% / 3.5% in from the texture
  edge, rows start right under the prompt line, and row text, thumbnails,
  dates and the OPEN pill scale with the row height.
- The phone site's Mac screen fades its picture with the same G2 distance
  (glass radius over glass height), so the image follows the squircle glass.
  The fade outline is n 4 and the glass outline is n 4.5, about 0.03in apart
  on the 45 degree diagonal. The phone shader's own 0.07 barrel already
  places the fade 0.18in (top and bottom midpoints) to 0.46in (corner
  diagonal) inside the glass edge, so the mismatch is not visible. Its planar
  UV comes from the `screen` mesh bounding box, which is exactly the opening,
  so the lip crops nothing.
- The keypad "copied!" screen and the Mac logo cards: see **G2 geometry**
  below.

---

## Buttons are pills

Owner direction (2026-12-03): buttons must not look like the rounded
containers around them. In line with Apple's design language:

- Anything clickable that triggers an action or navigates (buttons, links
  styled as buttons, chips that act as buttons, nav and menu items, the
  section dial, segmented control items, the phone dock, the buttons drawn on
  the Mac CRT) is a pill: `border-radius: var(--radius-pill); corner-shape:
  round;`. The radius resolves to half the height, so the ends are fully
  round.
- A square icon-only button is a circle: `border-radius: 50%; corner-shape:
  round;`.
- Containers (cards, panels, tiles, photos, inputs, modals, menus, list rows
  such as the Work accordion heads and the admin tables) keep the G2 rounded
  rectangle from the token scale. Static tags and badges that are not
  clickable keep `--radius-xs`.
- Pills use `corner-shape: var(--corner-pill)`, which is
  `superellipse(1.3)`: each quarter of the end is |x|^2.46 + |y|^2.46 = 1, so
  the curvature is zero where the end meets the straight edge and the pill is
  G2. It still reads as a round end: it lies at most 6.7% of the radius
  outside a semicircle (at 45 degrees, about 1.5px on a 44px pill). The
  container squircle, `superellipse(2)`, is too flat for a pill: its ends
  read as another rounded rectangle, and a round end is what makes a button
  recognisable. From about `superellipse(1.5)` the ends start to look flat.
- True circles (square icon-only buttons, dots, spinners, and the phone dock
  cursor, which is about 43 x 44px) keep `corner-shape: round`: a circle has
  no straight edge, so it is already curvature continuous.
- On canvas, `g2PillPath` draws the matching G2 capsule: the curvature ramps
  from zero along the straight edge into a circular arc around the tip (the
  cap is `capTable()` in `src/g2/corner.ts`).
- Count badges that sit inside a pill button (the admin sidebar `.side-n`
  and the sponsors segment `.spn-n`) are part of that button and stay pills,
  so they nest concentrically with its round end.
- Hit areas stay at least 44 x 44 px. Where a pill is drawn smaller than that
  (the CRT hotspots), a transparent `::before` extends the hit area without
  changing the focus ring.
- Focus rings follow the pill: an `outline` with `outline-offset` takes the
  same rounded shape. See **Focus rings** above for the inline link rule that
  must not override it.
- Text stays optically centred: pills get equal side padding of about 40% of
  their height (the brand tile is `0 22px` at 54px), and the brand tile's
  `.brand-mark-text` keeps its `top: 0.125em` offset. The section dial's
  number block and trigger take extra padding on the round ends.

---

## G2 geometry (`src/g2`)

One module draws the same n = 4 corner for canvas, shaders and three.js.
Import from `src/g2` (the index re-exports everything).

| File | Exports |
|---|---|
| `corner.ts` | `G2_N` (4), `G2_CSS_K` (2), `blenderProfile(n)`, `sePoint`, `cornerTable`, `turnCorner` (a G2 corner for any wedge angle; at 90 degrees it is the exact superellipse), `capTable()` (the G2 round end shared by canvas pills and stroked glyphs: curvature ramps linearly over `G2_CAP_TURN` radians, then a circular arc) |
| `outline.ts` | `g2Outline(points, radius or radii[], { n, segs, hole })`, `g2RoundRect`, `g2Superellipse`, `g2CurvaturePath(x, y, heading, segments)` (integrates a path from piecewise linear curvature, so it is G2 by construction), `g2StrokeOutline(path, halfWidth)` (offsets a path to both sides and closes it with `capTable` ends; exact normals), `reverseContour`, `minConvexRadius`, `signedArea` |
| `extrude.ts` | `g2Extrude(solids, { depth, edge, n, segs })`: an indexed solid whose plan outline and edge profile are both n = 4, with exact normals; the edge is clamped to 0.85 of the smallest convex radius of curvature and the value used is in `userData.edge` |
| `box.ts` | `g2RoundedBox(w, h, d, r, { segs })`: flat faces, superellipse edges, superellipsoid corners; lighter than `RoundedBoxGeometry`, which is only G1 |
| `plane.ts` | `g2PlaneGeometry(w, h, r)` with `PlaneGeometry` UVs |
| `canvas.ts` | `g2RoundRectPath(ctx or Path2D, x, y, w, h, r)` (allocation free, safe per frame; r 0 gives a plain rect), `g2PillPath(ctx, x, y, w, h)` (the G2 capsule; each round end starts 0.69h in from the tip, against 0.5h for a semicircle), `g2CornerTicks(ctx, x, y, w, h, arm, thickness, r)`, `cssG2Radius(cs, token, fallback)` |
| `glsl.ts` | `G2_GLSL` |
| `tokens.ts` | `G2_FROM_CIRCLE` (1.8409), `G2_ICON` (r 0.14, rDetail 0.09, rInner 0.06, edge 0.03, depth 0.42, 6 corner and 4 profile segments), `G2_PODIUM_R` 0.165, `G2_BLOCK_R` 0.11, `G2_VOXEL_R` 0.14, `G2_LOGO_CARD_R` 0.04 |

Where it is used:

- `src/menuGeometries.ts`: the eight jump-menu icons. Each icon is one merged
  outline plus real holes, extruded with `g2Extrude`, then normalised to a
  bounding sphere of radius 1 as before. `warmMenuGeometries(deadline)`
  builds them across idle callbacks. The About question mark is a stroked
  glyph: `g2CurvaturePath` draws its centreline (a ramp into a circular hook,
  a ramp out into a short diagonal, a counter-turn into the vertical stem;
  the constants are in `Q`), `g2StrokeOutline` gives it G2 round ends, and
  the dot is a circle. It uses the same depth and edge as the other icons.
  It is a tall, narrow glyph, so after the bounding-sphere normalisation it
  is scaled in x and y (not depth) to a height of `Q.height` (1.44, inside
  the 1.1 to 1.5 range of the other icons) and then raised by `Q.lift`
  (0.08, about 9px at 1440 x 900), so the ABOUT label sits a little below
  the glyph's centre; otherwise it spans about 1.9 and its dot crowds the
  Projects icon below it. The About and Projects slots bob out of phase
  (`floatY`, `floatX` and `breath` in `NavSpillMenu.tsx`), which moves the
  dot up to about 13px toward Projects and back. With these values the
  smallest dot to Projects gap over a full idle cycle is 19px at 1440 x 900
  and 16px at 1280 x 720, about twice the 9 to 11px gap between the stem and
  its own dot. Check any change to `Q` against the whole bob cycle, not one
  frame. On hover the About icon grows 1.54x and still overlaps Projects, as
  every hovered icon overlaps its neighbour. Its bounding sphere stays at
  radius 1, so its hover hit radius matches the other icons.
- Small icon corners (the house roof, the trophy ears, the camera body) get 3
  or 4 segments per corner and the edge profile 4, and the phone podium voxels
  use `g2RoundedBox` with 2 segments. These are G2 by
  construction but sampled below the resolution where the curvature ramp
  could show; at menu and voxel size the ASCII shader and the bead shading
  hide the difference. Raise the segment counts only if a close-up needs it.
- `src/portfolio/honours/podiumScene.ts`: podiums and tower blocks use
  `g2RoundedBox`. The trophies are a lathed cup with two half-torus handles in
  a glossy clearcoat material (white on the orange podium, orange on the white
  ones), lit by a `RoomEnvironment` reflection map at 0.6 intensity. Tower
  blocks stack straight, with no yaw or offset jitter.
- `src/phone/objects.ts`: the phone podium voxels.
- `src/hero/sig/props.ts`: the car floor pan and tunnel.
- `src/macintosh/MacintoshScene.tsx`: the orbiting tech logo cards
  (`g2PlaneGeometry` plus a `g2RoundRectPath` frame). Each is drawn as a
  classic Mac window: a pinstriped title bar with a close box and the index in
  orange Offbit Bold, the name in the body face below, and a soft shadow plane
  behind the card that fades with it.
- `src/keypad/copiedScreen.ts`: the "copied!" screen clip, nested inside the
  keypad display panel (`panelCorner` scaled to texture units, minus the 5
  unit inset).

- `src/loading/hairline/kernel.js` (the boot loader's line drawing of the
  Mac and the keypad): `rrect()` draws its corners from `cornerTable` with n =
  4 and scales the given radius by `G2_FROM_CIRCLE`, so the drawing keeps its
  old corner size; a radius equal to half of both sides still draws a circle
  (the knob). `rings()` nests the inner ring at the outer radius minus the
  bevel. `boot.js` asks for 8 segments per corner (6 on the small ones).
  `fillet()` is still a quadratic Bezier, but nothing calls it.

Rules for new geometry:

- A convex plan radius must be at least about 2.97x the edge width (the n = 4
  corner's tightest radius of curvature is 0.396r), and every feature must be
  wider than 2x the edge. Concave corners can take any radius.
- Very sharp tips need larger radii: `turnCorner` stays G2 at any angle, but
  at 30 degrees its tightest curvature is about twice the circular arc's.
- Keep transparent label and shadow planes as plain `PlaneGeometry`; their
  textures are already cut out.

---

## Keypad and Macintosh models

Both GLBs are generated by Blender Python scripts from a JSON spec. Every
rounded plan outline goes through `se_point(a, n)` (the point on the n
superellipse whose outward normal points at angle a) and `se_angles(n, segs)`
(corner vertices spaced by arc length plus turning, cached). With n = 2 the
same code reproduces the old circular corners. Every bevel uses profile
`2^(-2/n)`, which is 0.7071 for n = 4.

### Keypad (`scripts/build-keypad-model.py`, `src/keypad/keypadSpec.json`, writes `src/keypad/keypad.glb`)

- `cornerExponent`: 4.
- `body`: `corner` 0.8, `cornerSegs`; `edgeBevel` 0.14 with `bevelSegs`,
  applied right after the frame prism and before the well and display cuts;
  then `rimBevel` 0.02 with `rimSegs` for the well and display rims.
- `well.corner` 0.58 (the frame corner minus the 0.22 margin, so the two
  share a centre); `display.corner` 0.3 for the recess and
  `display.panelCorner` 0.25 for the panel (recess minus the 0.05 inset).
- `keys`: `cornerBase` 0.36 and `cornerTop` 0.32, `cornerSegs`, `bevelSegs`,
  `dishRings`. The key dish drops by `dish * (4s - s^4) / 3`, so it starts
  with zero curvature at the rim and is flat at the centre.
- `knob.bevelSegs`, `casing.bevelSegs`, `sideButtons.corner` 0.12,
  `sideButtons.edgeBevel` 0.042, `sideButtons.round.bevel` 0.05.
- Hardened normals are off for n above 2; they skewed the squircle bevel
  normals.

### Macintosh (`scripts/build-mac-model.py`, `src/macintosh/macSpec.json`, writes `src/macintosh/mac.glb`)

- `edges`: `exponent` 4 (the bevel profile and the floppy slot outline),
  `cornerSegs` (the default count in `add_rounded_rect_prism`; the floppy
  slot passes `floppy.segs`, and the CRT outlines use the `glass` counts and
  `n`), `outer` 0.24in with `outerSegs` and `outerAngle` (the housing bevel,
  applied after the base recess cut and before the front cuts, arc outer
  miter), `rim` 0.035in with `rimSegs` and `rimAngle` (floppy slot, with
  clamp overlap off), `weld`.
- The front is flat to the edge bevel (`bezel.depth` is 0, the only `bezel`
  key either script reads), with no perimeter step. The floppy slot is cut in
  the flat front at its earlier position, and the body size is unchanged.
- CRT, after the classic 128K tube. `glass`: the visible opening is 7.9 x 6.0
  with `r` 1.25in at `n` 4.5 (about a 0.61in circular corner). The `screen`
  mesh is exactly that opening: a spherical cap of radius `sphereR` 20in whose
  apex sits `recess` 0.2in behind the front, 0.43in deep at the top and bottom
  midpoints, 0.59in at the side midpoints and 0.76in at the corners.
  `crtSkirt` (MacScreen) carries the sphere on under the lip. The
  `cornerSegs`, `edgeSegs` and `rings` counts set the glass tessellation.
- `surround` (node `crtBezel`, MacBezel): lofted from offset rings of the
  opening, `band` 0.4in wide face on. Section from the front: an n 4 G2 blend
  (`blend` 0.14in), a straight slope of 54 to 67 degrees, an n 3 G2 nose
  (`nose` 0.05in), then an underside that follows the dome `gap` 0.04in in
  front of the glass for `underlap` 0.1in. The lip follows the dome, so the
  gap is even all round. Normals are analytic.
- The body hole for the surround is cut after the rim bevel and its hidden
  walls are deleted; the front and `crtBezel` share their seam vertices.
- `floppy.r` 0.12in with `floppy.segs`.
- The MacBezel / MacBody split is at `normal.y < -sqrt(0.5)`, the 45 degree
  point of the rounded front edge. `harden_flat` sets exact normals on flat
  faces at the end.
- `MacintoshScene.tsx` reads the scale, body, bezel depth, glass size,
  recess, `r`, `n` and `sphereR`, picture size and screen centre. The CRT
  overlay, the hit plane and the glass mask mesh are displaced onto the same
  sphere. The glass mask is a domed n 4.5 G2 outline grown by `MASK_TUCK`
  (0.06in), so its edge sits under the lip, between the glass and the lip
  underside, and the lip hides it; it replaces the earlier flat rectangle.
  The overlay and the glass mask add the same view-dependent sheen
  (`crtSheen`), so the overlay blended over the mask does not add a second
  sheen. `seamBus.crtLocal` measures the edge midpoints on the dome. The
  dev-only screen-fit check compares the screen mesh with `glass.w`,
  `glass.h` and the apex depth.
- `MacintoshScene.tsx` and `src/phone/objects.ts` import the model as
  `./mac.glb?url`, like `keypad.glb`, so every build serves it from a
  content-hashed `/assets/mac-*.glb` URL that changes with the model. It used
  to sit in `public/` at a fixed URL cached for 24 hours, so a returning
  visitor could get new CRT code drawn on the old model. The domed overlay
  and glass mask line up only with the domed model, and the hashed URL keeps
  the two in step.
- The phone keeps the `screen` mesh name, a single primitive and the
  MacScreen material for its picture shader, and recolours by material name,
  so `crtBezel` (MacBezel) turns white with the rest of the case.
- Known, underside only: where the housing bevel meets the base recess (the
  notch at the back of the base), Blender's arc miter leaves a small patch
  with a curvature jump, and the two bottom edges of the recess are strips of
  slightly twisted quads (up to about 0.004in off the n = 4 profile). No site
  view shows the underside. Fixing it means building the recess with its own
  G2 edge before the boolean instead of bevelling it afterwards.

### Regenerating

- macOS: `npm run model:keypad` and `npm run model:mac` (Blender 4.1 or
  later; the scripts use `corner_normals`, `normals_split_custom_set` and
  `normals_split_custom_set_from_vertices`).
- Blender 5.2 also runs both scripts, including as the `bpy` Python module:
  `<python with bpy> scripts/build-keypad-model.py`. In 5.2 an EXACT boolean
  whose cutter has no material adds an empty material slot; `boolean()` now
  removes trailing empty slots it added, which crashed the keypad build and
  silently dropped the Mac bezel material before. In 4.x and 5.0 no slot is
  added and the fix does nothing.
- The scripts write straight into the repo paths above. To experiment, run a
  copy with `OUT` pointed elsewhere.
- Constraints when tuning: a bevel or inset on a squircle outline must stay
  below 0.396 of its radius, or the offset curve folds and normals flip.
  Blender's clamp overlap shrinks every bevel on an object to its smallest
  feature, so keep the keypad `rimBevel` at or below half the display recess
  depth (0.0225) and the Mac `edges.rim` at or below half the floppy slot
  height.
- Check the exported meshes by node and material name: the keypad needs
  `github`, `linkedin`, `x`, `pinterest`, `knob` and a single-material
  `display`, plus the `BrushedMetal` and `keycap` materials; the Mac needs a
  single-primitive `screen` mesh, the `crtBezel` and `crtSkirt` nodes and
  the `MacBody` and `MacBezel` materials.
- The Mac script prints `MAC_MODEL` lines for the glass size and apex depth,
  the lip depth and slope range, and three section probes (side midpoint,
  top midpoint, corner). Compare those, the node list and the bounding box
  after a change; another Blender version may not give the same bytes.
- The keypad script removes the UV layers from the joined `frame` mesh before
  export: none of its materials (BrushedMetal, dark, orange) has a texture.
  That saved 100 KB and made the script byte-reproducible (the frame UVs
  differed by up to 6e-8 between runs). Keep UVs only on meshes with a
  textured material (the display, the keycaps, the knob).
- Both scripts set `Material.use_nodes` only before Blender 5.0; from 5.0 on
  a new material always has a node tree, and 6.0 removes the property. The
  keypad script skips empty material slots when it looks up slots by name.
- Size: `keypad.glb` is about 0.86 MB (540 KB gzip) and `mac.glb` about 253 KB
  (139 KB gzip). The Mac export already has no UVs; its size follows the
  glass `cornerSegs`, `edgeSegs` and `rings` and the `surround` `blendSegs`,
  `slopeSegs` and `noseSegs`. Size levers, in order: drop UVs a mesh does not
  use, then fewer segments, then 16-bit position quantization
  (`KHR_mesh_quantization`, which GLTFLoader reads without a loader change;
  re-check the key dips and the knob pivot after it).

---

## Loading screen

`html.loading-active` paints the wrapper `var(--accent)` (orange) so
the boot loader's orange field has no gap during loading. The cool
retro-futurism palette resumes the instant `loading-active` drops.

Verified: cool-white wrapper transitions cleanly from orange when
the loader completes. No flash.

---

## When you find a deviation

Fix it. The user explicitly rejected warm cream as the top-priority colour issue:

> "im seeing so much colour mismatch here. i want a cool contrast
> between the orange and the white background for a retro-futurism
> vibe. however, im seeing warm white backgrounds. it looks all over
> the place with no design system in place."

That's the brief. Cool white + ink + orange. Hold the line.

---

## Motion

The rules below are the durable summary of the 2026 motion overhaul. (Its
working spec, `.scratch/motion-spec.md`, is a local planning file and is not
committed; everything a contributor needs is here.)
CSS tokens are on `:root` in `src/index.css`; the JS mirror is
`src/motion.ts` (same names, seconds). Programmatic scroll goes through
`src/scroll.ts`, which also records the Lenis tuning history.

### The five rules

1. **One smoother per signal.** Lenis (0.6 s expo-out) is the only wheel
   smoother. No numeric ScrollTrigger `scrub`, no CSS `transition` on any
   property JS writes every scroll frame, no chasing lerps stacked on scroll.
   Rate caps are fine.
2. **Scroll-linked or time-based, never both on one element.** Things you can
   rest halfway through (the hero dive, the Mac orbit, trains, the Work fill)
   are scroll-linked. Arrivals and acknowledgements (reveals, handoffs, drops,
   HUD) are time-based, triggered once by a threshold.
3. **Programmatic scroll never uses the wheel curve.** Use `scrollToY()` /
   `jumpToSection()` presets (ease-in-out, duration scaled to distance).
   Jumps over 3 viewports cut behind `.scroll-cover`. Native
   `behavior: "smooth"` is banned.
4. **Every JS follower is dt-based:** `damp(cur, target, DECAY.x, dt)` with
   `dt <= 0.1 s` (`clampDt`), `stepSpring` for springs. No per-frame lerp
   constants, so 60 Hz and 120 Hz feel the same.
5. **Tokens are additive.** Never change an existing token's value; add a new
   name. Owners migrate their own call sites.

### Tokens

| token | value | use |
|---|---|---|
| `--t-press` | 120ms | press/active feedback, tiny hover fills |
| `--t-fast` | 180ms | hovers (`--hover-dur`), exits (`--exit-dur`) |
| `--t-base` | 280ms | HUD/chrome entrances (`--chrome-dur`) |
| `--t-med` | 400ms | mid reveal step |
| `--t-morph` | 420ms | layout morphs (grid rows, height) |
| `--t-slow` | 540ms | reveals (`--reveal-dur`) |
| `--t-handoff` | 320ms | hero to About clear |
| `--t-cover-in` / `--t-cover-out` | 120ms / 200ms | scroll cover |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | default: entrances, hovers, reveals |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | both ends on screen: morphs, travel |
| `--ease-in` | `cubic-bezier(0.55, 0, 1, 0.45)` | exits (`--exit-ease`) |
| `--ease-bounce` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | overshoot pop |
| `--ease-steps-4` | `steps(4, jump-end)` | pixel-voice opacity steps |
| `--stagger` / `--stagger-max` | 60ms / 5 | `delay = min(var(--i), var(--stagger-max)) * var(--stagger)` |
| `--reveal-lift` / `--chrome-lift` | 16px / 8px | reveal and chrome travel |

`--ease-soft` and `--ease-entrance` are legacy: keep them, but use
`--reveal-ease` / `--ease-out` in new CSS.

Snap rule for an ad-hoc duration: <=150ms `--t-press`, 151-220 `--t-fast`,
221-320 `--t-base`, 321-450 `--t-med` (layout morphs `--t-morph`), 451-700
`--t-slow`. Ambient loops (marquees, bobs, stepped dither) are exempt.

Stagger idiom:
`transition-delay: calc(min(var(--i, 0), var(--stagger-max)) * var(--stagger));`

### Scroll core (`src/scroll.ts`)

- `scrollToY(y, { preset })`: `"glide"` (default, inOutCubic, 0.45-0.9 s
  by distance), `"nudge"` (short outCubic), `"jump"` (glide under 3 viewports,
  covered cut beyond).
- `jumpToSection(indexOrLabel)`: lands on the section's `pinId` trigger (now
  a softHold hold trigger, below) at its `data-jump-progress` attribute;
  otherwise on the section's doc top.
- `lockScroll(reason)` / `unlockScroll(reason)`: named locks ("loader",
  "menu", "jump:<seq>"). A smooth request while locked becomes an instant cut.
- `onScrollJump(cb)`: on a cut's `end`, snap followers to the target in the
  same frame.
- Reduced motion: every programmatic scroll is instant, no cover, and Lenis
  wheel smoothing is off. The global CSS net zeroes durations and delays,
  except on `.pin-spacer` and its pinned child (`transition-property: none`):
  a 0.01 ms transition on a spacer's height made ScrollTrigger measure every
  later pin one spacer early. No section pins any more (seams, below), so
  this only guards a future GSAP pin.
- Refresh order: every `ScrollTrigger.refresh()` sorts triggers by
  `refreshPriority`, then DOM order (scroll.ts), so a trigger created late by
  a breakpoint flip still measures the layout above it. Don't add per-trigger
  priorities. A viewport resize restores the same section beat (hold
  progress; `isHoldTrigger` makes measureGeom read a hold like a pin) in one
  global handler; don't add per-section resize restores.
- Touch-primary devices (`MQ.touchPrimary`) run with NO Lenis: native
  scrolling end to end (Lenis's non-passive touch listeners blocked the
  compositor). `getLenis()` is null there; always handle null. Smooth
  programmatic scrolls run on a small rAF tween in scroll.ts, and a held lock
  blocks touch panning with its own temporary touchmove guard.

### Seams (`src/seams/`, overhaul 2026-10-06)

Owner brief: section boundaries never stop the page. Something on screen
moves 1:1 with the wheel at every boundary, so there are no GSAP section pins
(`git grep "pin: true" src/` stays empty). Each boundary is a seam: one
scroll-linked hand-off from the section above to the one below.

- **`mountSeam` / `useSeam` (seam.ts)** is the only way a seam binds to
  scroll: one non-scrub ScrollTrigger (`seam:<id>`) on an IN-FLOW trigger
  (never a sticky element: its start is wrong after a refresh). No numeric
  scrub, no pin, no snap, no `refreshPriority`. Layout is read only in
  `measure()` (onRefreshInit); `render(p)` is a pure write of progress, so a
  seam reverses exactly and lands right after a cut jump (`ctx.jumping`;
  `cross` one-shots latch silently). `final()` is the static end state for
  reduced motion and for a gate that is off with no `fallback`.
  `window.__seams[id]` mirrors `{ p, active, mode }` in every build.
- **Touch and phones** get time-based variants (`oneShot`, a WAAPI play or a
  class toggle on a line crossing), never a per-frame JS transform: touch
  scroll is threaded and a scroll-linked write lags it.
- **Holds** replace pins: a tall in-flow section root with an inner
  `position: sticky; top: 0; height: 100svh` stage (`.about-hold`,
  `.mac-sticky`, `.bp-hold`, `.photos-stage`, `.keypad-hold`). The hold
  length is a CSS token (`--seam-mac-hold`, `--seam-bp-hold`,
  `--seam-photos-hold`, `--seam-about-cover`, `--footer-h`); no JS
  duplicates it.
- **`softHold` (softHold.ts, math in holdMath.ts)** writes a small
  `translate` on the stage around each sticky edge so its velocity ramps
  linearly over L = min(0.3 x viewport, 0.4 x hold): C1 engage and release, nothing
  left over after the zone (no page-tone strip; it replaced softRelease,
  whose permanent -L/2 left one). The keypad engages only (it never
  releases). It also creates the hold trigger: a NON-pinning ScrollTrigger
  over the sticky span with the id the old pin used (`mac-pin`, `bp-pin`,
  `photos-pin`, `keypad-pin`), registered in holds.ts so `jumpToSection` and
  the resize restore treat it like a pin.
- **`src/seams/stack.css`** owns ALL cross-section geometry (root heights,
  the sheets' negative margins, z-index, overflow); section CSS owns only its
  internals. Every rule is keyed on a `data-seam-stack` attribute that only
  that section's own code sets, and a cross-section rule needs BOTH flags
  (adjacent-sibling combinator), so reverting one section's commit turns off
  exactly its seam. Two sections are sheets: Projects rises over a still
  About, and the footer rides over the stuck keypad.
- **Gates** (CSS in stack.css mirrors `SEAM_MQ` in motion.ts exactly):
  `desk` = width > 900 and height > 500, motion OK (About curtain, Mac hold,
  Honours dwell); `wide` = width > 768 and height > 500, motion OK (keypad
  under the footer); `motion` = no reduced motion (the Recents hold, every
  width); `fine` = desk and not touch-primary (scroll-linked DOM writes such
  as the relay pixel, the drum). Reduced motion: no holds,
  no sheets, plain flow, every seam at `final()`.
- **Sticky containment:** nothing between a sticky stage and `<html>` may be
  `overflow: hidden | auto | scroll` (it binds the sticky to that box and it
  never sticks). Use `overflow: clip`.
- **The overlay rule:** the page has at most ONE fixed cross-section layer,
  `#seam-layer` (SeamLayer.tsx: a sibling of `<main>`, z 12, pointer-events
  none, `fine` gate only). A seam takes it with `claimOverlay(id)` and gives
  it back with `releaseOverlay(id)`; it stays `visibility: hidden` the rest of
  the time. Its single claimant is the Projects to Work relay pixel. Never add
  a per-seam fixed layer: stacked fixed layers are what made the old
  boundaries read as bars.
- **`seamBus`** (bus.ts) carries the few anchors one scene writes and a seam
  reads at measure time (the CRT centre). Keep it that small; no per-frame
  cross-scene coupling.
- Smoke (`scripts/smoke-test.mjs`) guards the contract: no pin-spacers, About
  still under the sheet, the overlay idle at rest, no strip after the Recents
  release, the keypad under the footer, every footer row printed at the end.

## Breakpoints and mobile

One set of media queries, `MQ` in `src/motion.ts` (`matches(q)` for a
one-off read, `useMedia(q)` / `useFinePointer()` from `src/useMedia.ts` for
React). CSS mirrors them by hand; keep the two in lockstep.

| Name | Query | Use for |
| --- | --- | --- |
| `phone` | `(max-width: 768px)` | portrait phone layout |
| `shortLandscape` | `(orientation: landscape) and (max-height: 500px)` | a phone on its side, any width |
| `compact` | `phone` OR `shortLandscape` | "is this a phone": `useIsMobile()`, the touch HUD, 2D fallbacks, no idle GLB prefetch |
| `narrow` | `(max-width: 900px)` OR `shortLandscape` | the stacked About / Work / Projects cut-over |
| `finePointer` | `(hover: hover) and (pointer: fine)` | custom cursors, hover-only effects |
| `touchPrimary` | `(hover: none) and (pointer: coarse)` | input-engine choices (no Lenis, menu DPR 1) |

CSS for `compact`: `@media (max-width: 768px), (orientation: landscape) and (max-height: 500px)`.

Rules:

- Width is layout, pointer is input. Never gate a cursor or a hover effect on
  width: a narrow desktop window still has a mouse, and an iPad in landscape
  does not. `MoveableCursor` / `PanCursor` mount on `useFinePointer()`; the OS
  cursor is hidden only by the `html.custom-cursor` rule under the same query.
- Every `:hover` rule lives inside `@media (hover: hover)` (a tap leaves
  `:hover` stuck on touch). Keep `:focus-visible` outside it, and give touch
  an `:active` cue where the hover was the only feedback.
- Full-height boxes use `svh` (with a `vh` line before it as the fallback), so
  they don't jump as the mobile URL bar shows and hides.
- Fixed chrome offsets are `max(<gap>px, env(safe-area-inset-<side>, 0px) +
  <n>px)` at EVERY width, not only on phones: a phone on its side carries its
  notch on the left or right, whatever layout it gets.
- Tap targets are >= 44 x 44 px after any transform (drei `<Html>` labels are
  scaled down on phones: grow the hit box with an invisible `::before`, not
  the type).
