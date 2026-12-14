import type { Map as MaplibreMap, StyleSpecification } from 'maplibre-gl'
import { buildRoadGraph, nearestOnGraph, shortestPath } from '../roadGraph'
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
/** Road ends and bends this close to another road join it (tile seams, side streets). */
const CONNECT_M = 3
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
  const path = [...route.path]
  if (!same(path[0], from)) path.unshift(from)
  if (!same(path[path.length - 1], to)) path.push(to)
  return path
}

/**
 * Moves each stop onto the nearest road (within 200 m) and routes every leg
 * between consecutive stops along roads. Legs that can't be routed stay straight.
 */
export function routeStops(lines: LngLat[][], stops: LngLat[]): { stops: LngLat[]; path: LngLat[]; legs: RouteLeg[] } {
  const projection = localProjection(stops[0]?.[1] ?? 0)
  const graph = buildRoadGraph(lines.map((line) => line.map(projection.toLocal)), SNAP_TOLERANCE_M, euclid, CONNECT_M)
  const onRoad = stops.map((stop) => {
    const local = projection.toLocal(stop)
    const hit = nearestOnGraph(graph, local, euclid)
    return hit && hit.dist <= MAX_OFF_ROAD_M ? { local: hit.point, lngLat: projection.toLngLat(hit.point), snapped: true } : { local, lngLat: stop, snapped: false }
  })
  const snappedStops = onRoad.map(({ lngLat }) => lngLat)
  const path: LngLat[] = [snappedStops[0]]
  const legs: RouteLeg[] = []
  for (let i = 1; i < stops.length; i++) {
    const both = onRoad[i - 1].snapped && onRoad[i].snapped
    const leg = both ? routeLeg(graph, onRoad[i - 1].local, onRoad[i].local) : null
    legs.push({ routed: leg !== null })
    if (leg) {
      // The stops themselves stay exact; only the points between them are projected back.
      path.push(...leg.slice(1, -1).map(projection.toLngLat), snappedStops[i])
    } else {
      path.push(snappedStops[i])
    }
  }
  return { stops: snappedStops, path, legs }
}

export function unroutedMessage(legs: RouteLeg[]): string | null {
  const count = legs.filter((leg) => !leg.routed).length
  if (count === 0) return null
  return count === 1
    ? "1 leg isn't on roads: zoom out or pan to load the area between stops"
    : `${count} legs aren't on roads: zoom out or pan to load the area between stops`
}
