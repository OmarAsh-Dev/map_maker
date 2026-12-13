import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { CATEGORY_GROUPS } from './categories'
import { applyCategoryPatch, normalizeColorToHex, readCategory, styleForRendering, withStrokesHidden } from './styleMap'
import type { LayerMap } from './styleMap'

const FIXTURE_MAP: LayerMap = {
  'water': { fill: ['water-fill'], casing: [], labels: ['water-label'] },
  'road.highway': { fill: ['road-highway'], casing: ['road-highway-casing'], labels: ['road-highway-label'] },
}

const baseStyle = { version: 8, sources: {}, layers: [
  { id: 'bg', type: 'background' },
  { id: 'water-fill', type: 'fill', paint: { 'fill-color': '#aaaaaa', 'fill-opacity': 1 } },
  { id: 'water-label', type: 'symbol', layout: { visibility: 'visible', 'text-field': '{name}', 'icon-image': 'water' }, paint: { 'text-color': '#000000', 'text-halo-color': '#ffffff', 'text-halo-width': 2, 'text-opacity': 1, 'icon-color': '#000000', 'icon-halo-width': 2 } },
  { id: 'road-highway-casing', type: 'line', paint: { 'line-color': '#777777', 'line-opacity': 1 } },
  { id: 'road-highway', type: 'line', paint: { 'line-color': '#eecc66', 'line-opacity': 1 } },
  { id: 'road-highway-label', type: 'symbol', layout: { 'text-field': '{name}' }, paint: { 'text-color': '#000000', 'text-halo-color': '#ffffff', 'text-opacity': 1 } },
] } as unknown as StyleSpecification

function paintOf(style: StyleSpecification, id: string): Record<string, unknown> {
  const layer = style.layers.find((entry) => entry.id === id) as unknown as { paint?: Record<string, unknown> }
  return layer?.paint ?? {}
}

function layoutOf(style: StyleSpecification, id: string): Record<string, unknown> {
  const layer = style.layers.find((entry) => entry.id === id) as unknown as { layout?: Record<string, unknown> }
  return layer?.layout ?? {}
}

it('suppresses native and generated outlines without removing their map features', () => {
  const style: StyleSpecification = {
    ...baseStyle,
    layers: [...baseStyle.layers,
      { id: 'river', type: 'line', source: 'osm' },
      { id: 'poi-circle', type: 'circle', source: 'osm', paint: { 'circle-stroke-width': 2 } },
    ],
  }
  const layerMap = { ...FIXTURE_MAP, water: { ...FIXTURE_MAP.water, fill: ['water-fill', 'river'] } }
  const edited = applyCategoryPatch(style, layerMap, 'water', { geometryStroke: '#aabbcc' })
  const saved = withStrokesHidden(edited, true)
  const rendered = styleForRendering(saved)

  expect(rendered.layers.map((layer) => layer.id)).toEqual(style.layers.map((layer) => layer.id))
  expect(layoutOf(rendered, 'road-highway-casing').visibility).toBe('none')
  expect(layoutOf(rendered, 'road-highway').visibility).toBeUndefined()
  expect(paintOf(rendered, 'water-fill')).toEqual(paintOf(style, 'water-fill'))
  expect(paintOf(rendered, 'poi-circle')['circle-stroke-width']).toBeUndefined()
  expect(paintOf(rendered, 'water-label')).toMatchObject({
    'text-color': '#000000', 'text-opacity': 1, 'text-halo-width': 0, 'icon-halo-width': 0,
  })
  expect(layoutOf(rendered, 'water-label').visibility).toBe('visible')
  expect(layoutOf(rendered, 'water-label')['text-field']).toBe('{name}')
  expect(styleForRendering(withStrokesHidden(saved, false)).layers).toEqual(styleForRendering(edited).layers)
})

describe('background layer type mapping', () => {
  const bgStyle = {
    version: 8,
    sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } }],
  } as unknown as StyleSpecification
  const bgMap: LayerMap = { background: { fill: ['background'], casing: [], labels: [] } }

  it('writes geometry fill as background-color on background layers', () => {
    const style = applyCategoryPatch(bgStyle, bgMap, 'background', { geometryFill: '#123456' })
    expect(paintOf(style, 'background')['background-color']).toBe('#123456')
    expect(paintOf(style, 'background')['fill-color']).toBeUndefined()
  })

  it('writes geometry opacity as background-opacity on background layers', () => {
    const style = applyCategoryPatch(bgStyle, bgMap, 'background', { geometryOpacity: 0.5 })
    expect(paintOf(style, 'background')['background-opacity']).toBe(0.5)
    expect(paintOf(style, 'background')['fill-opacity']).toBeUndefined()
  })

  it('reads fill back from background-color', () => {
    const patched = applyCategoryPatch(bgStyle, bgMap, 'background', { geometryFill: '#123456' })
    expect(readCategory(patched, bgMap, 'background').geometryFill).toBe('#123456')
  })

  it('reads the initial background color instead of reporting mixed', () => {
    expect(readCategory(bgStyle, bgMap, 'background').geometryFill).toBe('#f8f4f0')
  })

  it('writes geometry fill as fill-extrusion-color on fill-extrusion layers', () => {
    const extrusionStyle = {
      version: 8,
      sources: {},
      layers: [
        {
          id: 'building-3d',
          type: 'fill-extrusion',
          paint: { 'fill-extrusion-color': '#eeeeee' },
        },
      ],
    } as unknown as StyleSpecification
    const extrusionMap: LayerMap = { buildings: { fill: ['building-3d'], casing: [], labels: [] } }
    const style = applyCategoryPatch(extrusionStyle, extrusionMap, 'buildings', {
      geometryFill: '#223344',
    })
    expect(paintOf(style, 'building-3d')['fill-extrusion-color']).toBe('#223344')
    const opacity = applyCategoryPatch(extrusionStyle, extrusionMap, 'buildings', {
      geometryOpacity: 0.8,
    })
    expect(paintOf(opacity, 'building-3d')['fill-extrusion-opacity']).toBe(0.8)
    expect(readCategory(style, extrusionMap, 'buildings').geometryFill).toBe('#223344')
  })

  it('shows the default opacity and keeps stroke unavailable for the background', () => {
    const first = readCategory(bgStyle, bgMap, 'background')
    expect(first.geometryOpacity).toBe(1)
    expect(first.canSetStroke).toBe(false)
  })
})

describe('applyCategoryPatch', () => {
  it('offers a separate stroke for a line with no casing, including in layered exports', async () => {
    const { applyPassMask } = await import('./maskPasses')
    const style: StyleSpecification = {
      version: 8,
      sources: {},
      layers: [{
        id: 'line', type: 'line', source: 'osm', 'source-layer': 'boundary',
        paint: { 'line-color': '#221144', 'line-width': ['step', ['zoom'], 1, 7, 3], 'line-opacity': 0.5 },
      }],
    }
    const map = { administrative: { fill: ['line'], casing: [], labels: [] } }
    expect(readCategory(style, map, 'administrative').canSetStroke).toBe(true)
    const edited = applyCategoryPatch(style, map, 'administrative', { geometryStroke: '#aabbcc' })
    const rendered = styleForRendering(edited)
    const casingId = rendered.layers[0].id
    expect(rendered.layers.map((layer) => layer.id)).toEqual([casingId, 'line'])
    expect(casingId).not.toBe('line')
    expect(paintOf(rendered, casingId)).toMatchObject({
      'line-color': '#aabbcc', 'line-gap-width': ['step', ['zoom'], 1, 7, 3], 'line-opacity': 0.5,
    })
    expect(paintOf(rendered, 'line')['line-color']).toBe('#221144')
    expect(readCategory(edited, map, 'administrative').geometryStroke).toBe('#aabbcc')
    expect(paintOf(applyPassMask(rendered, map, { type: 'geometry', groupId: 'administrative' }), casingId)
      ['line-opacity']).toBe(0.5)
    expect(paintOf(applyPassMask(rendered, map, { type: 'geometry', groupId: 'water' }), casingId)
      ['line-opacity']).toBe(0)
    const hidden = applyCategoryPatch(edited, map, 'administrative', { geometryVisible: false })
    expect(layoutOf(styleForRendering(hidden), casingId).visibility).toBe('none')
  })

  it('counts default opacity alongside explicit values when reporting mixed settings', () => {
    const style: StyleSpecification = {
      version: 8, sources: {}, layers: [
        { id: 'water', type: 'fill', source: 'osm', paint: { 'fill-opacity': 0.7 } },
        { id: 'waterway', type: 'line', source: 'osm' },
        { id: 'text', type: 'symbol', source: 'osm', layout: { 'text-field': '{name}' } },
      ],
    }
    const entry = { water: { fill: ['water', 'waterway'], casing: [], labels: ['text'] } }
    expect(readCategory(style, entry, 'water').geometryOpacity).toBe('mixed')
    expect(readCategory(style, entry, 'water').labelOpacity).toBe(1)
  })

  it('applies a polygon stroke and replaces a pattern when setting a solid fill', () => {
    const style = {
      version: 8, sources: {}, layers: [
        { id: 'water-fill', type: 'fill', paint: { 'fill-pattern': 'waves', 'fill-antialias': false } },
      ],
    } as unknown as StyleSpecification
    const patched = applyCategoryPatch(style, FIXTURE_MAP, 'water', {
      geometryFill: '#123456', geometryStroke: '#654321',
    })
    expect(paintOf(patched, 'water-fill')).toEqual({
      'fill-color': '#123456', 'fill-outline-color': '#654321', 'fill-antialias': true,
    })
  })

  it('hides text and icons independently and restores their original expressions', () => {
    const text = ['get', 'name']
    const icon = ['get', 'class']
    const style = {
      version: 8, sources: {}, layers: [
        { id: 'water-label', type: 'symbol', layout: { 'text-field': text, 'icon-image': icon } },
      ],
    } as unknown as StyleSpecification
    const hiddenText = applyCategoryPatch(style, FIXTURE_MAP, 'water', { labelVisible: false })
    expect(layoutOf(hiddenText, 'water-label')['text-field']).toBe('')
    expect(layoutOf(hiddenText, 'water-label')['icon-image']).toEqual(icon)
    const hiddenBoth = applyCategoryPatch(hiddenText, FIXTURE_MAP, 'water', { labelIconVisible: false })
    expect(layoutOf(hiddenBoth, 'water-label')['icon-image']).toBe('')
    const restoredText = applyCategoryPatch(hiddenBoth, FIXTURE_MAP, 'water', { labelVisible: true })
    expect(layoutOf(restoredText, 'water-label')['text-field']).toEqual(text)
    expect(layoutOf(restoredText, 'water-label')['icon-image']).toBe('')
    const restored = applyCategoryPatch(restoredText, FIXTURE_MAP, 'water', { labelIconVisible: true })
    expect(layoutOf(restored, 'water-label')['icon-image']).toEqual(icon)
  })

  it('recolors an OpenFreeMap sprite without losing its zoom-dependent visibility', () => {
    const style = {
      version: 8, sources: {}, sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
      layers: [{
        id: 'water-label', type: 'symbol',
        layout: { 'icon-image': ['step', ['zoom'], 'circle_11_black', 10, ''] },
      }],
    } as unknown as StyleSpecification
    const edited = applyCategoryPatch(style, FIXTURE_MAP, 'water', { labelIconColor: '#123456' })
    expect(layoutOf(styleForRendering(edited), 'water-label')['icon-image']).toEqual([
      'step', ['zoom'], 'map-maker:tint:123456:circle_11_black', 10, '',
    ])
    expect(layoutOf(edited, 'water-label')['icon-image']).toEqual(layoutOf(style, 'water-label')['icon-image'])
    expect(readCategory(edited, FIXTURE_MAP, 'water').labelIconColor).toBe('#123456')
  })
  it('writes geometry fill to the fill slot layer without mutating the input style', () => {
    const snapshot = JSON.parse(JSON.stringify(baseStyle))
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'road.highway', { geometryFill: '#ff0000' })

    expect(paintOf(style, 'road-highway')['line-color']).toBe('#ff0000')
    expect(paintOf(style, 'road-highway-casing')['line-color']).toBe('#777777')
    expect(style).not.toBe(baseStyle)
    expect(baseStyle).toEqual(snapshot)
  })

  it('writes geometry stroke to the casing layer', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'road.highway', { geometryStroke: '#00ff00' })

    expect(paintOf(style, 'road-highway-casing')['line-color']).toBe('#00ff00')
    expect(paintOf(style, 'road-highway')['line-color']).toBe('#eecc66')
  })

  it('writes geometry opacity to both road geometry layers', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'road.highway', { geometryOpacity: 0.7 })

    expect(paintOf(style, 'road-highway')['line-opacity']).toBe(0.7)
    expect(paintOf(style, 'road-highway-casing')['line-opacity']).toBe(0.7)
  })

  it('writes water geometry fill as fill-color on the fill-type layer', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'water', { geometryFill: '#123456' })

    expect(paintOf(style, 'water-fill')['fill-color']).toBe('#123456')
  })

  it('writes label fill, stroke, and opacity to the label layer', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'road.highway', {
      labelFill: '#111111',
      labelStroke: '#222222',
      labelOpacity: 0.5,
    })
    const paint = paintOf(style, 'road-highway-label')

    expect(paint['text-color']).toBe('#111111')
    expect(paint['text-halo-color']).toBe('#222222')
    expect(paint['text-opacity']).toBe(0.5)
  })

  it('writes label icon color on the water label layer', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'water', { labelIconColor: '#333333' })

    expect(paintOf(style, 'water-label')['icon-color']).toBe('#333333')
  })

  it('hides all three road layers via visible false', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'road.highway', { visible: false })

    expect(layoutOf(style, 'road-highway')['visibility']).toBe('none')
    expect(layoutOf(style, 'road-highway-casing')['visibility']).toBe('none')
    expect(layoutOf(style, 'road-highway-label')['visibility']).toBe('none')
  })

  it('restores parent visibility without turning on a hidden child or its hidden geometry', () => {
    const map = {
      ...FIXTURE_MAP,
      'road.arterial': { fill: ['water-fill'], casing: [], labels: [] },
    }
    let style = applyCategoryPatch(baseStyle, map, 'road.arterial', { visible: false })
    style = applyCategoryPatch(style, map, 'road.highway', { geometryVisible: false })
    style = applyCategoryPatch(style, map, 'road', { visible: false })
    style = applyCategoryPatch(style, map, 'road', { visible: true })
    expect(layoutOf(style, 'water-fill').visibility).toBe('none')
    expect(layoutOf(style, 'road-highway').visibility).toBe('none')
    expect(layoutOf(style, 'road-highway-label').visibility).not.toBe('none')
  })

  it('hides only label text via labelVisible false', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'road.highway', { labelVisible: false })

    expect(layoutOf(style, 'road-highway-label')['text-field']).toBe('')
    expect(layoutOf(style, 'road-highway')['visibility']).not.toBe('none')
    expect(layoutOf(style, 'road-highway-casing')['visibility']).not.toBe('none')
  })

  it('hides water geometry and labels together via visible false', () => {
    const style = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'water', { visible: false })

    expect(layoutOf(style, 'water-fill')['visibility']).toBe('none')
    expect(layoutOf(style, 'water-label')['visibility']).toBe('none')
  })
})

describe('readCategory', () => {
  it('reads back the patched geometry fill color', () => {
    const patched = applyCategoryPatch(baseStyle, FIXTURE_MAP, 'road.highway', { geometryFill: '#ff0000' })
    const state = readCategory(patched, FIXTURE_MAP, 'road.highway')

    expect(state.geometryFill).toBe('#ff0000')
  })

  it('reads the untouched road.highway state from the fixture', () => {
    const state = readCategory(baseStyle, FIXTURE_MAP, 'road.highway')

    expect(state.geometryFill).toBe('#eecc66')
    expect(state.geometryStroke).toBe('#777777')
    expect(state.geometryOpacity).toBe(1)
    expect(state.labelFill).toBe('#000000')
    expect(state.labelStroke).toBe('#ffffff')
    expect(state.labelOpacity).toBe(1)
    expect(state.labelIconColor).toBe('mixed')
    expect(state.visible).toBe(true)
    expect(state.geometryVisible).toBe(true)
    expect(state.labelVisible).toBe(true)
  })

  it('reads the untouched water state from the fixture', () => {
    const state = readCategory(baseStyle, FIXTURE_MAP, 'water')

    expect(state.geometryFill).toBe('#aaaaaa')
    expect(state.geometryStroke).toBe('mixed')
    expect(state.labelFill).toBe('#000000')
    expect(state.labelIconColor).toBe('#000000')
  })

  it('normalizes hsl, hsla, rgb, rgba, 3-digit hex, and zoom-interpolated colors to 6-digit hex', () => {
    expect(normalizeColorToHex('#f0a')).toBe('#ff00aa')
    expect(normalizeColorToHex('rgb(17, 145, 189)')).toBe('#1191bd')
    expect(normalizeColorToHex('rgba(17, 145, 189, 0.75)')).toBe('#1191bd')
    expect(normalizeColorToHex('hsl(210, 50%, 40%)')).toBe('#336699')
    expect(normalizeColorToHex('hsla(210, 50%, 40%, 0.9)')).toBe('#336699')
    expect(
      normalizeColorToHex([
        'interpolate',
        ['linear'],
        ['zoom'],
        9,
        'hsl(210, 50%, 40%)',
        12,
        'hsl(210, 50%, 40%)',
      ])
    ).toBe('#336699')
  })

  it('aggregates child categories when reading a parent group id', () => {
    const childOnlyMap: LayerMap = {
      'road.highway': { fill: ['road-highway'], casing: [], labels: [] },
      'road.arterial': { fill: ['water-fill'], casing: [], labels: [] },
    }
    expect(readCategory(baseStyle, childOnlyMap, 'road').geometryFill).toBe('mixed')

    const matchingStyle = applyCategoryPatch(baseStyle, childOnlyMap, 'road.arterial', {
      geometryFill: '#eecc66',
    })
    expect(readCategory(matchingStyle, childOnlyMap, 'road').geometryFill).toBe('#eecc66')
  })
})

describe('CATEGORY_GROUPS', () => {
  it('contains the eight spec groups in sidebar order', () => {
    expect(CATEGORY_GROUPS.map((group) => group.id)).toEqual([
      'administrative',
      'landscape',
      'buildings',
      'poi',
      'road',
      'transit',
      'water',
      'background',
    ])
  })

  it('has exactly the spec road children', () => {
    const road = CATEGORY_GROUPS.find((group) => group.id === 'road')

    expect(road?.children.map((child) => child.label)).toEqual([
      'Highway',
      'Arterial',
      'Minor',
      'Service',
      'Street limits',
      'Path',
      'Others',
    ])
  })

  it('gives leaf groups no children', () => {
    for (const id of ['buildings', 'water', 'background']) {
      const group = CATEGORY_GROUPS.find((entry) => entry.id === id)
      expect(group?.children).toEqual([])
    }
  })

  it('gives every non-leaf group at least one child', () => {
    for (const group of CATEGORY_GROUPS) {
      if (group.id === 'buildings' || group.id === 'water' || group.id === 'background') continue
      expect(group.children.length).toBeGreaterThan(0)
    }
  })

  it('namespaces child category ids under their group id', () => {
    for (const group of CATEGORY_GROUPS) {
      for (const child of group.children) {
        expect(child.id.startsWith(`${group.id}.`)).toBe(true)
      }
    }
  })
})

describe('road width scale', () => {
  const WIDTH_MAP: LayerMap = {
    'road.highway': { fill: ['hw'], casing: ['hw-casing'], labels: [] },
    'road.minor': { fill: ['minor'], casing: [], labels: [] },
    water: { fill: ['water-fill'], casing: [], labels: [] },
  }
  const widthStyle = { version: 8, sources: {}, layers: [
    { id: 'water-fill', type: 'fill', paint: { 'fill-color': '#aaaaaa' } },
    { id: 'hw-casing', type: 'line', paint: { 'line-color': '#777777', 'line-width': 3 } },
    { id: 'hw', type: 'line', paint: { 'line-color': '#eecc66', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 18, 10] } },
    { id: 'minor', type: 'line', paint: { 'line-color': '#ffffff' } },
  ] } as unknown as StyleSpecification
  const metadataOf = (style: StyleSpecification, id: string) =>
    (style.layers.find((entry) => entry.id === id) as unknown as { metadata?: Record<string, unknown> }).metadata ?? {}

  it('scales road line widths by widthScale, keeping zoom stops', () => {
    const next = applyCategoryPatch(widthStyle, WIDTH_MAP, 'road.highway', { widthScale: 2 })
    expect(paintOf(next, 'hw')['line-width']).toEqual(['interpolate', ['linear'], ['zoom'], 5, 2, 18, 20])
    expect(paintOf(next, 'hw-casing')['line-width']).toBe(6)
  })

  it('does not compound repeated width changes', () => {
    const twice = applyCategoryPatch(widthStyle, WIDTH_MAP, 'road.highway', { widthScale: 2 })
    const next = applyCategoryPatch(twice, WIDTH_MAP, 'road.highway', { widthScale: 0.5 })
    expect(paintOf(next, 'hw-casing')['line-width']).toBe(1.5)
  })

  it('restores the original width at 1x', () => {
    const twice = applyCategoryPatch(widthStyle, WIDTH_MAP, 'road.highway', { widthScale: 2 })
    const next = applyCategoryPatch(twice, WIDTH_MAP, 'road.highway', { widthScale: 1 })
    expect(paintOf(next, 'hw')['line-width']).toEqual(paintOf(widthStyle, 'hw')['line-width'])
    expect(paintOf(next, 'hw-casing')['line-width']).toBe(3)
    expect(metadataOf(next, 'hw')).not.toHaveProperty('map-maker:width-base')
    expect(metadataOf(next, 'hw')).not.toHaveProperty('map-maker:width-scale')
  })

  it('clamps widthScale to 0.25–4', () => {
    expect(paintOf(applyCategoryPatch(widthStyle, WIDTH_MAP, 'road.highway', { widthScale: 10 }), 'hw-casing')['line-width']).toBe(12)
    expect(paintOf(applyCategoryPatch(widthStyle, WIDTH_MAP, 'road.highway', { widthScale: 0 }), 'hw-casing')['line-width']).toBe(0.75)
  })

  it('reads widthScale', () => {
    expect(readCategory(widthStyle, WIDTH_MAP, 'road.highway')).toMatchObject({ widthScale: 1, canSetWidth: true })
    const scaled = applyCategoryPatch(widthStyle, WIDTH_MAP, 'road.highway', { widthScale: 2 })
    expect(readCategory(scaled, WIDTH_MAP, 'road.highway').widthScale).toBe(2)
    expect(readCategory(scaled, WIDTH_MAP, 'road').widthScale).toBe('mixed')
    expect(readCategory(widthStyle, WIDTH_MAP, 'water').canSetWidth).toBe(false)
  })

  it('treats a missing line-width as 1', () => {
    const next = applyCategoryPatch(widthStyle, WIDTH_MAP, 'road.minor', { widthScale: 2 })
    expect(paintOf(next, 'minor')['line-width']).toBe(2)
  })
})
