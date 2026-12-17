# After Effects Export (Milestone 1: Core Map) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add one-click **After Effects** export to Map Maker (Milestone 1: Core Map) — exporting a delivery-sized main comp wrapping an export-sized Map precomp with vector road/border/river/rail shape layers, per-stretch outward Trim Paths, `Map Controls` expressions, editable place-name text layers, shy location nulls, and non-line raster picture layers, launched automatically in After Effects on Windows.

**Architecture:**
- **Main process (`src/main/export/`):** discovers `AfterFX.exe` (folder scan + registry), allocates a non-clobbering `<Name> (After Effects[ N])/` folder, writes numbered raster picture passes under `images/`, serializes ES3-safe `map-data.jsxinc` + static `build.jsx`, launches `AfterFX.exe -s "$.evalFile(new File('<path>'))"`, and polls `result.json` (500 ms, 3-minute timeout).
- **Renderer (`src/renderer/src/lib/ae/`):** evaluates MapLibre zoom/color/width/dash expressions at render zoom × export factor, queries rendered line features (`transportation`, `boundary`, `waterway`, `transit.rail`) + source street names (`transportation_name`) + rendered `place`/`water_name` symbols from `ChunkRenderer`'s idle chunk map, deduplicates/clips/chains/subtracts/simplifies polylines in comp pixels, orients stretches outward from origin with normalized `k`, and masks vectorized line layers and converted label text out of the raster picture passes.
- **UI & Store:** flattens `ExportDialog` into a 4-way `Format` (`PNG`, `PSD`, `PNG folder`, `After Effects`), stores `lastSearchedPlace` from `PlaceSearch`, and drives AE options, 3-stage progress, and completion/fallback messaging. Milestone 2 will populate `MAP_MAKER_DATA.overlays` with drawings & 12 native marker precomps.

**Tech Stack:** Electron, React, TypeScript, Zustand, MapLibre GL JS, sharp, ExtendScript (ES3), Vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-14-after-effects-export-design.md` (updated & approved 2026-12-18). This plan implements **Milestone 1 — Core Map AE Export**; Milestone 2 (Drawings & 12 Native Marker Precomps) follows in its own plan on the same feature.

## Global Constraints

- No new npm dependencies and no new top-level folders (`AGENTS.md`). Shared AE types live in `src/main/export/aeTypes.ts` and are imported with `import type` from preload/renderer (matching `MapArea` / `ExportJobSpec`).
- Windows-only AE discovery & launch (`%ProgramFiles%\Adobe\Adobe After Effects *\Support Files\AfterFX.exe` and `HKLM\SOFTWARE\Adobe\After Effects\<version>\InstallPath`, picking newest version).
- ExtendScript (`build.jsx` and `map-data.jsxinc`) must be pure ES3 (no `let`, `const`, arrow functions, `JSON`, or `Array.prototype.forEach`), written as BOM-free UTF-8, with `File.encoding = 'UTF-8'` for non-Latin layer names.
- Re-fetch AE `ADBE Vectors Group` references after every `addProperty()` call (AE invalidates older property references).
- Shape layers and place-name text layers sit directly in `<Name> Map` timeline (never in Project panel folders). Project panel folders hold only valid AE project items (`Images`, `Images/Markers`, `Markers`, and `Map Maker – <Name>` wrapper in Add mode).
- `Map Controls` has one `<Category> color`, `<Category> outline`, `<Category> width %` set per present category (shared across surface/bridge/tunnel), plus `Draw-on %` (default 100) and `Stagger %` (default 0). Tunnels and bridges bake their own `tunnel_*`/`bridge_*` base widths, dashes, and opacity, and stack tunnels → surface → bridges.
- Never overwrite an existing `<Name> (After Effects)/` folder; append `2`, `3`, ... (`<Name> (After Effects 2)/`).
- Attribution goes in the **main comp** as a bottom-right text layer at delivery size (never in `<Name> Map`), following the existing attribution option.
- Unchecking map features (`Roads`, `Borders`, `Rivers`, `Rail`, `Place names as text`) keeps them in their raster PNG picture passes. Milestone 1 omits user drawings (`overlays: []`) from AE passes (Milestone 2 adds the `Drawings` checkbox & native overlay layers).
- Export settings stay session-only in `useExportStore` (no disk/`localStorage` persistence).
- Commits use conventional messages with no `Co-Authored-By` or "Generated with" lines.
- Full test suite: `npx vitest run --maxWorkers=4`; typecheck: `npm run typecheck`.

## Review Focus

1. **Non-Latin names & ES3 line separators in `map-data.jsxinc`:** Arabic/mixed street names (`Tahrir Street شارع التحرير`), quotes, backslashes, and `\u2028`/`\u2029` must serialize into valid ES3 literals and UTF-8 without BOM so AE parses and displays them cleanly. Pinned in Task 1 & Task 2.
2. **AE missing, script error, or user cancelling `app.newProject()` save dialog:** the folder must still hold `images/`, `map-data.jsxinc`, and `build.jsx`, and the UI must show the folder path and manual `File → Scripts → Run Script File` guidance (or a clean cancel message). Pinned in Task 1 & Task 7.
3. **Closed-AE launch and 3-minute polling timeout:** when AE is closed or takes > 3 minutes to write `result.json`, the runner must not hang or throw an unhandled error; timeout returns a clear status ("may still be building in AE"). Pinned in Task 1.
4. **Existing output folder collision:** exporting `map` twice to the same directory must create `map (After Effects)` then `map (After Effects 2)` without touching the first folder's linked footage. Pinned in Task 1.
5. **Empty passes and zero-road crops:** a crop over ocean/desert with zero roads, hidden road categories, or an empty `"Road (other)"` pass must succeed cleanly with no empty PNGs, no division-by-zero in `k` normalization, and no AE script failure. Pinned in Task 4, Task 5 & Task 7.

---

## File Structure

New files in `src/main/export/`:
- `aeTypes.ts`: wire & `MAP_MAKER_DATA` types (`AeInfo`, `AeOptions`, `AeExportPayload`, `AeCompSpec`, `AeImageLayer`, `AeControlDef`, `AeVectorLayer`, `AeVectorGroup`, `AeStretch`, `AeStrokeSpec`, `AeTextLayer`, `AeNullMarker`, `AeOverlayItem`, `AeResult`).
- `afterEffects.ts`: `findAfterEffects`, `allocateAeFolder`, `serializeAeData`, `writeAeProject`, `runInAfterEffects`.
- `aeBuildScript.ts`: `AE_BUILD_SCRIPT` (static ES3 `build.jsx` template string) and `AE_FONT_MAP` helper constants.

New files in `src/renderer/src/lib/ae/`:
- `styleEval.ts`: MapLibre expression evaluator (`evalNumber`, `evalColor`, `evalDashArray`), category surface/bridge/tunnel style extraction, label text style extraction, and background color extraction.
- `roadJoin.ts`: pure comp-pixel geometry pipeline (`clipSegment`, `dedupeSegments`, `chainSegments`, `subtractNamed`, `simplifyPolyline`, `orientAndNormalizeStretches`).
- `vectorCollector.ts`: MapLibre feature extraction from idle chunk maps, display name resolution, per-street & per-type grouping, stacking order, `Map Controls` defs, place-name text layers, and shy location marker nulls.

Modified files:
- `src/main/export/validateSpec.ts`: accept `container: 'after-effects'`.
- `src/main/export/exportSession.ts`: `after-effects` container writes `images/<NN> <Layer>.png`, runs `writeAeProject` + `runInAfterEffects`, reports `building-ae` stage and `AeResult` summary.
- `src/main/ipc.ts` & `src/preload/index.ts`: add `ae:detect` (session-cached), `export:set-ae-data`, and `'after-effects'` save path dialog.
- `src/renderer/src/lib/maskPasses.ts`: add optional `PassMaskOverrides` (`excludeLayerIds`, `hideTextLayerIds`, `excludeDrawings`) and `aeExportGroups`.
- `src/renderer/src/lib/chunkRenderer.ts`: add `onChunkIdle` callback option (invoked after chunk map reaches `idle`, before reading canvas) so AE collector queries the live chunk map without a second map instance.
- `src/renderer/src/lib/exportEngine.ts`: support `container: 'after-effects'` + `aeOptions`, 3 progress stages (`rendering`, `collecting`, `building-ae`), and `satelliteOnly` handling.
- `src/renderer/src/stores/exportStore.ts`: add `format`, `lastSearchedPlace`, AE options (`aeInfo`, `aeProjectMode`, `aeRoadGrouping`, `aeDeliveryPreset`, `aeDeliveryCustom`, `aeInclude`), and `collecting`/`building-ae` progress statuses.
- `src/renderer/src/components/PlaceSearch.tsx`: record picked `PlaceResult` (`name`, `lng`, `lat`) in `useExportStore`.
- `src/renderer/src/components/ExportDialog.tsx`: unified 4-way `Format` control, AE controls section, `Satellite imagery only` interaction, 3-stage progress text & result messages.

---

### Task 1: Shared AE types, discovery, folder allocation & runner

**Files:**
- Create: `src/main/export/aeTypes.ts`
- Create: `src/main/export/afterEffects.ts`
- Test: `src/main/export/afterEffects.test.ts`

**Interfaces:**
- Produces in `src/main/export/aeTypes.ts`:
  - `AeInfo = { found: boolean; exePath: string | null; version: string | null }`
  - `AeProjectMode = 'new' | 'add'`
  - `AeRoadGrouping = 'per-street' | 'per-type'`
  - `AeIncludeOptions = { roads: boolean; borders: boolean; rivers: boolean; rail: boolean; placeNames: boolean; locationMarkers: boolean }`
  - `AeStrokeSpec = { name: string; color: [number, number, number]; width: number; dashes?: number[]; controlKey?: string; controlKind?: 'color' | 'outline' }`
  - `AeStretch = { k: number; vertices: [number, number][] }`
  - `AeVectorGroup = { name: string; stretches: AeStretch[] }`
  - `AeVectorLayer = { name: string; stackGroup: string; level?: 'tunnel' | 'surface' | 'bridge'; opacity: number; labelColor: number; groups: AeVectorGroup[]; strokes: AeStrokeSpec[]; widthControlKey?: string }`
  - `AeControlDef = { key: string; label: string; color: [number, number, number]; outline?: [number, number, number] }`
  - `AeTextLayer = { name: string; text: string; x: number; y: number; font: string; size: number; color: [number, number, number]; haloColor?: [number, number, number]; haloWidth?: number; opacity: number }`
  - `AeNullMarker = { name: string; x: number; y: number }`
  - `AeImageLayer = { name: string; file: string; stackGroup: string; stackRole: 'geometry' | 'labels' }`
  - `AeOverlayItem = { kind: 'shape' | 'text' | 'footage' | 'precomp'; name: string; [key: string]: unknown }` *(typed fully in Milestone 2; empty array in Milestone 1)*
  - `AeExportPayload = { name: string; projectMode: AeProjectMode; mapComp: { width: number; height: number; fps: number; duration: number; bg: [number, number, number] }; mainComp: { width: number; height: number; fps: number; duration: number }; attribution: string | null; stackOrder: string[]; images: AeImageLayer[]; controls: AeControlDef[]; vectors: AeVectorLayer[]; texts: AeTextLayer[]; nulls: AeNullMarker[]; overlays: AeOverlayItem[] }`
  - `AeResult = { status: 'ok' | 'cancelled' | 'error' | 'timeout' | 'not-found'; aepPath?: string; folderPath: string; missingFonts?: string[]; counts?: { images: number; vectors: number; texts: number; nulls: number }; durationMs?: number; message?: string }`
- Produces in `src/main/export/afterEffects.ts`:
  - `findAfterEffects(deps?: AeDiscoveryDeps): Promise<AeInfo>`
  - `allocateAeFolder(baseFilePath: string): Promise<{ folderPath: string; projectName: string }>`
  - `serializeAeData(data: AeExportPayload): string`
  - `writeAeProject(folderPath: string, data: AeExportPayload, buildScript?: string): Promise<{ dataPath: string; scriptPath: string }>`
  - `runInAfterEffects(exePath: string, folderPath: string, scriptPath: string, opts?: AeRunOptions): Promise<AeResult>`

- [ ] **Step 1: Write failing tests in `src/main/export/afterEffects.test.ts`**

Test cases to assert:
1. `findAfterEffects`: scans `%ProgramFiles%\Adobe\Adobe After Effects *\Support Files\AfterFX.exe` and registry `HKLM\SOFTWARE\Adobe\After Effects` via injectable `deps`, picks the newest version (e.g. `2027` over `2025`), returns `{ found: false, exePath: null, version: null }` when none exist.
2. `allocateAeFolder`: given `C:\out\map` (or `C:\out\map.aep`), creates `C:\out\map (After Effects)` and returns `projectName: 'map'`. Calling again when `map (After Effects)` already exists creates `C:\out\map (After Effects 2)` and then `map (After Effects 3)` without modifying earlier folders.
3. `serializeAeData`: outputs `var MAP_MAKER_DATA = ...;\n` with no BOM, preserves Arabic strings (`"Arterial – Tahrir Street شارع التحرير"`), escapes `\u2028` and `\u2029` as `\\u2028`/`\\u2029` so ES3 parses it cleanly, and evaluates cleanly in a sandboxed `new Function(code + '; return MAP_MAKER_DATA;')()`.
4. `writeAeProject`: writes UTF-8 without BOM (`buf[0] !== 0xEF`) for both `map-data.jsxinc` and `build.jsx`.
5. `runInAfterEffects`: spawns `AfterFX.exe` with `['-s', "$.evalFile(new File('<forward/slash/build.jsx>'));"]`, polls `result.json`, and returns parsed `ok`, `cancelled`, or `error` results; returns `{ status: 'timeout', folderPath }` when deadline expires without `result.json`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/main/export/afterEffects.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/main/export/aeTypes.ts` and `src/main/export/afterEffects.ts`**

- `findAfterEffects`: checks `%ProgramFiles%\Adobe` and `%ProgramFiles(x86)%\Adobe` for `Adobe After Effects *` dirs containing `Support Files\AfterFX.exe`, plus `reg query "HKLM\SOFTWARE\Adobe\After Effects" /s /v InstallPath` via `execFile`, deduplicates paths, parses version numbers (preferring 4-digit year or highest numeric version), returns newest.
- `allocateAeFolder`: strips `.aep` / `.png` / `.psd` suffix from basename if present, checks `fs.mkdir(candidate)` catching `EEXIST` (atomic, no race), incrementing ` (After Effects 2)`, ` (After Effects 3)`.
- `serializeAeData`: `JSON.stringify(data)` with `.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')`, prefixed with `var MAP_MAKER_DATA = ` and suffixed with `;\n`.
- `runInAfterEffects`: deletes any stale `result.json`, builds forward-slash escaped path for `new File('...')`, spawns `exePath` detached with `['-s', expr]` (`windowsHide: false` so AE can appear), polls `result.json` every `pollMs` (default 500) up to `timeoutMs` (default `180_000`). If AE was not running beforehand and no `result.json` appears after 20 s while `AfterFX.exe` is now running, re-sends `-s` once (Risk 2 fallback for closed-AE launch).

- [ ] **Step 4: Run tests and verify Risk 2 live on this machine**

Run: `npx vitest run src/main/export/afterEffects.test.ts`
Expected: PASS.
Also verify Risk 2 once with a quick check using `docs/superpowers/specs/assets/run-spike.ps1` (confirming `findAfterEffects` finds AE 2027 on this machine and closed vs open `-s` behavior matches the fallback logic).

- [ ] **Step 5: Commit**

```bash
git add src/main/export/aeTypes.ts src/main/export/afterEffects.ts src/main/export/afterEffects.test.ts
git commit -m "feat: add After Effects types, discovery, folder allocator and runner"
```

---

### Task 2: Static ES3 ExtendScript builder (`aeBuildScript.ts`)

**Files:**
- Create: `src/main/export/aeBuildScript.ts`
- Test: `src/main/export/aeBuildScript.test.ts`

**Interfaces:**
- Produces in `src/main/export/aeBuildScript.ts`:
  - `export const AE_BUILD_SCRIPT: string` (complete ES3 `build.jsx` script)

- [ ] **Step 1: Write failing tests in `src/main/export/aeBuildScript.test.ts`**

Test cases to assert:
1. `AE_BUILD_SCRIPT` contains zero ES6+ syntax forbidden in ExtendScript (`/\b(let|const)\s+/`, `/=>/`, `` /`/ ``, `/\bJSON\./`, `/\.forEach\s*\(/`) outside comments/strings, and parses cleanly with `new Function(AE_BUILD_SCRIPT)` (valid JS syntax).
2. Contains `File.encoding = 'UTF-8'`, `app.beginUndoGroup`, `app.endUndoGroup`, `MAP_MAKER_DATA`, `Map Controls`, `ADBE Vector Filter - Trim`, `ADBE Vector Stroke Dashes`, `collapseTransformation = true`, `shy = true`, `result.json`, and the `overlays` builder hook (reusable `addShapeLayer`, `addTextLayer`, `addFootageLayer` functions).
3. Executes against a lightweight in-memory mock AE `app` + `File` + `Folder` + `Shape` + `ImportOptions` harness in Vitest for both `projectMode: 'new'` and `projectMode: 'add'` (including Arabic layer name, 1 image layer, 1 road vector layer with 2 stretches + dashes + hatching, 1 text layer, 1 shy null, and attribution), confirming:
   - `new` mode calls `app.newProject()`, saves `<Name>.aep`, opens main comp in viewer, writes `result.json` with `status: "ok"`.
   - `new` mode when `app.newProject()` returns `null` writes `result.json` with `status: "cancelled"`.
   - `add` mode builds inside Project folder `Map Maker – <Name>` and does NOT call `app.newProject()` or `app.project.save()`.
   - Main comp scales `<Name> Map` precomp to cover (`Math.max(mainW/mapW, mainH/mapH) * 100`), enables `collapseTransformation = true`, places shy nulls parented to the Map precomp layer, and places attribution text in main comp bottom-right.
   - `Map Controls` layer sits at top of `<Name> Map` with per-category color, outline, width %, `Draw-on %` (100), `Stagger %` (0), and per-stretch Trim Paths End expression `value * clamp(P*(1+S) - k*S, 0, 1)` with the Alt-click override comment.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/main/export/aeBuildScript.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/main/export/aeBuildScript.ts`**

Write `AE_BUILD_SCRIPT` following `ae-spike.jsx` proven patterns:
- Loads `map-data.jsxinc` from `new File($.fileName).parent` via `$.evalFile`.
- ES3-safe JSON serializer for writing `result.json` (status, aepPath, folderPath, missingFonts, counts, durationMs, message with line number on catch).
- Reusable internal builders (`addShapeLayer`, `addTextLayer`, `addFootageLayer`, `addNullLayer`, `applyStrokes`, `applyTrimExpression`) so Milestone 2 can add `overlays` dispatch cleanly without refactoring.
- Re-fetches `ADBE Root Vectors Group` / `ADBE Vectors Group` after every `addProperty`.
- Sets `lineCap = 2` (round), `lineJoin = 2` (round), `ADBE Vector Trim Type = 1` (Simultaneously), dash & gap entries on `ADBE Vector Stroke Dashes`, and layer position `[0, 0]` on all comp-pixel shape layers.
- Maps font names to PostScript names (`Noto Sans Regular` → `NotoSans-Regular` / fallback `ArialMT`, `Noto Sans Bold` → `NotoSans-Bold` / `Arial-BoldMT`, `Noto Sans Italic` → `NotoSans-Italic` / `Arial-ItalicMT`), catching unavailable fonts and recording them in `missingFonts`.
- Places layers in `<Name> Map` bottom → top following `stackOrder` (each group's geometry picture/vectors, then labels picture/texts), then `Map Controls` null at the very top.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/main/export/aeBuildScript.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/export/aeBuildScript.ts src/main/export/aeBuildScript.test.ts
git commit -m "feat: add ES3 After Effects project builder script"
```

---

### Task 3: MapLibre style evaluator for AE (`lib/ae/styleEval.ts`)

**Files:**
- Create: `src/renderer/src/lib/ae/styleEval.ts`
- Test: `src/renderer/src/lib/ae/styleEval.test.ts`

**Interfaces:**
- Produces in `src/renderer/src/lib/ae/styleEval.ts`:
  - `export type Rgb01 = [number, number, number]`
  - `export interface LineStyleEval { color: Rgb01; widthPx: number; opacity: number; dashes?: number[]; outline?: { color: Rgb01; widthPx: number; dashes?: number[] }; hatching?: { color: Rgb01; widthPx: number; dashes?: number[] } }`
  - `export interface TextStyleEval { font: string; sizePx: number; color: Rgb01; haloColor?: Rgb01; haloWidthPx?: number; opacity: number }`
  - `evalZoomNumber(expr: unknown, zoom: number, fallback: number): number`
  - `evalZoomColor(expr: unknown, zoom: number, fallback: Rgb01): Rgb01`
  - `evalBackgroundColor(style: StyleSpecification, zoom: number): Rgb01`
  - `evalCategoryLineStyle(style: StyleSpecification, layerMap: LayerMap, categoryId: string, level: 'surface' | 'tunnel' | 'bridge', renderZoom: number, factor: number): LineStyleEval | null`
  - `evalSymbolTextStyle(layer: LayerSpecification, renderZoom: number, factor: number): TextStyleEval`

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/ae/styleEval.test.ts`**

Test cases to assert:
1. `evalZoomNumber`: evaluates numeric literal, `["interpolate", ["linear"], ["zoom"], 10, 2, 14, 8]` at zoom 12 → `5`, exponential base `["exponential", 1.5]` at zoom 12, `["step", ["zoom"], 1, 12, 4, 15, 8]` at 11 → `1` and 13 → `4`, legacy `{ stops: [[10, 2], [14, 8]] }`, and unknown expressions falling back to first literal or `fallback`.
2. `evalZoomColor`: evaluates `#ff0080`, `#f08`, `rgb(255, 128, 0)`, `hsl(0, 100%, 50%)`, `interpolate`/`step` on `["zoom"]` returning `[r, g, b]` in `0..1`.
3. `evalCategoryLineStyle`:
   - Surface evaluates non-tunnel/non-bridge visible line layers (`fill` + `casing`), multiplying `line-width` by `factor`, scaling `line-dasharray` by `widthPx`, omitting `outline` when strokes are hidden (`areStrokesHidden` or no visible casing).
   - Tunnel/bridge evaluates matching `tunnel_*`/`bridge_*` line layers and falls back to surface when absent.
   - Rail `*_hatching` casing layer produces `hatching` stroke separately from `outline` (matching spec: Hatching placed above Road and dashed).
4. `evalSymbolTextStyle`: extracts first font string, `text-size * factor`, `text-color`, `text-halo-color`, `text-halo-width * factor`, and `text-opacity`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/ae/styleEval.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/renderer/src/lib/ae/styleEval.ts`**

Reuse `normalizeColorToHex` from `../styleMap` and `isCasingId` from `../layerMapBuilder`. Detect `*_hatching` layers via `/(?:^|[-_])hatching(?:$|[-_])/i`. Respect `layout.visibility === 'none'` and `line-opacity === 0`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/ae/styleEval.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/ae/styleEval.ts src/renderer/src/lib/ae/styleEval.test.ts
git commit -m "feat: add MapLibre style expression evaluator for AE export"
```

---

### Task 4: Comp-pixel road segment deduplication, clipping, chaining, subtraction & stagger (`lib/ae/roadJoin.ts`)

**Files:**
- Create: `src/renderer/src/lib/ae/roadJoin.ts`
- Test: `src/renderer/src/lib/ae/roadJoin.test.ts`

**Interfaces:**
- Produces in `src/renderer/src/lib/ae/roadJoin.ts`:
  - `export type Pt = [number, number]`
  - `export type Seg = [Pt, Pt]`
  - `clipSegmentsToComp(lines: Pt[][], width: number, height: number, marginPx?: number): Seg[]`
  - `dedupeSegments(segments: Seg[], snapPx?: number): Seg[]`
  - `chainSegments(segments: Seg[], snapPx?: number, minLengthPx?: number): Pt[][]`
  - `subtractNamedSegments(allSegments: Seg[], namedPolylines: Pt[][], tolerancePx?: number): Seg[]`
  - `simplifyPolyline(points: Pt[], tolerancePx?: number): Pt[]`
  - `orientAndNormalizeStretches(groups: { name: string; paths: Pt[][] }[], origin: Pt): { name: string; stretches: { k: number; vertices: Pt[] }[] }[]`

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/ae/roadJoin.test.ts`**

Test cases to assert:
1. `clipSegmentsToComp`: clips crossing segments cleanly to `[-2, -2, W+2, H+2]` and drops fully exterior segments.
2. `dedupeSegments`: snaps endpoints to 0.25 px grid, collapses identical forward & reversed tile-buffer duplicates into one segment, and drops zero-length segments.
3. `chainSegments`: stitches 3 disconnected segments sharing snapped endpoints into 1 continuous polyline; at a 4-way T/cross junction prefers continuing straightest (largest cosine / smallest turn angle); drops polylines shorter than `minLengthPx` (1 px).
4. `subtractNamedSegments`: removes segments from `allSegments` whose both endpoints lie within `1.5 px` of any segment in `namedPolylines`, keeping perpendicular side streets intact.
5. `simplifyPolyline`: removes collinear / sub-0.25 px jitter points via Douglas–Peucker while preserving sharp corners.
6. `orientAndNormalizeStretches`: reverses polylines whose end is closer to `origin` than their start, normalizes `k` to `[0, 1]` across all stretches in the batch, and handles single-stretch / zero-distance edge case (`maxDist === 0` → `k = 0`, never `NaN`).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/ae/roadJoin.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/renderer/src/lib/ae/roadJoin.ts`**

Implement Cohen–Sutherland clipping, canonical quantized key deduplication (`Math.round(v / 0.25)`), adjacency-based greedy straight-continuation chaining, spatial-grid accelerated point-to-segment distance check for `subtractNamedSegments` (so dense city crops stay O(N) instead of O(N²)), Douglas–Peucker simplification, and origin distance orientation/normalization.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/ae/roadJoin.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/ae/roadJoin.ts src/renderer/src/lib/ae/roadJoin.test.ts
git commit -m "feat: add comp-pixel road deduplication, chaining and stagger geometry"
```

---

### Task 5: Chunk vector & place-name collector (`lib/ae/vectorCollector.ts`)

**Files:**
- Create: `src/renderer/src/lib/ae/vectorCollector.ts`
- Test: `src/renderer/src/lib/ae/vectorCollector.test.ts`

**Interfaces:**
- Produces in `src/renderer/src/lib/ae/vectorCollector.ts`:
  - `export interface VectorCollectorConfig { style: StyleSpecification; layerMap: LayerMap; plan: ChunkPlan; renderZoom: number; factor: number; include: AeIncludeOptions; roadGrouping: AeRoadGrouping; originPlace: { name: string; lng: number; lat: number } | null }`
  - `export interface CollectedAeVectors { controls: AeControlDef[]; vectors: AeVectorLayer[]; texts: AeTextLayer[]; nulls: AeNullMarker[]; vectorizedLineLayerIds: Set<string>; convertedTextLayerIds: Set<string> }`
  - `resolveFeatureDisplayName(props: Record<string, unknown> | undefined): string | null`
  - `classifyRoadClass(roadClass: string | undefined): string`
  - `createVectorCollector(config: VectorCollectorConfig): { collectFromChunk(map: QueryableMap): void; finalize(): CollectedAeVectors }`

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/ae/vectorCollector.test.ts`**

Test cases to assert:
1. `resolveFeatureDisplayName`: `name:latin` + `name:nonlatin` → `"Tahrir Street شارع التحرير"`, skips duplicate when both equal, falls back to `name_en` then `name`, returns `null` when absent.
2. `classifyRoadClass`: maps `motorway`/`trunk` → `road.highway`, `primary`/`secondary`/`tertiary` → `road.arterial`, `minor`/`street` → `road.minor`, `service`/`track` → `road.service`, `street_limited` → `road.street-limits`, `path`/`pedestrian` → `road.path`, unknown → `road.others` (matching `ROAD_CLASSES` in `layerMapBuilder.ts`).
3. `per-street` mode: splits named roads by `(category, displayName, level)` and unnamed remainder by `(category, level)`; stacks tunnels → surface → bridges; creates one `Map Controls` entry per present road category (NOT per level); assigns fixed AE label color per category.
4. `per-type` mode: emits one layer per `(category, level)` containing named street groups + `unnamed` group, with per-stretch `k` computed globally across the export.
5. Optional `borders` (`boundary` by admin level), `rivers` (`waterway`, named + unnamed), `rail` (`transit.rail` with `Hatching` stroke above `Road`), `placeNames` (`place` and `water_name` point symbols deduplicated across chunks into `AeTextLayer[]` with `convertedTextLayerIds` populated), and `locationMarkers` (`Origin – <place>` when inside crop + one null per text layer).
6. Empty crop (zero rendered/source features): returns empty `controls`, `vectors`, `texts`, `nulls` without throwing.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/ae/vectorCollector.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `src/renderer/src/lib/ae/vectorCollector.ts`**

- Export `ROAD_CLASSES` from `src/renderer/src/lib/layerMapBuilder.ts` (instead of duplicating it) and reuse it in `classifyRoadClass`.
- `collectFromChunk(map)`:
  - Queries `map.queryRenderedFeatures(undefined, { layers: visibleLineLayerIds })` for enabled categories (`roads`, `borders`, `rivers`, `rail`), tagging each geometry with `(category, level)` from its layer id (`tunnel` / `bridge` / `surface`) and `properties.brunnel`.
  - When `roads` is enabled, queries `map.querySourceFeatures(sourceId, { sourceLayer: 'transportation_name' })`, filters to visible road categories, and records named segments per `(category, displayName, level)`.
  - When `placeNames` is enabled, queries `map.queryRenderedFeatures(undefined, { layers: visiblePlaceSymbolLayerIds })` (filtering to point-placed symbols on `place` and `water_name` source layers), deduplicating by `(displayName, rounded x/y)` across chunks.
- `finalize()`: runs `roadJoin.ts` per bucket, computes global `origin` (picked place if inside crop bounds, else `[W/2, H/2]`), computes global `k` across all stretches, evaluates styles via `styleEval.ts`, builds `controls`, `vectors`, `texts`, `nulls`, and returns `vectorizedLineLayerIds` and `convertedTextLayerIds`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/ae/vectorCollector.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/layerMapBuilder.ts src/renderer/src/lib/ae/vectorCollector.ts src/renderer/src/lib/ae/vectorCollector.test.ts
git commit -m "feat: add AE vector and place-name collector"
```

---

### Task 6: AE pass masking & chunk map idle hook (`maskPasses.ts`, `chunkRenderer.ts`)

**Files:**
- Modify: `src/renderer/src/lib/maskPasses.ts`
- Modify: `src/renderer/src/lib/chunkRenderer.ts`
- Test: `src/renderer/src/lib/maskPasses.test.ts`, `src/renderer/src/lib/chunkRenderer.test.ts`

**Interfaces:**
- Produces in `src/renderer/src/lib/maskPasses.ts`:
  - `export interface PassMaskOverrides { excludeLayerIds?: ReadonlySet<string>; hideTextLayerIds?: ReadonlySet<string>; excludeDrawings?: boolean }`
  - `applyPassMask(style: StyleSpecification, layerMap: LayerMap, pass: PassKind, overrides?: PassMaskOverrides): StyleSpecification`
  - `hasRemainingGeometryLayers(style: StyleSpecification, layerMap: LayerMap, groupId: string, excludeLayerIds?: ReadonlySet<string>): boolean`
- Produces in `src/renderer/src/lib/chunkRenderer.ts`:
  - `ChunkRenderer.renderChunk(..., overrides?: PassMaskOverrides): Promise<ChunkImage>`
  - `ChunkRenderer.queryChunk(plan: ChunkPlan, chunk: Chunk, style: StyleSpecification, signal?: AbortSignal): Promise<MaplibreMap>` (applies unmasked `style`, positions chunk camera using the exact same `zoom`/`center` math as `renderChunk`, waits for `idle`, and returns the `MaplibreMap` for `queryRenderedFeatures` / `querySourceFeatures`)

- [ ] **Step 1: Write failing tests in `maskPasses.test.ts` and `chunkRenderer.test.ts`**

Test cases to assert:
1. `applyPassMask` with `excludeLayerIds` containing road line layer ids masks all road lines in `{ type: 'geometry', groupId: 'road' }` while leaving non-line road layers (e.g. pedestrian-area `fill` layer) visible.
2. `applyPassMask` with `hideTextLayerIds` sets `text-opacity: 0` on those symbol layers in `{ type: 'labels', ... }` while leaving their `icon-opacity` untouched (so capital dots stay in the picture while place-name text moves to AE text layers).
3. `applyPassMask` with `excludeDrawings: true` masks drawing layers on geometry/labels/flat passes.
4. `hasRemainingGeometryLayers` returns `false` when every visible layer in `road` is excluded, and `true` when a non-line fill layer remains.
5. `ChunkRenderer`: passes `overrides` into `applyPassMask` and includes an overrides cache key so styles re-apply cleanly; `queryChunk` applies unmasked style, jumps camera to the exact chunk viewport, waits for `idle`, and returns the active map instance.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/maskPasses.test.ts src/renderer/src/lib/chunkRenderer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement updates in `maskPasses.ts` and `chunkRenderer.ts`**

- Keep existing `applyPassMask` behavior identical when `overrides` is omitted.
- In `ChunkRenderer`, add `queryChunk(plan, chunk, style, signal)` sharing the chunk camera positioning + `idle` wait helper with `renderReadyChunk`, and accept optional `overrides?: PassMaskOverrides` on `renderChunk`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/maskPasses.test.ts src/renderer/src/lib/chunkRenderer.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/maskPasses.ts src/renderer/src/lib/maskPasses.test.ts src/renderer/src/lib/chunkRenderer.ts src/renderer/src/lib/chunkRenderer.test.ts
git commit -m "feat: support AE vector/text pass masking and chunk map queries"
```

---

### Task 7: Main process AE export session & IPC (`exportSession.ts`, `validateSpec.ts`, `ipc.ts`, `preload/index.ts`)

**Files:**
- Modify: `src/main/export/validateSpec.ts`
- Modify: `src/main/export/exportSession.ts`
- Modify: `src/main/ipc.ts`
- Modify: `src/preload/index.ts`
- Test: `src/main/export/validateSpec.test.ts`, `src/main/export/exportSession.test.ts`, `src/preload/index.test.ts`

**Interfaces:**
- Produces in `src/main/export/exportSession.ts`:
  - `ExportJobSpec.container`: `'psd' | 'png-folder' | 'after-effects'`
  - `ExportJobSpec.groups` items gain optional `stackRole?: 'geometry' | 'labels'` (validated in `validateSpec.ts`) so AE `payload.images` records each written PNG's exact `stackGroup` (`group.id`) and `stackRole`.
  - `ExportProgress`: adds `{ stage: 'building-ae' }` and extends `done` with optional `aeResult?: AeResult`
  - `ExportSession.setAeData(payload: AeExportPayload): void`
  - `ExportSession` constructor accepts optional `aeDeps?: { findAfterEffects, allocateAeFolder, writeAeProject, runInAfterEffects }` for deterministic testing.
- Produces in `src/main/ipc.ts` & `src/preload/index.ts`:
  - `ExportPathKind`: `'psd' | 'png-folder' | 'png' | 'after-effects'`
  - `window.api.detectAfterEffects(): Promise<AeInfo>` (cached for app session in main)
  - `window.api.setAeData(payload: AeExportPayload): Promise<void>` (`export:set-ae-data`)
  - `selectExportPath(defaultName, 'after-effects')`: opens save dialog with default `map` and filter `[{ name: 'After Effects Project', extensions: ['aep'] }]`

- [ ] **Step 1: Write failing tests in `validateSpec.test.ts`, `exportSession.test.ts`, and `preload/index.test.ts`**

Test cases to assert:
1. `validateExportSpec` accepts `container: 'after-effects'` with `mode: 'layered'`.
2. `ExportSession` with `container: 'after-effects'`:
   - Allocates `<Name> (After Effects)/` via `allocateAeFolder`.
   - Writes non-empty picture passes as `images/01 Background.png`, `images/02 Landscape.png`, etc., skips empty passes (e.g. empty `Road (other)`), and populates `payload.images` with the exact written relative paths.
   - Emits `{ stage: 'building-ae' }`, calls `writeAeProject` and `runInAfterEffects` when AE is found, and emits `{ stage: 'done', path: folderPath, aeResult }`.
   - When AE is not found, still writes `images/`, `map-data.jsxinc`, and `build.jsx`, and emits `{ stage: 'done', path: folderPath, aeResult: { status: 'not-found', folderPath } }`.
   - When AE returns `status: 'cancelled'` or `'error'` or `'timeout'`, still preserves the folder and passes `aeResult` cleanly in `done` (never fails/deletes the folder).
   - Handles 0 non-empty picture passes cleanly when vectors exist (does not throw `"No visible layers"` if `payload.vectors.length > 0 || payload.texts.length > 0`).
3. `preload/index.test.ts`: exposes `detectAfterEffects` and `setAeData` invoking `ae:detect` and `export:set-ae-data`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/main/export/validateSpec.test.ts src/main/export/exportSession.test.ts src/preload/index.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement updates in `validateSpec.ts`, `exportSession.ts`, `ipc.ts`, `preload/index.ts`**

- Reuse the `png-folder` empty-chunk filtering (`hasVisibleChunkPixels`) for `container === 'after-effects'`.
- Cache `findAfterEffects()` result in a module-level promise in `src/main/ipc.ts` so `ae:detect` runs once per app session.
- Do NOT write `Attribution.png` for `after-effects` (attribution is built as a native text layer in the main comp via `payload.attribution`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/main/export/validateSpec.test.ts src/main/export/exportSession.test.ts src/preload/index.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/export/validateSpec.ts src/main/export/validateSpec.test.ts src/main/export/exportSession.ts src/main/export/exportSession.test.ts src/main/ipc.ts src/preload/index.ts src/preload/index.test.ts
git commit -m "feat: wire After Effects export session and IPC handlers"
```

---

### Task 8: Renderer AE export engine (`exportEngine.ts`)

**Files:**
- Modify: `src/renderer/src/lib/exportEngine.ts`
- Test: `src/renderer/src/lib/exportEngine.test.ts`

**Interfaces:**
- Produces in `src/renderer/src/lib/exportEngine.ts`:
  - `ExportRenderer`: adds optional `renderChunk(..., overrides?: PassMaskOverrides)` and optional `queryChunk?(plan: ChunkPlan, chunk: Chunk, style: StyleSpecification, signal?: AbortSignal): Promise<QueryableMap>`
  - `export interface RunAeOptions { projectMode: AeProjectMode; roadGrouping: AeRoadGrouping; deliveryWidth: number; deliveryHeight: number; include: AeIncludeOptions; originPlace: { name: string; lng: number; lat: number } | null; onStage?: (stage: 'rendering' | 'collecting') => void }`
  - `RunExportOptions.container`: `'psd' | 'png-folder' | 'after-effects'`
  - `RunExportOptions.ae?: RunAeOptions`

- [ ] **Step 1: Write failing tests in `src/renderer/src/lib/exportEngine.test.ts`**

Test cases to assert:
1. When `container === 'after-effects'` and `ae.include.roads === true`:
   - Replaces the `road` geometry pass with `"Road (other)"` if non-line road layers exist, or omits it entirely if only line layers exist.
   - Masks vectorized line layers out of geometry passes and converted place-name text out of label passes (`PassMaskOverrides`).
   - Excludes user drawings from all passes (Milestone 1 sets `overlays: []`).
   - Calls `ae.onStage('collecting')`, collects vectors/labels across every chunk, calls `window.api.setAeData(payload)` with `mapComp`, `mainComp`, `stackOrder`, `controls`, `vectors`, `texts`, `nulls`, `attribution`, `overlays: []`, then calls `window.api.finishExport()`.
2. When `satelliteOnly` is true in AE mode:
   - Exports the satellite plate as an image pass, skips vector road/label collection (`controls: []`, `vectors: []`, `texts: []`), and still calls `setAeData` + `finishExport`.
3. Respects `signal.aborted` during both `'rendering'` and `'collecting'` stages and calls `cancelExport()`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/lib/exportEngine.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement AE branch in `src/renderer/src/lib/exportEngine.ts`**

- Keep existing flat PNG / layered PSD / PNG-folder code paths completely unchanged.
- For `container === 'after-effects'`:
  1. Compute `aeCollector = createVectorCollector(...)` (empty when `satelliteOnly`).
  2. Build `PassMaskOverrides` using `vectorizedLineLayerIds`, `convertedTextLayerIds`, and `excludeDrawings: true`.
  3. Compute passes: skip geometry pass for any group where `hasRemainingGeometryLayers(...)` is `false`; rename `road` geometry pass label to `Road (other)` when `ae.include.roads` is true and non-line layers remain.
  4. Render picture chunks (stage `'rendering'`).
  5. Switch to stage `'collecting'`: step `renderer.queryChunk(plan, chunk, mapStyle, opts.signal)` across `plan.chunks` on the already-loaded `ChunkRenderer` map with the unmasked `mapStyle` (so masked pass opacities never suppress `queryRenderedFeatures`), calling `aeCollector.collectFromChunk(map)` and checking `signal.aborted` on every chunk.
  6. Call `aeCollector.finalize()`, build `AeExportPayload` (with `name` derived from `outPath`, `bg` from `evalBackgroundColor`, `fps: 30`, `duration: 10`, `overlays: []`), call `await window.api.setAeData(payload)`, then `await window.api.finishExport()`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/renderer/src/lib/exportEngine.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/lib/exportEngine.ts src/renderer/src/lib/exportEngine.test.ts
git commit -m "feat: integrate After Effects pipeline into exportEngine"
```

---

### Task 9: Store, `PlaceSearch` origin & `ExportDialog` UI

**Files:**
- Modify: `src/renderer/src/stores/exportStore.ts`
- Modify: `src/renderer/src/components/PlaceSearch.tsx`
- Modify: `src/renderer/src/components/ExportDialog.tsx`
- Test: `src/renderer/src/stores/exportStore.test.ts`, `src/renderer/src/components/PlaceSearch.test.tsx`, `src/renderer/src/components/ExportDialog.test.tsx`

**Interfaces:**
- Produces in `src/renderer/src/stores/exportStore.ts`:
  - `export type ExportFormat = 'png' | 'psd' | 'png-folder' | 'after-effects'`
  - `export type AeDeliveryPresetId = '1080p' | '4k-uhd' | 'vertical-1080' | 'vertical-4k' | 'same-as-map' | 'custom'`
  - `export const AE_DELIVERY_PRESETS`
  - `resolveAeDeliverySize(state, mapW, mapH): { width: number; height: number }` (defaults to `1080 × 1920` when `mapH > mapW` and user has not explicitly picked a delivery preset yet; otherwise `1920 × 1080`)
  - `ExportState` additions: `lastSearchedPlace: { name: string; lng: number; lat: number } | null`, `aeProjectMode`, `aeRoadGrouping`, `aeDeliveryPreset`, `aeDeliveryCustomWidth`, `aeDeliveryCustomHeight`, `aeDeliveryTouched`, `aeInclude`, `aeResult: AeResult | null`, `status` adds `'collecting' | 'building-ae'`

- [ ] **Step 1: Write failing tests in `exportStore.test.ts`, `PlaceSearch.test.tsx`, and `ExportDialog.test.tsx`**

Test cases to assert:
1. `exportStore.test.ts`: `resolveAeDeliverySize` picks `1080 × 1920` for portrait crops when untouched and `1920 × 1080` for landscape crops; respects explicit preset (`4k-uhd`, `same-as-map`, `custom`); `setFormat` keeps `mode` + `container` in sync so existing callers work.
2. `PlaceSearch.test.tsx`: picking a search result stores `{ name, lng, lat }` in `useExportStore.getState().lastSearchedPlace`.
3. `ExportDialog.test.tsx`:
   - Renders unified 4-way `Format` (`PNG`, `PSD`, `PNG folder`, `After Effects`) and updates existing format tests cleanly.
   - Selecting `After Effects` calls `window.api.detectAfterEffects()` and shows `"After Effects 2027 found ✓"` or `"After Effects not found"`.
   - Shows `Project` (`New project` / `Add to open project`), `Roads` (`One layer per street` / `One layer per road type`, disabled when `Roads` unchecked), `Delivery` dropdown + custom W×H inputs when `Custom`, and `Include` checkboxes (`Roads`, `Borders`, `Rivers`, `Rail`, `Place names as text`, `Location markers`).
   - Checking `Satellite imagery only` in AE mode disables the vector map `Include` checkboxes (`Roads`, `Borders`, `Rivers`, `Rail`, `Place names as text`) and Roads grouping.
   - Displays all 3 progress stages (`Rendering pictures`, `Collecting roads`, `Building in After Effects`) and formats all `AeResult` outcomes:
     - `ok` + `new`: `"Opened in After Effects. Saved <Name>.aep. Keep the folder together so linked footage stays intact."`
     - `ok` + `add`: `"Added to your open After Effects project. Save it in AE to keep it. Keep the folder together so linked footage stays intact."`
     - `not-found` / `error`: names the folder and instructs `"Run build.jsx from After Effects (File → Scripts → Run Script File)."`
     - `timeout`: `"After Effects did not reply within 3 minutes — the project may still be building in AE."`
     - `cancelled`: `"Cancelled in After Effects. Files saved in <folder>."`

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/renderer/src/stores/exportStore.test.ts src/renderer/src/components/PlaceSearch.test.tsx src/renderer/src/components/ExportDialog.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement updates in `exportStore.ts`, `PlaceSearch.tsx`, `ExportDialog.tsx`**

- Keep `setMode` and `setContainer` on `useExportStore` working alongside `setFormat` so no other component or test breaks unexpectedly.
- Update any existing `ExportDialog.test.tsx` queries that looked for separate `Mode` + `Container` radios to use the new 4-way `Format` radios while preserving full coverage of PNG, PSD, PNG folder, and Drawings folder options.

- [ ] **Step 4: Run full suite & typecheck**

Run: `npm run typecheck` and `npx vitest run --maxWorkers=4`
Expected: typecheck clean, all tests passing.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/stores/exportStore.ts src/renderer/src/stores/exportStore.test.ts src/renderer/src/components/PlaceSearch.tsx src/renderer/src/components/PlaceSearch.test.tsx src/renderer/src/components/ExportDialog.tsx src/renderer/src/components/ExportDialog.test.tsx
git commit -m "feat: add After Effects export controls and 4-way format selector"
```

---

### Task 10: Real-app Cairo crop verification in Electron + After Effects 2027 (Risks 1–4)

**Files:**
- No product code changes unless real-app verification reveals a defect (any fix gets its own RED/GREEN unit test + commit).

- [ ] **Step 1: Start Electron (`npm run dev`) and verify ExportDialog UI**

1. Search `"Tahrir Square"` in `PlaceSearch` (sets origin place).
2. Draw a Cairo crop box covering Tahrir Square, Qasr El Nil Bridge, and Nile Corniche.
3. Open Export dialog → select `After Effects`: confirm `"After Effects 2027 found ✓"` appears, `New project` and `One layer per street` are selected, and `Delivery` defaults to `1920 × 1080` (and flips to `1080 × 1920` on a portrait crop).

- [ ] **Step 2: Verify closed-AE launch & New project export (`per-street`, 4K) (Risks 1–4)**

1. Ensure `AfterFX.exe` is closed before exporting (tests Risk 2).
2. Export to `D:\Work\map_maker\.superpowers\cairo-ae-street` with Roads + Place names + Location markers checked.
3. Confirm:
   - Folder `D:\Work\map_maker\.superpowers\cairo-ae-street (After Effects)\` contains `cairo-ae-street.aep`, `images/*.png`, `map-data.jsxinc`, `build.jsx`, and `result.json` (`status: "ok"`).
   - Inspect `result.json` timings and layer counts (Risk 3: check if build time is well under 60 s; inspect road joining cleanliness & Arabic street names for Risk 1).
   - Visually inspect the opened comp in AE 2027:
     - Main comp (`1920 × 1080`) wraps `cairo-ae-street Map` precomp with Collapse Transformations on, cover-scaled, with `Attribution` text in bottom-right and shy location nulls including `Origin – Tahrir Square`.
     - Inside `cairo-ae-street Map`: `Map Controls` at top; scrubbing `Draw-on %` + `Stagger %` sweeps roads outward from Tahrir Square (Risk 4: check preview responsiveness); changing `Arterial color` recolors surface, bridges, and tunnels together; bridges sit above surface roads; place names are editable AE text layers with no duplicates in picture passes.

- [ ] **Step 3: Verify `Add to open project` (`per-type`, with Borders/Rivers/Rail) & `Satellite imagery only`**

1. Export a second crop (`cairo-ae-type`) with `Add to open project`, `One layer per road type`, and Rivers + Rail checked; confirm it builds into Project folder `Map Maker – cairo-ae-type` without overwriting or saving the open project, and rail has dashed `Hatching` stroke above `Road`.
2. Export a `Satellite imagery only` AE project; confirm satellite plate + clean comp with no errors.
3. Re-export `cairo-ae-street` to the same path; confirm `cairo-ae-street (After Effects 2)` is allocated without modifying the first folder.

- [ ] **Step 4: Run final automated check**

Run: `npm run typecheck` and `npx vitest run --maxWorkers=4`
Expected: typecheck clean, all tests passing.
