import { lngLatToWorldPx, worldPxToLngLat } from '../chunkPlan'
import type { Point } from '../cropGeometry'
import { translateDrawing } from './edit'
import { drawingBounds } from './geometry'
import type { Drawing, LngLat } from './model'

export type Box = { x: number; y: number; width: number; height: number }

export function toMapPx(p: LngLat, zoom: number): Point {
  return lngLatToWorldPx(p[0], p[1], zoom)
}

export function fromMapPx(p: Point, zoom: number): LngLat {
  const { lng, lat } = worldPxToLngLat(p.x, p.y, zoom)
  return [lng, lat]
}

export function translateByPx(drawing: Drawing, dx: number, dy: number, zoom: number): Drawing {
  const [west, south, east, north] = drawingBounds(drawing)
  const center: LngLat = [(west + east) / 2, (south + north) / 2]
  const { x, y } = toMapPx(center, zoom)
  const [lng, lat] = fromMapPx({ x: x + dx, y: y + dy }, zoom)
  return translateDrawing(drawing, dx ? lng - center[0] : 0, dy ? lat - center[1] : 0)
}

export function drawingBox(drawing: Drawing, zoom: number): Box {
  const [west, south, east, north] = drawingBounds(drawing)
  const { x, y } = toMapPx([west, north], zoom)
  const end = toMapPx([east, south], zoom)
  return { x, y, width: end.x - x, height: end.y - y }
}

export function boxUnion(boxes: Box[]): Box {
  if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 }
  let x = Infinity
  let y = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const box of boxes) {
    x = Math.min(x, box.x)
    y = Math.min(y, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  return { x, y, width: right - x, height: bottom - y }
}
