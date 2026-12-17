# Pro drawing tools, marker gallery and one-line header: design

Date: 2026-12-17 · Status: approved by the user

## Intent and why

The user makes map videos (explainer and real-estate style) and finds the drawing tools added in 1.5 "just feel wrong" and not professional enough. Asked about ten concrete gaps found in the code, the user said **all of them** apply. The user also wants **markers that are customizable and look professional**, with references from a real-estate map video (photo circles, a ringed-dot callout card, icon badges, icon pills) and "even more custom designs and possibilities". Separately, the sidebar header wraps "Map Maker" and "Dark mode" onto two lines; the user wants it on **one line**.

This is three of the four pieces of work the user asked for, in the order agreed:

1. **One-line header** (small).
2. **Drawing feel** (the ten gaps, plus the pen tool).
3. **Marker gallery** (12 ready-made designs).
4. **After Effects export:** not in this design. It's already designed (`2026-12-14-after-effects-export-design.md`) and comes next. Before it's built, that design gets revisited so drawings and the new markers come into AE as editable layers (see "Room for After Effects").

## Goals

- Drawing feels like a design app: a crosshair cursor, a live preview in the real style, snapping, multi-select, duplicate/copy/paste, nudging, rotation, and a style bar next to the selection.
- **Pen tool with bezier curves**, plus a **Smooth** button that turns a clicked line into curves (user's choice: "Pen tool + Smooth").
- **Toolbar stays at the bottom center** (user's choice, mockup A), grouped and labelled, with flyout menus.
- **A marker gallery of 12 designs**, each with its own settings (user's choice: ready-made gallery, all 12 designs).
- Markers look the same on screen and in every export (PNG, PSD, PNG folder), sharp at any size up to 16K.
- The sidebar header fits on one line.

## Non-goals

- Mixing parts between marker designs (user chose a ready-made gallery, not a marker builder).
- The After Effects export itself, and animation of any kind (the pulse rings pulse only once the AE export exists).
- Bezier curves and Smooth on routes: routes keep following the roads, so they stay out of the pen and curve work (*our call*, from the builder check: the toolbar mockup mislabeled its example as a curved route; it was meant as a pen line).
- A real backdrop blur behind the Glass chip (see Approaches; it gets a see-through tint).
- Changing how map labels or the basemap are styled.
- Freehand (brush) drawing.

## Anti-goals

- A marker or drawing that looks different in an export than on screen (this ruled out approach B).
- Breaking saved maps: every area saved with 1.5 drawings must open and look the same.
- A style bar or menus that cover the thing being edited, or that steal keys while typing.
- Losing undo: every new action (pen edits, multi-move, align, duplicate, paste, rotate, marker design switch) is one undo step.

## Constraints

- No new npm dependencies. Icon shapes are copied from **Lucide** (ISC license) into a source file with the license notice (user agreed to this call).
- Drawings stay MapLibre layers (approach A of the 2026-12-14 drawing design), so the chunked 16K export keeps working unchanged.
- Windows only, like the release target.
- Map area files are single JSON files the user saves anywhere, today capped at 17 MB (`src/main/mapArea.ts`).

## Approaches

**Drawing feel:** one sensible way, building on today's code. Curves are saved as points with bend handles and turned into dense polylines for MapLibre; the live preview runs the same layer builder as finished drawings; the style bar, multi-select, rotation and snapping are React overlays like today's handles. An SVG layer over the map and an editing library (Terra Draw) were both rejected in the first drawing design because exports would drift from the screen; that still holds.

**Markers** (user picked A):
- **A. Each marker drawn as a full-color picture by Map Maker (chosen).** Our own canvas code draws the marker in its exact style and adds it to MapLibre as an image; exports redraw it at the export resolution, so it's sharp at 16K and goes through the existing export path. Text inside cards and pills can use any installed Windows font. Limit: the Glass chip gets a see-through tint, not a blur of the map behind it.
- B. Markers as HTML elements over the map: every CSS effect works on screen, but exports need a second renderer kept aligned with the map. Rejected: export drift.
- C. Markers built from MapLibre's own parts (several one-color shapes plus map text): sharp, but no photos, glows or soft shadows, so about half the gallery is lost.

**Toolbar position** (user picked A, from a mockup): bottom center as today, grouped and labelled, flyouts opening upward. The left-rail alternative was not chosen.

**Curves** (user picked "Pen tool + Smooth"): a pen tool with bezier handles, plus a Smooth button. A Smooth switch alone was the simpler option.

## Design

### 1. One-line header

- Sidebar header row (`src/renderer/src/App.tsx`): logo · "Map Maker" · spacer · theme button · update button · collapse button.
- "Map Maker" never wraps (`whitespace-nowrap`).
- The "Dark mode" text and switch become one **icon button** (moon in light mode, sun in dark mode) with the tooltip "Dark mode" / "Light mode". It keeps `role="switch"`, the accessible name "Dark mode" and `aria-checked`, so existing tests and screen readers keep working. *Our call:* the user approved fixing the wrap; the icon button is how it fits.
- Collapsed sidebar is unchanged.

### 2. Drawing feel

#### Toolbar (bottom center)

```
[Select] | [Text▴] [Marker] [Pen▴] [Shape▴] | [Keys]
            Text        T  Pen (line) L     Rectangle R
            Curved text K  Route      U     Circle    C
                                           Polygon   G
```
- Each slot shows an icon with a short name under it. A slot with more than one tool has a small corner triangle; clicking the slot uses its current tool, and clicking the triangle (or holding the mouse down for 300 ms) opens a menu above it listing the tools with their keys. The tool last picked from a menu stays in its slot.
- Keys are unchanged (V Select, T Text, K Curved text, P Marker, L Pen, G Polygon, R Rectangle, C Circle, U Route, Esc, ?). A key for a tool inside a group switches that group's slot to it.
- "Keys" opens the existing controls guide, updated for every new action.
- Route stays disabled with its tooltip when the basemap can't route.

#### While drawing

- **Cursor:** crosshair whenever a tool other than Select is active. With Select, the cursor is the arrow, a move cursor over a drawing, and resize/rotate cursors over handles.
- **Live preview:** the shape being drawn is rendered through the same layer specs as finished drawings, with the style it will get (the last style used for that kind). Lines, polygons, routes and curved text show their real color, width, dashes and arrow; rectangles and circles show their real fill and stroke; the next segment follows the mouse. A thin blue guide is drawn only where the real style is invisible (for example a 0-width stroke).
- **Text typed on the map:** new text and curved text are typed straight onto the map. The text appears in its real style as you type, with a blinking caret; Enter finishes, Shift+Enter adds a line, Esc cancels, clicking away finishes. Double-clicking an existing text drawing edits it the same way. Typing still works with Arabic and other right-to-left text.
- **Pen tool** (Line, Polygon, Curved text use it):
  - Click: a sharp corner point. Click and drag: a smooth point, with the drag pulling out symmetric bend handles.
  - Finishing is unchanged: double-click, click the last point, or Enter; for polygons, click the first point. Backspace removes the last point, Esc cancels.
  - While dragging a handle, Alt breaks the symmetry (moves one side only).
- **Snapping:**
  - Shift while placing a point locks the new segment to 0°, 45° or 90° (screen space). Shift keeps making squares and circles for Rectangle and Circle.
  - Points snap to other drawings' points and to the current drawing's first point, within 8 screen px, with a small highlight on the snap target.
  - Holding Alt (Ctrl for the rectangle/circle tool, where Alt already draws from the center) turns snapping off for that move.

#### Editing (Select tool)

- **Selecting several:** Shift-click (or Ctrl-click) on the map or in the drawings list adds or removes a drawing. Dragging on empty map with Select draws a selection box; drawings it touches are selected. The map still pans with the middle mouse button or Space+drag while Select is active; right-drag keeps rotating and tilting the preview as today. *Our call:* a left-drag on empty map selects rather than pans, as in design apps.
- **Which space "screen px" means** (*our call*, from the builder check): nudging, Shift angle lock, align/distribute, rotation and the paste offset all work in **north-up map pixels at the current zoom**, the space the export renders in (exports are always bearing 0, pitch 0). So they behave the same whether or not the preview is rotated, and the result always matches the export. Selection boxes and the style bar are placed on screen as seen.
- **Moving:** dragging any selected drawing moves the whole selection. Arrow keys nudge by 1 screen px, Shift+arrow by 10.
- **Duplicate / copy / paste:** Ctrl+D duplicates the selection, offset by 16 screen px. Ctrl+C / Ctrl+V copy and paste within the app; a paste lands at the mouse position if the mouse is over the map, otherwise offset from the originals. Duplicates get new names ("Line 4").
- **Rotation:** rectangles and circles (ellipses) get a rotate handle above the box. Shift snaps the angle to 15° steps. Text already has rotation; its field moves into the same handle. Saved as a `rotation` field in degrees (default 0).
- **Pen editing:** a selected line, polygon or curved text shows its points and bend handles. Drag points or handles; Alt-drag a handle breaks symmetry; double-click a point switches it between corner and smooth; clicking on the line adds a point (as today); Delete on a selected point removes it.
- **Smooth button:** on the style bar for a line, polygon or curved text. It turns every point into a smooth point with handles computed to pass through the points (Catmull-Rom style). One undo step.
- **Align and distribute** (two or more selected): align left / horizontal centers / right / top / vertical centers / bottom, and distribute horizontally / vertically. They work in screen space at the current view, on each drawing's bounding box.
- **Undo:** every action above is one undo step; multi-moves and nudges in a row of the same arrow key merge into one step.

#### Style bar

- A small bar floats above the selection (below it when there isn't room above), the same dark UI as the toolbar. It never covers the selection; it hides while dragging and reappears after.
- **One drawing selected:** the most used settings for its kind:
  - Line / route: color · width · dashes · opacity · arrow · Smooth (not on routes) · ⋯
  - Polygon / rectangle / circle: fill color · fill opacity · stroke color · stroke width · dashes · Smooth (polygon only) · ⋯
  - Text / curved text: color · size · weight · halo · ⋯
  - Marker: design · main color · size · ⋯
- **Several selected:** "N selected" · align and distribute buttons · the settings they share (color, opacity, size or width when all have one) · Duplicate · ⋯
- "⋯" opens the Draw tab of the sidebar, scrolled to the full settings. The sidebar keeps every setting as today.
- Keys typed in its fields never reach the drawing shortcuts (existing `isTypingTarget` rule).

### 3. Marker gallery

#### Designs

The Pin tool becomes **Marker**. The style panel starts with a grid of 13 thumbnails: **Classic** (today's five shapes, so saved maps open unchanged) plus the 12 approved designs. Picking a design keeps the marker's position, name/text and main color; everything else takes that design's defaults. Each design's settings:

| # | Design | Settings |
|---|---|---|
| 1 | Photo circle | photo (zoom and position in the circle), ring color and width, shadow, label text, label below or right, label style |
| 2 | Pulse callout | ringed dot colors, leader shape (elbow, straight, none), card side (8 directions), card color, corner radius, glow, text, letter spacing, arrow icon on/off |
| 3 | Icon badge | icon, badge shape (circle, rounded square, hexagon), badge color, icon color, border, shadow |
| 4 | Icon pill | icon (optional), text, shape (pill, box, tag), fill, outline, pointer tail on/off |
| 5 | Photo pin | photo or icon, pin color, ground shadow, label |
| 6 | Numbered stop | number or letter (automatic or set by hand), badge shape, colors |
| 7 | Glass chip | dot color and glow, tint color and opacity, title, subtitle |
| 8 | Info card | photo thumbnail (optional), title, detail line, light or dark card, tail side |
| 9 | Flag | text, flag color, flag shape (swallowtail, straight), pole height |
| 10 | Spotlight | radius, dim amount, ring style (solid, dashed), ring color, label |
| 11 | Logo / emoji badge | image (PNG, JPG, SVG) or emoji, tile shape, tile color, pointer tail |
| 12 | Pulse dot | color, ring count (1–3), glow |

Every design also has **size** and **opacity**. Text inside designs has font, weight, size, color and uppercase. Mockups: `.superpowers/brainstorm/1309-1797502394/content/marker-styles.html` (not committed).

- **Numbering** (*our call*): numbered stops count in drawings-list order, from 1 (or A); setting a value by hand fixes that marker's value. Reordering the list renumbers the automatic ones.
- **Spotlight** (*our call*): it's a marker with a radius in metres (a radius handle on the map); the dimming covers everything outside the circle within the export, drawn as a fill with a hole, not as a picture.
- **Fonts** (*our call*): text in designs offers a short list of fonts that ship with Windows (Segoe UI, Bahnschrift, Arial, Georgia, Trebuchet MS, Impact, Consolas) and defaults to Segoe UI. Classic markers keep the map's Noto Sans label.
- **Icons:** about 30 Lucide icons for common places (hotel, hospital, pharmacy, shop, mall, restaurant, café, school, university, museum, mosque, church, park, beach, airport, train, bus, metro, parking, fuel, bank, office, home, stadium, gym, viewpoint, star, heart, flag, info), searchable by name in a small picker.

#### Rendering (approach A)

- A marker renderer draws each marker's picture on a canvas from its design and settings: shapes, photo clip, borders, shadows and glows, text (canvas text handles Arabic shaping and right-to-left), and icons (Lucide path data drawn with `Path2D`).
- Each picture is added to MapLibre as a full-color image (`sdf: false`) with its anchor at the marked spot, shown by a symbol layer with `icon-allow-overlap`, so markers never hide each other. Markers keep their size on screen as the map zooms, like today's pins.
- Pictures are cached by a key of design, settings and pixel ratio; changing a setting redraws only that marker.
- **Exports:** the chunk renderer redraws marker pictures at its pixel ratio, so a marker on a 16K export has the same detail as on screen at that scale. Shadows, glows and cards are part of the picture, so export margins must include the picture's full extent (the same fix as pin labels in `483ca6f`).
- Each marker stays its own layer in PSD and PNG-folder exports, as drawings are today.

#### Photos and images

- "Choose image…" opens a file picker (PNG, JPG, WebP, SVG). The image is shrunk to at most 1024 px on its long side and stored inside the drawing as a data URL, so a saved map area stays one file and still opens if the original is moved. SVGs are rasterized at the same size. *Our call.*
- The map area size cap rises from 17 MB to 64 MB to leave room for photos; areas over 64 MB are refused with a message.
- Old areas (no photos, Classic markers) open unchanged.

### Data model changes

- **Area file version** (*our call*, from the builder check): areas saved by the new version are written as `version: 2`. Version 1 areas still open. Map Maker 1.5 shows its existing "This map area file version is unsupported." message for a version 2 file instead of a confusing "Invalid drawing data." error. This leaves the new fields free to be shaped cleanly.

- `pin` drawings get a `design` field (default `classic`) and a per-design settings object; `normalizeDrawings` fills defaults so 1.5 areas load unchanged. *Builder's call:* the exact shape, as long as each design's settings are typed and validated.
- Line, polygon and curved text points gain optional bend handles (`in`/`out` offsets per point). Points without handles are corners, so old drawings are unchanged.
- Rectangles and circles gain `rotation` (degrees, default 0).
- The store's single `selectedId` becomes a list of selected ids; undo/redo restores the selection.

### Room for After Effects

The AE export design is revisited before it's built. This design keeps that easy:
- Curves are stored as bezier points, which map directly to AE shape paths with Trim Paths.
- Each marker is stored as a design plus settings, so the AE export can rebuild it as AE layers (for example, the pulse rings as animated shape layers) rather than a flat picture.

## Risks

1. **Live text editing on the map:** typing into a MapLibre text layer has no native caret. The builder may use a transparent text field positioned over the label, with the label rendered from its value on each keystroke. Test with Arabic text early.
2. **Left-drag selects instead of panning:** a change from today's Select behavior. If it feels wrong in use, fall back to "drag selects only with Shift held".
3. **Marker picture size at 16K:** a large card at a high pixel ratio can be several thousand px wide. Measure; if one is over MapLibre's image size limit, cap the ratio for that marker and say so in the export warnings.
4. **Area file size:** many photos can make area files large; the 1024 px cap and 64 MB limit bound it.

## Left to the builder

- Exact sizes, spacing and colors of the toolbar, style bar, flyouts and snap highlight, within the app's existing dark/light UI tokens.
- Each design's default settings, picked to match the references and mockups.
- Curve flattening tolerance, snap radius details and selection-box hit testing.
- Component and file layout, IPC for the image picker, test layout (unit-test the pure parts: bezier flattening, smoothing, snapping, align/distribute, numbering, marker picture cache keys, area migration).
