import { useEffect, useRef, useState } from 'react'
import type { GeoJSONSource, LayerSpecification, Map as MaplibreMap } from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import { computeDragRect } from '../../lib/cropGeometry'
import type { Point, ScreenRect } from '../../lib/cropGeometry'
import {
  addPoint, canFinish, closesPolygon, isPointDraft, rectToCircle, rectToCorners, removeLastPoint,
} from '../../lib/drawings/drafts'
import type { Draft, PointDraft } from '../../lib/drawings/drafts'
import { vertexList } from '../../lib/drawings/edit'
import { areaRing } from '../../lib/drawings/geometry'
import { addDrawingImages, ARROW_IMAGE_ID } from '../../lib/drawings/images'
import { DRAFT_PREFIX, draftLayers, draftSourceId, drawingSourceData } from '../../lib/drawings/layers'
import { isTypingTarget } from '../../lib/drawings/keys'
import {
  DEFAULT_AREA_STYLE, DEFAULT_PIN_STYLE, DEFAULT_STROKE_STYLE, DEFAULT_TEXT_STYLE, nextDrawingName,
} from '../../lib/drawings/model'
import type { Drawing, DrawingKind, LngLat } from '../../lib/drawings/model'
import { collectRoadLines, routeStops } from '../../lib/drawings/routing'
import { useDrawingStore } from '../../stores/drawingStore'
import type { Tool } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'

interface MapPointerEvent {
  point: Point
  lngLat: { lng: number; lat: number }
  originalEvent: { altKey: boolean; shiftKey: boolean; button?: number }
}

const DRAFT_COLOR = '#0284c7'
const MIN_SHAPE_PX = 4
const SAME_POINT_PX = 3

function toLngLat(event: MapPointerEvent): LngLat {
  return [event.lngLat.lng, event.lngLat.lat]
}

const DEFAULT_STYLES: Record<DrawingKind, Drawing['style']> = {
  text: DEFAULT_TEXT_STYLE,
  curvedText: DEFAULT_TEXT_STYLE,
  pin: DEFAULT_PIN_STYLE,
  line: DEFAULT_STROKE_STYLE,
  route: DEFAULT_STROKE_STYLE,
  polygon: DEFAULT_AREA_STYLE,
  rectangle: DEFAULT_AREA_STYLE,
  circle: DEFAULT_AREA_STYLE,
}

type NewDrawing = { [K in Drawing['kind']]: Omit<Extract<Drawing, { kind: K }>, 'id' | 'name' | 'named' | 'hidden' | 'style'> }[Drawing['kind']]

function makeDrawing(fields: NewDrawing, id: string, name: string): Drawing {
  const style = useDrawingStore.getState().lastStyles[fields.kind] ?? DEFAULT_STYLES[fields.kind]
  return { id, name, named: false, hidden: false, style, ...fields } as Drawing
}

function addDrawing(fields: NewDrawing): void {
  const store = useDrawingStore.getState()
  store.add(makeDrawing(fields, crypto.randomUUID(), nextDrawingName(fields.kind, store.drawings)))
}

function draftDrawing(draft: Draft, unproject: (p: Point) => LngLat, hover: LngLat | null): Drawing {
  if (!isPointDraft(draft)) {
    return makeDrawing(draft.kind === 'rectangle'
      ? { kind: 'rectangle', corners: rectToCorners(draft.rect, unproject) }
      : { kind: 'circle', ...rectToCircle(draft.rect, unproject) }, 'draft', '')
  }
  const points = hover ? [...draft.points, hover] : draft.points
  if (draft.kind === 'route') {
    // Keep the cursor segment responsive. Road routing runs once on finish.
    const legs = points.slice(1).map(() => ({ routed: true }))
    return makeDrawing({ kind: 'route', stops: points, path: points, legs }, 'draft', '')
  }
  if (draft.kind === 'curvedText') return makeDrawing({ kind: 'curvedText', points, text: '' }, 'draft', '')
  return makeDrawing({ kind: draft.kind, points }, 'draft', '')
}

function needsGuide(drawing: Drawing): boolean {
  if (drawing.kind === 'curvedText') return true
  if ('strokeWidth' in drawing.style) return drawing.style.strokeWidth === 0
  return 'width' in drawing.style && (drawing.style.width === 0 || drawing.style.opacity === 0)
}

function draftFeatures(drawing: Drawing, guide: boolean): FeatureCollection {
  const points = vertexList(drawing)
  const features: Feature[] = []
  // A polygon's first segment is a line until it has three vertices.
  if (drawing.kind === 'curvedText' || (drawing.kind === 'polygon' && points.length < 3)) {
    if (points.length >= 2) {
      features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: points }, properties: {} })
    }
  } else if (points.length >= 2 || drawing.kind === 'rectangle' || drawing.kind === 'circle') {
    features.push(...drawingSourceData(drawing).features)
  }
  if (guide) {
    const vertices = drawing.kind === 'rectangle' ? areaRing(drawing).slice(0, -1) : points
    for (const coordinates of vertices) {
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: { role: 'vertex' } })
    }
  }
  return { type: 'FeatureCollection', features }
}

function guideLayers(source: string, scale: number): LayerSpecification[] {
  return [
    {
      id: DRAFT_PREFIX + 'guide', type: 'line', source,
      paint: { 'line-color': DRAFT_COLOR, 'line-width': scale, 'line-dasharray': [2, 2] },
    },
    {
      id: DRAFT_PREFIX + 'points', type: 'circle', source, filter: ['==', ['get', 'role'], 'vertex'],
      paint: {
        'circle-radius': 4 * scale, 'circle-color': '#ffffff',
        'circle-stroke-color': DRAFT_COLOR, 'circle-stroke-width': scale,
      },
    },
  ]
}

/** Reuse the source and layers while only the cursor position changes. */
function showDraft(map: MaplibreMap, drawing: Drawing | null, scale: number, previousStyle?: Drawing['style']): void {
  // Avoid serializing the entire map style on every mouse move.
  if (drawing && previousStyle === drawing.style) {
    const source = map.getSource(draftSourceId(drawing)) as GeoJSONSource | undefined
    if (source) {
      source.setData(draftFeatures(drawing, needsGuide(drawing)))
      return
    }
  }
  // isStyleLoaded() stays false while any source (even this one) is loading.
  const style = map.getStyle()
  if (!style) return
  for (const layer of style.layers) {
    if (layer.id.startsWith(DRAFT_PREFIX)) map.removeLayer(layer.id)
  }
  if (!drawing) {
    for (const id of Object.keys(style.sources)) {
      if (id.startsWith(DRAFT_PREFIX)) map.removeSource(id)
    }
    return
  }

  const id = draftSourceId(drawing)
  const guide = needsGuide(drawing)
  const data = draftFeatures(drawing, guide)
  const source = map.getSource(id) as GeoJSONSource | undefined
  if (source) source.setData(data)
  else map.addSource(id, { type: 'geojson', data })

  // Curved text has no letters until the words box opens.
  const layers = drawing.kind === 'curvedText' ? [] : draftLayers(drawing, scale)
  if (guide) layers.push(...guideLayers(id, scale))
  if ((drawing.kind === 'line' || drawing.kind === 'route') && drawing.style.arrow) {
    addDrawingImages(map, [ARROW_IMAGE_ID])
  }
  for (const layer of layers) map.addLayer(layer)
}

const POINT_TOOLS: Tool[] = ['line', 'polygon', 'route', 'curvedText']

export const FINISH_HINT = 'Double-click or click the last point to finish · Enter finishes · Esc cancels · Backspace removes the last point'

/** Where the words box opens: a point on screen, and the text or curved text it will make. */
type TextTarget = { point: Point; lngLat: LngLat; curve?: LngLat[] }

/** detailScale: how much the map container is enlarged for the preview detail level (2 ** level). */
export default function DrawingInteraction({ detailScale = 1 }: { detailScale?: number }) {
  const map = useExportStore((state) => state.mapInstance) as MaplibreMap | null
  const cropMode = useExportStore((state) => state.cropMode)
  const tool = useDrawingStore((state) => state.tool)
  const draftRef = useRef<Draft | null>(null)
  const dragStartRef = useRef<Point | null>(null)
  const hoverRef = useRef<LngLat | null>(null)
  const [textAt, setTextAt] = useState<TextTarget | null>(null)
  const [drawingPoints, setDrawingPoints] = useState(false)

  // Drawing and area selection never run together.
  useEffect(() => {
    if (tool !== 'select' && useExportStore.getState().cropMode) useExportStore.getState().setCropMode(false)
  }, [tool])
  useEffect(() => {
    if (cropMode && useDrawingStore.getState().tool !== 'select') useDrawingStore.getState().setTool('select')
  }, [cropMode])

  useEffect(() => {
    if (!map) return
    const unproject = (p: Point): LngLat => {
      const lngLat = map.unproject([p.x, p.y])
      return [lngLat.lng, lngLat.lat]
    }
    let previousStyle: Drawing['style'] | undefined
    const refresh = () => {
      const draft = draftRef.current
      const drawing = draft ? draftDrawing(draft, unproject, hoverRef.current) : null
      showDraft(map, drawing, detailScale, previousStyle)
      previousStyle = drawing?.style
    }
    const setDraft = (draft: Draft | null) => {
      draftRef.current = draft
      setDrawingPoints(isPointDraft(draft))
      refresh()
    }

    if (tool !== 'select') map.doubleClickZoom.disable()
    const shapeTool = tool === 'rectangle' || tool === 'circle'
    if (shapeTool) map.dragPan.disable()

    function finishPoints(): void {
      const draft = draftRef.current
      if (!isPointDraft(draft) || !canFinish(draft)) return
      if (draft.kind === 'route') {
        addDrawing({ kind: 'route', ...routeStops(collectRoadLines(map!), draft.points) })
      } else if (draft.kind === 'curvedText') {
        // The words come next, in a box at the middle of the curve.
        const middle = draft.points[Math.floor((draft.points.length - 1) / 2)]
        const next = draft.points[Math.floor((draft.points.length - 1) / 2) + 1]
        const at: LngLat = [(middle[0] + next[0]) / 2, (middle[1] + next[1]) / 2]
        const point = map!.project(at)
        setTextAt({ point: { x: point.x, y: point.y }, lngLat: at, curve: draft.points })
      } else if (draft.kind === 'line') {
        addDrawing({ kind: 'line', points: draft.points })
      } else {
        addDrawing({ kind: 'polygon', points: draft.points })
      }
      hoverRef.current = null
      setDraft(null)
    }

    function onClick(event: MapPointerEvent): void {
      if (tool === 'pin') {
        addDrawing({ kind: 'pin', at: toLngLat(event), label: '' })
        return
      }
      if (tool === 'text') {
        setTextAt({ point: event.point, lngLat: toLngLat(event) })
        return
      }
      if (!POINT_TOOLS.includes(tool)) return
      const current = (draftRef.current as PointDraft | null) ?? { kind: tool as PointDraft['kind'], points: [] }
      if (current.points.length > 0) {
        // Clicking the last point again finishes (this is also the second click of a double-click).
        const last = map!.project(current.points[current.points.length - 1])
        if (Math.hypot(last.x - event.point.x, last.y - event.point.y) <= SAME_POINT_PX) {
          finishPoints()
          return
        }
        const first = map!.project(current.points[0])
        if (closesPolygon(current, event.point, first)) {
          finishPoints()
          return
        }
      }
      hoverRef.current = null
      setDraft(addPoint(current, toLngLat(event)))
    }

    function onDoubleClick(): void {
      const start = draftRef.current
      if (!isPointDraft(start)) return
      let draft: PointDraft = start
      // The two clicks of a double-click both added the same point.
      while (draft.points.length >= 2) {
        const a = map!.project(draft.points[draft.points.length - 1])
        const b = map!.project(draft.points[draft.points.length - 2])
        if (Math.hypot(a.x - b.x, a.y - b.y) > SAME_POINT_PX) break
        draft = removeLastPoint(draft)
      }
      draftRef.current = draft
      finishPoints()
    }

    function onMouseMove(event: MapPointerEvent): void {
      if (shapeTool && dragStartRef.current) {
        const rect: ScreenRect = computeDragRect({ mode: 'draw', start: dragStartRef.current }, event.point, {
          alt: event.originalEvent.altKey, shift: event.originalEvent.shiftKey, lockedRatio: null,
        })
        setDraft({ kind: tool as 'rectangle' | 'circle', rect })
      } else if (POINT_TOOLS.includes(tool) && draftRef.current) {
        hoverRef.current = toLngLat(event)
        refresh()
      }
    }

    function onMouseDown(event: MapPointerEvent): void {
      if (!shapeTool || (event.originalEvent.button ?? 0) !== 0) return
      dragStartRef.current = event.point
    }

    function onMouseUp(event: MapPointerEvent): void {
      if (!shapeTool || !dragStartRef.current) return
      const rect = computeDragRect({ mode: 'draw', start: dragStartRef.current }, event.point, {
        alt: event.originalEvent.altKey, shift: event.originalEvent.shiftKey, lockedRatio: null,
      })
      finishShape(rect)
    }

    // The map only reports a release over itself; one over the sidebar or toolbar ends the drag too.
    function onWindowMouseUp(): void {
      const draft = draftRef.current
      if (!shapeTool || !dragStartRef.current) return
      if (draft && !isPointDraft(draft)) finishShape(draft.rect)
      else {
        dragStartRef.current = null
        setDraft(null)
      }
    }

    function finishShape(rect: ScreenRect): void {
      dragStartRef.current = null
      setDraft(null)
      if (rect.width < MIN_SHAPE_PX || rect.height < MIN_SHAPE_PX) return
      if (tool === 'rectangle') addDrawing({ kind: 'rectangle', corners: rectToCorners(rect, unproject) })
      else addDrawing({ kind: 'circle', ...rectToCircle(rect, unproject) })
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || isTypingTarget(event.target)) return
      const draft = draftRef.current
      if (event.key === 'Enter' && draft) {
        event.preventDefault()
        finishPoints()
      } else if (event.key === 'Backspace' && isPointDraft(draft)) {
        event.preventDefault()
        setDraft(draft.points.length > 1 ? removeLastPoint(draft) : null)
      } else if (event.key === 'Escape' && draft) {
        dragStartRef.current = null
        hoverRef.current = null
        setDraft(null)
      }
    }

    const handlers = [
      ['click', onClick], ['dblclick', onDoubleClick], ['mousemove', onMouseMove],
      ['mousedown', onMouseDown], ['mouseup', onMouseUp],
    ] as const
    for (const [type, fn] of handlers) map.on(type, fn as never)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('mouseup', onWindowMouseUp)
    return () => {
      for (const [type, fn] of handlers) map.off(type, fn as never)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('mouseup', onWindowMouseUp)
      dragStartRef.current = null
      hoverRef.current = null
      setDraft(null)
      setTextAt(null)
      setDrawingPoints(false)
      if (tool !== 'select') map.doubleClickZoom.enable()
      if (shapeTool) map.dragPan.enable()
    }
  }, [map, tool, detailScale])

  return (
    <>
      {drawingPoints && (
        <p role="status" className="pointer-events-none absolute bottom-16 left-1/2 z-30 -translate-x-1/2 rounded bg-ui-surface/90 px-2 py-1 text-xs text-ui-ink shadow">
          {FINISH_HINT}
        </p>
      )}
      {textAt && <TextEntry key={`${textAt.point.x},${textAt.point.y}`} at={textAt} scale={detailScale} onDone={() => setTextAt(null)} />}
    </>
  )
}

function TextEntry({ at, scale, onDone }: { at: TextTarget; scale: number; onDone: () => void }) {
  const [value, setValue] = useState('')
  const doneRef = useRef(false)
  function finish(commit: boolean): void {
    if (doneRef.current) return
    doneRef.current = true
    const text = value.trim()
    if (commit && text) {
      addDrawing(at.curve ? { kind: 'curvedText', points: at.curve, text } : { kind: 'text', at: at.lngLat, text })
    }
    onDone()
  }
  return (
    <textarea
      autoFocus
      aria-label="New text"
      rows={1}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          finish(true)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          finish(false)
        }
      }}
      style={{ left: at.point.x / scale, top: at.point.y / scale }}
      className="absolute z-30 min-w-24 -translate-y-1/2 resize-none rounded border border-ui-primary bg-ui-surface px-1 text-sm text-ui-ink shadow"
    />
  )
}
