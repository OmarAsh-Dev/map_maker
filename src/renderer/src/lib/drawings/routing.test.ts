import { describe, expect, it, vi } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { canRoute, collectRoadLines, rerouteChanged, routeStops, unroutedMessage } from './routing'
import { createSatelliteStyle } from '../satelliteBasemaps'
import { haversineM } from './geometry'
import type { LngLat } from './model'

// A 3×3 street grid near downtown Cairo, about 110 m between streets.
const LNG0 = 31.235
const LAT0 = 30.044
const STEP = 0.001
function gridStreets(): LngLat[][] {
  const lines: LngLat[][] = []
  for (let i = 0; i <= 2; i++) {
    lines.push([[LNG0, LAT0 + i * STEP], [LNG0 + STEP, LAT0 + i * STEP], [LNG0 + 2 * STEP, LAT0 + i * STEP]])
    lines.push([[LNG0 + i * STEP, LAT0], [LNG0 + i * STEP, LAT0 + STEP], [LNG0 + i * STEP, LAT0 + 2 * STEP]])
  }
  return lines
}
const A: LngLat = [LNG0, LAT0]
const B: LngLat = [LNG0 + 2 * STEP, LAT0 + 2 * STEP]
const FAR_AWAY: LngLat = [LNG0 + 0.02, LAT0 + 0.02]

function pathLength(path: LngLat[]): number {
  let total = 0
  for (let i = 1; i < path.length; i++) total += haversineM(path[i - 1], path[i])
  return total
}

describe('routeStops', () => {
  it('routes along the streets, not as the crow flies', () => {
    const route = routeStops(gridStreets(), [A, B])
    expect(route.legs).toEqual([{ routed: true }])
    expect(route.path[0]).toEqual(A)
    expect(route.path.at(-1)).toEqual(B)
    // Manhattan distance along the grid, not the diagonal.
    expect(pathLength(route.path)).toBeGreaterThan(haversineM(A, B) * 1.3)
  })

  it('keeps a straight leg when a stop is off the network', () => {
    const route = routeStops(gridStreets(), [A, B, FAR_AWAY])
    expect(route.legs).toEqual([{ routed: true }, { routed: false }])
    expect(route.path.at(-1)).toEqual(FAR_AWAY)
    expect(route.path.at(-2)).toEqual(B)
  })

  it('moves a stop clicked beside the road onto the road', () => {
    const beside: LngLat = [LNG0 + 0.0005, LAT0 + 0.0001]
    const route = routeStops(gridStreets(), [beside, B])
    expect(route.legs).toEqual([{ routed: true }])
    expect(route.stops[0][0]).toBeCloseTo(LNG0 + 0.0005, 9)
    expect(route.stops[0][1]).toBeCloseTo(LAT0, 9)
    expect(route.path[0]).toEqual(route.stops[0])
    expect(route.path.at(-1)).toEqual(B)
  })

  it('follows a road cut into overlapping pieces at tile edges', () => {
    // One street, delivered by two tiles that each overshoot the seam with their own vertices.
    const west: LngLat[] = [[LNG0, LAT0], [LNG0 + 0.0011, LAT0], [LNG0 + 0.0013, LAT0]]
    const east: LngLat[] = [[LNG0 + 0.00095, LAT0], [LNG0 + 0.0017, LAT0], [LNG0 + 0.003, LAT0]]
    const route = routeStops([west, east], [[LNG0 + 0.0002, LAT0], [LNG0 + 0.0028, LAT0]])
    expect(route.legs).toEqual([{ routed: true }])
    expect(route.path.every(([, lat]) => Math.abs(lat - LAT0) < 1e-9)).toBe(true)
  })

  it('turns at a crossing even when the two roads share no point there', () => {
    const eastWest: LngLat[] = [[LNG0, LAT0], [LNG0 + 0.002, LAT0]]
    const northSouth: LngLat[] = [[LNG0 + 0.001, LAT0 - 0.001], [LNG0 + 0.001, LAT0 + 0.001]]
    const route = routeStops([eastWest, northSouth], [[LNG0, LAT0], [LNG0 + 0.001, LAT0 + 0.001]])
    expect(route.legs).toEqual([{ routed: true }])
    expect(pathLength(route.path)).toBeCloseTo(haversineM([LNG0, LAT0], [LNG0 + 0.001, LAT0]) + haversineM([LNG0 + 0.001, LAT0], [LNG0 + 0.001, LAT0 + 0.001]), 0)
  })

  it('joins a side street that stops just short of the main road', () => {
    const main: LngLat[] = [[LNG0, LAT0], [LNG0 + 0.002, LAT0]]
    const side: LngLat[] = [[LNG0 + 0.001, LAT0 + 0.00002], [LNG0 + 0.001, LAT0 + 0.001]]
    const route = routeStops([main, side], [[LNG0, LAT0], [LNG0 + 0.001, LAT0 + 0.001]])
    expect(route.legs).toEqual([{ routed: true }])
  })

  it('draws every leg straight when there are no roads', () => {
    const route = routeStops([], [A, B])
    expect(route).toEqual({ stops: [A, B], path: [A, B], legs: [{ routed: false }] })
  })
})

describe('rerouteChanged', () => {
  const C: LngLat = [LNG0 + 2 * STEP, LAT0]

  it('keeps legs whose stops did not move, even when their roads are no longer loaded', () => {
    const before = routeStops(gridStreets(), [A, B, C])
    const moved: LngLat = [LNG0 + STEP, LAT0]
    const after = rerouteChanged([], before, [A, B, moved])
    expect(after.legs).toEqual([{ routed: true }, { routed: false }])
    const firstLeg = before.path.slice(0, before.path.findIndex((p) => p === B || (p[0] === B[0] && p[1] === B[1])) + 1)
    expect(after.path.slice(0, firstLeg.length)).toEqual(firstLeg)
    expect(after.path.at(-1)).toEqual(moved)
  })

  it('routes the merged leg when a stop is removed', () => {
    const before = routeStops(gridStreets(), [A, B, C])
    const after = rerouteChanged(gridStreets(), before, [A, C])
    expect(after.legs).toEqual([{ routed: true }])
    expect(after.path[0]).toEqual(A)
    expect(after.path.at(-1)).toEqual(C)
  })
})

describe('unroutedMessage', () => {
  it('reports unrouted legs with the exact copy', () => {
    expect(unroutedMessage([{ routed: true }])).toBeNull()
    expect(unroutedMessage([{ routed: false }])).toBe("1 leg isn't on roads: zoom out or pan to load the area between stops")
    expect(unroutedMessage([{ routed: false }, { routed: true }, { routed: false }]))
      .toBe("2 legs aren't on roads: zoom out or pan to load the area between stops")
  })
})

describe('canRoute', () => {
  const liberty = {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [{ id: 'road_minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation' }],
  } as unknown as StyleSpecification

  it('needs the OpenFreeMap road layer', () => {
    expect(canRoute(liberty)).toBe(true)
    expect(canRoute(createSatelliteStyle(undefined, 'esri'))).toBe(false)
    expect(canRoute(null)).toBe(false)
    expect(canRoute({ ...liberty, layers: [] })).toBe(false)
  })
})

describe('collectRoadLines', () => {
  it('keeps road classes and flattens multi-lines, skipping rail and ferries', () => {
    const querySourceFeatures = vi.fn(() => [
      { properties: { class: 'primary' }, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0]] } },
      { properties: { class: 'minor' }, geometry: { type: 'MultiLineString', coordinates: [[[2, 0], [3, 0]], [[4, 0], [5, 0]]] } },
      { properties: { class: 'rail' }, geometry: { type: 'LineString', coordinates: [[9, 9], [8, 8]] } },
      { properties: { class: 'ferry' }, geometry: { type: 'LineString', coordinates: [[7, 7], [6, 6]] } },
      { properties: { class: 'primary_construction' }, geometry: { type: 'LineString', coordinates: [[5, 5], [6, 6]] } },
      { properties: { class: 'path' }, geometry: { type: 'Point', coordinates: [1, 1] } },
    ])
    const lines = collectRoadLines({ querySourceFeatures } as never)
    expect(querySourceFeatures).toHaveBeenCalledWith('openmaptiles', { sourceLayer: 'transportation' })
    expect(lines).toEqual([[[0, 0], [1, 0]], [[2, 0], [3, 0]], [[4, 0], [5, 0]]])
  })

  it('never turns between a bridge and the road it passes over', () => {
    const querySourceFeatures = vi.fn(() => [
      { properties: { class: 'primary' }, geometry: { type: 'LineString', coordinates: [[LNG0, LAT0], [LNG0 + 2 * STEP, LAT0]] } },
      { properties: { class: 'motorway', brunnel: 'bridge' }, geometry: { type: 'LineString', coordinates: [[LNG0 + STEP, LAT0 - STEP], [LNG0 + STEP, LAT0 + STEP]] } },
    ])
    const lines = collectRoadLines({ querySourceFeatures } as never)
    const onBridge: LngLat = [LNG0 + STEP, LAT0 + STEP]
    expect(routeStops(lines, [A, onBridge]).legs).toEqual([{ routed: false }])
  })

  it('still turns where two bridges cross on the same level', () => {
    const querySourceFeatures = vi.fn(() => [
      { properties: { class: 'primary', brunnel: 'bridge' }, geometry: { type: 'LineString', coordinates: [[LNG0, LAT0], [LNG0 + 2 * STEP, LAT0]] } },
      { properties: { class: 'primary', brunnel: 'bridge' }, geometry: { type: 'LineString', coordinates: [[LNG0 + STEP, LAT0 - STEP], [LNG0 + STEP, LAT0 + STEP]] } },
    ])
    const lines = collectRoadLines({ querySourceFeatures } as never)
    expect(routeStops(lines, [A, [LNG0 + STEP, LAT0 + STEP]]).legs).toEqual([{ routed: true }])
  })
})
