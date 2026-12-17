import type { Polygon } from 'geojson'
import { circleRing } from '../drawings/geometry'
import type { LngLat } from '../drawings/model'

const SPOTLIGHT_SEGMENTS = 128

const WORLD_RING: LngLat[] = [
  [-180, -85.0511],
  [180, -85.0511],
  [180, 85.0511],
  [-180, 85.0511],
  [-180, -85.0511],
]

/** Closed 128-segment ring (129 points, first repeated last; index 0 is due east). */
export function spotlightRing(center: LngLat, radiusM: number): LngLat[] {
  return circleRing(center, [radiusM, radiusM], SPOTLIGHT_SEGMENTS)
}

/** World polygon with a circular hole at the spotlight ring (RFC 7946: CCW outer, CW hole). */
export function spotlightDim(center: LngLat, radiusM: number): Polygon {
  return {
    type: 'Polygon',
    coordinates: [WORLD_RING, spotlightRing(center, radiusM).reverse()],
  }
}
