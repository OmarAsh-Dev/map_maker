# Search, Road Widths and Selection Shortcuts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add place search that glides the map to a result, a per-road-type width multiplier, and Photoshop-style modifier keys for the crop selection.

**Architecture:** Search: a small Photon client (`lib/placeSearch.ts`) plus a `PlaceSearch` overlay that drives the MapLibre camera. Road width: a new `widthScale` field in the existing `CategoryPatch`/`CategoryState` path in `styleMap.ts`. It stores each layer's original `line-width` in layer metadata and reuses the zoom-aware scaling from `scaleStyle.ts`. Shortcuts: the crop rectangle math moves into a pure `lib/cropGeometry.ts` that takes modifier state; `CropOverlay` feeds it from pointer and key events. Main process: remove the window menu so Alt doesn't open it.

**Tech Stack:** React 19 + TypeScript, zustand, MapLibre GL JS, Electron, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-13-search-widths-shortcuts-design.md`

## Global Constraints

- No new dependencies. Photon is called with plain `fetch`.
- No API key or account for search. Endpoint: `https://photon.komoot.io/api/`.
- Width multiplier range **0.25–4**, default **1**, slider step **0.05**. Slider shown only for `road` and `road.*` categories.
- Search: query only at **≥ 3** characters, debounce **300 ms**, **6** results, glide duration **2000 ms**.
- Tests: vitest, `// @vitest-environment jsdom` header on DOM tests, colocated `*.test.ts(x)`.
- Commands: `npm test`, `npm run typecheck`. Both must pass at the end of every task.

## Review Focus

1. **Out-of-order search responses.** When you type "Cai" then "Cairo" quickly, the "Cai" results must not replace "Cairo" if they arrive later. Pinned in Task 4 (abort plus last-request-wins test).
2. **Moving the width slider repeatedly never compounds.** 2× then 0.5× must give 0.5× of the original, not 1×. Pinned in Task 1.
3. **Old presets without width metadata** must load at 1× and stay unchanged until the slider is touched. Pinned in Task 1.
4. **Dragging up or left with Shift or Alt** must anchor the rectangle the same way as dragging down-right. Pinned in Task 5.
5. **Non-Latin queries (Arabic place names)** must be URL-encoded and return results. Pinned in Task 3 (URL test).

---

### Task 1: Width multiplier in the style engine

**Files:**
- Modify: `src/renderer/src/lib/scaleStyle.ts` (export the private `scaleValue` as `scalePxValue`; keep internal callers)
- Modify: `src/renderer/src/lib/styleMap.ts` (`CategoryPatch`, `CategoryState`, `applyCategoryPatch`, `readCategory`)
- Test: `src/renderer/src/lib/styleMap.test.ts`, `src/renderer/src/lib/scaleStyle.test.ts`

**Interfaces:**
- Produces: `export function scalePxValue(value: unknown, factor: number): unknown` in `scaleStyle.ts`
- Produces: `CategoryPatch.widthScale?: number`; `CategoryState.widthScale: Val<number>`; `CategoryState.canSetWidth: boolean`
- Produces: metadata keys `'map-maker:width-base'` (original `line-width`, any JSON value) and `'map-maker:width-scale'` (number)

- [ ] **Step 1: Write the failing tests** in `styleMap.test.ts` (build fixtures the same way the existing tests in that file do; a road child category with one fill line layer and one casing line layer):
  - `scales road line widths by widthScale, keeping zoom stops`: the fill layer has `line-width: ['interpolate', ['linear'], ['zoom'], 5, 1, 18, 10]` and the casing has `line-width: 3`. After `{ widthScale: 2 }`, the fill is `['interpolate', ['linear'], ['zoom'], 5, 2, 18, 20]` and the casing is `6`.
  - `does not compound repeated width changes`: apply `{ widthScale: 2 }` then `{ widthScale: 0.5 }`. The casing is `1.5`.
  - `restores the original width at 1x`: apply `2` then `1`. `line-width` deep-equals the original, and both metadata keys are gone.
  - `clamps widthScale to 0.25–4`: `{ widthScale: 10 }` gives casing `12`; `{ widthScale: 0 }` gives casing `0.75`.
  - `reads widthScale`: an untouched style reads `widthScale: 1` and `canSetWidth: true`. After `2` it reads `2`. If two children differ, the parent `road` reads `'mixed'`. A category with no line layers reads `canSetWidth: false`.
  - `treats a missing line-width as 1`: a line layer without `line-width` gets `2` at `widthScale: 2`.
- [ ] **Step 2: Run the tests:** `npx vitest run src/renderer/src/lib/styleMap.test.ts`. Expected: FAIL (`widthScale` unknown or values not equal).
- [ ] **Step 3: Implement.** In `applyCategoryPatch`, when `patch.widthScale !== undefined`: clamp it. Then, for every `geometry` layer with `type === 'line'`: read the base (metadata `width-base` if present, else current `paint['line-width'] ?? 1`, saving it to metadata). If the scale is 1, set `line-width` back to the base and delete both metadata keys. Otherwise set `line-width` to `scalePxValue(base, scale)` and store the scale. In `readCategory`, read `widthScale` with `singleVal` over line geometry layers (default 1) and set `canSetWidth = lineLayers.length > 0`.
- [ ] **Step 4: Add the export-composition test** to `scaleStyle.test.ts`: `export scaling multiplies an already width-scaled layer`. A layer with `line-width: 6` (from 3 × 2) gives `12` through `scaleStyleForExport(style, 2)`.
- [ ] **Step 5: Run** `npx vitest run src/renderer/src/lib` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit:** `feat: road width multiplier in the style engine`

### Task 2: Width slider in the sidebar

**Files:**
- Modify: `src/renderer/src/components/sidebar/CategoryDetailPanel.tsx`
- Test: `src/renderer/src/components/sidebar/CategoryDetailPanel.test.tsx`

**Interfaces:**
- Consumes: `CategoryState.widthScale`, `CategoryState.canSetWidth`, `patchCategory(id, { widthScale })` (Task 1)

- [ ] **Step 1: Write the failing tests:**
  - `shows a Width slider for road categories`: select `road.minor` and get the slider by its label `Road width`. Its attributes are `min=0.25`, `max=4`, `step=0.05`, and the readout says `1.00×`.
  - `changing Width patches widthScale`: change the slider to `2`. The store's style reads `widthScale: 2` for that category, and the readout says `2.00×`.
  - `Reset sets width back to 1`: after `2`, click the `Reset road width` button. It reads `1`.
  - `mixed widths show Mixed`: with `road` selected and children at different widths, the panel shows `Mixed`.
  - `no Width slider for water`: select `water`. There is no element labelled `Road width`.
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/sidebar/CategoryDetailPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** a `WidthField` next to `OpacityField`, with the same row layout as the existing slider rows. Render it in the geometry section only when `selectedId === 'road' || selectedId.startsWith('road.')` and `state.canSetWidth`.
- [ ] **Step 4: Run** the test file and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: road width slider`

### Task 3: Photon place-search client

**Files:**
- Create: `src/renderer/src/lib/placeSearch.ts`
- Test: `src/renderer/src/lib/placeSearch.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const PHOTON_URL = 'https://photon.komoot.io/api/'
  export interface PlaceResult {
    id: string                 // `${osm_type}${osm_id}`
    name: string
    detail: string             // city, state, country (deduped, name excluded), joined by ', '
    center: [number, number]   // [lng, lat]
    extent: [number, number, number, number] | null  // Photon order: [west, north, east, south]
    type: string               // Photon properties.type, e.g. 'city', 'street', 'house'
  }
  export type CameraTarget =
    | { kind: 'bounds'; bounds: [[number, number], [number, number]] } // [[west, south], [east, north]]
    | { kind: 'center'; center: [number, number]; zoom: number }
  export function buildPhotonUrl(query: string, limit?: number): string   // limit defaults to 6
  export function parsePhotonResponse(json: unknown): PlaceResult[]
  export function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceResult[]> // rejects on network or non-2xx
  export function cameraTargetFor(place: PlaceResult): CameraTarget
  ```
- Zoom when there is no usable extent: `house` 17, `street` 16, `locality` / `district` 14, `city` 12, `county` 9, `state` 7, `country` 5, anything else 13. An extent with zero width or height counts as no extent.
- Don't send a `lang` parameter. Photon then returns local names, which is right for an Arabic or other non-Latin query.

- [ ] **Step 1: Write the failing tests:**
  - `buildPhotonUrl encodes the query`: `buildPhotonUrl('القاهرة')` starts with `PHOTON_URL`, has `q` equal to `'القاهرة'` when read back with `new URL(...).searchParams.get('q')`, `limit` equal to `'6'`, and no `lang`.
  - `parsePhotonResponse maps features`: a FeatureCollection with one feature (`geometry.coordinates [31.2357, 30.0444]`, properties `{ osm_type: 'R', osm_id: 5466227, name: 'Cairo', state: 'Cairo', country: 'Egypt', type: 'city', extent: [31.1, 30.2, 31.4, 29.9] }`) gives `{ id: 'R5466227', name: 'Cairo', detail: 'Egypt', center: [31.2357, 30.0444], extent: [31.1, 30.2, 31.4, 29.9], type: 'city' }`. `state` equals `name`, so it's dropped.
  - `parsePhotonResponse ignores malformed input`: `null`, `{}` and a feature without coordinates all give `[]` or skip that feature.
  - `cameraTargetFor uses the extent as bounds`: the Cairo result above gives `{ kind: 'bounds', bounds: [[31.1, 29.9], [31.4, 30.2]] }`.
  - `cameraTargetFor falls back to type zoom`: a `street` with `extent: null` gives `{ kind: 'center', center, zoom: 16 }`; an unknown type gives `13`; a zero-width extent counts as none.
  - `searchPlaces rejects on HTTP error`: stub `fetch` with `vi.stubGlobal` to return `{ ok: false, status: 500 }`. The call rejects.
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/placeSearch.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `placeSearch.ts` to the interfaces above.
- [ ] **Step 4: Run** the test file and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: Photon place-search client`

### Task 4: Search box overlay

**Files:**
- Create: `src/renderer/src/components/PlaceSearch.tsx`
- Modify: `src/renderer/src/App.tsx` (mount it inside the map's `relative` container at `absolute left-4 top-4 z-30`, next to the existing top-right controls)
- Test: `src/renderer/src/components/PlaceSearch.test.tsx`

**Interfaces:**
- Consumes: `searchPlaces`, `cameraTargetFor` (Task 3), and `useExportStore(s => s.mapInstance)`
- Produces: `export default function PlaceSearch(): JSX.Element`, an input with `aria-label="Search a place"` and a `role="listbox"` of `role="option"` results
- Camera calls: `map.fitBounds(bounds, { padding: 60, duration: 2000, maxZoom: 17 })` or `map.flyTo({ center, zoom, duration: 2000 })`

- [ ] **Step 1: Write the failing tests** (mock `../lib/placeSearch` with `vi.mock`, use fake timers, and use a fake map with `fitBounds` and `flyTo` as `vi.fn()`):
  - `does not search under 3 characters`: type `Ca` and advance 300 ms. `searchPlaces` isn't called.
  - `debounces typing`: type `Cai`, wait 100 ms, then type `Cairo`, and advance 300 ms. `searchPlaces` is called once with `'Cairo'`.
  - `last request wins`: the first call's promise resolves after the second. Only the second call's results are shown, and the first call's `signal.aborted` is `true`.
  - `shows name and detail and glides on click`: clicking `Cairo` calls `fitBounds([[31.1, 29.9], [31.4, 30.2]], { padding: 60, duration: 2000, maxZoom: 17 })`, closes the list, and sets the input to `Cairo`.
  - `keyboard pick`: ArrowDown twice then Enter picks the second result and calls `flyTo` for a center target.
  - `Escape clears and closes`: the input value becomes `''` and there's no listbox.
  - `network failure shows Search unavailable`: when `searchPlaces` rejects, the listbox shows the text `Search unavailable`. An abort rejection (`AbortError`) shows nothing.
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/PlaceSearch.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `PlaceSearch.tsx`, styled like the existing overlay controls, then mount it in `App.tsx`.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: place search that glides the map`

### Task 5: Modifier-aware crop geometry

**Files:**
- Create: `src/renderer/src/lib/cropGeometry.ts` (move `ScreenRect`, `HandleDir`, `DragState` and `computeDragRect` here from `CropOverlay.tsx`)
- Test: `src/renderer/src/lib/cropGeometry.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Point { x: number; y: number }
  export interface ScreenRect { x: number; y: number; width: number; height: number }
  export type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
  export type DragState =
    | { mode: 'draw'; start: Point }
    | { mode: 'move'; start: Point; initialRect: ScreenRect }
    | { mode: 'resize'; dir: HandleDir; initialRect: ScreenRect }
  export interface DragModifiers { alt: boolean; shift: boolean; lockedRatio: number | null } // ratio = width / height
  export const NO_MODIFIERS: DragModifiers
  export function computeDragRect(state: DragState, point: Point, mods: DragModifiers): ScreenRect
  export function translateDrawStart(state: Extract<DragState, { mode: 'draw' }>, delta: Point): Extract<DragState, { mode: 'draw' }>
  ```
- **Ratio rule (Shift):** the ratio is `lockedRatio ?? 1` when drawing, and `lockedRatio ?? initialRect.width / initialRect.height` when resizing. Grow the smaller side until it matches; never shrink. Corners stay anchored to the start or opposite corner, in the drag direction. For edge handles (`n`, `s`, `e`, `w`), the side set by the ratio is centered on the initial rectangle's center line.
- **Alt rule:** when drawing, `start` is the center. When resizing, the initial rectangle's center stays fixed and the dragged side mirrors.
- `move` ignores modifiers.

- [ ] **Step 1: Write the failing tests** (exact values):
  - draw, no mods: start (10,10), point (50,30) → `{10,10,40,20}`
  - draw, alt: start (100,100), point (130,120) → `{70,80,60,40}`
  - draw, shift: start (10,10), point (50,30) → `{10,10,40,40}`
  - draw, shift, up-left: start (100,100), point (60,90) → `{60,60,40,40}`
  - draw, shift, locked 16/9: start (0,0), point (160,10) → `{0,0,160,90}`; point (10,90) → `{0,0,160,90}`
  - draw, alt+shift: start (100,100), point (120,110) → `{80,80,40,40}`
  - resize `se`, no mods: initial `{0,0,100,50}`, point (120,70) → `{0,0,120,70}`
  - resize `se`, alt: same input → `{-20,-20,140,90}`
  - resize `se`, shift: same input (ratio 2) → `{0,0,140,70}`
  - resize `e`, shift: initial `{0,0,100,50}`, point (200,25) → `{0,-25,200,100}`
  - resize `e`, alt: initial `{0,0,100,50}`, point (150,25) → `{-50,0,200,50}`
  - move ignores mods: `{ mode: 'move', start: (0,0), initialRect: {10,10,20,20} }` at point (5,5) with alt+shift → `{15,15,20,20}`
  - translateDrawStart: start (10,10), delta (5,−3) → start (15,7)
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/cropGeometry.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `cropGeometry.ts`. With `NO_MODIFIERS`, the no-mods behaviour must match the current `computeDragRect` exactly.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: modifier-aware crop geometry`

### Task 6: Shortcuts in the crop overlay

**Files:**
- Modify: `src/renderer/src/components/CropOverlay.tsx` (import from `lib/cropGeometry`; delete the moved local copies)
- Test: `src/renderer/src/components/CropOverlay.test.tsx` (use the existing fake map: 1° = 100 px around (500,500))

**Interfaces:**
- Consumes: `computeDragRect`, `translateDrawStart`, `DragModifiers` (Task 5), and `useExportStore(s => s.aspectRatio)` with `ASPECT_RATIO_PRESETS` for `lockedRatio`

Behaviour: on every pointer move and pointer up, build `DragModifiers` from `event.altKey` / `event.shiftKey` and the locked ratio, so pressing or releasing a key mid-drag updates live. While a drag is active, register `keydown`/`keyup` listeners on `window`:
- **Space**: `preventDefault`; while held during `draw`, each pointer move shifts `start` by the pointer delta (`translateDrawStart`).
- **Escape**: end the drag without committing (`clearDrag`, release pointer capture). The saved crop stays as it was.
- Remove the listeners when the drag ends.

- [ ] **Step 1: Write the failing tests:**
  - `Shift while drawing makes a square`: pointerDown (500,500), then pointerMove and pointerUp at (540,520) with `shiftKey: true`. `cropBounds` is `{ west: 0, north: 0, east: 0.4, south: -0.4 }`.
  - `Alt while drawing grows from the center`: down (500,500), up (530,520) with `altKey: true` → `{ west: -0.3, north: 0.2, east: 0.3, south: -0.2 }`.
  - `releasing Shift mid-drag goes back to free`: move with `shiftKey: true`, then up at (540,520) with `shiftKey: false` → `{ west: 0, north: 0, east: 0.4, south: -0.2 }`.
  - `Escape cancels the drag and keeps the previous crop`: with a saved crop, start a resize, press `Escape` on `window`, then pointerUp. `cropBounds` is unchanged and `crop-rect` shows the saved rectangle.
  - `Space moves the rectangle being drawn`: down (500,500), move (540,520), keydown Space, move (560,530), keyup Space, up (560,530) → `{ west: 0.2, north: -0.1, east: 0.6, south: -0.3 }`.
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/CropOverlay.test.tsx`. Expected: the new tests FAIL and the old ones PASS.
- [ ] **Step 3: Implement** the behaviour above.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: Photoshop-style crop shortcuts`

### Task 7: Keep Alt from opening the window menu

**Files:**
- Modify: `src/main/index.ts` (`createWindow`)

- [ ] **Step 1: Implement.** Call `mainWindow.removeMenu()` after the window is created, and drop `autoHideMenuBar`. Removing the menu also removes Electron's default DevTools shortcut, so in development only (`!app.isPackaged`) add a `webContents.on('before-input-event')` handler that toggles DevTools on `F12`.
- [ ] **Step 2: Verify** with `npm run typecheck` and `npm test`. Expected: PASS.
- [ ] **Step 3: Manual check** with `npm run dev`. Press and release Alt over the map: no menu appears and focus stays. Alt-drag a crop: it grows from the center. F12 opens DevTools in dev.
- [ ] **Step 4: Commit:** `fix: remove window menu so Alt works for crop shortcuts`

### Task 8: End-to-end check

- [ ] **Step 1:** `npm test` and `npm run typecheck`. Expected: all PASS.
- [ ] **Step 2:** `npm run dev` and check each feature by hand:
  - Search `Cairo` and pick Cairo, Egypt: the map glides for about 2 s and frames the city.
  - Search a street: the map zooms close.
  - Set Highway to 3×: highways thicken and keep their outlines.
  - Save a preset, reload it: the width is kept.
  - Export a 4K PNG: the highways are thick in the output.
  - Crop shortcuts: Shift, Alt, Space and Esc all behave as in Task 6.
- [ ] **Step 3:** Fix anything found, re-run Step 1, and commit.
