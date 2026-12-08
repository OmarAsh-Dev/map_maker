import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { buildLayerMapFromStyle } from './layerMapBuilder'
import { applyPassMask, exportGroups } from './maskPasses'
import { createSatelliteStyle, satelliteExportAttribution, satelliteWillUpscale } from './satelliteBasemaps'

const OVERLAY: StyleSpecification = {
  version: 8,
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    terrain: { type: 'raster', tiles: ['https://example.org/{z}/{x}/{y}.png'] },
  },
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [
    { id: 'old-background', type: 'background' },
    { id: 'terrain', type: 'raster', source: 'terrain' },
    { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building' },
    { id: 'highway_major', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation' },
    { id: 'label_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': ['get', 'name'] } },
  ],
}

describe('satellite basemaps', () => {
  it('keeps the keyless 2016 imagery that styles saved before 1.4.2 use', () => {
    const style = createSatelliteStyle(undefined, 'eox')
    expect(style.sources['eox-satellite-2016']).toMatchObject({ type: 'raster', tileSize: 256, maxzoom: 14 })
    expect(style.layers.map(({ id }) => id)).toEqual(['satellite-imagery'])
  })

  it('keeps roads and place labels editable above a separate satellite export layer', () => {
    const style = createSatelliteStyle(OVERLAY, 'eox')
    expect(style.layers.map(({ id }) => id)).toEqual(['satellite-imagery', 'highway_major', 'label_city'])
    expect(Object.keys(style.sources)).toEqual(['eox-satellite-2016', 'openmaptiles'])
    const layerMap = buildLayerMapFromStyle(style)
    expect(layerMap.road.fill).toContain('highway_major')
    expect(layerMap.administrative.labels).toContain('label_city')
    expect(exportGroups(layerMap, style)[0]).toEqual({ id: 'background', label: 'Satellite', geometryOnly: true })
    const roadPass = applyPassMask(style, layerMap, { type: 'geometry', groupId: 'road' })
    expect(roadPass.layers[0]).toMatchObject({ paint: { 'raster-opacity': 0 } })
  })

  it('requires credit for the satellite source and adds OpenStreetMap credit for the overlay', () => {
    expect(satelliteExportAttribution(createSatelliteStyle(undefined, 'eox'))?.split('\n')).toHaveLength(1)
    const style = createSatelliteStyle(OVERLAY, 'eox')
    expect(satelliteExportAttribution(style)).toMatch(/EOxCloudless.+2016 & 2017\)\n© OpenMapTiles · © OpenStreetMap contributors/)
    style.layers[0] = { ...style.layers[0], layout: { visibility: 'none' } }
    expect(satelliteExportAttribution(style)).toBeNull()
  })

  it('warns when a 256-pixel imagery source is upscaled at the export zoom', () => {
    const style = createSatelliteStyle(undefined, 'eox')
    expect(satelliteWillUpscale(style, 13)).toBe(false)
    expect(satelliteWillUpscale(style, 13.1)).toBe(true)
    expect(satelliteWillUpscale(OVERLAY, 20)).toBe(false)
  })

  it('adds keyless Esri imagery with optional editable overlays and source-specific attribution', () => {
    const plain = createSatelliteStyle(undefined, 'esri')
    expect(plain.sources['esri-world-imagery']).toMatchObject({
      type: 'raster', tileSize: 256, maxzoom: 23,
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    })
    expect(plain.layers).toEqual([{ id: 'satellite-imagery', type: 'raster', source: 'esri-world-imagery' }])
    expect(satelliteExportAttribution(plain)).toBe('Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community')
    expect(satelliteWillUpscale(plain, 22)).toBe(false)
    expect(satelliteWillUpscale(plain, 22.1)).toBe(true)

    const hybrid = createSatelliteStyle(OVERLAY, 'esri')
    expect(hybrid.layers.map(({ id }) => id)).toEqual(['satellite-imagery', 'highway_major', 'label_city'])
    expect(exportGroups(buildLayerMapFromStyle(hybrid), hybrid)[0]).toEqual({ id: 'background', label: 'Satellite', geometryOnly: true })
    expect(satelliteExportAttribution(hybrid)).toContain('\n© OpenMapTiles · © OpenStreetMap contributors')
  })
})
