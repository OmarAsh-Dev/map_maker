import { useEffect, useReducer, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { computeDragRect } from '../../lib/cropGeometry'
import type { HandleDir, Point, ScreenRect } from '../../lib/cropGeometry'
import { rectToCircle, rectToCorners } from '../../lib/drawings/drafts'
import { insertVertex, moveVertex, removeVertex, vertexList } from '../../lib/drawings/edit'
import { metresPerDegree } from '../../lib/drawings/geometry'
import { isTypingTarget } from '../../lib/drawings/keys'
import { DRAWING_PREFIX } from '../../lib/drawings/layers'
import { boxUnion, drawingBox, fromMapPx, toMapPx, translateByPx } from '../../lib/drawings/mapSpace'
import type { Drawing, LngLat } from '../../lib/drawings/model'
import { collectRoadLines, rerouteChanged } from '../../lib/drawings/routing'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { isSpacePanning, usePanControls } from './usePanControls'

const HIT_PADDING_PX = 6
const HANDLE_DIRS: HandleDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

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
  const layers = (map.getStyle()?.layers ?? []).map((layer) => layer.id).filter((id) => id.startsWith(DRAWING_PREFIX))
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

/** The screen rectangle around several drawings: their union box in map pixels, projected. */
function unionScreenRect(map: MaplibreMap, drawings: Drawing[]): ScreenRect {
  const zoom = map.getZoom()
  const { x, y, width, height } = boxUnion(drawings.map((d) => drawingBox(d, zoom)))
  const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]
    .map(([cx, cy]) => map.project(fromMapPx({ x: cx, y: cy }, zoom)))
  const xs = corners.map((p) => p.x)
  const ys = corners.map((p) => p.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}

function shapeScreenRect(map: MaplibreMap, drawing: Drawing): ScreenRect | null {
  let a: Point
  let b: Point
  if (drawing.kind === 'rectangle') {
    a = map.project(drawing.corners[0])
    b = map.project(drawing.corners[1])
  } else if (drawing.kind === 'circle') {
    const [mx, my] = metresPerDegree(drawing.center[1])
    const [lng, lat] = drawing.center
    a = map.project([lng - drawing.radiiM[0] / mx, lat + drawing.radiiM[1] / my])
    b = map.project([lng + drawing.radiiM[0] / mx, lat - drawing.radiiM[1] / my])
  } else {
    return null
  }
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
}

function handlePoint(rect: ScreenRect, dir: HandleDir): Point {
  const x = dir.includes('w') ? rect.x : dir.includes('e') ? rect.x + rect.width : rect.x + rect.width / 2
  const y = dir.includes('n') ? rect.y : dir.includes('s') ? rect.y + rect.height : rect.y + rect.height / 2
  return { x, y }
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

type HandleDrag =
  | { kind: 'vertex'; index: number }
  | { kind: 'insert'; afterIndex: number; inserted: boolean }
  | { kind: 'resize'; dir: HandleDir; initialRect: ScreenRect }

type MapGesture =
  | { kind: 'move'; start: LngLat; originals: Drawing[]; started: boolean }
  | { kind: 'box'; start: Point; end: Point | null; additive: boolean }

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

  usePanControls(map, !cropMode, detailScale)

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
        gesture = { kind: 'box', start: event.point, end: null, additive }
        return
      }
      // Pressing an unselected drawing selects it (Shift or Ctrl: adds it), so the drag moves it.
      if (!store.selectedIds.includes(id)) {
        store.selectMany(additive ? [...store.selectedIds, id] : [id])
        addedByPress = id
      }
      const moving = useDrawingStore.getState().selectedIds
      const originals = store.drawings.filter((d) => moving.includes(d.id))
      gesture = { kind: 'move', start: [event.lngLat.lng, event.lngLat.lat], originals, started: false }
    }
    function onMouseMove(event: MapPointerEvent) {
      if (!gesture) return
      if (gesture.kind === 'box') {
        gesture.end = event.point
        setSelectionBox(cornerBox(gesture.start, event.point))
        return
      }
      const store = useDrawingStore.getState()
      if (!gesture.started) {
        store.checkpoint()
        gesture.started = true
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
      setSelectionBox(null)
    }
  }, [map, tool])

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

  // Delete and undo keys.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTypingTarget(event.target)) return
      const store = useDrawingStore.getState()
      const key = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z' && !event.shiftKey) {
          event.preventDefault()
          store.undo()
        } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
          event.preventDefault()
          store.redo()
        }
        return
      }
      const deleteKey = event.key === 'Delete' || (event.key === 'Backspace' && store.tool === 'select')
      if (deleteKey && store.selectedId) {
        event.preventDefault()
        store.remove(store.selectedId)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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
  const unproject = (p: Point): LngLat => {
    const lngLat = map.unproject([p.x, p.y])
    return [lngLat.lng, lngLat.lat]
  }

  function begin(event: ReactPointerEvent, drag: HandleDrag) {
    event.stopPropagation()
    event.preventDefault()
    ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
    dragRef.current = { drag, original: selected!, started: false }
  }

  function onPointerMove(event: ReactPointerEvent) {
    const state = dragRef.current
    if (!state) return
    const store = useDrawingStore.getState()
    if (!state.started) {
      store.checkpoint()
      state.started = true
    }
    const { drag, original } = state
    let next: Drawing = original
    if (drag.kind === 'vertex') {
      next = moveVertex(original, drag.index, lngLatOf(event))
    } else if (drag.kind === 'insert') {
      next = moveVertex(insertVertex(original, drag.afterIndex, lngLatOf(event)), drag.afterIndex + 1, lngLatOf(event))
    } else {
      const rect = computeDragRect({ mode: 'resize', dir: drag.dir, initialRect: drag.initialRect }, mapPointOf(event), {
        alt: event.altKey, shift: event.shiftKey, lockedRatio: null,
      })
      if (original.kind === 'rectangle') next = { ...original, corners: rectToCorners(rect, unproject) }
      else if (original.kind === 'circle') next = { ...original, ...rectToCircle(rect, unproject) }
    }
    store.update(original.id, straightRoute(original, next), { transient: true })
  }

  function onPointerUp() {
    const state = dragRef.current
    dragRef.current = null
    if (!state?.started || state.original.kind !== 'route') return
    const current = useDrawingStore.getState().drawings.find((d) => d.id === state.original.id)
    if (current) useDrawingStore.getState().update(current.id, rerouted(map!, state.original, current), { transient: true })
  }

  function onVertexDown(event: ReactPointerEvent, index: number) {
    if (event.altKey) {
      event.stopPropagation()
      const removed = removeVertex(selected!, index)
      if (removed) useDrawingStore.getState().update(selected!.id, rerouted(map!, selected!, removed))
      return
    }
    begin(event, { kind: 'vertex', index })
  }

  const handleProps = { onPointerMove, onPointerUp, onPointerCancel: onPointerUp }
  const handleClass = 'pointer-events-auto absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border-2 border-sky-600 bg-white'

  const vertices = vertexList(selected)
  const screenVertices = vertices.map(toScreen)
  const closed = selected.kind === 'polygon'
  const midpoints = selected.kind === 'route' ? [] : screenVertices.flatMap((p, i) => {
    const next = screenVertices[i + 1] ?? (closed ? screenVertices[0] : null)
    return next ? [{ afterIndex: i, x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 }] : []
  })
  const mapRect = shapeScreenRect(map, selected)

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {boxOverlay}
      {screenVertices.map((p, i) => (
        <div key={`v${i}`} role="button" aria-label={`Point ${i + 1}`} {...handleProps}
          onPointerDown={(event) => onVertexDown(event, i)}
          style={{ left: p.x, top: p.y }} className={`${handleClass} cursor-move rounded-full`} />
      ))}
      {midpoints.map(({ afterIndex, x, y }) => (
        <div key={`m${afterIndex}`} role="button" aria-label={`Add point after ${afterIndex + 1}`} {...handleProps}
          onPointerDown={(event) => begin(event, { kind: 'insert', afterIndex, inserted: false })}
          style={{ left: x, top: y }} className={`${handleClass} cursor-copy rounded-full opacity-60`} />
      ))}
      {mapRect && HANDLE_DIRS.map((dir) => {
        const p = handlePoint(mapRect, dir)
        return (
          <div key={dir} role="button" aria-label={`Resize ${dir}`} {...handleProps}
            onPointerDown={(event) => begin(event, { kind: 'resize', dir, initialRect: mapRect })}
            style={{ left: p.x / detailScale, top: p.y / detailScale }} className={`${handleClass} cursor-${dir}-resize`} />
        )
      })}
    </div>
  )
}
