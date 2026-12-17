# Pro drawing feel and one-line header: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Map Maker's drawing tools feel like a design app (pen curves, live preview, snapping, multi-select, duplicate/copy/paste, nudging, rotation, an on-map style bar, a grouped toolbar) and fit the sidebar header on one line.

**Architecture:** Drawings stay MapLibre layers built from the drawing model. New geometry (bezier curves, rotation) is turned into plain lng/lat rings and polylines inside the existing `drawingSourceData`/`areaRing`/`drawingBounds`, so preview, PNG, PSD and PNG-folder exports all draw it the same way. All editing UI (handles, selection box, style bar, flyouts) is React overlay on the map, as today. Geometry math for curves, rotation, snapping and align runs in north-up Web-Mercator pixels (`lngLatToWorldPx`), never in rotated screen space.

**Tech Stack:** React 19, TypeScript, Tailwind v4, zustand, MapLibre GL 6, vitest + Testing Library (jsdom per file).

**Spec:** `docs/superpowers/specs/2026-12-17-pro-drawing-and-markers-design.md` (sections 1 and 2, "Data model changes" for curves/rotation/version). The marker gallery (section 3) is a separate, later plan.

## Global Constraints

- No new npm dependencies.
- Keys unchanged: V Select, T Text, K Curved text, P Marker, L Pen, G Polygon, R Rectangle, C Circle, U Route, Esc, ?.
- Routes get no curves and no Smooth button.
- Every user action is exactly one undo step; arrow nudges of the same key in a row merge into one.
- Area files are written as `version: 2`; versions 1 and 2 both open. Old drawings (no `curves`, no `rotation`) render exactly as before.
- Snap radius 8 screen px; duplicate/paste offset 16 map px; nudge 1 px, Shift+arrow 10 px; rotation snaps to 15° with Shift; flyout opens on a 300 ms press.
- "Screen px" in the spec means north-up map pixels at the current zoom (`lngLatToWorldPx(lng, lat, map.getZoom())`), so results match the export.
- Commits: conventional style (`feat:`, `fix:`), **no Co-Authored-By or "Generated with" lines** (user rule).
- Overlays must divide map points by `detailScale` (the map container is enlarged by `2 ** previewDetailLevel`), as `DrawingHandles` does today.

## Review Focus

1. **Typing in a style bar or text field must never trigger drawing keys** (V, Delete, arrows, Ctrl+D/C/V). Pinned in Tasks 12 and 15 via `isTypingTarget`.
2. **A rotated preview (right-drag) must not skew nudges, angle lock or align.** Pinned in Task 6 (map-px helpers ignore bearing) and Task 12 (nudge test with `getBearing() = 30`).
3. **Opening a 1.5 area (no curves/rotation) and re-saving it** must look identical and write version 2. Pinned in Task 3.
4. **Undo after a multi-drawing move, align, paste or duplicate restores all drawings in one step and keeps a sensible selection.** Pinned in Tasks 5 and 11.
5. **Left-drag no longer pans:** middle-drag and Space+drag must pan in every tool, and a release outside the map must end the pan. Pinned in Task 11.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/renderer/src/App.tsx` | header row; `data-tool` on the map wrapper |
| `src/renderer/src/lib/drawings/curves.ts` (new) | bezier types, flatten, smooth, split, mirror |
| `src/renderer/src/lib/drawings/mapSpace.ts` (new) | lng/lat ⇄ north-up map px, px-based translate, drawing boxes |
| `src/renderer/src/lib/drawings/snap.ts` (new) | angle lock, point snapping, snap candidates |
| `src/renderer/src/lib/drawings/align.ts` (new) | align and distribute offsets |
| `src/renderer/src/lib/drawings/duplicate.ts` (new) | clone drawings with new ids/names and an offset |
| `src/renderer/src/lib/drawings/shared.ts` (new) | settings shared by a multi-selection, and applying them |
| `src/renderer/src/lib/drawings/model.ts` | `curves`, `rotation` fields and validation |
| `src/renderer/src/lib/drawings/geometry.ts` | rings/bounds use flattened, rotated geometry |
| `src/renderer/src/lib/drawings/layers.ts` | features from flattened geometry; `draftLayers` |
| `src/renderer/src/lib/drawings/edit.ts` | translate/vertex edits keep curves consistent |
| `src/renderer/src/lib/drawings/drafts.ts` | point drafts carry curves |
| `src/renderer/src/lib/drawings/controls.ts` | tool labels, `TOOL_GROUPS`, controls guide text |
| `src/renderer/src/stores/drawingStore.ts` | multi-select, clipboard, `addMany`/`updateMany`/`removeMany` |
| `src/renderer/src/components/drawing/DrawingInteraction.tsx` | pen drafting, live preview, snapping, live text |
| `src/renderer/src/components/drawing/DrawingHandles.tsx` | selection box, multi-move, pen handles, rotation, pan |
| `src/renderer/src/components/drawing/useEditKeys.ts` (new) | Delete, undo, nudge, duplicate, copy, paste keys |
| `src/renderer/src/components/drawing/usePanControls.ts` (new) | middle-drag and Space+drag panning |
| `src/renderer/src/components/drawing/StyleBar.tsx` (new) | floating style bar |
| `src/renderer/src/components/drawing/DrawingToolbar.tsx` | grouped toolbar with flyouts |
| `src/renderer/src/components/drawing/DrawingsPanel.tsx` | multi-select in the list |
| `src/renderer/src/components/drawing/DrawingStylePanel.tsx` | multi-select note; anchor id for "⋯" |
| `src/renderer/src/styles/global.css` | tool cursors |
| `src/main/mapArea.ts`, `src/renderer/src/components/MapAreaControls.tsx` | area version 2 |

---

### Task 1: One-line sidebar header

**Files:**
- Modify: `src/renderer/src/App.tsx:144-190`
- Test: `src/renderer/src/App.test.tsx`

**Interfaces:** none.

- [ ] **Step 1: Write the failing tests**

```tsx
it('keeps the app name on one line and the theme switch as an icon button', () => {
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Map Maker' })).toHaveClass('whitespace-nowrap')
  const toggle = screen.getByRole('switch', { name: 'Dark mode' })
  expect(toggle).not.toHaveTextContent('Dark mode')
  expect(toggle).toHaveAttribute('title', 'Dark mode')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(toggle).toHaveAttribute('title', 'Light mode')
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/App.test.tsx` — expect FAIL (no `whitespace-nowrap`, text present).

- [ ] **Step 3: Implement.** `h1` gets `whitespace-nowrap`. Expanded order: logo · h1 · theme switch (`ml-auto`) · `UpdateControl` · collapse button. The switch is always the `size-8` icon button (moon when light, sun when dark), `title` = `theme === 'dark' ? 'Light mode' : 'Dark mode'`, keeping `role="switch"`, `aria-label="Dark mode"`, `aria-checked`. Remove the `theme-toggle-track` span and its CSS if nothing else uses it. Collapsed layout unchanged.

- [ ] **Step 4: Run** `npx vitest run src/renderer/src/App.test.tsx` — PASS (fix any existing test that read the "Dark mode" text).

- [ ] **Step 5: Commit** `fix: keep the sidebar header on one line`

---

### Task 2: Curve math

**Files:**
- Create: `src/renderer/src/lib/drawings/curves.ts`, `curves.test.ts`

**Interfaces:**
- Consumes: `lngLatToWorldPx`, `worldPxToLngLat` from `src/renderer/src/lib/chunkPlan.ts`; `LngLat` from `model.ts`.
- Produces:
  - `interface CurveHandles { in: LngLat; out: LngLat }` (absolute positions) and `type PointCurves = (CurveHandles | null)[]` (parallel to points; `null` = corner), added to `model.ts` in this task as plain types (Task 3 adds their validation).
  - `flattenPath(points: LngLat[], curves: PointCurves | undefined, closed: boolean, steps = 24): LngLat[]`
  - `smoothCurves(points: LngLat[], closed: boolean): PointCurves`
  - `splitSegment(points: LngLat[], curves: PointCurves | undefined, closed: boolean, afterIndex: number, t = 0.5): { points: LngLat[]; curves: PointCurves }`
  - `mirrorHandle(point: LngLat, handle: LngLat): LngLat`
  - `isCurved(curves: PointCurves | undefined): boolean`

All math in zoom-0 world px (`lngLatToWorldPx(lng, lat, 0)`), results converted back.

- [ ] **Step 1: Write the failing tests**

```ts
describe('flattenPath', () => {
  it('returns corner-only paths unchanged', () => {
    expect(flattenPath([[0, 0], [1, 1], [2, 0]], undefined, false)).toEqual([[0, 0], [1, 1], [2, 0]])
    expect(flattenPath([[0, 0], [1, 1]], [null, null], false)).toEqual([[0, 0], [1, 1]])
  })
  it('subdivides a curved segment into steps pieces and keeps the end points exact', () => {
    const out = flattenPath([[0, 0], [1, 0]], [{ in: [0, 0], out: [0, 0.5] }, null], false, 8)
    expect(out).toHaveLength(9)
    expect(out[0]).toEqual([0, 0]); expect(out[8]).toEqual([1, 0])
    expect(out[4][1]).toBeGreaterThan(0)   // bulges towards the handle
  })
  it('closes a curved polygon back to its first point', () => {
    const out = flattenPath([[0, 0], [1, 0], [1, 1]], [{ in: [-0.2, 0.2], out: [0.2, -0.2] }, null, null], true, 4)
    expect(out[out.length - 1]).toEqual([0, 0])
  })
})
describe('smoothCurves', () => {
  it('gives interior points handles parallel to the neighbours, a sixth of their distance', () => {
    const curves = smoothCurves([[0, 0], [1, 0], [2, 0]], false)
    expect(curves[1]!.out[0]).toBeCloseTo(1 + 2 / 6, 6); expect(curves[1]!.in[0]).toBeCloseTo(1 - 2 / 6, 6)
  })
  it('a curve through smoothed points still passes through every point', () => {
    const pts: LngLat[] = [[0, 0], [1, 1], [2, 0], [3, 1]]
    const flat = flattenPath(pts, smoothCurves(pts, false), false)
    for (const p of pts) expect(flat).toContainEqual(p)
  })
})
describe('splitSegment', () => {
  it('inserts a point on the curve without changing its shape', () => {
    const pts: LngLat[] = [[0, 0], [1, 0]]
    const curves: PointCurves = [{ in: [0, 0], out: [0.3, 0.5] }, { in: [0.7, 0.5], out: [1, 0] }]
    const split = splitSegment(pts, curves, false, 0)
    expect(split.points).toHaveLength(3)
    const before = flattenPath(pts, curves, false, 256)
    const nearest = Math.min(...before.map(([x, y]) => Math.hypot(x - split.points[1][0], y - split.points[1][1])))
    expect(nearest).toBeLessThan(1e-3)   // the new point lies on the old curve
    const after = flattenPath(split.points, split.curves, false, 128)
    expect(after[128]).toEqual(split.points[1])
  })
  it('inserts the straight midpoint on a corner segment', () => {
    expect(splitSegment([[0, 0], [2, 0]], undefined, false, 0).points[1]).toEqual([1, 0])
  })
})
it('mirrorHandle reflects through the point', () => {
  expect(mirrorHandle([1, 1], [1.5, 1])[0]).toBeCloseTo(0.5, 9)
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings/curves.test.ts` — FAIL (module missing).

- [ ] **Step 3: Implement `curves.ts`.** Segment *i*→*i+1* is cubic bezier `P_i, out_i ?? P_i, in_{i+1} ?? P_{i+1}, P_{i+1}`; it is straight (no subdivision) when both handles are null. `smoothCurves` uses Catmull-Rom with duplicated end points: handle offset = (P_{i+1} − P_{i−1}) / 6 (ends use the point itself as the missing neighbour; closed paths wrap). `splitSegment` uses de Casteljau at `t`, setting the new point's `in`/`out` and trimming the neighbours' handles; a corner segment inserts the midpoint with a `null` curve.

- [ ] **Step 4: Run** the test — PASS.

- [ ] **Step 5: Commit** `feat: bezier curve math for drawings`

---

### Task 3: Curves and rotation in the model, area version 2

**Files:**
- Modify: `src/renderer/src/lib/drawings/model.ts`, `edit.ts`, `src/main/mapArea.ts:13-45`, `src/renderer/src/components/MapAreaControls.tsx:44-45`, `src/renderer/src/lib/drawings/testFactories.ts`
- Test: `model.test.ts`, `edit.test.ts`, `src/main/mapArea.test.ts`

**Interfaces:**
- Consumes: `PointCurves`, `splitSegment`, `mirrorHandle` (Task 2).
- Produces:
  - `Drawing` variants: `line | polygon | curvedText` gain `curves?: PointCurves`; `rectangle | circle` gain `rotation?: number` (degrees clockwise, missing = 0).
  - `MapArea.version: 1 | 2`; `serializeMapArea` writes 2.
  - `edit.ts`: `translateDrawing` moves handles too; `moveVertex` moves the point's handles with it; `insertVertex(drawing, afterIndex, point)` keeps `curves` aligned (inserts `null`); new `insertOnSegment(drawing, afterIndex): Drawing` (uses `splitSegment`); `removeVertex` drops the matching curve entry; new `setPointCurve(drawing, index, curve: CurveHandles | null): Drawing`.

- [ ] **Step 1: Write the failing tests**

```ts
// model.test.ts
it('accepts curves and rotation, and keeps old drawings unchanged', () => {
  const line = lineDrawing({ points: [[0, 0], [1, 1]] })
  expect(normalizeDrawings([line])[0]).toEqual(line)
  const curved = { ...line, curves: [{ in: [0, 0], out: [0.5, 0] }, null] }
  expect(normalizeDrawings([curved])[0]).toEqual(curved)
  expect(normalizeDrawings([{ ...rectangleDrawing(), rotation: 30 }])[0]).toMatchObject({ rotation: 30 })
})
it('rejects curves that do not match the points', () => {
  expect(() => normalizeDrawings([{ ...lineDrawing(), curves: [null] }])).toThrow('Invalid drawing data.')
  expect(() => normalizeDrawings([{ ...rectangleDrawing(), rotation: 'x' }])).toThrow('Invalid drawing data.')
})
// edit.test.ts
it('moves handles with their point and with the drawing', () => {
  const line = { ...lineDrawing({ points: [[0, 0], [1, 0]] }), curves: [{ in: [-0.1, 0], out: [0.1, 0] }, null] }
  expect(translateDrawing(line, 1, 1)).toMatchObject({ curves: [{ in: [0.9, 1], out: [1.1, 1] }, null] })
  expect(moveVertex(line, 0, [0, 1])).toMatchObject({ curves: [{ in: [-0.1, 1], out: [0.1, 1] }, null] })
  expect(removeVertex({ ...line, points: [[0, 0], [1, 0], [2, 0]], curves: [null, null, null] }, 1)).toMatchObject({ curves: [null, null] })
})
// mapArea.test.ts
it('writes version 2 and opens versions 1 and 2', () => {
  expect(JSON.parse(serializeMapArea(AREA)).version).toBe(2)
  expect(parseMapArea(JSON.stringify({ ...AREA, version: 1 })).bounds).toEqual(AREA.bounds)
  expect(() => parseMapArea(JSON.stringify({ ...AREA, version: 3 }))).toThrow('This map area file version is unsupported.')
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings src/main/mapArea.test.ts` — FAIL.

- [ ] **Step 3: Implement.** Validation: `curves` optional; if present, an array of the same length as `points`, each `null` or `{ in, out }` with valid `LngLat`s. `rotation` optional finite number. Route translation is unchanged. Write `version: 2` in `serializeMapArea` and `MapAreaControls`; accept 1 or 2 in `validateMapArea`.

- [ ] **Step 4: Run** the tests — PASS.

- [ ] **Step 5: Commit** `feat: curves and rotation in the drawing model, area files version 2`

---

### Task 4: Draw curves and rotation everywhere

**Files:**
- Modify: `src/renderer/src/lib/drawings/geometry.ts`, `layers.ts`, `curvedText.ts` (call site only)
- Test: `geometry.test.ts`, `layers.test.ts`

**Interfaces:**
- Consumes: `flattenPath` (Task 2).
- Produces:
  - `rotateRing(ring: LngLat[], center: LngLat, degrees: number): LngLat[]` in `geometry.ts` (zoom-0 world px; positive = clockwise on a north-up map).
  - `drawnPoints(drawing: Drawing): LngLat[]` — the flattened polyline of a line, curved text or polygon (polygon closed), the path of a route; used by `drawingSourceData`, `areaRing`, `arrowFeature`, `placeLetters` input and `drawingBounds`.
  - `areaRing` rotates rectangles and circles by `rotation ?? 0` around their center.

Because `withDrawings` (export) and `syncDrawings` (preview) both call `drawingSourceData`, exports pick this up with no export changes. Export margins use `drawingBounds`, which now covers curve bulges and rotated corners.

- [ ] **Step 1: Write the failing tests**

```ts
it('draws a curved line through its flattened points and points its arrow along the curve end', () => {
  const line = { ...lineDrawing({ points: [[0, 0], [1, 0]], style: { ...DEFAULT_STROKE_STYLE, arrow: true } }),
    curves: [{ in: [0, 0], out: [0, 1] }, null] }
  const [main, arrow] = drawingSourceData(line).features
  expect((main.geometry as LineString).coordinates.length).toBe(25)
  expect(arrow.properties!.rotate).not.toBe(drawingSourceData({ ...line, curves: undefined }).features[1].properties!.rotate)
})
it('rotates a rectangle ring around its center', () => {
  const ring = areaRing({ ...rectangleDrawing({ corners: [[-1, 1], [1, -1]] }), rotation: 90 })
  expect(ring[0][0]).toBeCloseTo(1, 3)   // NW corner moved to NE
})
it('bounds include a curve bulge and rotated corners', () => {
  const line = { ...lineDrawing({ points: [[0, 0], [1, 0]] }), curves: [{ in: [0, 0], out: [0.5, 1] }, null] }
  expect(drawingBounds(line)[3]).toBeGreaterThan(0.3)
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/lib/drawings` — FAIL.
- [ ] **Step 3: Implement** as in Interfaces. `placeLetters` receives `drawnPoints(drawing)` instead of `drawing.points`.
- [ ] **Step 4: Run** — PASS, and `npx vitest run src/renderer/src/lib/exportEngine.test.ts` still PASS.
- [ ] **Step 5: Commit** `feat: render curved and rotated drawings in the preview and exports`

---

### Task 5: Multi-select, clipboard and batch edits in the store

**Files:**
- Modify: `src/renderer/src/stores/drawingStore.ts`
- Create: `src/renderer/src/lib/drawings/duplicate.ts`, `duplicate.test.ts`
- Test: `src/renderer/src/stores/drawingStore.test.ts`

**Interfaces:**
- Produces (store):
  - `selectedIds: string[]` (selection order); `selectedId: string | null` stays, always equal to `selectedIds.length === 1 ? selectedIds[0] : null`.
  - `clipboard: Drawing[]`
  - `select(id: string | null)`, `toggleSelected(id: string)`, `selectMany(ids: string[])` — non-empty selection switches the sidebar to Draw (as `select` does today).
  - `addMany(drawings: Drawing[])` — inserted at the top in the given order, one undo step, selects them, updates `lastStyles`.
  - `updateMany(next: Drawing[], opts?: { transient?: boolean })` — replaces drawings by id.
  - `removeMany(ids: string[])`; `remove(id)` delegates to it.
  - `copy()` — `clipboard` = selected drawings in list order (deep clones via `structuredClone`).
  - `undo`/`redo` keep the ids that still exist in `selectedIds`.
- Produces (`duplicate.ts`): `cloneDrawings(drawings: Drawing[], existing: Drawing[], shift: (d: Drawing) => Drawing): Drawing[]` — new `crypto.randomUUID()` ids, `named: false`, names from `nextDrawingName` counting both `existing` and clones already made, geometry from `shift`.

- [ ] **Step 1: Write the failing tests**

```ts
it('selects several drawings, and selectedId is only set for one', () => {
  s().replaceAll([lineDrawing({ id: 'a' }), lineDrawing({ id: 'b' })])
  s().select('a'); s().toggleSelected('b')
  expect(s().selectedIds).toEqual(['a', 'b']); expect(s().selectedId).toBeNull()
  s().toggleSelected('a'); expect(s().selectedId).toBe('b')
})
it('updateMany and removeMany are one undo step each', () => {
  s().replaceAll([lineDrawing({ id: 'a' }), lineDrawing({ id: 'b' })])
  s().selectMany(['a', 'b'])
  s().updateMany(s().drawings.map((d) => ({ ...d, hidden: true })))
  s().removeMany(['a', 'b']); expect(s().drawings).toHaveLength(0)
  s().undo(); expect(s().drawings.every((d) => d.hidden)).toBe(true)
  expect(s().selectedIds).toEqual(['a', 'b'])
  s().undo(); expect(s().drawings.every((d) => !d.hidden)).toBe(true)
})
it('addMany puts drawings on top and selects them', () => {
  s().replaceAll([lineDrawing({ id: 'a' })])
  s().addMany([lineDrawing({ id: 'x' }), lineDrawing({ id: 'y' })])
  expect(s().drawings.map((d) => d.id)).toEqual(['x', 'y', 'a']); expect(s().selectedIds).toEqual(['x', 'y'])
})
// duplicate.test.ts
it('clones with new ids and the next free names', () => {
  const existing = [lineDrawing({ id: 'a', name: 'Line 3' })]
  const [copy] = cloneDrawings(existing, existing, (d) => d)
  expect(copy.id).not.toBe('a'); expect(copy.name).toBe('Line 4'); expect(copy.named).toBe(false)
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/stores src/renderer/src/lib/drawings/duplicate.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Update every `selectedId` writer to go through `selectedIds`. `DrawingsPanel`, `DrawingHandles` and `CategoryDetailPanel` keep compiling (`selectedId` still exists).
- [ ] **Step 4: Run** `npx vitest run` and `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** `feat: multi-select, clipboard and batch edits in the drawing store`

---

### Task 6: Map-pixel space, snapping and align math

**Files:**
- Create: `src/renderer/src/lib/drawings/mapSpace.ts`, `snap.ts`, `align.ts` (+ `.test.ts` each)

**Interfaces:**
- Consumes: `lngLatToWorldPx`, `worldPxToLngLat`; `drawingBounds`, `translateDrawing`, `vertexList`.
- Produces:
  - `mapSpace.ts`: `type Box = { x: number; y: number; width: number; height: number }`; `toMapPx(p: LngLat, zoom: number): Point`; `fromMapPx(p: Point, zoom: number): LngLat`; `translateByPx(drawing: Drawing, dx: number, dy: number, zoom: number): Drawing` (degree delta measured at the drawing's bounds center); `drawingBox(drawing: Drawing, zoom: number): Box`; `boxUnion(boxes: Box[]): Box`.
  - `snap.ts`: `lockAngle(from: Point, to: Point, stepDeg = 45): Point`; `snapToPoints(cursor: Point, candidates: Point[], radius = 8): Point | null` (nearest within radius); `snapCandidates(drawings: Drawing[], excludeIds: string[]): LngLat[]` — vertices (`vertexList`), text/pin `at`, rectangle ring corners, circle centers of visible drawings.
  - `align.ts`: `type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'`; `alignOffsets(boxes: Box[], mode: AlignMode): Point[]` (against the union box); `distributeOffsets(boxes: Box[], axis: 'x' | 'y'): Point[]` (outermost two fixed, equal gaps, by position).

- [ ] **Step 1: Write the failing tests**

```ts
it('lockAngle snaps to the nearest 45° keeping the distance', () => {
  const p = lockAngle({ x: 0, y: 0 }, { x: 10, y: 1 }); expect(p.y).toBeCloseTo(0); expect(p.x).toBeCloseTo(Math.hypot(10, 1))
  expect(lockAngle({ x: 0, y: 0 }, { x: 10, y: 9 }).x).toBeCloseTo(lockAngle({ x: 0, y: 0 }, { x: 10, y: 9 }).y)
})
it('snapToPoints picks the nearest candidate within 8 px only', () => {
  expect(snapToPoints({ x: 0, y: 0 }, [{ x: 5, y: 0 }, { x: 3, y: 0 }])).toEqual({ x: 3, y: 0 })
  expect(snapToPoints({ x: 0, y: 0 }, [{ x: 9, y: 0 }])).toBeNull()
})
it('align left moves every box to the leftmost edge', () => {
  expect(alignOffsets([{ x: 0, y: 0, width: 10, height: 10 }, { x: 30, y: 5, width: 10, height: 10 }], 'left'))
    .toEqual([{ x: 0, y: 0 }, { x: -30, y: 0 }])
})
it('distribute leaves equal gaps between boxes', () => {
  const offs = distributeOffsets([{ x: 0, y: 0, width: 10, height: 1 }, { x: 12, y: 0, width: 10, height: 1 }, { x: 60, y: 0, width: 10, height: 1 }], 'x')
  expect(offs[1].x).toBeCloseTo(18)   // gaps become 20 and 20
})
it('translateByPx moves 1 map px regardless of map bearing', () => {
  const moved = translateByPx(pinDrawing({ at: [31, 30] }), 1, 0, 10)
  expect(toMapPx((moved as Extract<Drawing, { kind: 'pin' }>).at, 10).x - toMapPx([31, 30], 10).x).toBeCloseTo(1, 6)
})
```

- [ ] **Step 2: Run** the three test files — FAIL.
- [ ] **Step 3: Implement** the three modules (pure, no map instance).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: map-pixel helpers, snapping and align math for drawings`

---

### Task 7: Live preview in the real style

**Files:**
- Modify: `src/renderer/src/lib/drawings/layers.ts`, `src/renderer/src/components/drawing/DrawingInteraction.tsx` (`draftFeatures`, `showDraft`)
- Test: `layers.test.ts`, `DrawingInteraction.test.tsx`

**Interfaces:**
- Produces: `DRAFT_PREFIX = 'map-maker-draft:'`; `draftLayers(drawing: Drawing, sizeScale: number): LayerSpecification[]` — `drawingLayers` output with every layer id and `source` rewritten from `DRAWING_PREFIX` to `DRAFT_PREFIX` (so `syncDrawings`, hit tests and exports never see it); `draftSourceId(drawing)`.
- `DrawingInteraction` builds a temporary `Drawing` (id `draft`) from the draft and `lastStyles[kind] ?? DEFAULT_STYLES[kind]`, and shows it with `draftLayers` plus a guide layer `map-maker-draft:guide` (1 px `#0284c7` dashed line + white vertex dots) that is drawn only for curved text drafts and for strokes with width 0 or opacity 0. Rectangles and circles preview with fill and stroke.

- [ ] **Step 1: Write the failing tests**

```ts
it('previews a line in its last-used style, not the blue guide', () => {
  useDrawingStore.setState({ lastStyles: { line: { ...DEFAULT_STROKE_STYLE, color: '#00ff00', width: 6 } } })
  setup('line')
  act(() => { map.fire('click', 0, 0); map.fire('mousemove', 50, 0) })
  const line = map.getStyle().layers.find((l: any) => l.id.startsWith('map-maker-draft:') && l.type === 'line') as any
  expect(line.paint['line-color']).toBe('#00ff00')
  expect(map.getStyle().layers.some((l: any) => l.id.startsWith('map-maker-drawing:'))).toBe(false)
})
it('clears the draft on Esc', async () => {
  const user = userEvent.setup(); setup('line')
  act(() => { map.fire('click', 0, 0); map.fire('mousemove', 50, 0) })
  await user.keyboard('{Escape}')
  expect(map.getStyle().layers.filter((l: any) => l.id.startsWith('map-maker-draft:'))).toEqual([])
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components/drawing/DrawingInteraction.test.tsx src/renderer/src/lib/drawings/layers.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Replace the fixed draft layers with `draftLayers`; on each refresh, remove draft layers no longer wanted and `setData` on the draft source. Reuse `addDrawingImages` for the arrow image.
- [ ] **Step 4: Run** — PASS (update tests that asserted the old blue draft layer ids).
- [ ] **Step 5: Commit** `feat: preview drawings in their real style while drawing`

---

### Task 8: Pen drafting with snapping and angle lock

**Files:**
- Modify: `src/renderer/src/lib/drawings/drafts.ts`, `src/renderer/src/components/drawing/DrawingInteraction.tsx`
- Test: `drafts.test.ts`, `DrawingInteraction.test.tsx`

**Interfaces:**
- Consumes: `PointCurves`, `mirrorHandle` (Task 2); `lockAngle`, `snapToPoints`, `snapCandidates`, `toMapPx`, `fromMapPx` (Task 6).
- Produces: `PointDraft = { kind: 'line' | 'polygon' | 'route' | 'curvedText'; points: LngLat[]; curves: PointCurves }`; `addPoint(draft, point, curve: CurveHandles | null = null)`; `removeLastPoint` trims `curves`; `PEN_KINDS = ['line', 'polygon', 'curvedText']`. Finished line/polygon/curved text drawings get `curves` only when `isCurved`.

Behavior for pen kinds (line, polygon, curved text): `mousedown` (left) places a point (dragPan is off for every drawing tool); `mousemove` with the button down beyond 3 px sets that point's `out` = cursor, `in` = `mirrorHandle(point, cursor)` (Alt held: only `out` moves); `mouseup` ends it. Without a drag the point is a corner. Route keeps click behavior. For all point tools: placed points and the hover point go through Shift → `lockAngle` from the previous point, else snapping to `snapCandidates(drawings, [])` plus the draft's own first point (Alt held disables snapping); the snap target shows as a ring in the guide layer. Rectangle/circle: the drag's start and end points snap the same way (corners for rectangles, the box corners for circles); Shift and Alt keep their meaning (square/circle, from the center), so Ctrl disables snapping for these two tools.

- [ ] **Step 1: Write the failing tests**

```ts
it('click-and-drag with the pen makes a smooth point', () => {
  setup('line')
  act(() => {
    map.fire('mousedown', 0, 0); map.fire('mousemove', 20, 0, { buttons: 1 }); map.fire('mouseup', 20, 0)
    map.fire('mousedown', 100, 0); map.fire('mouseup', 100, 0)
  })
  act(() => { map.fire('dblclick', 100, 0) })
  expect(s().drawings[0]).toMatchObject({ kind: 'line', curves: [{ out: [31.002, 30], in: [30.998, 30] }, null] })
})
it('Shift locks the new segment to 45°', async () => {
  const user = userEvent.setup(); setup('line')
  act(() => { map.fire('mousedown', 0, 0); map.fire('mouseup', 0, 0); map.fire('mousedown', 100, 10, { shiftKey: true }); map.fire('mouseup', 100, 10, { shiftKey: true }) })
  await user.keyboard('{Enter}')
  const [, second] = (s().drawings[0] as Extract<Drawing, { kind: 'line' }>).points
  expect(second[1]).toBeCloseTo(30, 9)   // same latitude as the first point: horizontal
})
it.each([[false, [31.005, 30]], [true, [31.0055, 29.9997]]])('snaps to another drawing within 8 px unless Alt (alt=%s)', async (altKey, expected) => {
  const user = userEvent.setup()
  act(() => s().replaceAll([pinDrawing({ id: 'p', at: [31.005, 30] })]))   // screen (50, 0)
  setup('line')
  act(() => { map.fire('mousedown', 0, 0); map.fire('mouseup', 0, 0); map.fire('mousedown', 55, 3, { altKey }); map.fire('mouseup', 55, 3, { altKey }) })
  await user.keyboard('{Enter}')
  const [, second] = (s().drawings.find((d) => d.kind === 'line') as Extract<Drawing, { kind: 'line' }>).points
  expect(second[0]).toBeCloseTo(expected[0], 9); expect(second[1]).toBeCloseTo(expected[1], 9)
})
```

The fake map uses zoom from a new `getZoom: () => 0` and `getBearing: () => 0`; add `getZoom`, `getBearing` and `panBy: vi.fn()` to `testMap.ts`. Use `project`/`unproject` for the screen⇄lngLat conversion and `toMapPx` at `getZoom()` for the geometry.

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/renderer/src/components/drawing src/renderer/src/lib/drawings` — PASS.
- [ ] **Step 5: Commit** `feat: pen tool with bezier points, snapping and angle lock`

---

### Task 9: Type text on the map

**Files:**
- Modify: `src/renderer/src/components/drawing/DrawingInteraction.tsx` (`TextEntry`), `DrawingHandles.tsx` (double-click to edit), `src/renderer/src/stores/drawingStore.ts` (`editingTextId`, `editText`)
- Test: `DrawingInteraction.test.tsx`, `DrawingHandles.test.tsx`

**Interfaces:**
- Consumes: `draftLayers` (Task 7).
- Produces: `TextEntry` props `{ at: TextTarget; scale: number; editing?: { id: string; original: string }; onDone(): void }`; store field `editingTextId: string | null` and action `editText(id: string | null)`, which `DrawingInteraction` watches to open the editor on that drawing.

New text/curved text: while typing, a draft text drawing (via `draftLayers`) shows the value in its real style; the textarea stays for input and caret but is visually transparent (`color: transparent; background: transparent; border: none; caret-color: <style color>`, font size `style.size` px, family `'Noto Sans', 'Segoe UI', sans-serif`, centered on the anchor). Enter/blur commits as today, Shift+Enter adds a line, Esc cancels. Editing an existing text or curved text (double-click it with Select, or `editText(id)`): `checkpoint()` on the first change, then each keystroke `update(id, { text }, { transient: true })`; Esc calls `undo()` only if something changed; an emptied text on commit removes the drawing (one undo step together with the edit).

- [ ] **Step 1: Write the failing tests**

```ts
it('shows new text on the map in its style while typing', async () => {
  const user = userEvent.setup(); setup('text')
  act(() => map.fire('click', 10, 10))
  await user.keyboard('Cairo')
  const src = [...map.getStyle().layers].find((l: any) => l.id.startsWith('map-maker-draft:') && l.type === 'symbol')
  expect(src).toBeTruthy(); expect(s().drawings).toHaveLength(0)
  await user.keyboard('{Enter}'); expect(s().drawings[0]).toMatchObject({ kind: 'text', text: 'Cairo' })
})
it('double-clicking a text drawing edits it in place, and Esc restores it', async () => { /* select tool, queryRenderedFeatures returns the text layer, fire dblclick, type, Esc → text unchanged, past length unchanged */ })
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: type and edit text directly on the map`

---

### Task 10: Tool cursors

**Files:**
- Modify: `src/renderer/src/App.tsx` (map wrapper `<div className="relative row-start-2 min-w-0">` gets `data-tool={tool}`), `src/renderer/src/styles/global.css`, `DrawingHandles.tsx`
- Test: `App.test.tsx`, `DrawingHandles.test.tsx`

**Interfaces:** none new. Add `getCanvas` to `testMap.ts` (returns the inner `canvas` element).

CSS:
```css
.map-maker [data-tool]:not([data-tool='select']) .maplibregl-canvas-container.maplibregl-interactive { cursor: crosshair; }
.map-maker [data-tool='select'] .maplibregl-canvas-container.maplibregl-interactive { cursor: default; }
```
With Select, a `mousemove` hit test (`drawingAt`, at most once per animation frame) sets `map.getCanvas().style.cursor` to `move` over a drawing and `''` elsewhere. Handles keep their own cursors; the rotate handle uses `cursor: grab` (Task 14).

- [ ] **Step 1: Tests:** `data-tool` follows `setTool`; hovering a drawing sets the canvas cursor to `move` and leaving resets it.
- [ ] **Step 2–4:** run FAIL, implement, run PASS (`npx vitest run src/renderer/src/App.test.tsx src/renderer/src/components/drawing/DrawingHandles.test.tsx`).
- [ ] **Step 5: Commit** `feat: crosshair and move cursors for drawing`

---

### Task 11: Selection box, multi-move and panning

**Files:**
- Create: `src/renderer/src/components/drawing/usePanControls.ts`
- Modify: `DrawingHandles.tsx`, `DrawingsPanel.tsx`, `App.tsx` (mount `usePanControls` via `DrawingHandles`)
- Test: `DrawingHandles.test.tsx`, `DrawingsPanel.test.tsx`

**Interfaces:**
- Consumes: store `toggleSelected`, `selectMany`, `updateMany` (Task 5); `translateByPx`, `toMapPx` (Task 6).
- Produces: `usePanControls(map: MaplibreMap | null, active: boolean): void` — while `active` (crop mode off): `map.dragPan` disabled; middle-button drag pans with `map.panBy([-dx, -dy], { animate: false })`; holding Space (not in a typing target) enables `dragPan` until Space is released; a `mouseup` anywhere ends a middle-drag. Right-drag rotation is untouched.

Select tool: click selects one (Shift or Ctrl click toggles); click on empty map clears. Left-drag on empty map draws a dashed selection rectangle (overlay `div`, `border-sky-300`); on release, `queryRenderedFeatures([[x0,y0],[x1,y1]], { layers: drawing layers })` ids are selected (Shift adds to the current selection). Dragging any selected drawing moves all selected ones together: `checkpoint()` once, then `updateMany(…, { transient: true })` with `translateByPx` by the pointer's map-px delta. Vertex/curve/resize handles show only when exactly one drawing is selected; several selected show one dashed union box. Drawings list: Shift/Ctrl-click toggles, plain click selects one, every selected row is highlighted.

- [ ] **Step 1: Write the failing tests**

```ts
it('drag on empty map selects the drawings in the box, and does not pan', () => {
  act(() => s().replaceAll([pinDrawing({ id: 'a' }), pinDrawing({ id: 'b' })]))
  map.queryRenderedFeatures.mockImplementation(() => [{ layer: { id: 'map-maker-drawing:a:icon' } }, { layer: { id: 'map-maker-drawing:b:icon' } }])
  render(<DrawingHandles />)
  act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 50, 50); map.fire('mouseup', 50, 50) })
  expect(s().selectedIds.sort()).toEqual(['a', 'b']); expect(map.dragPan.disable).toHaveBeenCalled()
})
it('moving one of several selected drawings moves all, as one undo step', () => { /* select a,b; mousedown on a; mousemove; mouseup; both moved; undo → both back */ })
it('middle-drag pans the map and Space enables drag-pan', () => { /* fire pointer events with button 1 on container; expect panBy called; keydown Space → dragPan.enable */ })
it('shift-click in the list adds to the selection', async () => { /* DrawingsPanel */ })
```

- [ ] **Step 2–4:** run FAIL, implement, run PASS (`npx vitest run src/renderer/src/components/drawing`).
- [ ] **Step 5: Commit** `feat: selection box, multi-select moves and middle/space panning`

---

### Task 12: Edit keys: nudge, duplicate, copy and paste

**Files:**
- Create: `src/renderer/src/components/drawing/useEditKeys.ts`, `useEditKeys.test.tsx`
- Modify: `DrawingHandles.tsx` (its Delete/undo key effect moves into the hook)

**Interfaces:**
- Consumes: store (Task 5), `cloneDrawings` (Task 5), `translateByPx`, `drawingBox`, `boxUnion`, `fromMapPx`, `toMapPx` (Task 6).
- Produces: `useEditKeys(map: MaplibreMap | null): void`, mounted by `DrawingHandles`.

Keys (ignored when `isTypingTarget` or `defaultPrevented`): Delete (and Backspace with Select) → `removeMany(selectedIds)`; Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z unchanged; arrows → nudge selection 1 map px (Shift: 10) at `map.getZoom()`; Ctrl+D → `addMany(cloneDrawings(selected, drawings, d => translateByPx(d, 16, 16, zoom)))`; Ctrl+C → `copy()`; Ctrl+V → paste clipboard clones: if the last map `mousemove` is inside the map, shifted so the clipboard's `boxUnion` center lands on it, else shifted by (16, 16). Nudge merging: remember `{ key, revision }` after a nudge; the next nudge with the same key while `store.revision === remembered.revision` uses `updateMany(…, { transient: true })` without a new checkpoint; otherwise `checkpoint()` first.

- [ ] **Step 1: Write the failing tests**

```ts
it('arrow keys nudge the selection by 1 map px and Shift by 10, merging repeats into one undo step', async () => {
  act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
  render(<Harness />)   // mounts useEditKeys(map) with getZoom 10, getBearing 30
  await user.keyboard('{ArrowRight}{ArrowRight}{Shift>}{ArrowRight}{/Shift}')
  const dx = toMapPx((s().drawings[0] as any).at, 10).x - toMapPx([31, 30], 10).x
  expect(dx).toBeCloseTo(12, 5)
  s().undo(); expect((s().drawings[0] as any).at).toEqual([31, 30])
})
it('Ctrl+D duplicates the selection as Line 2, offset, selected, one undo step', async () => {})
it('Ctrl+C then Ctrl+V pastes at the mouse', async () => {})
it('keys typed in an input do nothing', async () => { /* focus an <input>, press ArrowRight and Delete, drawings unchanged */ })
```

(`ArrowRight` with and without Shift is the same key, so all three nudges merge into one undo step.)

- [ ] **Step 2–4:** run FAIL, implement, run PASS.
- [ ] **Step 5: Commit** `feat: nudge, duplicate, copy and paste drawings`

---

### Task 13: Pen editing handles and Smooth

**Files:**
- Modify: `DrawingHandles.tsx`, `src/renderer/src/lib/drawings/edit.ts`
- Test: `DrawingHandles.test.tsx`, `edit.test.ts`

**Interfaces:**
- Consumes: `insertOnSegment`, `setPointCurve`, `moveVertex` (Task 3); `smoothCurves`, `mirrorHandle` (Task 2).
- Produces: `smoothDrawing(drawing: Drawing): Drawing` in `edit.ts` (line/polygon/curved text: `curves = smoothCurves(points, kind === 'polygon')`; other kinds unchanged); `toggleCorner(drawing: Drawing, index: number): Drawing` (corner → smooth using `smoothCurves` for that point; smooth → `null`).

For one selected line, polygon or curved text: points as today; each smooth point shows its two handle dots joined to the point by 1 px lines. Dragging a handle moves it and mirrors the other (`mirrorHandle`); Alt-drag moves only the dragged one. Double-click a point → `toggleCorner`. The "+" between points calls `insertOnSegment` (keeps the curve shape) and then drags the new point. Clicking a point selects it (`selectedPoint` local state, ring highlight); Delete with a selected point removes that point (via `removeVertex`) instead of the drawing. Alt+click still removes a point. Routes unchanged.

- [ ] **Step 1: Tests:** handle drag mirrors (and doesn't with Alt); double-click toggles corner/smooth; `smoothDrawing` sets `curves` on lines but not routes; Delete with a selected point removes the point only; each is one undo step.
- [ ] **Step 2–4:** run FAIL, implement, run PASS.
- [ ] **Step 5: Commit** `feat: edit pen curves with handles, corners and smoothing`

---

### Task 14: Rotation

**Files:**
- Modify: `DrawingHandles.tsx`
- Test: `DrawingHandles.test.tsx`

**Interfaces:**
- Consumes: `rotateRing` (Task 4), `toMapPx`/`fromMapPx` (Task 6).
- Produces: nothing new for other tasks.

One selected rectangle, circle or text shows a round rotate handle 24 px above its box top center (text: above its anchor), joined by a 1 px line; the box and resize handles are drawn rotated (`transform: rotate(<deg>deg)` around the center, minus `map.getBearing()` for screen display). Dragging sets `rotation` (rectangle/circle) or `style.rotation` (text) to `atan2(dx, -dy)` in degrees of the pointer relative to the center in map px, normalized to −180…180; Shift rounds to 15°. One undo step per drag. Resizing a rotated shape: un-rotate the pointer around the center, run `computeDragRect` in that frame, then move the new center back by the rotation so the opposite handle stays put.

- [ ] **Step 1: Tests:** dragging the rotate handle to the right of the center sets rotation 90; Shift snaps 52° → 45°; text rotation edits `style.rotation`; resize of a 90°-rotated rectangle keeps the opposite corner in place.
- [ ] **Step 2–4:** run FAIL, implement, run PASS.
- [ ] **Step 5: Commit** `feat: rotate rectangles, circles and text with a handle`

---

### Task 15: Style bar

**Files:**
- Create: `src/renderer/src/components/drawing/StyleBar.tsx`, `StyleBar.test.tsx`, `src/renderer/src/lib/drawings/shared.ts`, `shared.test.ts`
- Modify: `App.tsx` (mount next to `DrawingHandles`), `drawingStore.ts` (`dragging: boolean`, `setDragging(on: boolean)`), `DrawingHandles.tsx` and `DrawingInteraction.tsx` (set `dragging` during drags), `DrawingStylePanel.tsx` (wrapper `id="drawing-style"`; shows "N drawings selected — use the style bar for shared settings" when several are selected)

**Interfaces:**
- Consumes: store (Task 5), `alignOffsets`, `distributeOffsets`, `drawingBox`, `boxUnion`, `translateByPx` (Task 6), `cloneDrawings` (Task 5), `smoothDrawing` (Task 13).
- Produces (`shared.ts`): `type SharedField = 'color' | 'opacity' | 'width' | 'size'`; `sharedFields(drawings: Drawing[]): SharedField[]` (a field is listed only when every drawing has it); `readShared(drawing: Drawing, field: SharedField): number | string`; `applyShared(drawing: Drawing, field: SharedField, value: number | string): Drawing`. Mapping: color → stroke `color` / text `color` / pin `color` / area `fillColor` and `strokeColor`; opacity → stroke `opacity` / text `opacity` / area `fillOpacity` (pins: none); width → stroke `width` / area `strokeWidth`; size → text `size` / pin `size`.

The bar is placed 12 px above the selection's screen box (below it when the top is under 56 px from the map top), clamped inside the map, hidden while any drag is in progress (store flag `dragging: boolean`, set by `DrawingHandles`), shown only with the Select tool. Contents:

| Selection | Controls |
|---|---|
| line / route | color · width · dashes · opacity · arrow · Smooth (line only) · ⋯ |
| polygon / rectangle / circle | fill · fill opacity · stroke · stroke width · dashes · Smooth (polygon only) · ⋯ |
| text / curved text | color · size · weight · halo · ⋯ |
| pin | shape · color · size · ⋯ (plan 2 replaces with design picker) |
| several | "N selected" · align ×6 · distribute ×2 (3+ selected) · shared fields · Duplicate · ⋯ |

Each control is compact (color swatch `<input type="color">`, number field with arrows, small select, toggle button) with an `aria-label`. Slider-like numbers commit one undo step per edit (`checkpoint` on focus/first change, transient updates while typing, as `useGesture` does). "⋯" → `setSidebarTab('draw')` then `document.getElementById('drawing-style')?.scrollIntoView({ block: 'start' })`.

- [ ] **Step 1: Write the failing tests**

```ts
it('sharedFields lists only fields every drawing has', () => {
  expect(sharedFields([lineDrawing(), polygonDrawing()])).toEqual(['color', 'opacity', 'width'])
  expect(sharedFields([lineDrawing(), pinDrawing()])).toEqual(['color'])
})
it('shows line controls above a selected line and changes its color in one undo step', async () => {})
it('aligns three selected pins left in one undo step', async () => {})
it('typing a width does not nudge or delete the drawing', async () => {})
it('⋯ opens the Draw tab', async () => {})
```

- [ ] **Step 2–4:** run FAIL, implement, run PASS.
- [ ] **Step 5: Commit** `feat: floating style bar for selected drawings`

---

### Task 16: Grouped toolbar with flyouts

**Files:**
- Modify: `src/renderer/src/lib/drawings/controls.ts`, `src/renderer/src/components/drawing/DrawingToolbar.tsx`
- Test: `DrawingToolbar.test.tsx`

**Interfaces:**
- Produces: `TOOL_KEYS` labels `pin: 'Marker'`, `line: 'Pen (line)'` (others unchanged); `TOOL_GROUPS: { id: 'select' | 'text' | 'marker' | 'pen' | 'shape'; label: string; tools: Tool[] }[]` = Select [select] · Text [text, curvedText] · Marker [pin] · Pen [line, route] · Shape [rectangle, circle, polygon].

Layout: Select | Text · Marker · Pen · Shape | Keys. Each slot: icon with the group label below (10 px), `aria-label` = the slot's current tool label, `aria-pressed` when the active tool is in the group. Slots with several tools have a corner triangle button (`aria-label="More <group> tools"`, `aria-haspopup="menu"`); clicking it, or pressing the slot for 300 ms, opens a `role="menu"` above the toolbar with `role="menuitemradio"` items (icon, label, key). Picking an item sets the tool and makes it the slot's tool; a tool key for a grouped tool also updates its slot. Menu closes on pick, Esc, or outside click. Route stays disabled with its tooltip when the basemap can't route (disabled menu item). "Keys" opens the controls guide.

- [ ] **Step 1: Tests:** pressing L then opening Pen's menu shows "Pen (line)" checked; picking Route makes the Pen slot's label "Route"; pressing C updates the Shape slot to Circle; a 300 ms press opens the menu; Route is disabled without a routable basemap.
- [ ] **Step 2–4:** run FAIL, implement, run PASS (update older toolbar tests that looked up buttons by tool name).
- [ ] **Step 5: Commit** `feat: grouped drawing toolbar with labels and tool menus`

---

### Task 17: Controls guide

**Files:**
- Modify: `src/renderer/src/lib/drawings/controls.ts`
- Test: `src/renderer/src/components/drawing/ControlsGuide.test.tsx`

Update `TOOL_CONTROLS`/`CONTROL_SECTIONS` text for every new action: pen click vs click-drag, Alt on handles, Shift angle lock, Alt to skip snapping, typing on the map, double-click to edit text, selection box, Shift/Ctrl-click, arrows / Shift+arrows, Ctrl+D, Ctrl+C / Ctrl+V, double-click point (corner/smooth), rotate handle and Shift 15°, middle-drag / Space+drag to pan, right-drag to rotate the view.

- [ ] **Step 1: Test:** the guide lists "Ctrl+D", "Space+drag" and "Click and drag" rows under the right sections.
- [ ] **Step 2–4:** run FAIL, implement, run PASS.
- [ ] **Step 5: Commit** `docs: controls guide for the new drawing actions`

---

### Task 18: Whole-suite check and real-app pass

- [ ] **Step 1:** `npm test` — all PASS. `npm run typecheck` — no errors.
- [ ] **Step 2:** Launch with `npm run dev` (use the `run` skill) and check by hand on a real map: header on one line in both themes; crosshair while drawing; pen click and click-drag curves; live preview colors; Shift 45°; snapping to a pin; typing text on the map (including Arabic "القاهرة"); selection box, Shift-click, multi-move, align, Ctrl+D/C/V, arrows with a right-drag-rotated view; rotate a rectangle; style bar positioning near the top edge; toolbar menus; middle-drag and Space+drag panning.
- [ ] **Step 3:** Export a 4K PNG and a PSD of a map with a curved line, a curved polygon and a rotated rectangle; confirm they match the preview.
- [ ] **Step 4:** Fix anything found (with a test for each fix), then commit `fix: …` per issue.
