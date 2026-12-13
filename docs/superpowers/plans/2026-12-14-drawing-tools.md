# Drawing Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users draw text, pins, lines, polygons, rectangles, circles and road-following routes on the map, edit them with undo, save them with the map area, and get them in every export (flat PNG, layered PSD in a "Drawings" folder or as separate layers, PNG folder).

**Architecture:** Drawings live in a new zustand store as plain lng/lat data. One pure module turns a drawing into a GeoJSON source plus MapLibre layers; the screen syncs those layers onto the live map, and exports add them to the export style with `withDrawings`, so screen and export use identical specs. Editing is map-event driven (click, move) with React handles drawn over the map like the crop overlay. Exports add one mask pass per drawing (rendering only the chunks it touches), and both PSD writers gain layer folders.

**Tech Stack:** Electron, React 19, TypeScript, zustand, MapLibre GL, ag-psd, sharp, vitest + Testing Library (jsdom per file).

**Spec:** `docs/superpowers/specs/2026-12-14-drawing-tools-design.md`

## Global Constraints

- No new dependencies and no new top-level folders (AGENTS.md). Routing is our own code.
- No API keys or online services; tiles stay OpenFreeMap.
- Tests are colocated `*.test.ts(x)`; UI tests start with `// @vitest-environment jsdom`.
- Drawings never enter `useMapStore.style` or any preset; they exist only in `useDrawingStore` and as runtime layers.
- Drawing layer and source ids start with `map-maker-drawing:`; every drawing layer carries `metadata['map-maker:drawing'] = <drawing id>`.
- Sizes are **visible** px: style px = visible px × `sizeScale`, where `sizeScale = 2 ** previewDetailLevel` on screen and in exports.
- Default style: accent `#e11d48`, stroke width 3, fill opacity 0.25, white halo, halo width 2, text size 16, pin size 1.
- Tool keys: V Select, T Text, P Pin, L Line, G Polygon, R Rectangle, C Circle, U Route; Esc → Select.
- Undo history: drawings only, last 100 steps. Ctrl+Z undo; Ctrl+Y and Ctrl+Shift+Z redo.
- Default names: "Text 1", "Pin 1", "Line 1", "Area 1", "Rectangle 1", "Circle 1", "Route 1" (number = 1 + highest existing number for that kind). Text drawings show their text as name until renamed.
- Copy (exact): open-area prompt "Replace your current drawings?"; Route disabled tooltip "Routes need a map basemap"; unroutable warning "1 leg isn't on roads: zoom out or pan to load the area between stops" ("N legs aren't on roads: …" for N > 1); export option label "Drawings" with choices "In a \"Drawings\" folder" and "As separate layers"; PSD folder name "Drawings"; PNG subfolder `Drawings/`; separate-layer PNG prefix `Drawing - `.
- Full test runs: `npx vitest run --maxWorkers=6` (full runs flake on 5 s timeouts under load otherwise).

## Review Focus

1. A drawing that crosses chunk edges or sits on the crop edge: its layer must be continuous and positioned exactly as in the flat export (Task 12 test: culled vs unculled chunk sets for a drawing spanning two chunks).
2. Two drawings with the same name, or a drawing named like a map group ("Water"): export keys must stay unique and the PSD must show both under their own names (Task 12 test).
3. Undo after a drag: one drag (move or reshape) is one undo step, not one per mouse move (Task 3 test).
4. Opening an old `.mapmaker.json` with no `drawings` field, and a file with a malformed drawing: the first opens with no drawings, the second is rejected with a clear error and nothing changes (Task 11 tests).
5. Delete/Backspace and tool keys typed into the text box, the rename field or the search box must not delete drawings or switch tools (Task 9 test).

---

### Task 1: Drawing model and geometry

**Files:**
- Create: `src/renderer/src/lib/drawings/model.ts`, `src/renderer/src/lib/drawings/geometry.ts`
- Test: `src/renderer/src/lib/drawings/model.test.ts`, `src/renderer/src/lib/drawings/geometry.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type LngLat = [number, number]
  type DrawingKind = 'text' | 'pin' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'route'
  type Dash = 'none' | 'dashed' | 'dotted'
  type FontWeight = 'regular' | 'bold' | 'italic'
  type PinShape = 'pin' | 'dot' | 'ring' | 'square'
  interface TextStyle { font: FontWeight; size: number; color: string; haloColor: string; haloWidth: number; opacity: number }
  interface StrokeStyle { color: string; width: number; dash: Dash; opacity: number; arrow: boolean }
  interface AreaStyle { fillColor: string; fillOpacity: number; strokeColor: string; strokeWidth: number; dash: Dash }
  interface PinStyle { shape: PinShape; color: string; size: number; label: TextStyle }
  interface RouteLeg { routed: boolean }
  type Drawing = { id: string; name: string; named: boolean; hidden: boolean } & (
    | { kind: 'text'; at: LngLat; text: string; style: TextStyle }
    | { kind: 'pin'; at: LngLat; label: string; style: PinStyle }
    | { kind: 'line'; points: LngLat[]; style: StrokeStyle }
    | { kind: 'polygon'; points: LngLat[]; style: AreaStyle }
    | { kind: 'rectangle'; corners: [LngLat, LngLat]; style: AreaStyle }
    | { kind: 'circle'; center: LngLat; radiiM: [number, number]; style: AreaStyle }
    | { kind: 'route'; stops: LngLat[]; path: LngLat[]; legs: RouteLeg[]; style: StrokeStyle })
  ```
  `named` is true once the user renames (text drawings then stop following their text).
- `DEFAULT_TEXT_STYLE`, `DEFAULT_STROKE_STYLE`, `DEFAULT_AREA_STYLE`, `DEFAULT_PIN_STYLE` (values from Global Constraints; `arrow: false`, `dash: 'none'`, `opacity: 1`, pin shape `'pin'`).
- `nextDrawingName(kind: DrawingKind, existing: Drawing[]): string`
- `displayName(d: Drawing): string` (text drawings with `named === false` → their text, trimmed, or "Text" when empty)
- `validateDrawings(value: unknown): asserts value is Drawing[]` — throws `Error('Invalid drawing data.')` on any malformed entry (unknown kind, non-finite coordinates, lat outside ±90, fewer than 2 line/route points or 3 polygon points, missing style fields, duplicate ids).
- `geometry.ts`: `circleRing(center: LngLat, radiiM: [number, number], segments = 64): LngLat[]` (closed ring, first = last), `rectangleRing(corners: [LngLat, LngLat]): LngLat[]` (closed, 5 points), `drawingBounds(d: Drawing): [west, south, east, north]`, `areaRing(d): LngLat[]` for polygon/rectangle/circle (closed).

- [ ] **Step 1: Write the failing tests**

```ts
// model.test.ts
it('numbers names per kind from the highest existing', () => {
  const existing = [line('Line 1'), line('Line 4'), poly('Area 2')]
  expect(nextDrawingName('line', existing)).toBe('Line 5')
  expect(nextDrawingName('polygon', existing)).toBe('Area 3')
  expect(nextDrawingName('circle', existing)).toBe('Circle 1')
})
it('shows a text drawing by its text until renamed', () => {
  expect(displayName(text({ text: ' Nile ', named: false, name: 'Text 1' }))).toBe('Nile')
  expect(displayName(text({ text: 'Nile', named: true, name: 'River' }))).toBe('River')
})
it('rejects malformed drawings', () => {
  expect(() => validateDrawings([{ ...line('Line 1'), points: [[0, 0]] }])).toThrow('Invalid drawing data.')
  expect(() => validateDrawings([{ ...pin(), at: [0, 95] }])).toThrow('Invalid drawing data.')
  expect(() => validateDrawings([line('a'), { ...line('b'), id: lineId }])).toThrow('Invalid drawing data.')
  expect(() => validateDrawings([line('Line 1'), pin(), text({})])).not.toThrow()
})
// geometry.test.ts
it('makes a closed circle ring with the given ground radius', () => {
  const ring = circleRing([31.2357, 30.0444], [1000, 1000], 64)
  expect(ring).toHaveLength(65); expect(ring[64]).toEqual(ring[0])
  for (const p of ring) expect(haversineM([31.2357, 30.0444], p)).toBeCloseTo(1000, -1)
})
it('makes a closed rectangle from two corners in any order', () => {
  expect(rectangleRing([[2, 1], [0, 3]])).toEqual([[0, 3], [2, 3], [2, 1], [0, 1], [0, 3]])
})
it('bounds a route by its path, not just its stops', () => {
  expect(drawingBounds(route({ stops: [[0, 0], [1, 1]], path: [[0, 0], [2, -1], [1, 1]] }))).toEqual([0, -1, 2, 1])
})
```
(`line`, `poly`, `pin`, `text`, `route` are small local factories in the test files; `haversineM` is a local test helper.)

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings` — Expected: FAIL (modules not found).
- [ ] **Step 3: Implement** `model.ts` and `geometry.ts`. Circle points: offset by radius in metres along bearing using an equirectangular approximation scaled by `cos(lat)` (accurate to well under 1 % at city scale).
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/renderer/src/lib/drawings && git commit -m "feat: drawing model and geometry"`

### Task 2: Layer specs, `withDrawings` and pin images

**Files:**
- Create: `src/renderer/src/lib/drawings/layers.ts`, `src/renderer/src/lib/drawings/images.ts`
- Modify: `src/renderer/src/lib/layerMapBuilder.ts` (skip drawing layers), `src/renderer/src/lib/chunkRenderer.ts` (register images on the export map)
- Test: `src/renderer/src/lib/drawings/layers.test.ts`, `src/renderer/src/lib/drawings/images.test.ts`, `layerMapBuilder.test.ts`

**Interfaces:**
- Consumes: Task 1 types, `areaRing`, `displayName`.
- Produces:
  - `DRAWING_META = 'map-maker:drawing'`; `drawingSourceId(id) = 'map-maker-drawing:' + id`; `isDrawingLayer(layer: { metadata?: unknown }): boolean`; `drawingIdOf(layer): string | null`.
  - `drawingSourceData(d: Drawing): GeoJSON.FeatureCollection` — main feature `properties.role = 'main'`; lines/routes with `style.arrow` add a Point at the last vertex with `role: 'arrow', bearing: <deg of last segment>`; routes add unrouted legs as separate LineStrings `role: 'gap'` (and routed path parts as `role: 'main'`); pins carry `label`; text carries `text`.
  - `drawingLayers(d: Drawing, sizeScale: number): LayerSpecification[]` — ids `map-maker-drawing:<id>:<part>`, parts: `fill`, `line`, `gap`, `arrow`, `icon`, `text`. Text/icon layers set `text-allow-overlap`, `text-ignore-placement`, `icon-allow-overlap`, `icon-ignore-placement` true. Fonts: regular → `['Noto Sans Regular']`, bold → `['Noto Sans Bold']`, italic → `['Noto Sans Italic']`. Dash arrays: dashed `[2, 2]`, dotted `[0.1, 2]` with `line-cap: 'round'`. `gap` layer: dashed `[2, 2]`, same color, opacity × 0.6. All px values (`line-width`, `text-size`, `text-halo-width`, `icon-size`) × `sizeScale`. Hidden drawings return `[]`.
  - `withDrawings(style: StyleSpecification, drawings: Drawing[], sizeScale: number): StyleSpecification` — new style with one source per visible drawing and its layers appended **after** all style layers, list index 0 = topmost (so iterate the list in reverse). Does not mutate input. Requires `style.glyphs` for text; if absent, text/label layers are omitted.
  - `images.ts`: `PIN_IMAGE_IDS: Record<PinShape, string>` (`map-maker-pin-pin`, …), `ARROW_IMAGE_ID = 'map-maker-arrow'`, `drawingImage(id: string): { width: number; height: number; data: Uint8Array } | null` (RGBA, white shape with alpha, 64×64, pure math — no canvas), `registerDrawingImages(map: Pick<Map, 'on' | 'hasImage' | 'addImage'>): void` — adds a `styleimagemissing` listener that adds `drawingImage(id)` with `{ sdf: true, pixelRatio: 2 }` for known ids.

- [ ] **Step 1: Write the failing tests**

```ts
it('builds fill and stroke layers for an area scaled by sizeScale', () => {
  const layers = drawingLayers(polygonDrawing({ id: 'a', style: { ...DEFAULT_AREA_STYLE, strokeWidth: 3, dash: 'dashed' } }), 2)
  expect(layers.map((l) => l.id)).toEqual(['map-maker-drawing:a:fill', 'map-maker-drawing:a:line'])
  expect(layers[1].paint).toMatchObject({ 'line-width': 6, 'line-dasharray': [2, 2] })
  expect(layers.every((l) => l.metadata?.['map-maker:drawing'] === 'a')).toBe(true)
})
it('puts the first list item on top and skips hidden drawings', () => {
  const style = withDrawings(baseStyle, [pin({ id: 'top' }), line({ id: 'mid' }), line({ id: 'off', hidden: true })], 1)
  const ids = style.layers.map((l) => l.id)
  expect(ids.slice(0, baseStyle.layers.length)).toEqual(baseStyle.layers.map((l) => l.id))
  expect(ids.indexOf('map-maker-drawing:mid:line')).toBeLessThan(ids.indexOf('map-maker-drawing:top:icon'))
  expect(ids.some((id) => id.includes(':off:'))).toBe(false)
  expect(baseStyle.layers.some((l) => isDrawingLayer(l))).toBe(false) // input untouched
})
it('adds an arrow point rotated to the last segment', () => {
  const data = drawingSourceData(line({ points: [[0, 0], [1, 0]], style: { ...DEFAULT_STROKE_STYLE, arrow: true } }))
  expect(data.features[1].properties).toMatchObject({ role: 'arrow', bearing: 90 })
})
it('draws unrouted route legs as gap features', () => {
  const data = drawingSourceData(routeDrawing({ stops: [[0, 0], [1, 0], [2, 0]], legs: [{ routed: true }, { routed: false }], path: [[0, 0], [0.5, 0.1], [1, 0], [2, 0]] }))
  expect(data.features.filter((f) => f.properties.role === 'gap')).toHaveLength(1)
})
it('drawingImage returns a 64x64 opaque-centered shape for every pin', () => {
  for (const id of Object.values(PIN_IMAGE_IDS)) {
    const img = drawingImage(id)!; expect(img.width).toBe(64); expect(img.data[(32 * 64 + 32) * 4 + 3]).toBeGreaterThan(0)
  }
  expect(drawingImage('nope')).toBeNull()
})
// layerMapBuilder.test.ts
it('ignores drawing layers', () => { /* style with a 'map-maker-drawing:x:line' layer → not in any category */ })
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings src/renderer/src/lib/layerMapBuilder.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `layers.ts`, `images.ts`; in `layerMapBuilder.ts` skip layers where `isDrawingLayer`; in `ChunkRenderer.createMap` call `registerDrawingImages(map)` next to the existing sprite registration. The ring pin: ring of radius 26 px, width 8; pin: teardrop with point at bottom-center (anchor `bottom`); dot: filled circle r 20; square: 40×40.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: drawing layer specs and pin images"`

### Task 3: Drawing store with undo

**Files:**
- Create: `src/renderer/src/stores/drawingStore.ts`
- Test: `src/renderer/src/stores/drawingStore.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces `useDrawingStore` with:
  ```ts
  type Tool = 'select' | 'text' | 'pin' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'route'
  interface DrawingStore {
    drawings: Drawing[]            // index 0 = top
    selectedId: string | null
    tool: Tool
    sidebarTab: 'style' | 'draw'
    lastStyles: Partial<Record<DrawingKind, Drawing['style']>>
    revision: number; savedRevision: number   // dirty = revision !== savedRevision
    past: Drawing[][]; future: Drawing[][]
    setTool(tool: Tool): void              // non-select tool → sidebarTab 'draw'; also clears selection
    setSidebarTab(tab): void
    select(id: string | null): void        // non-null → sidebarTab 'draw'
    add(d: Drawing): void                  // inserts at top, selects it, records history, remembers style in lastStyles
    update(id: string, patch: Partial<Drawing>, opts?: { transient?: boolean }): void
    checkpoint(): void                     // pushes current drawings to past (gesture start)
    remove(id: string): void
    move(id: string, toIndex: number): void
    undo(): void; redo(): void
    replaceAll(drawings: Drawing[]): void  // on open: clears history, marks saved
    markSaved(): void
    isDirty(): boolean
  }
  ```
  Non-transient mutations push the previous `drawings` to `past` (cap 100, drop oldest), clear `future`, bump `revision`. Transient updates bump `revision` only. `undo` / `redo` keep `selectedId` only if that drawing still exists.

- [ ] **Step 1: Write the failing tests**

```ts
it('records one undo step per gesture', () => {
  s().add(line({ id: 'a', points: [[0, 0], [1, 1]] }))
  s().checkpoint()
  for (let i = 1; i <= 5; i++) s().update('a', { points: [[i, 0], [1, 1]] }, { transient: true })
  s().undo()
  expect(s().drawings[0].points).toEqual([[0, 0], [1, 1]])
  s().undo(); expect(s().drawings).toHaveLength(0)
  s().redo(); s().redo(); expect(s().drawings[0].points).toEqual([[5, 0], [1, 1]])
})
it('keeps at most 100 undo steps', () => {
  for (let i = 0; i < 120; i++) s().add(pin({ id: `p${i}` }))
  expect(s().past).toHaveLength(100)
})
it('switches the sidebar to Draw on tool pick or selection', () => {
  s().setSidebarTab('style'); s().setTool('line'); expect(s().sidebarTab).toBe('draw')
  s().setSidebarTab('style'); s().setTool('select'); expect(s().sidebarTab).toBe('style')
  s().add(pin({ id: 'p' })); s().setSidebarTab('style'); s().select('p'); expect(s().sidebarTab).toBe('draw')
})
it('tracks unsaved changes and clears history on replaceAll', () => {
  s().add(pin({ id: 'p' })); expect(s().isDirty()).toBe(true)
  s().markSaved(); expect(s().isDirty()).toBe(false)
  s().replaceAll([line({ id: 'l' })]); expect(s().past).toEqual([]); expect(s().isDirty()).toBe(false)
})
it('moves a drawing in the list', () => {
  s().add(pin({ id: 'a' })); s().add(pin({ id: 'b' })); s().move('a', 0)
  expect(s().drawings.map((d) => d.id)).toEqual(['a', 'b'])
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/stores/drawingStore.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the store.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: drawing store with undo"`

### Task 4: Show drawings on the map

**Files:**
- Create: `src/renderer/src/lib/drawings/syncDrawings.ts`, `src/renderer/src/components/drawing/DrawingLayers.tsx`
- Modify: `src/renderer/src/App.tsx` (mount `<DrawingLayers sizeScale={2 ** previewDetailLevel} />`), `src/renderer/src/components/MapCanvas.tsx` (call `registerDrawingImages(map)` beside `registerSpriteTint`)
- Test: `src/renderer/src/lib/drawings/syncDrawings.test.ts`

**Interfaces:**
- Consumes: Task 2 (`drawingSourceData`, `drawingLayers`, `isDrawingLayer`), Task 3 store, `useExportStore.mapInstance`.
- Produces: `syncDrawings(map: Map, drawings: Drawing[], sizeScale: number): void` — idempotent: removes drawing layers/sources not wanted, `setData` on existing sources, adds missing sources/layers, updates paint/layout of existing layers via `setPaintProperty`/`setLayoutProperty`, and `moveLayer`s so order matches `withDrawings`. No-op until `map.isStyleLoaded()`.
- `DrawingLayers` (renders nothing): subscribes to drawings and calls `syncDrawings` on change, on `mapInstance` change, and on the map's `styledata` event (style swaps drop runtime layers). Runs **after** `styleForRendering` because it only touches the live map.

- [ ] **Step 1: Write the failing test** with a fake map recording calls (`addSource`, `getSource().setData`, `addLayer`, `removeLayer`, `removeSource`, `moveLayer`, `getStyle().layers`):

```ts
it('adds, updates, reorders and removes drawing layers to match the list', () => {
  const map = fakeMap(baseStyle)
  syncDrawings(map, [pin({ id: 'p' }), line({ id: 'l' })], 1)
  expect(drawingLayerIds(map)).toEqual(withDrawingIds([pin({ id: 'p' }), line({ id: 'l' })]))
  syncDrawings(map, [line({ id: 'l', points: [[0, 0], [3, 3]] })], 1)
  expect(map.getSource('map-maker-drawing:l').setData).toHaveBeenCalled()
  expect(drawingLayerIds(map).some((id) => id.startsWith('map-maker-drawing:p:'))).toBe(false)
})
it('matches withDrawings layer order exactly', () => { /* three drawings, then reorder; compare ids to withDrawings(baseStyle, list, 1) */ })
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings/syncDrawings.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `syncDrawings.ts` and `DrawingLayers.tsx`; mount in App.
- [ ] **Step 4: Run** the test, then `npx vitest run src/renderer/src/App.test.tsx` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: show drawings on the map"`

### Task 5: Road graph

**Files:**
- Create: `src/renderer/src/lib/roadGraph.ts`
- Test: `src/renderer/src/lib/roadGraph.test.ts`

**Interfaces:**
- Produces (generic, units are the caller's):
  ```ts
  type Pt = [number, number]
  interface RoadGraph { nodes: Pt[]; adjacency: Map<number, { to: number; cost: number }[]> }
  buildRoadGraph(lines: Pt[][], tolerance: number, distance: (a: Pt, b: Pt) => number): RoadGraph
  nearestOnGraph(graph: RoadGraph, p: Pt, distance): { edgeFrom: number; edgeTo: number; point: Pt; t: number; dist: number } | null
  shortestPath(graph: RoadGraph, from: Pt, to: Pt, distance): { path: Pt[]; cost: number } | null   // snaps both ends with nearestOnGraph, A* with straight-line heuristic
  joinChains(lines: Pt[][], tolerance: number): Pt[][]   // for the later AE export: merges lines sharing endpoints into longest chains
  ```
  Snapping: every vertex is keyed to a grid of cell size `tolerance` (also checking the 8 neighbouring cells), so vertices within `tolerance` become one node; interior vertices are nodes too (intersections share vertices in OSM data).

- [ ] **Step 1: Write the failing tests**

```ts
const euclid = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
it('routes around a block instead of straight across', () => {
  // square block 0..10, a diagonal is not a road
  const g = buildRoadGraph([[[0, 0], [10, 0]], [[10, 0], [10, 10]], [[0, 0], [0, 10]], [[0, 10], [10, 10]]], 0.5, euclid)
  const r = shortestPath(g, [0, 0], [10, 10], euclid)!
  expect(r.cost).toBeCloseTo(20); expect(r.path[0]).toEqual([0, 0]); expect(r.path.at(-1)).toEqual([10, 10])
})
it('joins endpoints within tolerance (tile seams)', () => {
  const g = buildRoadGraph([[[0, 0], [5, 0]], [[5.3, 0.1], [10, 0]]], 0.5, euclid)
  expect(shortestPath(g, [0, 0], [10, 0], euclid)).not.toBeNull()
})
it('returns null when the ends are not connected', () => {
  const g = buildRoadGraph([[[0, 0], [1, 0]], [[5, 5], [6, 5]]], 0.1, euclid)
  expect(shortestPath(g, [0, 0], [6, 5], euclid)).toBeNull()
})
it('starts and ends mid-segment at the snapped points', () => {
  const g = buildRoadGraph([[[0, 0], [10, 0]]], 0.1, euclid)
  expect(shortestPath(g, [2, 1], [8, -1], euclid)!.path).toEqual([[2, 0], [8, 0]])
})
it('joins lines into chains', () => {
  expect(joinChains([[[0, 0], [1, 0]], [[1, 0], [2, 0]], [[5, 5], [6, 6]]], 0.01)).toHaveLength(2)
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/roadGraph.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with a binary-heap priority queue.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: generic road graph with shortest path"`

### Task 6: Route computation on map data

**Files:**
- Create: `src/renderer/src/lib/drawings/routing.ts`
- Test: `src/renderer/src/lib/drawings/routing.test.ts`

**Interfaces:**
- Consumes: Task 5; `isSatelliteImageryOnly` from `satelliteBasemaps.ts`.
- Produces:
  - `ROUTE_CLASSES` = motorway, trunk, primary, secondary, tertiary, minor, service, track, path, busway, raceway (exclude `rail`, `transit`, `ferry`, `aerialway` and `*_construction`).
  - `canRoute(style: StyleSpecification | null): boolean` — false for satellite-only, or when no source is `openmaptiles` vector with the `transportation` source layer used by any style layer.
  - `collectRoadLines(map: Pick<Map, 'querySourceFeatures'>): LngLat[][]` — `querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })`, filtered to `ROUTE_CLASSES`, LineString and MultiLineString flattened.
  - `routeStops(lines: LngLat[][], stops: LngLat[]): { path: LngLat[]; legs: RouteLeg[] }` — graph in metres (`haversineM`), tolerance 1 m; a leg is routed only if both stops are within 200 m of the network and a path exists; otherwise the leg is the straight segment, `routed: false`. Path = legs concatenated without duplicating shared stops. Snapped routed legs start/end at the stops themselves (add the stop → snapped point segment).
  - `unroutedMessage(legs: RouteLeg[]): string | null` — exact copy from Global Constraints.

- [ ] **Step 1: Write the failing tests**

```ts
it('routes each leg along roads and keeps a straight leg when off the network', () => {
  const r = routeStops(gridStreets(), [A, B, FAR_AWAY])
  expect(r.legs).toEqual([{ routed: true }, { routed: false }])
  expect(r.path[0]).toEqual(A); expect(r.path.at(-1)).toEqual(FAR_AWAY)
})
it('reports unrouted legs with the exact copy', () => {
  expect(unroutedMessage([{ routed: true }])).toBeNull()
  expect(unroutedMessage([{ routed: false }])).toBe("1 leg isn't on roads: zoom out or pan to load the area between stops")
  expect(unroutedMessage([{ routed: false }, { routed: false }])).toBe("2 legs aren't on roads: zoom out or pan to load the area between stops")
})
it('cannot route on satellite-only basemaps', () => { expect(canRoute(createSatelliteStyle(undefined, 'esri'))).toBe(false); expect(canRoute(libertyLikeStyle)).toBe(true) })
it('skips rail and ferry features', () => { /* fake querySourceFeatures returning class rail/ferry/primary → only primary collected */ })
```
(`gridStreets()` returns a small lng/lat street grid near Cairo; `A`, `B` lie on it; `FAR_AWAY` is 1 km off.)

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings/routing.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `routing.ts`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: route stops along roads"`

### Task 7: Toolbar, sidebar tabs and drawings list

**Files:**
- Create: `src/renderer/src/components/drawing/DrawingToolbar.tsx`, `src/renderer/src/components/sidebar/SidebarTabs.tsx`, `src/renderer/src/components/drawing/DrawingsPanel.tsx`
- Modify: `src/renderer/src/App.tsx` (tabs above the sidebar content; Style tab = today's content; Draw tab = `DrawingsPanel`; toolbar mounted in the map area at `absolute bottom-4 left-1/2 -translate-x-1/2 z-30`), `src/renderer/src/components/sidebar/FeatureTree.tsx` (clicking a category sets `sidebarTab: 'style'`)
- Test: `DrawingToolbar.test.tsx`, `SidebarTabs.test.tsx`, `DrawingsPanel.test.tsx`

**Interfaces:**
- Consumes: Task 3 store; `canRoute(useMapStore.style)`.
- Produces: toolbar buttons with `aria-label` = tool name ("Select", "Text", "Pin", "Line", "Polygon", "Rectangle", "Circle", "Route") and `aria-pressed`; Route button `disabled` with `title="Routes need a map basemap"` when `!canRoute`. Tool keys from Global Constraints, ignored when the event target is an input, textarea, select or contenteditable, or when Ctrl/Alt/Meta is held. Tabs: `role="tablist"` with tabs "Style" and "Draw".
- `DrawingsPanel`: list items (`role="option"`, `aria-selected`) with kind icon, `displayName`, eye button `aria-label="Hide <name>"` / `"Show <name>"`, route warning icon with `title = unroutedMessage(legs)`; double-click → inline rename input (Enter/blur commits with `named: true`, Esc cancels); native HTML drag-and-drop reorder calling `move`. Below the list: `<DrawingStylePanel />` (Task 8) for the selected drawing. Empty state: "Pick a tool below the map to start drawing."

- [ ] **Step 1: Write the failing tests**

```tsx
it('picks tools by button and key, and Esc returns to Select', async () => {
  render(<DrawingToolbar />)
  await user.click(screen.getByRole('button', { name: 'Line' })); expect(s().tool).toBe('line')
  await user.keyboard('g'); expect(s().tool).toBe('polygon')
  await user.keyboard('{Escape}'); expect(s().tool).toBe('select')
})
it('ignores tool keys typed in a text field', async () => { /* render an <input>, focus it, type 'l' → tool stays 'select' */ })
it('disables Route on satellite-only', () => { /* mapStore style = satellite → Route disabled with title "Routes need a map basemap" */ })
it('renames on double-click and hides with the eye', async () => {
  s().add(pin({ id: 'p', name: 'Pin 1' })); render(<DrawingsPanel />)
  await user.dblClick(screen.getByText('Pin 1')); await user.clear(screen.getByRole('textbox')); await user.type(screen.getByRole('textbox'), 'Cairo Tower{Enter}')
  expect(s().drawings[0]).toMatchObject({ name: 'Cairo Tower', named: true })
  await user.click(screen.getByRole('button', { name: 'Hide Cairo Tower' })); expect(s().drawings[0].hidden).toBe(true)
})
it('switches tabs: Style ↔ Draw', async () => { /* SidebarTabs reflects store; clicking Draw sets sidebarTab */ })
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/drawing src/renderer/src/components/sidebar/SidebarTabs.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the three components and wire them into App.
- [ ] **Step 4: Run** the same plus `npx vitest run src/renderer/src/App.test.tsx src/renderer/src/components/sidebar` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: drawing toolbar, sidebar tabs and drawings list"`

### Task 8: Style panel for the selected drawing

**Files:**
- Create: `src/renderer/src/components/sidebar/StyleFields.tsx` (move `ColorField` and `OpacityField` out of `CategoryDetailPanel.tsx`, exported unchanged), `src/renderer/src/components/drawing/DrawingStylePanel.tsx`
- Modify: `src/renderer/src/components/sidebar/CategoryDetailPanel.tsx` (import the moved fields)
- Test: `src/renderer/src/components/drawing/DrawingStylePanel.test.tsx`

**Interfaces:**
- Consumes: Task 3 (`update` with `transient` while a slider is dragged and `checkpoint` on pointer-down; color pickers commit on change), Task 1 styles.
- Produces controls per kind, each with an accessible label: text → "Text" (textarea), "Font" (Regular/Bold/Italic), "Size" (8–200), "Color", "Halo color", "Halo width" (0–10), "Opacity"; pin → "Shape", "Color", "Size" (0.5–4), "Label", plus the text controls for the label; line/route → "Color", "Width" (0.5–40), "Dashes" (None/Dashed/Dotted), "Opacity", "Arrowhead" (checkbox); polygon/rectangle/circle → "Fill color", "Fill opacity", "Stroke color", "Stroke width", "Dashes". A "Delete" button at the bottom.

- [ ] **Step 1: Write the failing tests**

```tsx
it('restyles a line and records one undo step per slider drag', async () => {
  s().add(line({ id: 'l' })); s().select('l'); render(<DrawingStylePanel />)
  const width = screen.getByLabelText('Width')
  fireEvent.pointerDown(width); fireEvent.change(width, { target: { value: '6' } }); fireEvent.change(width, { target: { value: '9' } }); fireEvent.pointerUp(width)
  expect(s().drawings[0].style.width).toBe(9); s().undo(); expect(s().drawings[0].style.width).toBe(3)
})
it('shows area controls for a circle and text controls for a pin label', () => { /* labels present per kind */ })
it('deletes the selected drawing', async () => { /* click Delete → drawings empty */ })
```
Also run the existing `CategoryDetailPanel.test.tsx` unchanged to prove the move broke nothing.

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/drawing/DrawingStylePanel.test.tsx src/renderer/src/components/sidebar/CategoryDetailPanel.test.tsx` — Expected: new tests FAIL, existing PASS.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: style panel for drawings"`

### Task 9: Drawing on the map

**Files:**
- Create: `src/renderer/src/lib/drawings/drafts.ts` (pure), `src/renderer/src/components/drawing/DrawingInteraction.tsx`
- Modify: `src/renderer/src/App.tsx` (mount with `sizeScale`), `src/renderer/src/stores/exportStore.ts` usage: entering crop mode calls `setTool('select')`; picking a drawing tool calls `setCropMode(false)`
- Test: `src/renderer/src/lib/drawings/drafts.test.ts`, `src/renderer/src/components/drawing/DrawingInteraction.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–3, 6; `computeDragRect` from `cropGeometry.ts` for rectangle and circle drags (same Shift/Alt rules; `lockedRatio: null`).
- Produces:
  - `drafts.ts`: `type Draft = { kind: 'line' | 'polygon' | 'route'; points: LngLat[] } | { kind: 'rectangle' | 'circle'; rect: ScreenRect }`; `addPoint(draft, p)`, `removeLastPoint(draft)`, `canFinish(draft): boolean` (line/route ≥ 2 points, polygon ≥ 3), `closesPolygon(draft, screenPoint, firstScreenPoint): boolean` (within 8 px), `rectToCorners(rect, unproject): [LngLat, LngLat]`, `rectToCircle(rect, unproject): { center; radiiM }` (radii = half width/height converted to metres at the center latitude).
  - `DrawingInteraction`: listens to map `click`, `dblclick`, `mousemove`, `mousedown/up`; while a drawing tool is active: `doubleClickZoom.disable()`, and for rectangle/circle `dragPan.disable()`; restores on tool change. Shows a dashed preview of the draft (a temporary source `map-maker-draft`, not saved, not exported). Text tool: a click places a positioned `<textarea aria-label="New text">` over the map; Enter (without Shift) or blur commits (empty text → nothing added), Esc cancels. Pin: click adds immediately. Route: each click adds a stop and calls `routeStops(collectRoadLines(map), stops)`; Enter finishes. New drawings use `lastStyles[kind] ?? default`, `nextDrawingName`, `crypto.randomUUID()`. After finishing, the tool stays active (to draw another); Esc → Select.

- [ ] **Step 1: Write the failing tests**

```ts
it('needs enough points to finish', () => {
  expect(canFinish({ kind: 'polygon', points: [[0, 0], [1, 0]] })).toBe(false)
  expect(canFinish({ kind: 'polygon', points: [[0, 0], [1, 0], [1, 1]] })).toBe(true)
})
it('makes a circle with radii in metres', () => {
  const c = rectToCircle({ x: 0, y: 0, w: 200, h: 200 }, linearUnproject)
  expect(c.radiiM[0]).toBeCloseTo(c.radiiM[1], 0)
})
```
```tsx
it('draws a line by clicks and Enter, as one undo step', async () => {
  s().setTool('line'); render(<DrawingInteraction sizeScale={1} />)
  map.fire('click', at(0, 0)); map.fire('click', at(1, 1)); await user.keyboard('{Enter}')
  expect(s().drawings).toHaveLength(1); expect(s().drawings[0]).toMatchObject({ kind: 'line', name: 'Line 1' })
  s().undo(); expect(s().drawings).toHaveLength(0)
})
it('closes a polygon by clicking the first point', () => { /* three clicks + click near first → polygon with 3 points */ })
it('places text with Enter and discards empty text', async () => { /* click → textarea; type 'Nile{Enter}' → text drawing 'Nile'; again with '' → nothing */ })
it('leaves crop mode when a drawing tool is picked', () => { /* exportStore.cropMode true → setTool('pin') → false */ })
```
(`map` is the CropOverlay-style fake with `project`/`unproject`, an event emitter `fire`, and `dragPan`/`doubleClickZoom` spies.)

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings/drafts.test.ts src/renderer/src/components/drawing/DrawingInteraction.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: draw text, pins, lines, shapes and routes"`

### Task 10: Select, move, reshape, delete, undo keys

**Files:**
- Create: `src/renderer/src/components/drawing/DrawingHandles.tsx`, `src/renderer/src/lib/drawings/edit.ts` (pure)
- Modify: `DrawingInteraction.tsx` (Select-tool behaviour), `App.tsx` (mount handles)
- Test: `src/renderer/src/lib/drawings/edit.test.ts`, `src/renderer/src/components/drawing/DrawingHandles.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–3, 6, 9.
- Produces:
  - `edit.ts`: `translateDrawing(d, dLng, dLat): Drawing` (route: translates stops and path, keeps legs), `moveVertex(d, index, p)`, `insertVertex(d, afterIndex, p)`, `removeVertex(d, index): Drawing | null` (null when below the minimum), `resizeRectangle(corners, handle: HandleDir, rect)`, `resizeCircle(...)` using `computeDragRect` with the drawing's screen rect.
  - Select tool: map `click` queries `queryRenderedFeatures` with a 6 px padded box on drawing layer ids; topmost hit selects (else deselect). Mouse-down on the selected drawing starts a move: `checkpoint()`, `dragPan.disable()`, transient `update`s, re-enable on up.
  - `DrawingHandles`: absolutely positioned handles (re-positioned on map `move`) for the selected drawing: vertex handles + midpoint handles (line, polygon), 8 handles (rectangle, circle), stop handles (route; on release, re-route with `routeStops`). Alt-click a vertex removes it. Each drag = `checkpoint()` + transient updates.
  - Keys (window, ignored in text fields): Delete/Backspace remove the selection; Ctrl+Z undo; Ctrl+Y and Ctrl+Shift+Z redo.

- [ ] **Step 1: Write the failing tests**

```ts
it('translates a route without re-routing', () => { /* stops and path shifted by the same delta, legs unchanged */ })
it('will not remove a polygon vertex below three', () => { expect(removeVertex(poly3, 0)).toBeNull() })
```
```tsx
it('drags a vertex as one undo step', () => { /* pointerdown on handle 1, 3 pointermoves, pointerup → one undo restores the original */ })
it('does not delete while typing in a text field', async () => {
  s().add(pin({ id: 'p' })); s().select('p'); render(<><input aria-label="Search" /><DrawingHandles /></>)
  await user.click(screen.getByLabelText('Search')); await user.keyboard('{Backspace}')
  expect(s().drawings).toHaveLength(1)
  await user.click(document.body); await user.keyboard('{Delete}'); expect(s().drawings).toHaveLength(0)
})
it('undoes and redoes with Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z', async () => { /* … */ })
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings/edit.test.ts src/renderer/src/components/drawing/DrawingHandles.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: select, move and reshape drawings"`

### Task 11: Save drawings with the map area

**Files:**
- Modify: `src/main/mapArea.ts` (optional `drawings`, validated with `validateDrawings`), `src/renderer/src/components/MapAreaControls.tsx` (save includes `drawings` and calls `markSaved()`; open asks before replacing), `src/renderer/src/App.tsx` (`openMapArea` calls `replaceAll(area.drawings ?? [])`)
- Test: `src/main/mapArea.test.ts`, `src/renderer/src/components/MapAreaControls.test.tsx` (create if absent)

**Interfaces:**
- Consumes: Task 1 `validateDrawings`, Task 3 `replaceAll`, `markSaved`, `isDirty`.
- Produces: `MapArea.drawings?: Drawing[]` (version stays 1). On open: if `isDirty() && drawings.length > 0`, `window.confirm('Replace your current drawings?')`; on cancel nothing changes.

- [ ] **Step 1: Write the failing tests**

```ts
it('opens an older area without drawings', () => { expect(parseMapArea(JSON.stringify(validArea)).drawings).toBeUndefined() })
it('round-trips drawings', () => { const a = { ...validArea, drawings: [pinDrawing] }; expect(parseMapArea(serializeMapArea(a)).drawings).toEqual([pinDrawing]) })
it('rejects a malformed drawing', () => { expect(() => parseMapArea(JSON.stringify({ ...validArea, drawings: [{ kind: 'pin' }] }))).toThrow('Invalid drawing data.') })
```
```tsx
it('asks before replacing unsaved drawings and keeps them on cancel', async () => { /* dirty store, confirm → false → drawings unchanged, onOpen not called */ })
it('saves drawings and marks them saved', async () => { /* saveMapArea receives drawings; isDirty() false after */ })
```

- [ ] **Step 2: Run** `npx vitest run src/main/mapArea.test.ts src/renderer/src/components/MapAreaControls.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: save drawings with the map area"`

### Task 12: Drawing passes in the export engine

**Files:**
- Modify: `src/renderer/src/lib/maskPasses.ts` (pass kind `{ type: 'drawing'; id: string }`), `src/renderer/src/lib/exportEngine.ts`, `src/main/export/exportSession.ts` (`ExportJobSpec.groups[]` gains `name?: string` and `folder?: string`), `src/preload/index.ts` (`sendEmptyChunk`), `src/main/ipc.ts` (`export:empty-chunk`)
- Test: `maskPasses.test.ts`, `exportEngine.test.ts`

**Interfaces:**
- Consumes: Task 2 `withDrawings`, `isDrawingLayer`, `drawingIdOf`; Task 1 `drawingBounds`.
- Produces:
  - `applyPassMask` for `{ type: 'drawing', id }` masks every layer whose `drawingIdOf` ≠ id. Geometry and labels passes already mask drawing layers (they are in no category) — pin that with a test.
  - `RunExportOptions` gains `drawings: Drawing[]`, `drawingsAsFolder: boolean`, `sizeScale: number`.
  - In `runExport`: `style = withDrawings(styleForRendering(opts.style), opts.drawings, drawingScale)` where `drawingScale = opts.sizeScale * (isSatelliteImageryOnly(style) && cropZoom != null ? 2 ** (plan.zoom - cropZoom) : 1)` (satellite-only exports have factor 1; this keeps drawings the size they are on screen).
  - Layered mode: after the map passes, one pass per **visible** drawing. `groups` are ordered bottom → top (as the PSD stacks them), so drawing groups are appended in **reverse list order**: the bottom drawing first, the list's top drawing last. Group entry: `{ id: d.id, label: uniqueLabel, name: displayName(d), folder: opts.drawingsAsFolder ? 'Drawings' : undefined }` where `uniqueLabel = 'Drawing: ' + displayName(d)` with ` (2)`, ` (3)` appended on collision with any earlier label.
  - `chunkNeedsDrawing(plan: ChunkPlan, chunk: Chunk, bounds: [w, s, e, n], marginPx: number): boolean` — exported; drawing bounds projected with `lngLatToWorldPx(…, plan.zoom)`, chunk rect = its world-px square, `marginPx = (64 + 4 * maxPx(d)) * sizeScale * factor` where `maxPx` is the largest of stroke width, text size, halo width and `pin size × 64`. Chunks that fail it call `window.api.sendEmptyChunk(groupLabel, col, row)` instead of rendering.
  - `exportSession.addEmptyChunk(groupLabel, col, row)` counts toward completion without storing a PNG; a group is complete when stored + empty = cols × rows; compositing uses only stored chunks.

- [ ] **Step 1: Write the failing tests**

```ts
it('masks everything but the one drawing in a drawing pass', () => { /* style withDrawings two drawings → pass {drawing, a} keeps only a's layers */ })
it('map passes hide drawing layers', () => { /* geometry pass for 'road' masks map-maker-drawing:* layers */ })
it('adds one pass per visible drawing above the map groups, bottom drawing first', async () => {
  await runExport({ ...opts, mode: 'layered', drawings: [pin({ id: 'top', name: 'Top' }), line({ id: 'low', name: 'Low' }), line({ id: 'off', hidden: true })], drawingsAsFolder: true, sizeScale: 1 })
  const groups = beginSpec().groups
  expect(groups.slice(-2)).toEqual([
    { id: 'low', label: 'Drawing: Low', name: 'Low', folder: 'Drawings' },
    { id: 'top', label: 'Drawing: Top', name: 'Top', folder: 'Drawings' },
  ])
})
it('keeps labels unique when names repeat or match map groups', () => { /* two drawings named 'Water' → 'Drawing: Water', 'Drawing: Water (2)' */ })
it('renders only the chunks a small drawing touches', async () => { /* 4×4 chunk plan, pin in chunk (1,1) → renderChunk called for that drawing pass on ≤ 4 chunks; sendEmptyChunk for the rest */ })
it('renders both chunks for a drawing spanning a chunk edge', () => { /* line crossing the col 0|1 edge → chunkNeedsDrawing true for both */ })
it('flat export includes drawings in the single pass', () => { /* ensureStyle receives a style containing drawing layers */ })
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/maskPasses.test.ts src/renderer/src/lib/exportEngine.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** (engine, preload, ipc, session `addEmptyChunk`). `ExportDialog` passes `drawings` from the store, `sizeScale` (new prop `previewDetailLevel` from App → `2 ** previewDetailLevel`) and `drawingsAsFolder` (Task 14; default `true` until then).
- [ ] **Step 4: Run** the same plus `npx vitest run src/main/export src/preload` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: export drawings as their own passes"`

### Task 13: Folders in PSDs and PNG folders

**Files:**
- Modify: `src/main/export/psd.ts` (`PsdLayer` gains `folder?: string`), `src/main/export/largePsd.ts`, `src/main/export/exportSession.ts`
- Test: `src/main/export/psd.test.ts`, `src/main/export/exportSession.test.ts`

**Interfaces:**
- Consumes: Task 12 group `name`/`folder`.
- Produces:
  - Session builds PSD layers as `{ name: group.name ?? group.label, png, folder: group.folder }`, bottom → top as today; attribution stays the topmost layer outside any folder.
  - `assemblePsd`: consecutive layers with the same `folder` become one ag-psd group `{ name: folder, opened: true, children: [...] }` at that position.
  - `writeLargePsd`: a folder is written as a bounding record before its children (section type 3 "bounding section divider", name `</Layer group>`) and an open-folder record after them (section type 1, folder name), both zero-size with empty channels, each carrying an `8BIMlsct` additional-info block (length 4, `uint32` type). Generic: any `folder` value works.
  - PNG folder: layers with `folder` are written to `<out>/<folder>/<slug(name)>.png`; drawing layers without a folder (group `name` set, `folder` undefined; map groups never set `name`) are written as `<out>/Drawing - <name>.png` (slugged as today: `slugify('Drawing - ' + name)`). Empty drawing layers are skipped like empty map layers.

- [ ] **Step 1: Write the failing tests**

```ts
it('puts drawing layers in a Drawings folder (small PSD)', async () => {
  const psd = readPsd(await assemblePsd([map('Water'), drw('Low', 'Drawings'), drw('Top', 'Drawings')], 8, 8))
  expect(psd.children!.map((c) => c.name)).toEqual(['Water', 'Drawings'])
  expect(psd.children![1].children!.map((c) => c.name)).toEqual(['Low', 'Top'])
})
it('writes the same folder tree in the large PSD writer', async () => {
  await writeLargePsd([map('Water'), drw('Low', 'Drawings'), drw('Top', 'Drawings')], 8, 8, out, () => {})
  const psd = readPsd(await readFile(out), { useImageData: true })
  expect(psd.children!.map((c) => c.name)).toEqual(['Water', 'Drawings'])
  expect(psd.children![1].children!.map((c) => c.name)).toEqual(['Low', 'Top'])
})
it('writes drawing PNGs into Drawings/ or with the Drawing - prefix', async () => { /* session png-folder with folder → Drawings/Top.png; without → Drawing---Top.png per slugify */ })
it('keeps attribution on top outside the folder', async () => { /* last top-level child is 'Attribution' */ })
```

- [ ] **Step 2: Run** `npx vitest run src/main/export/psd.test.ts src/main/export/exportSession.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/main/export` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: layer folders in PSD and PNG folder exports"`

### Task 14: Export dialog option

**Files:**
- Modify: `src/renderer/src/stores/exportStore.ts` (`drawingsAsFolder: boolean` default `true`, `setDrawingsAsFolder`), `src/renderer/src/components/ExportDialog.tsx`
- Test: `src/renderer/src/components/ExportDialog.test.tsx`

**Interfaces:**
- Consumes: Task 3 store (visible drawings), Task 12 options.
- Produces: in layered mode only, and only when at least one drawing is visible, a fieldset `aria-label="Drawings"` with radios "In a \"Drawings\" folder" and "As separate layers"; value kept in `exportStore` for the session like the other options; passed to `runExport` as `drawingsAsFolder`.

- [ ] **Step 1: Write the failing tests**

```tsx
it('offers the drawings option only for layered exports with visible drawings', () => { /* none → absent; one hidden → absent; one visible + layered → present; flat → absent */ })
it('passes the choice to the export', async () => { /* choose "As separate layers" → runExport called with drawingsAsFolder false */ })
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/ExportDialog.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: choose folder or separate layers for drawings"`

### Task 15: Live check and full suite

**Files:** none (verification only; fix anything found in the owning task's files with a failing test first).

- [ ] **Step 1:** `npm run typecheck` — Expected: no errors.
- [ ] **Step 2:** `npx vitest run --maxWorkers=6` — Expected: all pass.
- [ ] **Step 3:** Start the dev app (`npm run dev`) and open the renderer at `http://localhost:5173` in the browser pane. Search "Cairo". Check each, noting results in the ledger:
  1. Draw one of each kind; all appear; the Draw tab opens on tool pick; Style tab returns on a category click.
  2. Route from Tahrir Square to Zamalek (two clicks + Enter) follows roads; drag a stop and it re-routes; a stop far off-road gives the warning.
  3. Move, reshape, rename, hide, reorder, delete; Ctrl+Z / Ctrl+Y undo and redo each.
  4. Switch detail level +1 / +2: drawings keep their visible size.
  5. Switch basemap and load a preset: drawings stay; the preset file contains no `map-maker-drawing` layers.
- [ ] **Step 4:** Ask the user to check in the Electron window (the browser pane can't write files): a layered PSD export at 4K with drawings in a folder and as separate layers, a PNG folder export, a flat PNG, and save/open of a map area with drawings. Record their result.
- [ ] **Step 5:** Commit any fixes made (each with its failing test first).
