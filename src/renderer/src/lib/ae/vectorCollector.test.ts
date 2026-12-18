import type { StyleSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { planChunks, type CropBounds } from '../chunkPlan'
import type { LayerMap } from '../styleMap'
import {
  classifyRoadClass,
  createVectorCollector,
  resolveFeatureDisplayName,
  type QueryableFeature,
  type QueryableMap,
} from './vectorCollector'

const BOUNDS: CropBounds = { west: 31.22, south: 30.03, east: 31.25, north: 30.06 }

const STYLE: StyleSpecification = {
  version: 8,
  sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#f0ece0' } },
    { id: 'waterway_river', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway', paint: { 'line-color': '#4488cc', 'line-width': 3 } },
    { id: 'tunnel_primary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#cc8800', 'line-width': 4, 'line-opacity': 0.7 } },
    { id: 'road_primary_casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#884400', 'line-width': 8 } },
    { id: 'road_primary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#ffaa00', 'line-width': 5 } },
    { id: 'bridge_primary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#ffbb22', 'line-width': 6 } },
    { id: 'railway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#555555', 'line-width': 2 } },
    { id: 'railway_hatching', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-dasharray': [0.5, 2] } },
    { id: 'boundary_country', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', paint: { 'line-color': '#666666', 'line-width': 2, 'line-dasharray': [3, 2] } },
    {
      id: 'place_city',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      layout: { 'text-font': ['Noto Sans Bold'], 'text-size': 16 },
      paint: { 'text-color': '#222222', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
    },
  ],
}

const LAYER_MAP: LayerMap = {
  background: { fill: ['background'], casing: [], labels: [] },
  water: { fill: ['waterway_river'], casing: [], labels: [] },
  road: { fill: ['tunnel_primary', 'road_primary', 'bridge_primary'], casing: ['road_primary_casing'], labels: [] },
  'road.arterial': { fill: ['tunnel_primary', 'road_primary', 'bridge_primary'], casing: ['road_primary_casing'], labels: [] },
  transit: { fill: ['railway'], casing: ['railway_hatching'], labels: [] },
  'transit.rail': { fill: ['railway'], casing: ['railway_hatching'], labels: [] },
  administrative: { fill: ['boundary_country'], casing: [], labels: ['place_city'] },
  'administrative.country': { fill: ['boundary_country'], casing: [], labels: [] },
  'administrative.settlement': { fill: [], casing: [], labels: ['place_city'] },
}

function makeMockMap(rendered: QueryableFeature[], sourceNames: QueryableFeature[]): QueryableMap {
  return {
    queryRenderedFeatures(_geom, opts) {
      const allowed = new Set(opts?.layers ?? [])
      return rendered.filter((f) => f.layer?.id && allowed.has(f.layer.id))
    },
    querySourceFeatures(_sourceId, opts) {
      if (opts?.sourceLayer === 'transportation_name') return sourceNames
      return []
    },
  }
}

describe('resolveFeatureDisplayName', () => {
  it('combines name:latin + name:nonlatin, falls back to name_en then name', () => {
    expect(resolveFeatureDisplayName({ 'name:latin': 'Tahrir Street', 'name:nonlatin': 'شارع التحرير' }))
      .toBe('Tahrir Street شارع التحرير')
    expect(resolveFeatureDisplayName({ 'name:latin': 'Cairo', 'name:nonlatin': 'Cairo' })).toBe('Cairo')
    expect(resolveFeatureDisplayName({ name_en: 'Nile' })).toBe('Nile')
    expect(resolveFeatureDisplayName({ name: 'شارع النيل' })).toBe('شارع النيل')
    expect(resolveFeatureDisplayName({})).toBeNull()
  })
})

describe('classifyRoadClass', () => {
  it('maps OpenMapTiles transportation classes to Map Maker road categories', () => {
    expect(classifyRoadClass('motorway')).toBe('road.highway')
    expect(classifyRoadClass('primary')).toBe('road.arterial')
    expect(classifyRoadClass('minor')).toBe('road.minor')
    expect(classifyRoadClass('service')).toBe('road.service')
    expect(classifyRoadClass('street_limited')).toBe('road.street-limits')
    expect(classifyRoadClass('pedestrian')).toBe('road.path')
    expect(classifyRoadClass('raceway')).toBe('road.others')
  })
})

describe('createVectorCollector', () => {
  const plan = planChunks(BOUNDS, 1000)

  const sampleRendered: QueryableFeature[] = [
    {
      layer: { id: 'road_primary' },
      properties: { class: 'primary' },
      geometry: { type: 'LineString', coordinates: [[31.225, 30.045], [31.245, 30.045]] },
    },
    {
      layer: { id: 'bridge_primary' },
      properties: { class: 'primary', brunnel: 'bridge' },
      geometry: { type: 'LineString', coordinates: [[31.23, 30.05], [31.24, 30.05]] },
    },
    {
      layer: { id: 'tunnel_primary' },
      properties: { class: 'primary', brunnel: 'tunnel' },
      geometry: { type: 'LineString', coordinates: [[31.23, 30.04], [31.24, 30.04]] },
    },
    {
      layer: { id: 'road_primary' },
      properties: { class: 'primary' },
      geometry: { type: 'LineString', coordinates: [[31.235, 30.035], [31.235, 30.042]] },
    },
    {
      layer: { id: 'railway' },
      properties: { class: 'rail', name: 'Metro Line 1' },
      geometry: { type: 'LineString', coordinates: [[31.225, 30.055], [31.245, 30.055]] },
    },
    {
      layer: { id: 'waterway_river' },
      properties: { name: 'Nile' },
      geometry: { type: 'LineString', coordinates: [[31.228, 30.032], [31.228, 30.058]] },
    },
    {
      layer: { id: 'boundary_country' },
      properties: { admin_level: 2 },
      geometry: { type: 'LineString', coordinates: [[31.222, 30.035], [31.248, 30.035]] },
    },
    {
      layer: { id: 'place_city' },
      properties: { 'name:latin': 'Cairo', 'name:nonlatin': 'القاهرة' },
      geometry: { type: 'Point', coordinates: [31.235, 30.045] },
    },
  ]

  const sampleNames: QueryableFeature[] = [
    {
      properties: { class: 'primary', 'name:latin': 'Tahrir Street', 'name:nonlatin': 'شارع التحرير' },
      geometry: { type: 'LineString', coordinates: [[31.225, 30.045], [31.245, 30.045]] },
    },
    {
      properties: { class: 'primary', brunnel: 'bridge', name: 'Qasr El Nil' },
      geometry: { type: 'LineString', coordinates: [[31.23, 30.05], [31.24, 30.05]] },
    },
  ]

  it('collects per-street roads stacked tunnel -> surface -> bridge, single per-category control, plus optional rail/rivers/borders/texts/nulls', () => {
    const collector = createVectorCollector({
      style: STYLE,
      layerMap: LAYER_MAP,
      bounds: BOUNDS,
      plan,
      renderZoom: 13,
      factor: 2,
      include: { roads: true, borders: true, rivers: true, rail: true, placeNames: true, locationMarkers: true, drawings: true },
      roadGrouping: 'per-street',
      originPlace: { name: 'Tahrir Square', lng: 31.2357, lat: 30.0444 },
    })
    const map = makeMockMap(sampleRendered, sampleNames)
    // Query twice to verify cross-chunk deduplication of segments and text labels
    collector.collectFromChunk(map)
    collector.collectFromChunk(map)

    const out = collector.finalize()

    // One Map Controls entry per present road category (NOT 3 for tunnel/surface/bridge)
    const roadControls = out.controls.filter((c) => c.key === 'road.arterial')
    expect(roadControls).toHaveLength(1)

    const roadLayers = out.vectors.filter((v) => v.stackGroup === 'road')
    expect(roadLayers.map((l) => l.level)).toEqual(['tunnel', 'surface', 'surface', 'bridge'])
    expect(roadLayers.some((l) => l.name === 'Arterial – Tahrir Street شارع التحرير')).toBe(true)
    expect(roadLayers.some((l) => l.name === 'Arterial – unnamed')).toBe(true)
    expect(roadLayers.some((l) => l.name === 'Arterial – Qasr El Nil (bridge)')).toBe(true)
    expect(roadLayers.some((l) => l.name === 'Arterial – unnamed (tunnel)')).toBe(true)

    // Rail layer has Hatching stroke placed ABOVE Road stroke
    const railLayer = out.vectors.find((v) => v.stackGroup === 'transit')!
    expect(railLayer.strokes[0].name).toBe('Hatching')
    expect(railLayer.strokes[1].name).toBe('Road')

    // Rivers and borders collected
    expect(out.vectors.some((v) => v.stackGroup === 'water' && v.name.includes('Nile'))).toBe(true)
    expect(out.vectors.some((v) => v.stackGroup === 'administrative')).toBe(true)

    // Place names deduplicated across the two chunk calls & converted text layer marked
    expect(out.texts).toHaveLength(1)
    expect(out.texts[0].text).toBe('Cairo القاهرة')
    expect(out.convertedTextLayerIds.has('place_city')).toBe(true)

    // Location marker nulls include Origin + place name
    expect(out.nulls.map((n) => n.name)).toEqual(['Origin – Tahrir Square', 'Cairo القاهرة'])

    // Vectorized line layer IDs recorded for raster pass masking
    expect(out.vectorizedLineLayerIds.has('road_primary')).toBe(true)
    expect(out.vectorizedLineLayerIds.has('road_primary_casing')).toBe(true)
    expect(out.vectorizedLineLayerIds.has('railway_hatching')).toBe(true)
  })

  it('groups roads by (category, level) with named street groups inside in per-type mode', () => {
    const collector = createVectorCollector({
      style: STYLE,
      layerMap: LAYER_MAP,
      bounds: BOUNDS,
      plan,
      renderZoom: 13,
      factor: 1,
      include: { roads: true, borders: false, rivers: false, rail: false, placeNames: false, locationMarkers: false, drawings: false },
      roadGrouping: 'per-type',
      originPlace: null,
    })
    collector.collectFromChunk(makeMockMap(sampleRendered, sampleNames))
    const out = collector.finalize()

    const roadLayers = out.vectors.filter((v) => v.stackGroup === 'road')
    expect(roadLayers.map((l) => l.name)).toEqual(['Arterial (tunnel)', 'Arterial', 'Arterial (bridge)'])
    const surface = roadLayers.find((l) => l.name === 'Arterial')!
    expect(surface.groups.map((g) => g.name).sort()).toEqual(['Tahrir Street شارع التحرير', 'unnamed'])
  })

  it('handles an empty crop with zero features cleanly', () => {
    const collector = createVectorCollector({
      style: STYLE,
      layerMap: LAYER_MAP,
      bounds: BOUNDS,
      plan,
      renderZoom: 13,
      factor: 1,
      include: { roads: true, borders: false, rivers: false, rail: false, placeNames: true, locationMarkers: true, drawings: true },
      roadGrouping: 'per-street',
      originPlace: null,
    })
    collector.collectFromChunk(makeMockMap([], []))
    const out = collector.finalize()
    expect(out.controls).toEqual([])
    expect(out.vectors).toEqual([])
    expect(out.texts).toEqual([])
    expect(out.nulls).toEqual([])
  })

  it('keeps zoom-suffixed country borders as Country, preserves shared state borders, and skips hidden place text', () => {
    const customStyle: StyleSpecification = {
      version: 8,
      sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
      layers: [
        { id: 'boundary_country_z0-4', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', paint: { 'line-color': '#555555', 'line-width': 2 } },
        {
          id: 'place_hidden_text',
          type: 'symbol',
          source: 'openmaptiles',
          'source-layer': 'place',
          layout: { 'text-field': '', 'icon-image': 'city-dot' },
          paint: { 'text-color': '#222222' },
        },
      ],
    }
    const customMap: LayerMap = {
      administrative: { fill: ['boundary_country_z0-4'], casing: [], labels: ['place_hidden_text'] },
      'administrative.country': { fill: ['boundary_country_z0-4'], casing: [], labels: [] },
      'administrative.state': { fill: [], casing: [], labels: [] },
    }
    const collector = createVectorCollector({
      style: customStyle,
      layerMap: customMap,
      bounds: BOUNDS,
      plan,
      renderZoom: 10,
      factor: 1,
      include: { roads: false, borders: true, rivers: false, rail: false, placeNames: true, locationMarkers: false, drawings: false },
      roadGrouping: 'per-street',
      originPlace: null,
    })
    collector.collectFromChunk(
      makeMockMap(
        [
          {
            layer: { id: 'boundary_country_z0-4' },
            properties: { admin_level: 2 },
            geometry: { type: 'LineString', coordinates: [[31.222, 30.035], [31.248, 30.035]] },
          },
          {
            layer: { id: 'boundary_country_z0-4' },
            properties: { admin_level: 4 },
            geometry: { type: 'LineString', coordinates: [[31.222, 30.05], [31.248, 30.05]] },
          },
          {
            layer: { id: 'place_hidden_text' },
            properties: { name: 'Hidden City' },
            geometry: { type: 'Point', coordinates: [31.235, 30.045] },
          },
        ],
        [],
      ),
    )
    const out = collector.finalize()
    expect(out.vectors.map((v) => v.name).sort()).toEqual(['Country border', 'State border'])
    expect(out.texts).toEqual([])
    expect(out.convertedTextLayerIds.has('place_hidden_text')).toBe(false)
  })
})
