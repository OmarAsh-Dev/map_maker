import type { Point, ScreenRect } from '../cropGeometry'
import { haversineM } from './geometry'
import type { CurveHandles, LngLat, PointCurves } from './model'

export const PEN_KINDS = ['line', 'polygon', 'curvedText'] as const
export type PointDraft = { kind: typeof PEN_KINDS[number] | 'route'; points: LngLat[]; curves: PointCurves }
export type ShapeDraft = { kind: 'rectangle' | 'circle'; rect: ScreenRect }
export type Draft = PointDraft | ShapeDraft

export function isPointDraft(draft: Draft | null): draft is PointDraft {
  return draft !== null && 'points' in draft
}

export type Unproject = (point: Point) => LngLat

const CLOSE_DISTANCE_PX = 8

export function addPoint(draft: PointDraft, point: LngLat, curve: CurveHandles | null = null): PointDraft {
  return { ...draft, points: [...draft.points, point], curves: [...draft.curves, curve] }
}

export function removeLastPoint(draft: PointDraft): PointDraft {
  return { ...draft, points: draft.points.slice(0, -1), curves: draft.curves.slice(0, -1) }
}

export function canFinish(draft: PointDraft): boolean {
  return draft.points.length >= (draft.kind === 'polygon' ? 3 : 2)
}

/** A click within 8 px of the first point closes a polygon of three or more points. */
export function closesPolygon(draft: PointDraft, clicked: Point, first: Point, detailScale = 1): boolean {
  if (draft.kind !== 'polygon' || draft.points.length < 3) return false
  return Math.hypot(clicked.x - first.x, clicked.y - first.y) <= CLOSE_DISTANCE_PX * detailScale
}

export function rectToCorners(rect: ScreenRect, unproject: Unproject): [LngLat, LngLat] {
  return [
    unproject({ x: rect.x, y: rect.y }),
    unproject({ x: rect.x + rect.width, y: rect.y + rect.height }),
  ]
}

export function rectToCircle(rect: ScreenRect, unproject: Unproject): { center: LngLat; radiiM: [number, number] } {
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  const center = unproject({ x: cx, y: cy })
  const east = unproject({ x: rect.x + rect.width, y: cy })
  const north = unproject({ x: cx, y: rect.y })
  return { center, radiiM: [haversineM(center, east), haversineM(center, north)] }
}
