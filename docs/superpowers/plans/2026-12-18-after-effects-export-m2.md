# After Effects Export (Milestone 2: Drawings & 12 Native Marker Precomps) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend Map Maker's **After Effects** export with Milestone 2 — exporting all 8 drawing kinds (`line`, `route`, `polygon`, `rectangle`, `circle`, `text`, `curvedText`, `pin`) and Classic pin + all 12 designed markers as native editable AE shape layers, text layers, and Collapse-Transformations marker precomps, with decoded photo/logo/emoji PNGs, `Include: Drawings`, shy marker nulls, and live verification in After Effects 2027.

**Architecture:**
- **Shared types & main process (`src/main/export/`):** defines typed `AeOverlayItem` primitives (`shape`, `text`, `footage`, `precomp`), `AeMarkerAsset` (`images/markers/*.png`), and `AeIncludeOptions.drawings`; `ExportSession` writes and converts marker photo/logo/emoji assets via `sharp` into `images/markers/` while stripping raw asset payloads from `map-data.jsxinc`; `AE_BUILD_SCRIPT` implements generic ES3 `buildOverlays()` creating `Markers` and `Images/Markers` Project folders and all layer/effect/mask/track-matte/path-text primitives.
- **Renderer geometry & overlay builders (`src/renderer/src/lib/ae/`):** `svgPathToBeziers.ts` parses SVG path data (`M/L/H/V/C/S/Q/T/A/Z`, converting elliptical arcs to cubic Beziers) for Lucide icons; `overlayExport.ts` converts visible drawings inside the crop into comp-pixel `AeOverlayItem` trees, `AeMarkerAsset`s, and `AeNullMarker`s scaled by `drawingScale * factor` in exact bottom → top stacking order.
- **UI, Store & Engine (`src/renderer/src/`):** adds `Include: Drawings` (default checked, remains enabled under `Satellite imagery only`) in `ExportDialog` & `useExportStore`, wires `buildAeOverlays` into `runExport`, and appends pin/marker shy nulls when both `Drawings` and `Location markers` are checked.

**Tech Stack:** Electron, React, TypeScript, Zustand, MapLibre GL JS, sharp, ExtendScript (ES3), Vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-14-after-effects-export-design.md` (updated & approved 2026-12-18) and handoff `.superpowers/sdd/2026-12-18-ae-export-m2-handoff.md`.

## Global Constraints

- No new npm dependencies and no new top-level folders (`AGENTS.md`). Shared AE types live in `src/main/export/aeTypes.ts` and are imported with `import type` from preload/renderer.
- ExtendScript (`build.jsx` and `map-data.jsxinc`) must be pure ES3 (no `let`, `const`, arrow functions, template literals, `JSON`, or `.forEach`), written as BOM-free UTF-8, with `File.encoding = 'UTF-8'`.
- Re-fetch AE `ADBE Vectors Group`, `ADBE Text Path Options`, and effect references after every `addProperty()` call (AE invalidates older references). On AE masks, set `mask.maskMode = MaskMode.SUBTRACT` / `MaskMode.NONE` directly (not via `.property(...)`). On `ADBE Drop Shadow`, Opacity (`-0002`) is `0..255`.
- Drawings stack in `<Name> Map` above all map picture/vector/text layers in bottom → top order (`drawings` reversed so UI index 0 sits topmost).
- Marker precomps (Classic pin + 11 non-spotlight designs) sit in Project panel folder `Markers` (inside `Map Maker – <Name>` in `add` mode), placed in `<Name> Map` at `[x, y]` with `anchorPoint = [anchorX, anchorY]`, `collapseTransformation = true`, and `opacity = style.opacity * 100`. `spotlight` sits directly in `<Name> Map` (black dim rect with circular `SUBTRACT` mask + ring with Trim Paths + optional label text).
- User photos/logos and emoji fallback PNGs write under `images/markers/` and import into `Images/Markers` (path-validated to prevent traversal outside `images/markers/`).
- Drawings and routes use independent baked colors, widths, opacities, and Trim Paths (never tied to road `Map Controls`).
- In AE shape groups, strokes are added BEFORE fills so strokes render on top of fills (matching Map Maker Canvas/MapLibre).
- `Include: Drawings` is checked by default; unchecking omits drawings completely; `Satellite imagery only` keeps `Drawings` and `Location markers` enabled.
- Commits use conventional messages with no `Co-Authored-By` or "Generated with" lines.
- Full test suite: `npx vitest run --maxWorkers=4`; typecheck: `npm run typecheck`.

## Review Focus

1. **Arabic/mixed RTL+LTR labels, curved text, and missing fonts:** Arabic labels (`فندق ضحى`, `مطعم KFC`), curved labels, and all 7 `MARKER_FONTS` must serialize cleanly into `map-data.jsxinc`, resolve valid PostScript font names, and never throw or drop text layers. Pinned in Task 1 & Task 3.
2. **Non-PNG and malformed marker photos/logos:** JPEG/WebP/SVG data URLs in `photoCircle`, `photoPin`, `infoCard`, and `logoBadge` must convert cleanly to PNG under `images/markers/`, while malformed/unreadable data URLs fall back to the grey placeholder + `info` icon without failing the export. Pinned in Task 1 & Task 5.
3. **Out-of-crop/hidden drawings & Satellite-only + Drawings exports:** Hidden drawings, zero-length paths, and out-of-crop drawings must be omitted cleanly; `Satellite imagery only` with `Drawings` checked (and zero vector map features) must render `Satellite.png` + native AE overlays and succeed. Pinned in Task 3, Task 4 & Task 6.
4. **Compact SVG path tokenization across all 30 Lucide icons:** Packed decimals (`1.1.9`, `.01`), glued minus signs (`10-10`), packed arc flags (`a5 5 0 015 5`), and coincident `Z` closures must parse across all 30 `ICONS` entries with finite vertices/tangents. Pinned in Task 2.
5. **Sequential auto-numbering, empty optional labels, and duplicate/unsafe asset filenames:** `numberedStop` auto-numbering must follow `stopTexts(drawings)`; empty labels on `spotlight`/`classic`/`numberedStop` must not create empty text layers; asset filenames must be sanitized and deduplicated strictly within `images/markers/`. Pinned in Task 1, Task 4 & Task 5.

---

## File Structure

New files in `src/renderer/src/lib/ae/`:
- `svgPathToBeziers.ts`: SVG path `d` parser & elliptical-arc / quadratic / smooth cubic Bezier converter producing `AeBezierPath[]`.
- `overlayExport.ts`: Comp-pixel exporter for all 8 drawing kinds, Classic pin + 12 designed markers, photo/logo/emoji asset extraction, and pin location marker nulls.

Modified files:
- `src/main/export/aeTypes.ts`: typed `AeOverlayItem` primitives, `AeMarkerAsset`, `AeIncludeOptions.drawings`, `AeResult.counts.overlays`, `AeExportPayload.markerAssets`.
- `src/main/export/afterEffects.ts`: strip `markerAssets` in `serializeAeData` so raw base64 never goes into `map-data.jsxinc`.
- `src/main/export/exportSession.ts`: validate, decode/convert via `sharp`, and write `markerAssets` under `images/markers/`.
- `src/main/export/aeBuildScript.ts`: ES3 `buildOverlays(comp, overlays, ctx)`, `Markers` & `Images/Markers` folders, shape/text/footage/precomp/effect/mask/track-matte/path-text builders, and expanded font mapping.
- `src/renderer/src/stores/exportStore.ts`: `aeInclude.drawings: true` default.
- `src/renderer/src/components/ExportDialog.tsx`: `Drawings` checkbox under AE `Include` (enabled during `Satellite imagery only`).
- `src/renderer/src/lib/exportEngine.ts`: pass `drawings` + `drawingScale * factor` to `buildAeOverlays` when `aeInclude.drawings` is true; attach `markerAssets` and conditional pin `markerNulls`.

---

### Task 1: Shared AE Overlay Types, Asset Writing & ES3 `buildOverlays` Script Engine

**Files:**
- Modify: `src/main/export/aeTypes.ts`
- Modify: `src/main/export/afterEffects.ts`
- Modify: `src/main/export/exportSession.ts`
- Modify: `src/main/export/aeBuildScript.ts`
- Test: `src/main/export/aeBuildScript.test.ts`
- Test: `src/main/export/afterEffects.test.ts`
- Test: `src/main/export/exportSession.test.ts`

**Interfaces:**
- Produces in `src/main/export/aeTypes.ts`:
  - `AeIncludeOptions` (with `drawings: boolean`)
  - `AeBezierPath = { vertices: [number, number][]; inTangents?: [number, number][]; outTangents?: [number, number][]; closed: boolean }`
  - `AeShapeItem = { kind: 'bezier'; path: AeBezierPath } | { kind: 'rect'; width: number; height: number; roundness?: number; position?: [number, number] } | { kind: 'ellipse'; width: number; height: number; position?: [number, number] }`
  - `AeOverlayStroke = { name?: string; color: AeRgb01; width: number; opacity?: number; lineCap?: 'round' | 'butt'; lineJoin?: 'round' | 'miter'; dashes?: number[] }`
  - `AeShapeFill = { color: AeRgb01; opacity?: number }`
  - `AeShapeGroup = { name: string; shapes: AeShapeItem[]; trim?: { start: number; end: number; offset?: number }; strokes?: AeOverlayStroke[]; fill?: AeShapeFill }`
  - `AeOverlayMask = { path: AeBezierPath; mode: 'subtract' | 'add' | 'none' }`
  - `AeDropShadowEffect = { color: AeRgb01; opacity: number; direction: number; distance: number; blur: number }`
  - `AeGlowEffect = { radius: number; intensity: number; color?: AeRgb01 }`
  - `AeOverlayEffects = { dropShadow?: AeDropShadowEffect; glow?: AeGlowEffect; blur?: number }`
  - `AeTextBackground = { kind: 'box' | 'tape'; color: AeRgb01; padX: number; padY: number; opacity: number; tiltDeg?: number; shadow?: AeDropShadowEffect }`
  - `AeFitBox = { frameX: number; frameY: number; frameW: number; frameH: number; fit: 'cover' | 'contain'; zoom: number; panX: number; panY: number }`
  - `AeOverlayShapeLayer = { kind: 'shape'; name: string; position?: [number, number]; anchor?: [number, number]; rotation?: number; opacity: number; trim?: { start: number; end: number; offset?: number; trimType?: 'simultaneously' | 'individually' }; groups: AeShapeGroup[]; masks?: AeOverlayMask[]; effects?: AeOverlayEffects }`
  - `AeOverlayTextLayer = { kind: 'text'; name: string; text: string; x: number; y: number; rotation?: number; font: string; size: number; color: AeRgb01; haloColor?: AeRgb01; haloWidth?: number; tracking?: number; justify?: 'left' | 'center' | 'right'; anchorAlign?: 'baseline' | 'center-middle' | 'left-middle' | 'center-top' | 'center-bottom'; opacity: number; pathMask?: AeBezierPath; effects?: { dropShadow?: AeDropShadowEffect }; backgroundBox?: AeTextBackground }`
  - `AeOverlayFootageLayer = { kind: 'footage'; name: string; file: string; position?: [number, number]; scale?: [number, number]; opacity: number; fitBox?: AeFitBox; clipMask?: { name: string; shapes: AeShapeItem[] } }`
  - `AeOverlayPrecompLayer = { kind: 'precomp'; name: string; compName: string; width: number; height: number; anchor: [number, number]; position: [number, number]; opacity: number; layers: AeOverlayChildLayer[] }` (where `AeOverlayChildLayer = AeOverlayShapeLayer | AeOverlayTextLayer | AeOverlayFootageLayer`)
  - `AeOverlayItem = AeOverlayChildLayer | AeOverlayPrecompLayer`
  - `AeMarkerAsset = { file: string; dataUrl: string }`
  - `AeExportPayload` (adds optional `markerAssets?: AeMarkerAsset[]`)
  - `AeResult.counts` (adds optional `overlays?: number`)

- [ ] **Step 1: Write failing tests for overlay ES3 builders, `markerAssets` writing/conversion, and `serializeAeData` stripping**

Add tests in `src/main/export/afterEffects.test.ts`:
- `serializeAeData` omits `markerAssets` from `MAP_MAKER_DATA` even when `payload.markerAssets` is populated.

Add tests in `src/main/export/exportSession.test.ts`:
- `finishAfterEffects` decodes PNG and non-PNG (`image/svg+xml`) `markerAssets` into real PNG files under `images/markers/` using `sharp`, and rejects any `asset.file` outside `images/markers/` (e.g. `../evil.png`).

Add tests in `src/main/export/aeBuildScript.test.ts`:
- `AE_BUILD_SCRIPT` remains valid ES3 (`var`, no `let`/`const`/`=>`/`JSON`/`.forEach`/template literals).
- Builds all 4 `AeOverlayItem` kinds:
  1. `shape` with Bezier tangents, `rect`, `ellipse`, `trim`, strokes placed before fills in `ADBE Vectors Group`, `MaskMode.SUBTRACT`, `ADBE Drop Shadow` (asserting `ADBE Drop Shadow-0002` opacity scaled into `0..255`), `ADBE Glo2`, and `ADBE Gaussian Blur 2`.
  2. `text` with `tracking`, `anchorAlign: 'center-middle'`, `pathMask` (`MaskMode.NONE` + `ADBE Text Path` = `1` + `ADBE Text Perpendicular To Path` = `true`), and `backgroundBox` (`tape` parented to text layer and tilted).
  3. `precomp` inside Project panel folder `Markers` (or `Map Maker – <Name>/Markers` in `add` mode) with `collapseTransformation = true`, `anchorPoint`, `position`, and child `footage` imported into `Images/Markers` with `fitBox` scaling and `clipMask` calling `setTrackMatte(..., TrackMatteType.ALPHA)`.
- `result.json` `counts.overlays` equals the number of top-level overlay items built.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/main/export/afterEffects.test.ts src/main/export/exportSession.test.ts src/main/export/aeBuildScript.test.ts`
Expected: FAIL (missing `markerAssets`, `overlays` builder is a stub, missing `drawings` on `AeIncludeOptions`).

- [ ] **Step 3: Update `src/main/export/aeTypes.ts`, `afterEffects.ts`, and `exportSession.ts`**

- In `src/main/export/aeTypes.ts`: add `drawings: boolean` to `AeIncludeOptions` and replace the stub `AeOverlayItem` with the full discriminated overlay interfaces above, `AeMarkerAsset`, `markerAssets?: AeMarkerAsset[]` on `AeExportPayload`, and `overlays?: number` on `AeResult.counts`.
- In `src/main/export/afterEffects.ts`: in `serializeAeData(data)`, destructure `const { markerAssets: _drop, ...jsxData } = data` before `JSON.stringify(jsxData)`.
- In `src/main/export/exportSession.ts`: in `finishAfterEffects()`, iterate `this.aePayload.markerAssets ?? []`, validate `asset.file` matches `/^images\/markers\/[a-zA-Z0-9._-]+\.png$/`, decode `dataUrl` (`;base64` or `decodeURIComponent`), convert to PNG buffer via `sharp(buf).png().toBuffer()`, and write to `join(folderPath, asset.file)` (silently skipping individual corrupt images only if conversion throws after `mkdir`). Pass `payload` without `markerAssets` to `writeProj`. Also update `hasAeContent` (already checks `overlays.length > 0`).

- [ ] **Step 4: Implement ES3 `buildOverlays` in `src/main/export/aeBuildScript.ts`**

- Expand `mapFontName(name)` with all bold/italic variants for `Noto Sans` + `MARKER_FONTS` (`Bahnschrift Bold`, `Consolas Bold`, `Impact Bold`, `Arial Italic`, `Segoe UI Italic`, `Georgia Italic`, `Trebuchet MS Italic`).
- Implement ES3 helpers (`ensureSubFolder`, `importMarkerFootage` cached by relative file path in `Images/Markers`, `applyBezierShape`, `applyMask`, `applyDropShadow`, `applyEffects`, `applyStrokesAndFill` with strokes before fill, `addOverlayShapeLayer`, `addOverlayTextLayer` with `sourceRectAtTime` anchor alignment / `pathMask` / `backgroundBox`, `addOverlayFootageLayer` with `fitBox` & `clipMask` `setTrackMatte`, `addOverlayPrecompLayer`, `buildOverlays`).
- Remember AE ExtendScript rules: re-fetch `ADBE Vectors Group`, `ADBE Effect Parade`, and `ADBE Text Path Options` after every `addProperty()`; set `mask.maskMode = MaskMode.SUBTRACT` / `MaskMode.ADD` / `MaskMode.NONE`; check `has setTrackMatte` with fallback to legacy `trackMatteType = TrackMatteType.ALPHA` when unavailable in older mocks.
- Update `writeResult` `counts` to include `overlays: overlayCount`.

- [ ] **Step 5: Run tests to verify pass**

Run: `npx vitest run src/main/export/afterEffects.test.ts src/main/export/exportSession.test.ts src/main/export/aeBuildScript.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/main/export/aeTypes.ts src/main/export/afterEffects.ts src/main/export/exportSession.ts src/main/export/aeBuildScript.ts src/main/export/afterEffects.test.ts src/main/export/exportSession.test.ts src/main/export/aeBuildScript.test.ts
git commit -m "feat: add AE overlay schema, marker asset writer, and ES3 overlay builders"
```

---

### Task 2: SVG Path to AE Cubic Bezier Converter (`svgPathToBeziers.ts`)

**Files:**
- Create: `src/renderer/src/lib/ae/svgPathToBeziers.ts`
- Test: `src/renderer/src/lib/ae/svgPathToBeziers.test.ts`

**Interfaces:**
- Consumes: `AeBezierPath` from `../../../../main/export/aeTypes`
- Produces in `src/renderer/src/lib/ae/svgPathToBeziers.ts`:
  - `export function svgPathToBeziers(d: string, opts?: { scale?: number; offset?: [number, number] }): AeBezierPath[]`

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/ae/svgPathToBeziers.test.ts`**

Test cases:
1. Parses straight lines (`M/L/H/V/l/h/v/Z`) including closing coincident endpoint merge (`closed: true` with 4 vertices for a 4-corner rect, no duplicate closing vertex).
2. Parses packed decimals and glued negative signs (`M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7` and `M12 11h.01`).
3. Converts quadratic (`Q/q/T/t`) and smooth cubic (`S/s`) Beziers into cubic `inTangents`/`outTangents` matching exact algebraic control-point reflection and `2/3` quadratic lifting.
4. Converts SVG elliptical arcs (`A/a`, including packed flags `a5 5 0 015 5` and two-arc circles `M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0Z`) into <= 90° cubic Bezier segments with midpoint radius accuracy `< 0.02`.
5. Applies `scale` and `offset` cleanly to vertices and tangents, and converts every path across all 30 icons in `ICONS` (`src/renderer/src/lib/markers/icons.ts`) with finite vertices/tangents and zero `NaN`s.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/ae/svgPathToBeziers.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `svgPathToBeziers` in `src/renderer/src/lib/ae/svgPathToBeziers.ts`**

- Implement state-machine tokenizer reading command letters `[MmLlHhVvCcSsQqTtAaZz]`, floating-point numbers (`[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?` — correctly splitting `1.1.9` and `10-10`), and single-digit `[01]` arc flags for `A`/`a`.
- Implement W3C SVG F.6.5/F.6.6 elliptical arc → center parameterization → split `|deltaTheta| > pi/2` into segments → cubic Bezier tangents `alpha = (4 / 3) * Math.tan(dTheta / 4)`.
- Merge closing vertex when `Z/z` returns within `1e-4` of subpath start (transferring `inTangent` to vertex 0).
- Scale vertices and relative tangents by `scale` and translate vertices by `offset`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/ae/svgPathToBeziers.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/ae/svgPathToBeziers.ts src/renderer/src/lib/ae/svgPathToBeziers.test.ts
git commit -m "feat: add SVG path to AE cubic Bezier converter for Lucide icons"
```

---

### Task 3: Basic Drawing Overlays (`line`, `route`, `polygon`, `rectangle`, `circle`, `text`, `curvedText`)

**Files:**
- Create: `src/renderer/src/lib/ae/overlayExport.ts`
- Test: `src/renderer/src/lib/ae/overlayExport.test.ts`

**Interfaces:**
- Consumes: `AeOverlayItem`, `AeMarkerAsset`, `AeNullMarker`, `AeBezierPath`, `AeRgb01` (`src/main/export/aeTypes`), `lngLatToWorldPx`, `ChunkPlan`, `CropBounds` (`../chunkPlan`), `Drawing` (`../drawings/model`), `drawingBounds` (`../drawings/geometry`), `flattenPath` (`../drawings/curves`), `metresPerDegree` (`../drawings/geometry`), `stopTexts` (`../markers/numbering`), `markerLayout` (`../markers/images`), `ICONS` (`../markers/icons`), `svgPathToBeziers` (`./svgPathToBeziers`), `normalizeColorToHex` (`../styleMap`).
- Produces in `src/renderer/src/lib/ae/overlayExport.ts`:
  - `export interface AeOverlayBuildOptions { drawings: Drawing[]; bounds: CropBounds; plan: ChunkPlan; drawingScale: number; renderEmojiPng?: (emoji: string, sizePx: number) => string | null }`
  - `export interface AeOverlayBuildResult { overlays: AeOverlayItem[]; markerAssets: AeMarkerAsset[]; markerNulls: AeNullMarker[] }`
  - `export function parseColorWithAlpha(color: string): { rgb: AeRgb01; alpha: number }`
  - `export function buildAeOverlays(opts: AeOverlayBuildOptions): AeOverlayBuildResult`

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/ae/overlayExport.test.ts`**

Test cases:
1. Stacking & visibility/crop filtering: emits visible drawings in reverse list order (bottom → top so `drawings[0]` is last/topmost), skips `hidden: true`, and skips drawings whose bounds + margin lie completely outside `[0, 0, plan.actualWidth, plan.actualHeight]`.
2. `line`: open Bezier path preserving `curves` as relative `inTangents`/`outTangents` in comp px, scaled stroke width (`width * drawingScale`), `dashed` (`[2, 2] * widthPx`) and `dotted` (`[0.1, 2] * widthPx`), Trim Paths (`start: 0, end: 100`), and arrowhead triangle group at end rotated to final tangent bearing when `arrow: true`.
3. `route`: splits legs strictly A → B matching `stops`, emits `routed: true` legs with solid main stroke and `routed: false` gap legs with `[2, 2] * widthPx` dashes and `opacity * 0.6`, layer-level Trim Paths `0..100` (`simultaneously`), and optional final arrowhead.
4. `polygon`, `rectangle`, `circle`: closed Bezier path with curves for `polygon` (Fill + Stroke); centered parametric `rect` with `rotation` for `rectangle`; centered parametric `ellipse` (`[2 * rxPx, 2 * ryPx]`) with `rotation` for `circle`.
5. `text`: exact comp-px position, `rotation`, uppercase transform, `tracking = letterSpacing * 1000`, `haloWidth * drawingScale`, `dropShadow` when `shadow` set, and `backgroundBox` (`box` / `tape`) when `background !== 'none'`. Preserves Arabic/mixed UTF-8 text.
6. `curvedText`: builds open Bezier `pathMask` from `points` + `curves`, reverses path & swaps handles when drawn right-to-left (`pts[last][0] < pts[0][0]`), preserves `tracking`, `uppercase`, `halo`, and `dropShadow`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/ae/overlayExport.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `parseColorWithAlpha` and the 7 non-pin drawing builders in `src/renderer/src/lib/ae/overlayExport.ts`**

- Implement `toCompPx`, `parseColorWithAlpha`, `curvesToBezierPath(points, curves, closed, toCompPx)` (converting absolute `curves[i].in`/`out` to relative `[dx, dy]` comp-px tangents, and reversing vertices + swapping `inTangents`/`outTangents` for right-to-left `curvedText`), `computeDashArray(dash, widthPx)`, `arrowheadShapeGroup(tip, angleDeg, widthPx, color, opacity)`, `routeLegs(drawing)` (matching `layers.ts:74-90`), and `drawingIntersectsCrop`.
- Implement all 7 non-pin kinds (`line`, `route`, `polygon`, `rectangle`, `circle`, `text`, `curvedText`) plus the `pin` branch stub delegating to marker builders (completed in Tasks 4 & 5).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/ae/overlayExport.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/ae/overlayExport.ts src/renderer/src/lib/ae/overlayExport.test.ts
git commit -m "feat: export line, route, polygon, rectangle, circle, text, and curvedText to AE overlays"
```

---

### Task 4: Classic Pin, `spotlight`, and 6 Badge/Callout/Chip Marker Precomps

**Files:**
- Modify: `src/renderer/src/lib/ae/overlayExport.ts`
- Modify: `src/renderer/src/lib/ae/overlayExport.test.ts`

**Interfaces:**
- Consumes: `PIN_SHAPE_PATHS`, `svgPathToBeziers`, `ICONS`, `stopTexts`, `markerLayout`, `spotlightRing`, `displayName`
- Produces: full `pin` handling in `buildAeOverlays` for `marker: null` (Classic), `spotlight`, `iconBadge`, `numberedStop`, `pulseDot`, `iconPill`, `pulseCallout`, and `glassChip`, plus `markerNulls` (`AeNullMarker[]`) for all visible `pin` drawings whose anchor `[x, y]` is inside the crop.

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/ae/overlayExport.test.ts`**

Test cases:
1. Classic pin (`marker: null`): tests each shape (`pin`, `dot`, `ring`, `square`, `star`) emits a `precomp` layer anchored at bottom (for `pin`) or center (for others) at `[x, y]` with scaled `32 * style.size * drawingScale` geometry, plus editable text layer (`right` or `above`) when `label.trim()` is non-empty, and omits text layer when label is empty.
2. `spotlight`: emits 3 direct comp layers (NOT a precomp): (a) full-comp black shape (`compWidth x compHeight`) at `dim * opacity * 100` opacity with circular `subtract` mask centered at `[x, y]` with exact `radiusPx`; (b) ring ellipse shape (`[2*r, 2*r]`, `style.color`, `ringWidth * drawingScale`, `trim: {start: 0, end: 100}`, dashes when `ring === 'dashed'`); (c) label text layer when label non-empty (omitted when empty).
3. `iconBadge`, `numberedStop`, `pulseDot`:
   - `iconBadge`: `circle`/`rounded`/`hexagon` badge + border stroke + `svgPathToBeziers` Lucide icon vector layers (`2 * iconScale` stroke width).
   - `numberedStop`: sequential auto-numbers across multiple visible `numberedStop` pins via `stopTexts(drawings)` + manual override + optional shadow label.
   - `pulseDot`: optional blurred glow layer + `rings` (1/2/3) separate ring shape layers + center dot layer.
4. `iconPill`, `pulseCallout`, `glassChip`:
   - `iconPill`: `pill`/`box`/`tag` with/without `tail`, outline stroke, Lucide icon + divider + text.
   - `pulseCallout`: leader line (`elbow` / `straight` / none) with Trim Paths, 3 concentric dot/ring layers, optional glow halo, rounded-rect card, text, optional diagonal arrow icon.
   - `glassChip`: stem, glow/halo/dot, tinted glass rounded rect (`tint`, `tintOpacity`), title + subtitle text layers.
5. `markerNulls`: returns `{ name: displayName(d), x, y }` for each visible `pin` inside the crop, excluding pins outside the crop and non-pin drawings.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/ae/overlayExport.test.ts`
Expected: FAIL (marker designs not yet implemented).

- [ ] **Step 3: Implement Classic pin, `spotlight`, and the 6 non-photo marker builders in `src/renderer/src/lib/ae/overlayExport.ts`**

- Reuse exact logical constants from `badges.ts` and `labels.ts` (extracted/kept cleanly in sync: radii, paddings, shadow specs, `cardOffset` / `defaultCardOffset`, `badgeShapePoints`, `pillShapePath`, `spotRadiusPx` via `toCompPx` of `[centerLng + radiusM/mx, centerLat]`).
- Build helper `buildBadgeLayers`, `buildIconVectorLayer`, `buildTextFromMarkerText`, and `buildPinLayers` so shapes/shadows/icons aren't duplicated across marker designs.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/ae/overlayExport.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/ae/overlayExport.ts src/renderer/src/lib/ae/overlayExport.test.ts
git commit -m "feat: export Classic pin, spotlight, and 6 vector marker precomps for AE"
```

---

### Task 5: Flag & Photo/Logo/Emoji Marker Precomps (`flag`, `photoCircle`, `photoPin`, `infoCard`, `logoBadge`)

**Files:**
- Modify: `src/renderer/src/lib/ae/overlayExport.ts`
- Modify: `src/renderer/src/lib/ae/overlayExport.test.ts`

**Interfaces:**
- Uses `AeMarkerAsset`, `AeOverlayFootageLayer`, `AeFitBox` (`src/main/export/aeTypes`) and `defaultRenderEmojiPng` (Canvas 2D helper in `overlayExport.ts` overridable via `opts.renderEmojiPng`).

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/ae/overlayExport.test.ts`**

Test cases:
1. `flag`: ground shadow ellipse, `swallowtail` vs `straight` banner polygon with Drop Shadow, white vertical pole line with Trim Paths (`0..100`), and label text.
2. `photoCircle`: base circle, masked photo `footage` layer (`fit: 'cover'`, `zoom`, `x`, `y`, `clipMask` circle) emitting `images/markers/<id>-photo.png` in `markerAssets` when valid `data:` URL given, or `#94a3b8` placeholder + `info` icon when `photo` is null or invalid data URL; ring stroke; optional `below`/`right` label.
3. `photoPin`: optional ground shadow ellipse, Bezier teardrop shape (`closed: true`, non-zero tangents), inner masked `footage` (`photo` present) OR dimmed icon (`icon` present) OR placeholder, and optional bottom label.
4. `infoCard`: dark/light bubble + tail (`top`/`right`/`bottom`/`left`), accent border (`1.5 * sizeScalePx`), anchor dot, optional rounded-rect clipped thumbnail `footage`, title + detail text layers.
5. `logoBadge`: `circle`/`rounded`/`square` tile + optional `tail`; when `image` is present emits `-logo.png` with `fit: 'contain'` + tile `clipMask`; when `image` is null and `emoji` is non-empty invokes `renderEmojiPng` and emits `-emoji.png` footage layer centered in the tile.
6. Unique/safe asset filenames when drawing IDs have unsafe characters or two markers emit assets.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/ae/overlayExport.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `flag`, `photoCircle`, `photoPin`, `infoCard`, `logoBadge`, and `defaultRenderEmojiPng` in `src/renderer/src/lib/ae/overlayExport.ts`**

- Implement `isSupportedImageDataUrl(src: string)` checking `^data:image\/(png|jpeg|jpg|webp|svg\+xml)[;,]` with non-empty payload; invalid URLs fall back to the slate `#94a3b8` + `info` icon placeholder.
- Implement `defaultRenderEmojiPng(emoji, sizePx)` drawing centered onto a transparent Canvas 2D (`"Segoe UI Emoji", "Segoe UI"`) and returning `canvas.toDataURL('image/png')` (returning `null` cleanly if Canvas 2D is unavailable such as bare jsdom).
- Implement teardrop Bezier generator matching `photos.ts:235-244` (`teardropBezierPath`), `cardBubbleBezierPath`, and `pillBezierPath`.
- Ensure generated `images/markers/<slug>-<role>.png` names are deduplicated across all assets in the export.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/ae/overlayExport.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/ae/overlayExport.ts src/renderer/src/lib/ae/overlayExport.test.ts
git commit -m "feat: export flag, photo, infoCard, and logo/emoji marker precomps for AE"
```

---

### Task 6: UI Checkbox (`Drawings`), Store Wiring, `exportEngine` Integration & Shy Marker Nulls

**Files:**
- Modify: `src/renderer/src/stores/exportStore.ts`
- Modify: `src/renderer/src/components/ExportDialog.tsx`
- Modify: `src/renderer/src/lib/exportEngine.ts`
- Test: `src/renderer/src/stores/exportStore.test.ts`
- Test: `src/renderer/src/components/ExportDialog.test.tsx`
- Test: `src/renderer/src/lib/exportEngine.test.ts`

**Interfaces:**
- Consumes `buildAeOverlays` from `./ae/overlayExport`
- Updates `AeIncludeOptions` default in `useExportStore` (`drawings: true`) and checkbox in `ExportDialog`

- [ ] **Step 1: Write failing tests**

- In `src/renderer/src/stores/exportStore.test.ts`: default `aeInclude.drawings` is `true` and updates via `setAeInclude({ drawings: false })`.
- In `src/renderer/src/components/ExportDialog.test.tsx`:
  - `Drawings` checkbox renders under `Include` for After Effects, is checked by default, and **stays enabled** when `Satellite imagery only` is checked (while `Roads`, `Borders`, `Rivers`, `Rail`, `Place names as text` become disabled).
  - Clicking `Export` passes `ae.include.drawings` accurately into `runExport`.
- In `src/renderer/src/lib/exportEngine.test.ts`:
  - When `container: 'after-effects'` and `ae.include.drawings` is `true`: `payload.overlays` contains the built drawings/markers scaled by `drawingScale * factor`, `payload.markerAssets` carries photo/logo/emoji assets, and when `ae.include.locationMarkers` is also `true`, `payload.nulls` contains a shy location null for each visible pin/marker inside the crop.
  - When `ae.include.drawings` is `false`: `payload.overlays` is `[]`, `payload.markerAssets` is `undefined`/`[]`, and pin nulls are omitted from `payload.nulls`.
  - When `satelliteOnly` style + `ae.include.drawings` is `true` (and `locationMarkers: true`): `payload.overlays` and pin `payload.nulls` are still populated alongside the satellite plate.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/stores/exportStore.test.ts src/renderer/src/components/ExportDialog.test.tsx src/renderer/src/lib/exportEngine.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement wiring in `exportStore.ts`, `ExportDialog.tsx`, and `exportEngine.ts`**

- `exportStore.ts`: add `drawings: true` to `aeInclude`.
- `ExportDialog.tsx`: add `<label className="flex items-center gap-1.5 text-sm text-ui-ink"><input type="checkbox" checked={aeInclude.drawings} disabled={exporting} onChange={(e) => useExportStore.getState().setAeInclude({ drawings: e.target.checked })} /> Drawings</label>` inside the AE `Include` fieldset.
- `exportEngine.ts`:
  - Keep `drawings: opts.ae?.include.drawings ?? true` inside `aeInclude` when `satelliteOnly` is true.
  - In `isAe && aeCollector && opts.ae`: when `aeInclude.drawings` is true and `opts.drawings.length > 0`, call `buildAeOverlays({ drawings: opts.drawings, bounds: opts.bounds, plan, drawingScale: drawingScale * factor })`.
  - Populate `overlays: builtOverlays.overlays`, optional `markerAssets: builtOverlays.markerAssets`, and append `builtOverlays.markerNulls` to `collected.nulls` when `aeInclude.locationMarkers` is true.

- [ ] **Step 4: Run full Vitest suite and typecheck**

Run: `npx vitest run --maxWorkers=4; npm run typecheck`
Expected: All existing and new tests PASS, typecheck clean with exit code 0.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/stores/exportStore.ts src/renderer/src/components/ExportDialog.tsx src/renderer/src/lib/exportEngine.ts src/renderer/src/stores/exportStore.test.ts src/renderer/src/components/ExportDialog.test.tsx src/renderer/src/lib/exportEngine.test.ts
git commit -m "feat: wire Drawings checkbox and AE overlays into ExportDialog and exportEngine"
```

---

### Task 7: Live End-to-End Verification in Electron & Adobe After Effects 2027

**Files:**
- None modified (verification only — scratch output goes outside git or under `.superpowers/sdd/<plan>/verify/`).

- [ ] **Step 1: Verify `npm run build`, `npm run typecheck`, and full `npx vitest run --maxWorkers=4`**

Run: `npx vitest run --maxWorkers=4; npm run typecheck; npm run build`
Expected: All tests pass, typecheck clean, build exits 0.

- [ ] **Step 2: Run live AE 2027 comprehensive build covering all 8 drawing kinds + all 12 designed markers**

Build an end-to-end AE export in scratch (exercise `buildAeOverlays` → `ExportSession.finishAfterEffects()` → live `AfterFX.exe -s`) over a Cairo crop + a Satellite-only crop containing:
- All 8 drawing kinds: curved `line` (dashed + arrow), `route` (routed + unrouted gap leg + arrow), curved `polygon`, rotated `rectangle`, rotated `circle`, `text` (halo + shadow + `tape` background + Arabic), `curvedText` (Arabic/mixed on Bezier curve), `pin` (Classic `pin` with label).
- All 12 designed markers: `photoCircle` (real PNG), `pulseCallout` (elbow leader + glow + arrow), `iconBadge` (Lucide SVG `mosque`), `iconPill` (tag + tail + Lucide `cafe` + `فندق ضحى`), `photoPin` (real JPEG converted to PNG), `numberedStop` (auto `1` & `2` + `A`), `glassChip` (title + subtitle + glow), `infoCard` (SVG logo/photo + detail + tail), `flag` (swallowtail + Trim Paths pole), `logoBadge` (SVG logo AND color emoji `⭐` PNG), `pulseDot` (3 rings + glow), `spotlight` (Subtract dim mask + dashed ring + label).
Verify `result.json` reports `status: 'ok'`, `missingFonts: []`, `.aep` saved and non-empty, `images/markers/*.png` generated, and both vector-map and satellite-only AE projects open cleanly in After Effects 2027! Also inspect/verify Electron app launch (`npm run dev` or compiled output) with a smoke check of the Export Dialog `Include: Drawings` control.

- [ ] **Step 3: Inspect generated `.aep` / `result.json` & clean up scratch verification outputs**

Confirm `git status` is clean of scratch artifacts before moving to Final Review.
