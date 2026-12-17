import { useEffect, useReducer, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { computeDragRect } from '../../lib/cropGeometry'
import type { HandleDir, Point, ScreenRect } from '../../lib/cropGeometry'
import { rectToCircle, rectToCorners } from '../../lib/drawings/drafts'
import { mirrorHandle } from '../../lib/drawings/curves'
import { insertOnSegment, moveVertex, removeVertex, setPointCurve, toggleCorner, vertexList } from '../../lib/drawings/edit'
import { haversineM, metresPerDegree } from '../../lib/drawings/geometry'
import { isTypingTarget } from '../../lib/drawings/keys'
import { DRAWING_PREFIX } from '../../lib/drawings/layers'
import { fromMapPx, toMapPx, translateByPx, unionScreenRect } from '../../lib/drawings/mapSpace'
import type { CurveHandles, Drawing, LngLat } from '../../lib/drawings/model'
import { collectRoadLines, rerouteChanged } from '../../lib/drawings/routing'
import { defaultCardOffset } from '../../lib/markers/model'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { useEditKeys } from './useEditKeys'
import { isSpacePanning, usePanControls } from './usePanControls'

const HIT_PADDING_PX = 6
const HANDLE_DIRS: HandleDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
/** The rotate handle sits this many screen px above the frame's top center (text: above its anchor). */
export const ROTATE_HANDLE_PX = 24
const ROTATE_SNAP_DEG = 15
/** A press on the map becomes a move or a selection box only once the pointer has gone this many screen px. */
const DRAG_THRESHOLD_PX = 3

interface MapPointerEvent {
  point: Point
  lngLat: { lng: number; lat: number }
  originalEvent: { button?: number; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }
}

type MapBox = [[number, number], [number, number]]

function drawingIdOfLayer(layerId: string): string | null {
  if (!layerId.startsWith(DRAWING_PREFIX)) return null
  const rest = layerId.slice(DRAWING_PREFIX.length)
  const cut = rest.lastIndexOf(':')
  return cut > 0 ? rest.slice(0, cut) : null
}

/** The drawings rendered inside a box of map points, topmost first. */
function drawingsIn(map: MaplibreMap, box: MapBox): string[] {
  const layers = (map.getStyle()?.layers ?? [])
    .map((layer) => layer.id)
    .filter((id) => id.startsWith(DRAWING_PREFIX) && !id.endsWith(':dim'))
  const hits = map.queryRenderedFeatures(box, layers.length > 0 ? { layers } : undefined)
  const ids = hits.map((hit) => drawingIdOfLayer(hit.layer?.id ?? '')).filter((id): id is string => id !== null)
  return [...new Set(ids)]
}

/** The topmost drawing within a few pixels of a map point. */
function drawingAt(map: MaplibreMap, point: Point): string | null {
  return drawingsIn(map, [
    [point.x - HIT_PADDING_PX, point.y - HIT_PADDING_PX],
    [point.x + HIT_PADDING_PX, point.y + HIT_PADDING_PX],
  ])[0] ?? null
}

function cornerBox(a: Point, b: Point): MapBox {
  return [[Math.min(a.x, b.x), Math.min(a.y, b.y)], [Math.max(a.x, b.x), Math.max(a.y, b.y)]]
}

/** Rotate a point around a center; positive degrees turn clockwise on a north-up map (as rotateRing). */
function rotatePoint(p: Point, center: Point, degrees: number): Point {
  if (!degrees) return p
  const rad = (degrees * Math.PI) / 180
  const dx = p.x - center.x
  const dy = p.y - center.y
  return { x: center.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: center.y + dx * Math.sin(rad) + dy * Math.cos(rad) }
}

/** Degrees in -180..180. */
function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 540) % 360 - 180
}

/**
 * A rotatable drawing in north-up map px at a zoom: the unrotated box (empty for text), the center it
 * turns around (the one areaRing uses) and its rotation. Null for drawings that don't rotate.
 */
interface ShapeFrame { box: ScreenRect; center: Point; rotation: number }

function shapeFrame(drawing: Drawing, zoom: number): ShapeFrame | null {
  const boxOf = (a: Point, b: Point): ScreenRect =>
    ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) })
  if (drawing.kind === 'rectangle') {
    const [a, b] = drawing.corners
    const center = toMapPx([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], zoom)
    return { box: boxOf(toMapPx(a, zoom), toMapPx(b, zoom)), center, rotation: drawing.rotation ?? 0 }
  }
  if (drawing.kind === 'circle') {
    const [mx, my] = metresPerDegree(drawing.center[1])
    const [lng, lat] = drawing.center
    const a = toMapPx([lng - drawing.radiiM[0] / mx, lat + drawing.radiiM[1] / my], zoom)
    const b = toMapPx([lng + drawing.radiiM[0] / mx, lat - drawing.radiiM[1] / my], zoom)
    return { box: boxOf(a, b), center: toMapPx(drawing.center, zoom), rotation: drawing.rotation ?? 0 }
  }
  if (drawing.kind === 'text') {
    const center = toMapPx(drawing.at, zoom)
    return { box: { ...center, width: 0, height: 0 }, center, rotation: drawing.style.rotation }
  }
  return null
}

function withRotation(drawing: Drawing, rotation: number): Drawing {
  if (drawing.kind === 'rectangle' || drawing.kind === 'circle') return { ...drawing, rotation }
  if (drawing.kind === 'text') return { ...drawing, style: { ...drawing.style, rotation } }
  return drawing
}

/** A handle's place on the frame, as fractions of its width and height. */
function handleFraction(dir: HandleDir): Point {
  return { x: dir.includes('w') ? 0 : dir.includes('e') ? 1 : 0.5, y: dir.includes('n') ? 0 : dir.includes('s') ? 1 : 0.5 }
}

/** Re-routes only the legs whose stops changed since `previous`; the rest keep their paths. */
function rerouted(map: MaplibreMap, previous: Drawing, next: Drawing): Drawing {
  if (previous.kind !== 'route' || next.kind !== 'route') return next
  return { ...next, ...rerouteChanged(collectRoadLines(map), previous, next.stops) }
}

/** While a stop is dragged, its legs are straight and every other leg keeps its path. */
function straightRoute(previous: Drawing, next: Drawing): Drawing {
  if (previous.kind !== 'route' || next.kind !== 'route') return next
  return { ...next, ...rerouteChanged([], previous, next.stops) }
}

/** Lines, areas and curved text: the drawings whose points can have curve handles. */
function isPath(drawing: Drawing): drawing is Extract<Drawing, { kind: 'line' | 'polygon' | 'curvedText' }> {
  return drawing.kind === 'line' || drawing.kind === 'polygon' || drawing.kind === 'curvedText'
}

function pointCurve(drawing: Drawing, index: number): CurveHandles | null {
  return isPath(drawing) ? drawing.curves?.[index] ?? null : null
}

type HandleDrag =
  | { kind: 'vertex'; index: number }
  | { kind: 'curve'; index: number; side: 'in' | 'out'; /** Alt: move this handle without mirroring the other. */ alone: boolean }
  | { kind: 'insert'; afterIndex: number; inserted: boolean }
  | { kind: 'resize'; dir: HandleDir }
  | { kind: 'rotate' }
  | { kind: 'radius' }
  | { kind: 'callout' }

/** press: where the press was (map points); nothing happens until the pointer is past the drag threshold. */
type MapGesture =
  | { kind: 'move'; press: Point; start: LngLat; originals: Drawing[]; started: boolean }
  | { kind: 'box'; press: Point; start: Point; end: Point | null; additive: boolean; started: boolean }

/** Selection, moving and reshaping with the Select tool, panning, plus Delete and undo keys. */
export default function DrawingHandles({ detailScale = 1 }: { detailScale?: number }) {
  const map = useExportStore((state) => state.mapInstance) as MaplibreMap | null
  const cropMode = useExportStore((state) => state.cropMode)
  const tool = useDrawingStore((state) => state.tool)
  const drawings = useDrawingStore((state) => state.drawings)
  const selectedIds = useDrawingStore((state) => state.selectedIds)
  const selected = useDrawingStore((state) => state.drawings.find((d) => d.id === state.selectedId) ?? null)
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [selectionBox, setSelectionBox] = useState<MapBox | null>(null)
  const dragRef = useRef<{ drag: HandleDrag; original: Drawing; started: boolean } | null>(null)
  const [rotating, setRotating] = useState(false)
  // The clicked point of the selected line, area or curved text: Delete removes it instead of the drawing.
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null)
  const selectedId = selected?.id ?? null

  usePanControls(map, !cropMode, detailScale)
  useEditKeys(map, detailScale)

  useEffect(() => { setSelectedPoint(null) }, [selectedId])

  // A handle drag whose drawing goes away (Delete or undo mid-drag) never gets its pointerup.
  useEffect(() => () => {
    if (!dragRef.current) return
    dragRef.current = null
    setRotating(false)
    useDrawingStore.getState().setDragging(false)
  }, [selectedId])

  // Delete or Backspace removes the selected point. Capture phase, so it runs before useEditKeys,
  // which skips the prevented event and so keeps the drawing. Pressing the map drops the point selection.
  useEffect(() => {
    if (selectedPoint === null) return
    const index = selectedPoint
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTypingTarget(event.target) || event.ctrlKey || event.metaKey) return
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      const store = useDrawingStore.getState()
      const drawing = store.drawings.find((d) => d.id === store.selectedId)
      if (store.tool !== 'select' || !drawing || !isPath(drawing) || index >= drawing.points.length) return
      event.preventDefault()
      // Below the minimum point count nothing is removed, as with Alt+click.
      const removed = removeVertex(drawing, index)
      if (!removed) return
      store.update(drawing.id, removed)
      setSelectedPoint(null)
    }
    const clear = () => setSelectedPoint(null)
    window.addEventListener('keydown', onKeyDown, true)
    map?.on('mousedown', clear)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      map?.off('mousedown', clear)
    }
  }, [map, selectedPoint])

  // Handles follow the map.
  useEffect(() => {
    if (!map) return
    map.on('move', rerender)
    return () => { map.off('move', rerender) }
  }, [map])

  // Click to select (Shift or Ctrl toggles), drag the selection to move it, drag elsewhere for a selection box.
  useEffect(() => {
    if (!map || tool !== 'select') return
    let gesture: MapGesture | null = null
    // The drawing a press just added to the selection: the click that ends that press must not toggle it off.
    let addedByPress: string | null = null

    function onClick(event: MapPointerEvent) {
      if (useExportStore.getState().cropMode) return
      const id = drawingAt(map!, event.point)
      const { shiftKey, ctrlKey, metaKey } = event.originalEvent
      const added = addedByPress
      addedByPress = null
      if (shiftKey || ctrlKey || metaKey) {
        if (id && id !== added) useDrawingStore.getState().toggleSelected(id)
      } else {
        useDrawingStore.getState().select(id)
      }
    }
    // Double-clicking text types into it on the map, instead of zooming in.
    function onDoubleClick(event: MapPointerEvent & { preventDefault(): void }) {
      if (useExportStore.getState().cropMode) return
      const id = drawingAt(map!, event.point)
      const drawing = useDrawingStore.getState().drawings.find((d) => d.id === id)
      if (drawing?.kind !== 'text' && drawing?.kind !== 'curvedText') return
      event.preventDefault()
      useDrawingStore.getState().editText(drawing.id)
    }
    function onMouseDown(event: MapPointerEvent) {
      if ((event.originalEvent.button ?? 0) !== 0 || useExportStore.getState().cropMode || isSpacePanning()) return
      const store = useDrawingStore.getState()
      const id = drawingAt(map!, event.point)
      const { shiftKey, ctrlKey, metaKey } = event.originalEvent
      const additive = Boolean(shiftKey || ctrlKey || metaKey)
      addedByPress = null
      if (!id) {
        gesture = { kind: 'box', press: event.point, start: event.point, end: null, additive, started: false }
        return
      }
      // Pressing an unselected drawing selects it (Shift or Ctrl: adds it), so the drag moves it.
      if (!store.selectedIds.includes(id)) {
        store.selectMany(additive ? [...store.selectedIds, id] : [id])
        addedByPress = id
      }
      const moving = useDrawingStore.getState().selectedIds
      const originals = store.drawings.filter((d) => moving.includes(d.id))
      gesture = { kind: 'move', press: event.point, start: [event.lngLat.lng, event.lngLat.lat], originals, started: false }
    }
    function onMouseMove(event: MapPointerEvent) {
      if (!gesture) return
      const store = useDrawingStore.getState()
      if (!gesture.started) {
        // A click with a little jitter only selects: no move, no undo step, no selection box.
        const { press } = gesture
        if (Math.hypot(event.point.x - press.x, event.point.y - press.y) <= DRAG_THRESHOLD_PX * detailScale) return
        gesture.started = true
        store.setDragging(true)
        if (gesture.kind === 'move') store.checkpoint()
      }
      if (gesture.kind === 'box') {
        gesture.end = event.point
        setSelectionBox(cornerBox(gesture.start, event.point))
        return
      }
      // The pointer's delta in north-up map pixels, so a rotated view doesn't skew the move.
      const zoom = map!.getZoom()
      const from = toMapPx(gesture.start, zoom)
      const to = toMapPx([event.lngLat.lng, event.lngLat.lat], zoom)
      const moved = gesture.originals.map((d) => translateByPx(d, to.x - from.x, to.y - from.y, zoom))
      store.updateMany(moved, { transient: true })
    }
    function onMouseUp() {
      const ended = gesture
      gesture = null
      if (ended) useDrawingStore.getState().setDragging(false)
      if (ended?.kind !== 'box' || !ended.end) return
      setSelectionBox(null)
      const store = useDrawingStore.getState()
      const ids = drawingsIn(map!, cornerBox(ended.start, ended.end))
      store.selectMany(ended.additive ? [...store.selectedIds, ...ids] : ids)
    }
    const handlers = [
      ['click', onClick], ['dblclick', onDoubleClick], ['mousedown', onMouseDown], ['mousemove', onMouseMove], ['mouseup', onMouseUp],
    ] as const
    for (const [type, fn] of handlers) map.on(type, fn as never)
    // A release off the map (over the sidebar or toolbar) must end the move too.
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      for (const [type, fn] of handlers) map.off(type, fn as never)
      window.removeEventListener('mouseup', onMouseUp)
      if (gesture) useDrawingStore.getState().setDragging(false)
      setSelectionBox(null)
    }
  }, [map, tool, detailScale])

  // Hovering a drawing shows the move cursor (checked at most once per frame).
  useEffect(() => {
    if (!map || tool !== 'select') return
    const canvas = map.getCanvas()
    let frame = 0
    let latest: Point | null = null
    function onHover(event: MapPointerEvent) {
      latest = event.point
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!latest) return
        const over = !useExportStore.getState().cropMode && drawingAt(map!, latest) !== null
        canvas.style.cursor = over ? 'move' : ''
      })
    }
    map.on('mousemove', onHover as never)
    return () => {
      map.off('mousemove', onHover as never)
      if (frame) cancelAnimationFrame(frame)
      canvas.style.cursor = ''
    }
  }, [map, tool])

  if (!map || tool !== 'select') return null

  const boxOverlay = selectionBox && (
    <div aria-label="Selection box"
      style={{
        left: selectionBox[0][0] / detailScale, top: selectionBox[0][1] / detailScale,
        width: (selectionBox[1][0] - selectionBox[0][0]) / detailScale, height: (selectionBox[1][1] - selectionBox[0][1]) / detailScale,
      }}
      className="absolute border border-dashed border-sky-300 bg-sky-300/10" />
  )

  if (!selected) {
    const several = selectedIds.length > 1 ? drawings.filter((d) => selectedIds.includes(d.id)) : []
    const union = several.length > 1 ? unionScreenRect(map, several) : null
    if (!boxOverlay && !union) return null
    return (
      <div className="pointer-events-none absolute inset-0 z-20">
        {union && (
          <div aria-label="Selected drawings"
            style={{ left: union.x / detailScale, top: union.y / detailScale, width: union.width / detailScale, height: union.height / detailScale }}
            className="absolute border border-dashed border-sky-600" />
        )}
        {boxOverlay}
      </div>
    )
  }

  const toScreen = (p: LngLat): Point => {
    const projected = map.project(p)
    return { x: projected.x / detailScale, y: projected.y / detailScale }
  }
  const mapPointOf = (event: ReactPointerEvent): Point => {
    const rect = map.getContainer().getBoundingClientRect()
    return { x: (event.clientX - rect.left) * detailScale, y: (event.clientY - rect.top) * detailScale }
  }
  const lngLatOf = (event: ReactPointerEvent): LngLat => {
    const point = mapPointOf(event)
    const lngLat = map.unproject([point.x, point.y])
    return [lngLat.lng, lngLat.lat]
  }

  function begin(event: ReactPointerEvent, drag: HandleDrag) {
    event.stopPropagation()
    event.preventDefault()
    ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
    dragRef.current = { drag, original: selected!, started: false }
    if (drag.kind === 'rotate') setRotating(true)
  }

  function onPointerMove(event: ReactPointerEvent) {
    const state = dragRef.current
    if (!state) return
    const store = useDrawingStore.getState()
    if (!state.started) {
      store.checkpoint()
      store.setDragging(true)
      state.started = true
    }
    const { drag, original } = state
    let next: Drawing = original
    if (drag.kind === 'vertex') {
      next = moveVertex(original, drag.index, lngLatOf(event))
    } else if (drag.kind === 'curve') {
      const curve = pointCurve(original, drag.index)
      if (!curve) return
      const handle = lngLatOf(event)
      const otherSide = drag.side === 'in' ? 'out' : 'in'
      const other = drag.alone || event.altKey ? curve[otherSide] : mirrorHandle(vertexList(original)[drag.index], handle)
      next = setPointCurve(original, drag.index, drag.side === 'in' ? { in: handle, out: other } : { in: other, out: handle })
    } else if (drag.kind === 'insert') {
      // Split the segment where its curve is (keeping the shape), then drag the new point.
      next = moveVertex(insertOnSegment(original, drag.afterIndex), drag.afterIndex + 1, lngLatOf(event))
    } else if (drag.kind === 'radius') {
      if (original.kind !== 'pin' || original.style.marker?.design !== 'spotlight') return
      const radiusM = Math.min(10_000, Math.max(10, Math.round(haversineM(original.at, lngLatOf(event)))))
      next = {
        ...original,
        style: { ...original.style, marker: { ...original.style.marker, radiusM } },
      }
    } else if (drag.kind === 'callout') {
      if (original.kind !== 'pin' || original.style.marker?.design !== 'pulseCallout') return
      const dot = map!.project(original.at)
      const pt = mapPointOf(event)
      const scale = Math.max(0.01, original.style.size * detailScale)
      const cardOffset = {
        x: Math.round((pt.x - dot.x) / scale),
        y: Math.round((pt.y - dot.y) / scale),
      }
      next = {
        ...original,
        style: { ...original.style, marker: { ...original.style.marker, cardOffset } },
      }
    } else {
      // Angles and sizes in north-up map px, so a rotated view doesn't skew them.
      const zoom = map!.getZoom()
      const frame = shapeFrame(original, zoom)
      if (!frame) return
      const pointer = toMapPx(lngLatOf(event), zoom)
      if (drag.kind === 'rotate') {
        let degrees = (Math.atan2(pointer.x - frame.center.x, -(pointer.y - frame.center.y)) * 180) / Math.PI
        if (event.shiftKey) degrees = Math.round(degrees / ROTATE_SNAP_DEG) * ROTATE_SNAP_DEG
        next = withRotation(original, normalizeDegrees(degrees))
      } else {
        // Resize in the shape's own (unrotated) frame, then turn the new center back so the opposite handle stays put.
        const local = rotatePoint(pointer, frame.center, -frame.rotation)
        const rect = computeDragRect({ mode: 'resize', dir: drag.dir, initialRect: frame.box }, local, {
          alt: event.altKey, shift: event.shiftKey, lockedRatio: null,
        })
        const center = rotatePoint({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, frame.center, frame.rotation)
        const placed = { ...rect, x: center.x - rect.width / 2, y: center.y - rect.height / 2 }
        const unproject = (p: Point) => fromMapPx(p, zoom)
        if (original.kind === 'rectangle') next = { ...original, corners: rectToCorners(placed, unproject) }
        else if (original.kind === 'circle') next = { ...original, ...rectToCircle(placed, unproject) }
      }
    }
    store.update(original.id, straightRoute(original, next), { transient: true })
  }

  function onPointerUp() {
    const state = dragRef.current
    dragRef.current = null
    setRotating(false)
    useDrawingStore.getState().setDragging(false)
    if (!state?.started || state.original.kind !== 'route') return
    const current = useDrawingStore.getState().drawings.find((d) => d.id === state.original.id)
    if (current) useDrawingStore.getState().update(current.id, rerouted(map!, state.original, current), { transient: true })
  }

  function onVertexDown(event: ReactPointerEvent, index: number) {
    if (event.altKey) {
      event.stopPropagation()
      const removed = removeVertex(selected!, index)
      if (removed) useDrawingStore.getState().update(selected!.id, rerouted(map!, selected!, removed))
      setSelectedPoint(null)
      return
    }
    if (isPath(selected!)) setSelectedPoint(index)
    begin(event, { kind: 'vertex', index })
  }

  // Double-clicking a point switches it between corner and smooth (and must not reach the map's text editing).
  function onVertexDoubleClick(event: ReactMouseEvent, index: number) {
    event.stopPropagation()
    event.preventDefault()
    useDrawingStore.getState().update(selected!.id, toggleCorner(selected!, index))
  }

  const handleProps = { onPointerMove, onPointerUp, onPointerCancel: onPointerUp }
  const handleClass = 'pointer-events-auto absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border-2 border-sky-600 bg-white'

  const vertices = vertexList(selected)
  const screenVertices = vertices.map(toScreen)
  const path = isPath(selected)
  const segmentCount = !path ? 0 : selected.kind === 'polygon' ? vertices.length : vertices.length - 1
  // The "+" sits where a split would put the new point: halfway along the (possibly curved) segment.
  const midpoints = Array.from({ length: segmentCount }, (_, i) => ({
    afterIndex: i, ...toScreen(vertexList(insertOnSegment(selected, i))[i + 1]),
  }))
  const curveHandles = screenVertices.flatMap((point, index) => {
    const curve = pointCurve(selected, index)
    return curve ? [{ index, point, in: toScreen(curve.in), out: toScreen(curve.out) }] : []
  })
  const sides = ['in', 'out'] as const
  // Rectangles, circles and text: a frame turned by the drawing's rotation, less the view's bearing.
  const zoom = map.getZoom()
  const frame = shapeFrame(selected, zoom)
  const screenFrame = frame && (() => {
    const at = (dx: number, dy: number) =>
      toScreen(fromMapPx(rotatePoint({ x: frame.center.x + dx, y: frame.center.y + dy }, frame.center, frame.rotation), zoom))
    const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
    const { width, height } = frame.box
    const center = at(0, 0)
    return {
      center,
      width: distance(at(-width / 2, 0), at(width / 2, 0)),
      height: distance(at(0, -height / 2), at(0, height / 2)),
      degrees: frame.rotation - map.getBearing(),
    }
  })()
  const resizable = selected.kind === 'rectangle' || selected.kind === 'circle'
  const spotlightHandle =
    selectedIds.length === 1 && selected.kind === 'pin' && selected.style.marker?.design === 'spotlight'
      ? (() => {
          const [mx] = metresPerDegree(selected.at[1])
          return toScreen([selected.at[0] + selected.style.marker.radiusM / mx, selected.at[1]])
        })()
      : null
  const calloutHandle =
    selectedIds.length === 1 && selected.kind === 'pin' && selected.style.marker?.design === 'pulseCallout'
      ? (() => {
          const dot = map.project(selected.at)
          const off = selected.style.marker.cardOffset ?? defaultCardOffset(selected.style.marker.cardSide)
          const scale = selected.style.size * detailScale
          return { x: (dot.x + off.x * scale) / detailScale, y: (dot.y + off.y * scale) / detailScale }
        })()
      : null

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {boxOverlay}
      {curveHandles.length > 0 && (
        <svg aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
          {curveHandles.flatMap((h) => sides.map((side) => (
            <line key={`${side}${h.index}`} x1={h.point.x} y1={h.point.y} x2={h[side].x} y2={h[side].y}
              strokeWidth={1} className="stroke-sky-600" />
          )))}
        </svg>
      )}
      {curveHandles.flatMap((h) => sides.map((side) => (
        <div key={`${side}${h.index}`} role="button" aria-label={`Handle ${side} ${h.index + 1}`} {...handleProps}
          onPointerDown={(event) => begin(event, { kind: 'curve', index: h.index, side, alone: event.altKey })}
          onDoubleClick={(event) => event.stopPropagation()}
          style={{ left: h[side].x, top: h[side].y }}
          className="pointer-events-auto absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full bg-sky-600" />
      )))}
      {screenVertices.map((p, i) => (
        <div key={`v${i}`} role="button" aria-label={`Point ${i + 1}`} {...handleProps}
          aria-pressed={path ? selectedPoint === i : undefined}
          onPointerDown={(event) => onVertexDown(event, i)}
          onDoubleClick={path ? (event) => onVertexDoubleClick(event, i) : undefined}
          style={{ left: p.x, top: p.y }}
          className={`${handleClass} cursor-move rounded-full ${selectedPoint === i ? 'ring-2 ring-sky-400' : ''}`} />
      ))}
      {midpoints.map(({ afterIndex, x, y }) => (
        <div key={`m${afterIndex}`} role="button" aria-label={`Add point after ${afterIndex + 1}`} {...handleProps}
          onPointerDown={(event) => begin(event, { kind: 'insert', afterIndex, inserted: false })}
          style={{ left: x, top: y }} className={`${handleClass} cursor-copy rounded-full opacity-60`} />
      ))}
      {spotlightHandle && (
        <div role="button" aria-label="Spotlight radius" {...handleProps}
          onPointerDown={(event) => begin(event, { kind: 'radius' })}
          style={{ left: spotlightHandle.x, top: spotlightHandle.y }}
          className={`${handleClass} cursor-ew-resize rounded-full`} />
      )}
      {calloutHandle && (
        <div role="button" aria-label="Callout card" {...handleProps}
          onPointerDown={(event) => begin(event, { kind: 'callout' })}
          style={{ left: calloutHandle.x, top: calloutHandle.y }}
          className={`${handleClass} cursor-move rounded-full`} />
      )}
      {screenFrame && (
        <div aria-label="Selection frame"
          style={{
            left: screenFrame.center.x - screenFrame.width / 2, top: screenFrame.center.y - screenFrame.height / 2,
            width: screenFrame.width, height: screenFrame.height, transform: `rotate(${screenFrame.degrees}deg)`,
          }}
          className="absolute">
          {resizable && <div className="absolute inset-0 border border-sky-600" />}
          <div style={{ height: ROTATE_HANDLE_PX }} className="absolute bottom-full left-1/2 w-px bg-sky-600" />
          <div role="button" aria-label="Rotate" {...handleProps}
            onPointerDown={(event) => begin(event, { kind: 'rotate' })}
            style={{ left: '50%', top: -ROTATE_HANDLE_PX }}
            className={`${handleClass} rounded-full ${rotating ? 'cursor-grabbing' : 'cursor-grab'}`} />
          {resizable && HANDLE_DIRS.map((dir) => {
            const f = handleFraction(dir)
            return (
              <div key={dir} role="button" aria-label={`Resize ${dir}`} {...handleProps}
                onPointerDown={(event) => begin(event, { kind: 'resize', dir })}
                style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%` }} className={`${handleClass} cursor-${dir}-resize`} />
            )
          })}
        </div>
      )}
    </div>
  )
}
