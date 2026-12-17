import type { Polygon } from 'geojson'
import { metresPerDegree } from '../drawings/geometry'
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
  const [mx, my] = metresPerDegree(center[1])
  const ring: LngLat[] = []
  for (let i = 0; i < SPOTLIGHT_SEGMENTS; i++) {
    const angle = (i / SPOTLIGHT_SEGMENTS) * 2 * Math.PI
    ring.push([
      center[0] + (radiusM * Math.cos(angle)) / mx,
      center[1] + (radiusM * Math.sin(angle)) / my,
    ])
  }
  ring.push(ring[0])
  return ring
}

/** World polygon with a circular hole at the spotlight ring. */
export function spotlightDim(center: LngLat, radiusM: number): Polygon {
  return {
    type: 'Polygon',
    coordinates: [WORLD_RING, spotlightRing(center, radiusM)],
  }
}
