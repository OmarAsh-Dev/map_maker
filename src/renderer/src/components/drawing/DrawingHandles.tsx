import { useEffect, useReducer, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { computeDragRect } from '../../lib/cropGeometry'
import type { HandleDir, Point, ScreenRect } from '../../lib/cropGeometry'
import { rectToCircle, rectToCorners } from '../../lib/drawings/drafts'
import { insertVertex, moveVertex, removeVertex, translateDrawing, vertexList } from '../../lib/drawings/edit'
import { metresPerDegree } from '../../lib/drawings/geometry'
import { isTypingTarget } from '../../lib/drawings/keys'
import { DRAWING_PREFIX } from '../../lib/drawings/layers'
import type { Drawing, LngLat } from '../../lib/drawings/model'
import { collectRoadLines, rerouteChanged } from '../../lib/drawings/routing'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'

const HIT_PADDING_PX = 6
const HANDLE_DIRS: HandleDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

interface MapPointerEvent {
  point: Point
  lngLat: { lng: number; lat: number }
  originalEvent: { button?: number }
}

function drawingIdOfLayer(layerId: string): string | null {
  if (!layerId.startsWith(DRAWING_PREFIX)) return null
  const rest = layerId.slice(DRAWING_PREFIX.length)
  const cut = rest.lastIndexOf(':')
  return cut > 0 ? rest.slice(0, cut) : null
}

/** The topmost drawing within a few pixels of a map point. */
function drawingAt(map: MaplibreMap, point: Point): string | null {
  const layers = (map.getStyle()?.layers ?? []).map((layer) => layer.id).filter((id) => id.startsWith(DRAWING_PREFIX))
  const box: [[number, number], [number, number]] = [
    [point.x - HIT_PADDING_PX, point.y - HIT_PADDING_PX],
    [point.x + HIT_PADDING_PX, point.y + HIT_PADDING_PX],
  ]
  const hits = map.queryRenderedFeatures(box, layers.length > 0 ? { layers } : undefined)
  for (const hit of hits) {
    const id = drawingIdOfLayer(hit.layer?.id ?? '')
    if (id) return id
  }
  return null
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

/** Selection, moving and reshaping with the Select tool, plus Delete and undo keys. */
export default function DrawingHandles({ detailScale = 1 }: { detailScale?: number }) {
  const map = useExportStore((state) => state.mapInstance) as MaplibreMap | null
  const tool = useDrawingStore((state) => state.tool)
  const selected = useDrawingStore((state) => state.drawings.find((d) => d.id === state.selectedId) ?? null)
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const dragRef = useRef<{ drag: HandleDrag; original: Drawing; started: boolean } | null>(null)

  // Handles follow the map.
  useEffect(() => {
    if (!map) return
    map.on('move', rerender)
    return () => { map.off('move', rerender) }
  }, [map])

  // Click to select, drag the selected drawing to move it.
  useEffect(() => {
    if (!map || tool !== 'select') return
    let move: { start: LngLat; original: Drawing; started: boolean } | null = null

    function onClick(event: MapPointerEvent) {
      if (useExportStore.getState().cropMode) return
      useDrawingStore.getState().select(drawingAt(map!, event.point))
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
      if ((event.originalEvent.button ?? 0) !== 0 || useExportStore.getState().cropMode) return
      const { selectedId, drawings } = useDrawingStore.getState()
      if (!selectedId || drawingAt(map!, event.point) !== selectedId) return
      const original = drawings.find((d) => d.id === selectedId)
      if (!original) return
      move = { start: [event.lngLat.lng, event.lngLat.lat], original, started: false }
      map!.dragPan.disable()
    }
    function onMouseMove(event: MapPointerEvent) {
      if (!move) return
      const store = useDrawingStore.getState()
      if (!move.started) {
        store.checkpoint()
        move.started = true
      }
      const moved = translateDrawing(move.original, event.lngLat.lng - move.start[0], event.lngLat.lat - move.start[1])
      store.update(move.original.id, moved, { transient: true })
    }
    function onMouseUp() {
      if (!move) return
      move = null
      map!.dragPan.enable()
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
      if (move) map.dragPan.enable()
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

  if (!map || !selected || tool !== 'select') return null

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
