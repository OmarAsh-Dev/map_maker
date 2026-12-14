import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { DEFAULT_AREA_STYLE, DEFAULT_PIN_STYLE, DEFAULT_STROKE_STYLE } from './model'
import { DRAWING_GLYPHS, drawingIdOf, drawingLayers, drawingSourceData, isDrawingLayer, withDrawings } from './layers'
import { lineDrawing, pinDrawing, polygonDrawing, routeDrawing, textDrawing } from './testFactories'

const baseStyle = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [
    { id: 'background', type: 'background', paint: {} },
    { id: 'water', type: 'fill', source: 'x', paint: {} },
  ],
} as unknown as StyleSpecification

describe('drawingLayers', () => {
  it('builds fill and stroke layers for an area scaled by sizeScale', () => {
    const layers = drawingLayers(polygonDrawing({ id: 'a', style: { ...DEFAULT_AREA_STYLE, strokeWidth: 3, dash: 'dashed' } }), 2)
    expect(layers.map((layer) => layer.id)).toEqual(['map-maker-drawing:a:fill', 'map-maker-drawing:a:line'])
    expect((layers[1] as { paint: Record<string, unknown> }).paint).toMatchObject({ 'line-width': 6, 'line-dasharray': [2, 2] })
    expect(layers.every((layer) => drawingIdOf(layer) === 'a')).toBe(true)
    expect(layers.every((layer) => (layer as { source?: string }).source === 'map-maker-drawing:a')).toBe(true)
  })

  it('scales text sizes and halos and never hides drawn text in collisions', () => {
    const [layer] = drawingLayers(textDrawing({ id: 't', text: 'Nile' }), 2) as { layout: Record<string, unknown>; paint: Record<string, unknown> }[]
    expect(layer.layout).toMatchObject({ 'text-size': 32, 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-font': ['Noto Sans Regular'] })
    expect(layer.paint).toMatchObject({ 'text-halo-width': 4 })
  })

  it('uses a tinted SDF icon for pins, with a label beside it when set', () => {
    const layers = drawingLayers(pinDrawing({ id: 'p', label: 'Tower', style: { ...DEFAULT_PIN_STYLE, shape: 'ring', size: 1.5 } }), 1)
    expect(layers.map((layer) => layer.id)).toEqual(['map-maker-drawing:p:icon', 'map-maker-drawing:p:text'])
    const icon = layers[0] as { layout: Record<string, unknown>; paint: Record<string, unknown> }
    expect(icon.layout).toMatchObject({ 'icon-image': 'map-maker-pin-ring', 'icon-size': 1.5, 'icon-allow-overlap': true })
    expect(icon.paint).toMatchObject({ 'icon-color': DEFAULT_PIN_STYLE.color })
    expect(drawingLayers(pinDrawing({ id: 'q', label: '' }), 1).map((layer) => layer.id)).toEqual(['map-maker-drawing:q:icon'])
  })

  it('adds an arrow layer only when the line has an arrowhead', () => {
    expect(drawingLayers(lineDrawing({ id: 'l' }), 1).map((layer) => layer.id)).toEqual(['map-maker-drawing:l:line'])
    expect(drawingLayers(lineDrawing({ id: 'l', style: { ...DEFAULT_STROKE_STYLE, arrow: true } }), 1).map((layer) => layer.id))
      .toEqual(['map-maker-drawing:l:line', 'map-maker-drawing:l:arrow'])
  })

  it('adds a dashed gap layer for routes', () => {
    expect(drawingLayers(routeDrawing({ id: 'r' }), 1).map((layer) => layer.id))
      .toEqual(['map-maker-drawing:r:line', 'map-maker-drawing:r:gap'])
  })

  it('returns nothing for hidden drawings', () => {
    expect(drawingLayers(lineDrawing({ hidden: true }), 1)).toEqual([])
  })
})

describe('drawingSourceData', () => {
  it('adds an arrow point rotated to the last segment', () => {
    const data = drawingSourceData(lineDrawing({ points: [[0, 0], [1, 0]], style: { ...DEFAULT_STROKE_STYLE, arrow: true } }))
    expect(data.features[1].properties).toMatchObject({ role: 'arrow' })
    expect(data.features[1].properties!.bearing).toBeCloseTo(90)
    expect(data.features[1].geometry).toEqual({ type: 'Point', coordinates: [1, 0] })
  })

  it('draws unrouted route legs as gap features', () => {
    const data = drawingSourceData(routeDrawing({
      stops: [[0, 0], [1, 0], [2, 0]],
      legs: [{ routed: true }, { routed: false }],
      path: [[0, 0], [0.5, 0.1], [1, 0], [2, 0]],
    }))
    const gaps = data.features.filter((feature) => feature.properties!.role === 'gap')
    const mains = data.features.filter((feature) => feature.properties!.role === 'main')
    expect(gaps).toHaveLength(1)
    expect(gaps[0].geometry).toEqual({ type: 'LineString', coordinates: [[1, 0], [2, 0]] })
    expect(mains[0].geometry).toEqual({ type: 'LineString', coordinates: [[0, 0], [0.5, 0.1], [1, 0]] })
  })

  it('makes a closed polygon for areas', () => {
    const data = drawingSourceData(polygonDrawing({ points: [[0, 0], [1, 0], [1, 1]] }))
    expect(data.features[0].geometry).toEqual({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] })
  })
})

describe('withDrawings', () => {
  it('puts the first list item on top and skips hidden drawings', () => {
    const list = [pinDrawing({ id: 'top' }), lineDrawing({ id: 'mid' }), lineDrawing({ id: 'off', hidden: true })]
    const style = withDrawings(baseStyle, list, 1)
    const ids = style.layers.map((layer) => layer.id)
    expect(ids.slice(0, 2)).toEqual(['background', 'water'])
    expect(ids.indexOf('map-maker-drawing:mid:line')).toBeLessThan(ids.indexOf('map-maker-drawing:top:icon'))
    expect(ids.some((id) => id.includes(':off:'))).toBe(false)
    expect(Object.keys(style.sources)).toEqual(['map-maker-drawing:mid', 'map-maker-drawing:top'])
    expect(baseStyle.layers.some((layer) => isDrawingLayer(layer))).toBe(false)
    expect(Object.keys(baseStyle.sources)).toEqual([])
  })

  it('adds OpenFreeMap fonts for text when the style has none (satellite-only)', () => {
    const noGlyphs = { ...baseStyle, glyphs: undefined }
    const style = withDrawings(noGlyphs, [textDrawing({ id: 't' }), pinDrawing({ id: 'p', label: 'x' })], 1)
    expect(style.glyphs).toBe(DRAWING_GLYPHS)
    expect(style.layers.map((layer) => layer.id)).toEqual([
      'background', 'water', 'map-maker-drawing:p:icon', 'map-maker-drawing:p:text', 'map-maker-drawing:t:text',
    ])
  })

  it('keeps the style\'s own fonts', () => {
    expect(withDrawings(baseStyle, [textDrawing({ id: 't' })], 1).glyphs).toBe(baseStyle.glyphs)
  })
})
