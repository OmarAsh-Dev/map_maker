import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import type { LayerMap } from '../styleMap'
import { withStrokesHidden } from '../styleMap'
import {
  evalBackgroundColor,
  evalCategoryLineStyle,
  evalSymbolTextStyle,
  evalZoomColor,
  evalZoomNumber,
} from './styleEval'

describe('evalZoomNumber', () => {
  it('evaluates literals, linear & exponential interpolate, step, and legacy stops', () => {
    expect(evalZoomNumber(4, 12, 1)).toBe(4)
    expect(evalZoomNumber(['interpolate', ['linear'], ['zoom'], 10, 2, 14, 8], 12, 1)).toBeCloseTo(5, 5)
    expect(evalZoomNumber(['interpolate', ['linear'], ['zoom'], 10, 2, 14, 8], 8, 1)).toBe(2)
    expect(evalZoomNumber(['interpolate', ['linear'], ['zoom'], 10, 2, 14, 8], 18, 1)).toBe(8)
    expect(evalZoomNumber(['interpolate', ['exponential', 2], ['zoom'], 10, 1, 12, 4], 11, 1)).toBeCloseTo(2, 5)
    expect(evalZoomNumber(['step', ['zoom'], 1, 12, 4, 15, 8], 11, 0)).toBe(1)
    expect(evalZoomNumber(['step', ['zoom'], 1, 12, 4, 15, 8], 13, 0)).toBe(4)
    expect(evalZoomNumber({ base: 1, stops: [[10, 2], [14, 6]] }, 12, 0)).toBeCloseTo(4, 5)
    expect(evalZoomNumber(['match', ['get', 'class'], 'primary', 6, 3], 12, 1)).toBe(6)
    expect(evalZoomNumber(undefined, 12, 1.5)).toBe(1.5)
  })
})

describe('evalZoomColor', () => {
  it('parses hex, short hex, rgb, hsl, and zoom-interpolated colors into [0..1] RGB', () => {
    const [r, g, b] = evalZoomColor('#ff8000', 12, [0, 0, 0])
    expect(r).toBeCloseTo(1, 3)
    expect(g).toBeCloseTo(128 / 255, 3)
    expect(b).toBeCloseTo(0, 3)

    expect(evalZoomColor('#f00', 12, [0, 0, 0])).toEqual([1, 0, 0])
    const rgb = evalZoomColor('rgb(0, 255, 128)', 12, [0, 0, 0])
    expect(rgb[0]).toBeCloseTo(0, 3)
    expect(rgb[1]).toBeCloseTo(1, 3)
    expect(rgb[2]).toBeCloseTo(128 / 255, 3)

    const hsl = evalZoomColor('hsl(0, 100%, 50%)', 12, [0, 0, 0])
    expect(hsl[0]).toBeCloseTo(1, 2)
    expect(hsl[1]).toBeCloseTo(0, 2)
    expect(hsl[2]).toBeCloseTo(0, 2)

    const interp = evalZoomColor(['interpolate', ['linear'], ['zoom'], 10, '#000000', 14, '#ffffff'], 12, [0, 0, 0])
    expect(interp[0]).toBeCloseTo(0.5, 2)
    expect(interp[1]).toBeCloseTo(0.5, 2)
    expect(interp[2]).toBeCloseTo(0.5, 2)
  })
})

describe('evalCategoryLineStyle', () => {
  const baseStyle: StyleSpecification = {
    version: 8,
    sources: {},
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f0ece0' } },
      {
        id: 'road_primary_casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#884400', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 14, 10] },
      },
      {
        id: 'road_primary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: {
          'line-color': '#ffaa00',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 14, 6],
          'line-opacity': 0.9,
        },
      },
      {
        id: 'bridge_primary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#ffbb22', 'line-width': 8 },
      },
      {
        id: 'tunnel_primary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#cc8800', 'line-width': 5, 'line-dasharray': [2, 1], 'line-opacity': 0.6 },
      },
      {
        id: 'railway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#555555', 'line-width': 2 },
      },
      {
        id: 'railway_hatching',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-dasharray': [0.5, 2] },
      },
    ],
  }

  const layerMap: LayerMap = {
    'road.arterial': {
      fill: ['road_primary', 'bridge_primary', 'tunnel_primary'],
      casing: ['road_primary_casing'],
      labels: [],
    },
    'transit.rail': {
      fill: ['railway'],
      casing: ['railway_hatching'],
      labels: [],
    },
  }

  it('evaluates surface fill, casing, widths scaled by export factor, and omits casing when strokes hidden', () => {
    const surface = evalCategoryLineStyle(baseStyle, layerMap, 'road.arterial', 'surface', 12, 2)!
    expect(surface.widthPx).toBeCloseTo(8, 4) // 4 * factor 2
    expect(surface.opacity).toBeCloseTo(0.9, 4)
    expect(surface.outline?.widthPx).toBeCloseTo(14, 4) // 7 * factor 2

    const hiddenStrokes = evalCategoryLineStyle(
      withStrokesHidden(baseStyle, true),
      layerMap,
      'road.arterial',
      'surface',
      12,
      2,
    )!
    expect(hiddenStrokes.outline).toBeUndefined()
  })

  it('evaluates tunnel and bridge own widths/dashes/opacity and falls back to surface when missing', () => {
    const tunnel = evalCategoryLineStyle(baseStyle, layerMap, 'road.arterial', 'tunnel', 12, 2)!
    expect(tunnel.widthPx).toBeCloseTo(10, 4) // 5 * 2
    expect(tunnel.dashes).toEqual([20, 10]) // [2, 1] * 10
    expect(tunnel.opacity).toBeCloseTo(0.6, 4)

    const bridge = evalCategoryLineStyle(baseStyle, layerMap, 'road.arterial', 'bridge', 12, 2)!
    expect(bridge.widthPx).toBeCloseTo(16, 4) // 8 * 2
    expect(bridge.outline?.widthPx).toBeCloseTo(14, 4) // falls back to surface casing
  })

  it('separates rail hatching from normal outline and scales hatching dashes', () => {
    const rail = evalCategoryLineStyle(baseStyle, layerMap, 'transit.rail', 'surface', 12, 2)!
    expect(rail.widthPx).toBeCloseTo(4, 4)
    expect(rail.outline).toBeUndefined()
    expect(rail.hatching).toBeDefined()
    expect(rail.hatching!.widthPx).toBeCloseTo(8, 4)
    expect(rail.hatching!.dashes).toEqual([4, 16]) // [0.5, 2] * 8
  })

  it('evaluates background color from style', () => {
    const bg = evalBackgroundColor(baseStyle, 12)
    expect(bg[0]).toBeCloseTo(0xf0 / 255, 3)
    expect(bg[1]).toBeCloseTo(0xec / 255, 3)
    expect(bg[2]).toBeCloseTo(0xe0 / 255, 3)
  })

  it('prefers main non-link road layers over link ramps and never uses bridge/tunnel casing for surface', () => {
    const libertyLike: StyleSpecification = {
      version: 8,
      sources: {},
      layers: [
        { id: 'road_motorway_link', type: 'line', source: 'openmaptiles', paint: { 'line-color': '#ffcc88', 'line-width': 4 } },
        { id: 'road_motorway', type: 'line', source: 'openmaptiles', paint: { 'line-color': '#ffaa44', 'line-width': 12 } },
        { id: 'road_path_pedestrian', type: 'line', source: 'openmaptiles', paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [1, 0.7] } },
        { id: 'bridge_path_pedestrian_casing', type: 'line', source: 'openmaptiles', paint: { 'line-color': '#999999', 'line-width': 6, 'line-dasharray': [1, 0] } },
      ],
    }
    const lm: LayerMap = {
      'road.highway': { fill: ['road_motorway_link', 'road_motorway'], casing: [], labels: [] },
      'road.path': { fill: ['road_path_pedestrian'], casing: ['bridge_path_pedestrian_casing'], labels: [] },
    }
    const hwy = evalCategoryLineStyle(libertyLike, lm, 'road.highway', 'surface', 16, 1)!
    expect(hwy.widthPx).toBe(12)

    const pathSurface = evalCategoryLineStyle(libertyLike, lm, 'road.path', 'surface', 16, 1)!
    expect(pathSurface.outline).toBeUndefined()

    const pathBridge = evalCategoryLineStyle(libertyLike, lm, 'road.path', 'bridge', 16, 1)!
    expect(pathBridge.outline?.widthPx).toBe(6)
    expect(pathBridge.outline?.dashes).toBeUndefined() // [1, 0] gap=0 is solid
  })

  it('respects minzoom/maxzoom bands and evaluates arithmetic width-scale wrappers around match expressions', () => {
    expect(evalZoomNumber(['*', 2.5, ['match', ['get', 'class'], 'primary', 6, 3]], 14, 1)).toBeCloseTo(15, 5)

    const zoomBanded: StyleSpecification = {
      version: 8,
      sources: {},
      layers: [
        { id: 'road_primary_low', type: 'line', source: 'openmaptiles', maxzoom: 12, paint: { 'line-color': '#aaaaaa', 'line-width': 2 } },
        { id: 'road_primary_high', type: 'line', source: 'openmaptiles', minzoom: 12, paint: { 'line-color': '#ff0000', 'line-width': 9 } },
      ],
    }
    const lm: LayerMap = {
      'road.arterial': { fill: ['road_primary_low', 'road_primary_high'], casing: [], labels: [] },
    }
    const atHigh = evalCategoryLineStyle(zoomBanded, lm, 'road.arterial', 'surface', 15, 1)!
    expect(atHigh.widthPx).toBe(9)
    expect(atHigh.color).toEqual([1, 0, 0])
  })
})

describe('evalSymbolTextStyle', () => {
  it('extracts font, scaled text size, color, halo, and opacity', () => {
    const layer = {
      id: 'place_city',
      type: 'symbol',
      layout: {
        'text-font': ['Noto Sans Bold', 'Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 8, 12, 14, 24],
      },
      paint: {
        'text-color': '#222222',
        'text-halo-color': '#ffffff',
        'text-halo-width': 1.5,
        'text-opacity': 0.85,
      },
    } as unknown as LayerSpecification

    const style = evalSymbolTextStyle(layer, 11, 2)
    expect(style.font).toBe('Noto Sans Bold')
    expect(style.sizePx).toBeCloseTo(36, 4) // 18 * 2
    expect(style.haloWidthPx).toBeCloseTo(3, 4) // 1.5 * 2
    expect(style.opacity).toBeCloseTo(0.85, 4)
    expect(style.haloColor).toEqual([1, 1, 1])
  })
})
