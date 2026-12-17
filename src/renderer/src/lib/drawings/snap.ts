import type { Point } from '../cropGeometry'
import { vertexList } from './edit'
import { areaRing } from './geometry'
import type { Drawing, LngLat } from './model'

export function lockAngle(from: Point, to: Point, stepDeg = 45): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy)
  const step = stepDeg * Math.PI / 180
  const angle = Math.round(Math.atan2(dy, dx) / step) * step
  return { x: from.x + distance * Math.cos(angle), y: from.y + distance * Math.sin(angle) }
}

export function snapToPoints(cursor: Point, candidates: Point[], radius = 8): Point | null {
  let nearest: Point | null = null
  let best = radius
  for (const point of candidates) {
    const distance = Math.hypot(point.x - cursor.x, point.y - cursor.y)
    if (distance <= best) {
      best = distance
      nearest = point
    }
  }
  return nearest
}

export function snapCandidates(drawings: Drawing[], excludeIds: string[]): LngLat[] {
  const excluded = new Set(excludeIds)
  return drawings.flatMap((drawing) => {
    if (drawing.hidden || excluded.has(drawing.id)) return []
    switch (drawing.kind) {
      case 'text':
      case 'pin':
        return [drawing.at]
      case 'circle':
        return [drawing.center]
      case 'rectangle':
        return areaRing(drawing).slice(0, -1)
      default:
        return vertexList(drawing)
    }
  })
}
