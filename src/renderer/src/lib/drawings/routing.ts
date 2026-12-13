import type { Map as MaplibreMap, StyleSpecification } from 'maplibre-gl'
import { buildRoadGraph, shortestPath } from '../roadGraph'
import type { Pt, RoadGraph } from '../roadGraph'
import { isSatelliteImageryOnly } from '../satelliteBasemaps'
import { metresPerDegree } from './geometry'
import type { LngLat, RouteLeg } from './model'

export const ROUTE_CLASSES = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor',
  'service', 'track', 'path', 'busway', 'raceway',
])

const ROAD_SOURCE = 'openmaptiles'
const ROAD_SOURCE_LAYER = 'transportation'
const SNAP_TOLERANCE_M = 1
const MAX_OFF_ROAD_M = 200

/** Routes need OpenFreeMap road data, which satellite-only basemaps don't load. */
export function canRoute(style: StyleSpecification | null): boolean {
  if (!style || isSatelliteImageryOnly(style)) return false
  if (style.sources?.[ROAD_SOURCE]?.type !== 'vector') return false
  return style.layers.some((layer) =>
    'source' in layer && layer.source === ROAD_SOURCE &&
    (layer as { 'source-layer'?: string })['source-layer'] === ROAD_SOURCE_LAYER)
}

export function collectRoadLines(map: Pick<MaplibreMap, 'querySourceFeatures'>): LngLat[][] {
  const lines: LngLat[][] = []
  for (const feature of map.querySourceFeatures(ROAD_SOURCE, { sourceLayer: ROAD_SOURCE_LAYER })) {
    if (!ROUTE_CLASSES.has(String(feature.properties?.class))) continue
    const geometry = feature.geometry
    if (geometry.type === 'LineString') lines.push(geometry.coordinates as LngLat[])
    else if (geometry.type === 'MultiLineString') lines.push(...(geometry.coordinates as LngLat[][]))
  }
  return lines
}

/** Flat local metres around a latitude; plenty accurate across a city. */
function localProjection(lat: number) {
  const [mx, my] = metresPerDegree(lat)
  return {
    toLocal: ([lng, lat2]: LngLat): Pt => [lng * mx, lat2 * my],
    toLngLat: ([x, y]: Pt): LngLat => [x / mx, y / my],
  }
}

const euclid = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

function same(a: Pt, b: Pt): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

function routeLeg(graph: RoadGraph, from: Pt, to: Pt): Pt[] | null {
  const route = shortestPath(graph, from, to, euclid)
  if (!route) return null
  const start = route.path[0]
  const end = route.path[route.path.length - 1]
  if (euclid(from, start) > MAX_OFF_ROAD_M || euclid(to, end) > MAX_OFF_ROAD_M) return null
  const path = [...route.path]
  if (!same(path[0], from)) path.unshift(from)
  if (!same(path[path.length - 1], to)) path.push(to)
  return path
}

/** Routes each leg between consecutive stops along roads; legs that can't be routed stay straight. */
export function routeStops(lines: LngLat[][], stops: LngLat[]): { path: LngLat[]; legs: RouteLeg[] } {
  const projection = localProjection(stops[0]?.[1] ?? 0)
  const graph = buildRoadGraph(lines.map((line) => line.map(projection.toLocal)), SNAP_TOLERANCE_M, euclid)
  const local = stops.map(projection.toLocal)
  const path: LngLat[] = [stops[0]]
  const legs: RouteLeg[] = []
  for (let i = 1; i < stops.length; i++) {
    const leg = graph.segments.length > 0 ? routeLeg(graph, local[i - 1], local[i]) : null
    legs.push({ routed: leg !== null })
    if (leg) {
      // Keep the stops exact; only the points between them are projected back.
      path.push(...leg.slice(1, -1).map(projection.toLngLat), stops[i])
    } else {
      path.push(stops[i])
    }
  }
  return { path, legs }
}

export function unroutedMessage(legs: RouteLeg[]): string | null {
  const count = legs.filter((leg) => !leg.routed).length
  if (count === 0) return null
  return count === 1
    ? "1 leg isn't on roads: zoom out or pan to load the area between stops"
    : `${count} legs aren't on roads: zoom out or pan to load the area between stops`
}
