# Map Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Explainer-map labels (country, curved, city, banner) with presets, finishing point drawings without Enter, and a controls guide.

**Architecture:** Everything stays MapLibre symbol layers built by `lib/drawings/layers.ts`. `TextStyle` grows uppercase/spacing/rotation/shadow/background; shadow is an extra layer, background a stretchable SDF icon with `icon-text-fit`. Curved text is a new drawing kind whose letters the app places itself (one point feature per letter) at a given zoom, so preview and chunked export agree.

**Tech Stack:** React 19, TypeScript, zustand, MapLibre GL 6.15, vitest (+ jsdom per file), Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-16-map-labels-design.md`

## Global Constraints

- Fonts stay `Noto Sans Regular` / `Noto Sans Bold` / `Noto Sans Italic` (OpenFreeMap glyphs). No new dependencies, no new top-level folders.
- Every new pixel value is multiplied by `sizeScale` like existing drawing values.
- Files saved before this work open unchanged: missing new fields take defaults.
- Commit messages carry no Co-Authored-By / Claude attribution lines.
- Tests: `// @vitest-environment jsdom` header for DOM tests, `afterEach(cleanup)` in component tests. Full suite: `npx vitest run --maxWorkers=6`; typecheck `npm run typecheck`.

## Review Focus

1. A curved text whose letters run past both ends of a short curve: every letter is still drawn, evenly spaced, none dropped (Task 4 test).
2. A curved text in a layered export at a different detail level than the preview: letter positions identical to the preview at the crop zoom (Task 5 test: `placeLetters` at (z, s) equals at (z+1, 2s)).
3. Opening a map-area file saved before this work (no `uppercase`, `shadow`, … fields): opens with defaults, renders as before (Task 1 test).
4. Double-click while drawing a line/route: finishes once with no duplicate point and does not start a new drawing (Task 6 test).
5. A banner (tape background) with a shadow and rotation at a chunk edge: margin covers padding + shadow offset + blur (Task 5 test).

---

### Task 1: Model — new text style fields, curved text kind, star, label position, defaults on open

**Files:**
- Modify: `src/renderer/src/lib/drawings/model.ts`, `src/renderer/src/lib/drawings/edit.ts`, `src/renderer/src/lib/drawings/geometry.ts`, `src/main/mapArea.ts`, `src/renderer/src/lib/drawings/testFactories.ts`
- Test: `model.test.ts`, `edit.test.ts`, `geometry.test.ts`, `src/main/mapArea.test.ts`

**Interfaces:**
- Produces:
  - `TextShadow = { color: string; opacity: number; offsetX: number; offsetY: number; blur: number }`
  - `TextBackground = 'none' | 'tape' | 'box'`
  - `TextStyle` adds `uppercase: boolean; letterSpacing: number; rotation: number; shadow: TextShadow | null; background: TextBackground; backgroundColor: string`
  - `PinShape` adds `'star'`; `PinStyle` adds `labelPosition: 'right' | 'above'`
  - `Drawing` adds `{ kind: 'curvedText'; points: LngLat[]; text: string; style: TextStyle }`; `KIND_NAMES.curvedText = 'Curved text'`; `displayName` treats curvedText like text
  - `DEFAULT_TEXT_STYLE` adds `uppercase: false, letterSpacing: 0, rotation: 0, shadow: null, background: 'none', backgroundColor: '#f5f532'`; `DEFAULT_PIN_STYLE.labelPosition = 'right'`
  - `normalizeDrawings(value: unknown): Drawing[]` — validates (throws `Invalid drawing data.`) and returns copies with missing new fields filled from defaults. Replaces `validateDrawings` (remove it).
  - `testFactories.curvedTextDrawing(overrides?)`
  - `edit.ts` / `geometry.ts`: `curvedText` behaves like `line` (vertices = points, min 2 points, bounds of points; `areaRing` not applicable).

- [ ] **Step 1: Write failing tests**
  - model.test `normalizeDrawings` › "fills new text fields on drawings saved before labels": a text drawing whose style lacks the six new fields → result style equals `{ ...oldStyle, uppercase: false, letterSpacing: 0, rotation: 0, shadow: null, background: 'none', backgroundColor: '#f5f532' }`; a pin without `labelPosition` → `'right'`, its label style filled the same way.
  - "accepts curved text and star pins" (2+ points, `shape: 'star'`).
  - "rejects bad label fields": `letterSpacing: 'wide'`, `background: 'cloud'`, `shadow: { color: '#000' }` (missing numbers), `labelPosition: 'below'`, curved text with 1 point → each throws `Invalid drawing data.`
  - edit.test: moveVertex/insertVertex/removeVertex on curvedText (remove below 2 points → null); translateDrawing moves all points.
  - mapArea.test: "opens a file saved before labels with defaults filled in" — the returned area's drawing has `style.uppercase === false`.
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings src/main/mapArea.test.ts` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the types, defaults, `normalizeDrawings` (checkText checks the new fields when present: booleans, numbers, `TextBackground` set, shadow record with 5 finite numbers/colour; fills when absent), curvedText in edit/geometry, factory; `mapArea.ts` stores `normalizeDrawings(value.drawings)`. Fix compile errors in switches over `kind` elsewhere by treating `curvedText` like `text` for now where a value is needed (Task 4 replaces).
- [ ] **Step 4: Run** the same command and `npm run typecheck` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat: label style fields, curved text kind and star pins in the drawing model`

### Task 2: Images — star, tape and box

**Files:** Modify `src/renderer/src/lib/drawings/images.ts`; Test `images.test.ts`

**Interfaces:**
- Produces: `PIN_IMAGE_IDS.star = 'map-maker-pin-star'`; `BACKGROUND_IMAGE_IDS: Record<'tape' | 'box', string>` = `{ tape: 'map-maker-bg-tape', box: 'map-maker-bg-box' }`; `drawingImage(id)` returns them; `backgroundImageOptions(id): { stretchX: [number, number][]; stretchY: [number, number][]; content: [number, number, number, number] } | null`; `registerDrawingImages` passes those options for background ids (still `sdf: true, pixelRatio: 2`).

- [ ] **Step 1: Failing tests** — "draws a five-pointed star" (centre opaque, a point between two arms near the rim transparent); "tape has torn ends inside its fixed parts" (some fully transparent pixels in the left 12 px column band at mid-height rows varying by row, none in the stretch middle; `stretchX` excludes the torn ends); "box is a full rectangle"; registerDrawingImages test: `addImage` called with `stretchX`, `stretchY`, `content` for `map-maker-bg-tape`.
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings/images.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Background images 64×32; torn ends: jagged edge in the outer 10 px each side (deterministic pseudo-random teeth); `stretchX [[12, 52]]`, `stretchY [[6, 26]]`, `content [12, 6, 52, 26]`.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat: star pin and tape/box label backgrounds`

### Task 3: Layers — uppercase, spacing, rotation, no wrap, shadow, background, label above

**Files:** Modify `src/renderer/src/lib/drawings/layers.ts`; Test `layers.test.ts`

**Interfaces:**
- Consumes: Task 1 types, Task 2 image ids.
- Produces: text layers (text drawings and pin labels) with `text-transform` (`uppercase`/`none`), `text-letter-spacing`, `text-max-width: 1000`, `text-rotate` (text drawings), `text-rotation-alignment: 'map'` when rotated. Layer ids for a drawing `d`: `…:shadow` (below), `…:text`; background is drawn by the text layer itself (`icon-image` + `icon-text-fit: 'both'`, `icon-text-fit-padding` = `[0.3, 0.6, 0.3, 0.6]` em × size × scale (top,right,bottom,left), `icon-color`, `icon-rotate` = rotation). Shadow layer: same layout; paint `text-color`/`text-halo-color` = shadow colour, `text-halo-width` = `haloWidth * scale + blur * scale`, `text-halo-blur` = `blur * scale`, `text-opacity`/`icon-opacity` = shadow opacity × style opacity, `text-translate`/`icon-translate` = `[offsetX * scale, offsetY * scale]`, both translate anchors `'viewport'`, `icon-color` = shadow colour. Pin `labelPosition: 'above'` → `text-anchor: 'bottom'`, `text-offset: [0, -(shape==='pin' ? 2.2 : 1.2) * size]`.

- [ ] **Step 1: Failing tests** — "applies uppercase, spacing and rotation"; "never wraps labels" (`text-max-width` 1000); "draws a soft shadow below the text, offset down-right whatever the rotation" (shadow layer index < text layer index, translate `[2*s, 3*s]`, anchor viewport, halo-blur `3*s`); "puts a tape behind the text that stretches to fit" (`icon-image` tape id, `icon-text-fit` both, padding scaled, `icon-color`); "the banner's shadow includes the tape"; "puts a city label above its dot"; "star pins use the star image"; "old styles without new fields still produce the same layers" (DEFAULT style → no shadow layer, no icon).
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings/layers.test.ts` — FAIL.
- [ ] **Step 3: Implement** in `textLayout`/`textPaint` plus a `shadowLayer` helper.
- [ ] **Step 4: Run** layers + syncDrawings tests — PASS. **Step 5: Commit** `feat: label shadows, tape backgrounds, spacing and rotation`

### Task 4: Curved text — letters placed along the curve

**Files:** Create `src/renderer/src/lib/drawings/curvedText.ts` (+ test); Modify `layers.ts`, `syncDrawings.ts`, `components/drawing/DrawingLayers.tsx`; Tests `layers.test.ts`, `syncDrawings.test.ts`, `DrawingLayers.test.tsx`

**Interfaces:**
- Produces:
  - `type MeasureChar = (char: string) => number` — advance width in ems at size 1.
  - `defaultMeasure: MeasureChar` — canvas `measureText` with `'Noto Sans', Arial, sans-serif`, cached per char+font weight; falls back to 0.6 em when no canvas (jsdom).
  - `placeLetters(points: LngLat[], text: string, style: TextStyle, zoom: number, scale: number, measure?: MeasureChar): { char: string; at: LngLat; rotate: number }[]` — works in Web Mercator world px at `zoom` (512·2^zoom); applies uppercase; each char's advance = `measure(char) * size * scale + letterSpacing * size * scale`; total centred on the curve's half length; a letter's centre at distance d gets the position and screen angle (degrees, clockwise from east) of the curve at d; d < 0 or > length extends along the first/last segment direction; spaces advance but produce no letter. Lines (`\n`) are joined with a space.
  - `drawingSourceData(drawing, layout?: { zoom: number; scale: number; measure?: MeasureChar })` — for curvedText returns one Point feature per letter `{ role: 'letter', char, rotate }` (empty without layout).
  - `drawingLayers` for curvedText: `…:shadow` (if shadow) and `…:text` with `text-field ['get','char']`, `text-rotate ['get','rotate']`, `text-rotation-alignment 'map'`, `text-allow-overlap`, `text-ignore-placement`, no background.
  - `withDrawings(style, drawings, sizeScale, layoutZoom: number)` and `syncDrawings(map, drawings, sizeScale)` (reads `map.getZoom()`; add `'getZoom'` to `SyncMap`). Curved text data depends on zoom, so `syncDrawings` re-pushes curved text data when zoom changes; `DrawingLayers` also resyncs on the map's `zoom` event.

- [ ] **Step 1: Failing tests** (curvedText.test, measure = `() => 0.6`):
  - "centres the letters on the curve and turns them with it" — L-shaped curve; letters before the corner have rotate ≈ 0, after ≈ 90; middle letter at the curve's half length.
  - "keeps every letter when the text is longer than the curve" — 20 chars on a 30 px curve → 20 letters, consecutive spacing equal, first/last beyond the ends along the end directions.
  - "spacing and size scale together" — `placeLetters(p, t, s, z, 1)` positions equal `placeLetters(p, t, s, z + 1, 2)` (to 1e-9).
  - "uppercase and letter spacing apply"; "spaces leave gaps without letters".
  - layers.test "curved text is one rotated symbol per letter"; syncDrawings.test "re-places curved text when the map zooms".
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings src/renderer/src/components/drawing/DrawingLayers.test.tsx` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS; typecheck. **Step 5: Commit** `feat: curved text placed letter by letter along its curve`

### Task 5: Export — curved text layout zoom and label margins

**Files:** Modify `src/renderer/src/lib/exportEngine.ts`; Test `exportEngine.test.ts`

**Interfaces:**
- Consumes: `withDrawings(style, drawings, sizeScale, layoutZoom)`.
- Produces: export passes `layoutZoom = (opts.cropZoom ?? plan.zoom) + log2(drawingScale)` with `drawingScale` as scale, so curved text matches the preview at the crop zoom. `drawingReachPx`: text reach = halo + shadow (|offset| max + blur) + background padding (0.6 em × size when background ≠ none) + size × max(longest line chars × (1 + letterSpacing), 1.2 × line count) (labels no longer wrap, so the old 10-em wrap rows go); curved text reach = full text length × size × (1 + letterSpacing) + shadow, over the points' bounds.

- [ ] **Step 1: Failing tests** — "lays out curved text at the crop zoom" (the style passed to `renderer.ensureStyle` has the curved drawing's source with letter features whose coordinates equal `placeLetters(points, text, style, cropZoom + log2(scale), scale)`); "renders the next chunk for a banner whose shadow reaches into it"; "renders the chunk a curved text's letters run into past its curve".
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/exportEngine.test.ts` — FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** — PASS. **Step 5: Commit** `feat: export curved text and label shadows without clipping`

### Task 6: Drawing — Curved text tool, finish on last point, hint

**Files:** Modify `stores/drawingStore.ts` (`Tool` adds `'curvedText'`), `components/drawing/DrawingToolbar.tsx`, `components/drawing/DrawingInteraction.tsx`, `lib/drawings/drafts.ts` (`PointDraft.kind` adds `curvedText`; `canFinish` min 2), `components/drawing/DrawingHandles.tsx` (curvedText edits like a line); Tests the matching `*.test.tsx`

**Interfaces:**
- Toolbar: `{ tool: 'curvedText', label: 'Curved text', key: 'k' }` after Text.
- Curved text tool: points like a line; on finish opens the existing "New text" box at the curve's middle point; non-empty text → `addDrawing({ kind: 'curvedText', points, text })`; empty/Esc → nothing added.
- Finish rule (line, polygon, route, curvedText): a click within `SAME_POINT_PX` of the last point finishes (no point added). `onDoubleClick` keeps its dedupe but does nothing when there is no draft.
- Hint: while a point draft exists, a `role="status"` element above the toolbar reads exactly `Double-click or click the last point to finish · Enter finishes · Esc cancels · Backspace removes the last point`.

- [ ] **Step 1: Failing tests** — "finishes a route by clicking its last stop again"; "a double-click finishes once and starts nothing new" (click A, click B, click B, dblclick → 1 drawing, 2 points, no draft); "draws curved text: curve, then words"; "cancels curved text with empty words"; "shows how to finish while drawing" (hint text, gone after finishing); toolbar "picks Curved text with K"; handles "drags a curved text point".
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/drawing` — FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** — PASS. **Step 5: Commit** `feat: curved text tool and finishing drawings without Enter`

### Task 7: Style panel — label controls and presets

**Files:** Modify `components/drawing/DrawingStylePanel.tsx`; Create `lib/drawings/presets.ts`; Tests `DrawingStylePanel.test.tsx`, `presets.test.ts`

**Interfaces:**
- `presets.ts`: `TEXT_PRESETS: { name: 'Country' | 'Big name' | 'Banner'; style: TextStyle }[]`, `CITY_PRESET: PinStyle`, values from the spec's preset table (Country: bold 28, uppercase, spacing 0.3, #3a3a3a, halo #f2ead8 1, shadow #000 0.35 2/3/3; Big name: bold 44, uppercase, 0.15, #ffffff, halo #000000 1, shadow #000 0.5 3/4/4; Banner: bold 36, uppercase, 0.1, #111111, halo width 0, tape #f5f532, rotation −3, shadow #000 0.4 3/4/4; City: dot, size 0.5, #f28c28, labelPosition above, label bold 13 uppercase 0.1 #ffffff halo #000000 1.5).
- Panel, text-style section (text, curved text, pin label with "Label …" prefixes): checkbox "All capitals", slider "Letter spacing" (0–1, step 0.05, em), slider "Rotation" (−180–180, text only), checkbox "Shadow" + when on: "Shadow color", "Shadow opacity", "Shadow X", "Shadow Y" (−20–20 px), "Shadow blur" (0–20 px); select "Background" (None/Tape/Box, text only) + "Background color" when not None. Pin: shape option "Star", select "Label position" (Right/Above).
- Presets row: buttons "Country", "Big name", "Banner" for text; "Country" for curved text; "City" for pins. A click applies the preset in one undo step and keeps the drawing's text/position.

- [ ] **Step 1: Failing tests** — "applies the Banner preset in one undo step"; "City preset puts the label above a dot"; "turns on a shadow and edits its blur"; "curved text has no background or rotation controls"; presets.test "presets are complete text styles" (each passes `normalizeDrawings` round trip unchanged).
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/drawing/DrawingStylePanel.test.tsx src/renderer/src/lib/drawings/presets.test.ts` — FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** — PASS. **Step 5: Commit** `feat: label presets and style controls`

### Task 8: Controls guide

**Files:** Create `lib/drawings/controls.ts`, `components/drawing/ControlsGuide.tsx` (+ tests); Modify `DrawingToolbar.tsx`

**Interfaces:**
- `controls.ts`: `CONTROL_SECTIONS: { title: string; key?: string; items: { keys: string; action: string }[] }[]` — sections Select, Text, Curved text, Pin, Line, Area, Rectangle, Circle, Route, Everywhere (Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, Delete, Esc, ?), Select area (crop shortcuts as the app has them). Export `TOOL_KEYS` from the toolbar's `TOOLS` (or move `TOOLS` metadata into a shared module) so the guide's tool keys come from the same list.
- `ControlsGuide`: dialog `aria-label="Controls"`, opened by a toolbar button `aria-label="Controls (?)"` or the `?` key (ignored in typing targets); closes with Esc or a "Close" button; tool keys don't switch tools while open.

- [ ] **Step 1: Failing tests** — "every toolbar tool and its key is in the guide"; "opens with ? and closes with Esc"; "the ? key in the search box types a ?"; "tool keys don't switch tools while the guide is open".
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/drawing src/renderer/src/lib/drawings/controls.test.ts` — FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** — PASS. **Step 5: Commit** `feat: controls guide`

### Task 9: Live check

- [ ] Run `npm run dev`; in the browser pane: make each preset on Iran-area labels (Country, curved "SAUDI ARABIA", City with dot and star, Banner with tape, Big name); zoom in/out (curved letters stay on the curve), detail +1; finish a route by clicking its last stop; open the guide with ?. Record findings in the ledger; fix any defect test-first.
- [ ] Full suite + typecheck; commit fixes.
