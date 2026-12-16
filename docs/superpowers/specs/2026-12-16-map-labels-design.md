# Map labels, route finishing and controls guide — design

## Intent

The user makes map videos and wants labels in the style of explainer-video maps (CaspianReport-like reference image), using the drawing tools already in Map Maker:

1. **Country names**: big capitals, wide letter spacing, outline, soft drop shadow.
2. **Curved names**: a name bent along a curve (e.g. "SAUDI ARABIA" following the country's shape).
3. **City names**: a small marker (dot or star) with the name above it, in capitals.
4. **Big name / banner**: large white name across a country, and a coloured "tape" banner with torn ends behind bold text, optionally rotated.

Plus two smaller asks:

5. **Finish a route (and line/area) without Enter.**
6. **A controls guide** listing mouse actions and keys for every tool.

## Goals, non-goals, anti-goals

- Goals: all four label kinds can be made in a few clicks (presets) and then fine-tuned; they look the same in the preview, flat PNG, layered PSD/PNG folder, at any export size up to 16K.
- Non-goals: custom fonts (user: "ignore the fonts for now"). Labels stay in Noto Sans Regular / Bold / Italic from OpenFreeMap. Bevel/3D text effects. Animated labels (After Effects export is a separate project).
- Anti-goals: labels that look different in the export than in the preview; a curved name that silently disappears without telling the user why.

## Approaches (decided)

- **A. Labels drawn as pictures (canvas) with any Windows font.** Most faithful, most work. Not chosen.
- **B. The map's own text (MapLibre symbol layers), extended.** Chosen by the user. Sharp at any size, same export path as existing text, a font can be added later.
- **C. B plus a bundled custom glyph font.** Needs a new dependency; deferred with fonts.

## Design (approach B)

### Text style gains (text drawings and pin labels)

`TextStyle` gets new fields, all with defaults so existing drawings and saved files open unchanged (missing fields take the defaults; validation accepts files without them):

| Field | Type | Default | Map property |
|---|---|---|---|
| `uppercase` | boolean | false | `text-transform: uppercase` |
| `letterSpacing` | number, em, 0–1 | 0 | `text-letter-spacing` |
| `rotation` | degrees, −180–180 | 0 | `text-rotate` (text drawings only) |
| `shadow` | `{ color, opacity 0–1, offsetX, offsetY (px), blur (px) }` or null | null | extra layer below (see below) |
| `background` | `'none' \| 'tape' \| 'box'` | 'none' | icon behind text (see below) |
| `backgroundColor` | color | `#f5f532` (tape yellow) | `icon-color` |

The existing `haloColor` / `haloWidth` is the outline.

**Shadow** is a second symbol layer drawn just below the text (and below the background if any), same text and size, `text-color` = shadow colour, halo of the same colour with `text-halo-width` and `text-halo-blur` from `blur`, `text-translate` = `[offsetX, offsetY]` with `text-translate-anchor: viewport` (so it stays down-right whatever the rotation), opacity from the shadow. When a background is set, the shadow layer also draws the background shape in the shadow colour, moved with `icon-translate` + `icon-translate-anchor: viewport`, so the whole banner casts it. *Call:* MapLibre cannot blur icons, so the banner's own shadow is hard-edged while the text's shadow is soft; accepted.

**Background** is an SDF icon behind the text using `icon-text-fit: both` with padding, tinted with `icon-color`. Two shapes, generated in `images.ts` like the pin images, registered as stretchable images (`stretchX`/`stretchY`/`content`) so they grow with the text without distorting their ends:
- `tape`: a band with torn (jagged) left and right ends.
- `box`: a plain rectangle.
Background rotates with the text (`icon-rotate` = `text-rotate`, both `map`-aligned rotation).

**No automatic wrapping** (*call*): text and pin labels set a large `text-max-width`, so a long name like "SAUDI ARABIA" stays on one line; line breaks come only from Enter in the text box. Existing text drawings that relied on the 10-em wrap will show on one line.

All pixel values (size, halo, letter spacing is in em so it scales by itself, shadow offset/blur, background padding via `icon-text-fit-padding`) are multiplied by the existing `sizeScale` like every other drawing value, so exports and detail levels keep the look.

### Curved text — a new drawing kind

- New kind `curvedText`: `{ points: LngLat[]; text: string; style: TextStyle }`, name prefix "Curved text".
- New toolbar tool **Curved text** (key **K**), drawn like a line (click points, double-click/Enter/click last point to finish), then the same "New text" box as the Text tool asks for the words. Empty text cancels.
- **Rendered letter by letter, placed by us** (*call*, from the builder check): MapLibre's own text-along-a-line (`symbol-placement: line-center`) is placed per tile and drops text that doesn't fit, so in chunked exports it could shift, repeat or vanish between preview and export. Instead each letter is its own point symbol: the app walks the curve in screen pixels at the current zoom, places each letter at its distance along the curve (letter widths measured with a canvas `measureText` in a matching sans-serif, times the size, plus letter spacing), and rotates it to the curve's direction there (`text-rotate`, `text-rotation-alignment: map`). The text is centred on the curve's middle. If the text is longer than the curve, the letters continue past the ends along the end directions — nothing is ever dropped, so no warning is needed.
- The preview recomputes letter positions when the zoom changes (text keeps its pixel size, the curve doesn't); the export computes them at the crop zoom and scales them like every other drawing value, so the export matches what the preview showed at the crop zoom.
- The path itself is invisible except while selected (the edit handles show it).
- Editing: same point handles as a line (move, add, Alt-click remove).
- Uppercase and letter spacing apply before placing letters. Shadow works per letter like any text.
- Background is not offered for curved text (MapLibre cannot fit an icon along a curve); shadow is.

### City markers

- Pin shapes gain **star**.
- Pin label gains `position: 'right' | 'above'` (default 'right', current behaviour). 'above' anchors the label `bottom`, centred over the marker.

### Presets

A "Presets" row of buttons at the top of the style panel; a click sets the style fields (one undo step), the user can tweak after:

| Preset | Applies to | Style |
|---|---|---|
| Country | text, curved text | bold, size 28, uppercase, spacing 0.3, colour #3a3a3a, outline #f2ead8 width 1, shadow #000 0.35 offset 2,3 blur 3 |
| Big name | text | bold, size 44, uppercase, spacing 0.15, white, outline #000 width 1, shadow #000 0.5 offset 3,4 blur 4 |
| Banner | text | bold, size 36, uppercase, spacing 0.1, colour #111, no outline, background tape #f5f532, rotation −3, shadow #000 0.4 offset 3,4 blur 4 |
| City | pin | shape dot (star available), size 0.5, colour #f28c28; label bold size 13, uppercase, spacing 0.1, white, outline #000 width 1.5, position above |

Values are starting points; the builder may tune them visually against the reference image.

### Finishing lines, areas, routes and curved text without Enter

- Double-click already finishes; confirm it works for routes in the real app and fix if not.
- New: clicking the last point again (within the existing same-point distance) finishes. This agrees with double-click: the double-click's first click adds the point, its second click lands on that same point and finishes; the following `dblclick` event finds no draft and does nothing.
- While a point drawing is in progress, a small hint sits above the toolbar: "Double-click or click the last point to finish · Enter finishes · Esc cancels · Backspace removes last point".

### Controls guide

- A **?** button at the end of the drawing toolbar and the **?** key (Shift+/) open a "Controls" dialog; Esc or the close button closes it; tool keys are ignored while it is open.
- Content: one short section per tool (Select, Text, Curved text, Pin, Line, Area, Rectangle, Circle, Route) with its mouse actions and keys, plus "Everywhere": Ctrl+Z / Ctrl+Y undo/redo, Delete, Esc, and the existing crop shortcuts (Select area, Alt/Shift while dragging). The list lives in one data file so it is tested against the real key bindings (every tool key in the toolbar appears in the guide).

## Export

- Shadow and background layers carry the drawing's metadata, so they land in that drawing's layer/folder like its other layers.
- The chunk margin (`drawingReachPx`) adds shadow offset + blur, background padding and letter spacing (spacing × characters × size), drops the old 10-em wrap rows, and curved text uses its path bounds plus the text's full length (letters may run past the curve's ends).
- Rotated text uses the existing text reach (longest side), which already covers rotation.

## Saving

Saved map-area files carry the new fields and the new kind. Files from before open unchanged (defaults fill in). A file with a bad new field is rejected like other malformed drawings.

## Left to the builder

- Exact torn-edge shape of the tape and its stretch areas.
- Letter-width measuring for curved text (canvas `measureText` with a fallback).
- Preset values after a visual check against the reference image.
- Toolbar icons for Curved text and ?.
