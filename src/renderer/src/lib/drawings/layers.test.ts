import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { DEFAULT_AREA_STYLE, DEFAULT_PIN_STYLE, DEFAULT_STROKE_STYLE, DEFAULT_TEXT_STYLE } from './model'
import type { PointCurves, TextStyle } from './model'
import { MARKER_DEFAULTS } from '../markers/model'
import { MARKER_IMAGE_PREFIX } from '../markers/images'
import { DRAWING_GLYPHS, draftLayers, draftSourceId, drawingIdOf, drawingLayers, drawingSourceData, isDrawingLayer, withDrawings } from './layers'
import { curvedTextDrawing, lineDrawing, pinDrawing, polygonDrawing, routeDrawing, textDrawing } from './testFactories'

const baseStyle = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [
    { id: 'background', type: 'background', paint: {} },
    { id: 'water', type: 'fill', source: 'x', paint: {} },
  ],
} as unknown as StyleSpecification

it('keeps scaled draft layers out of drawing hit tests and exports', () => {
  const drawing = lineDrawing({ id: 'draft', style: { ...DEFAULT_STROKE_STYLE, arrow: true } })
  const layers = draftLayers(drawing, 2)
  const source = draftSourceId(drawing)
  expect(source).toBe('map-maker-draft:draft')
  expect(layers).toMatchObject([
    { id: source + ':line', source, paint: { 'line-width': 6 } },
    { id: source + ':arrow', source, type: 'symbol' },
  ])
  expect(layers.some(isDrawingLayer)).toBe(false)
  const live: StyleSpecification = {
    ...baseStyle,
    sources: { [source]: { type: 'geojson', data: drawingSourceData(drawing) } },
    layers: [...baseStyle.layers, ...layers],
  }
  expect(withDrawings(live, [], 1, 10)).toEqual(baseStyle)
})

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

  it('uses a single top-left anchored full-color symbol layer for gallery marker pins', () => {
    const pin = pinDrawing({
      id: 'm',
      label: 'Spot',
      style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot },
    })
    const layers = drawingLayers(pin, 1)
    expect(layers).toHaveLength(1)
    const [layer] = layers as unknown as { id: string; type: string; layout: Record<string, unknown>; paint?: Record<string, unknown> }[]
    expect(layer.id).toBe('map-maker-drawing:m:marker')
    expect(layer.type).toBe('symbol')
    expect(String(layer.layout['icon-image']).startsWith(MARKER_IMAGE_PREFIX)).toBe(true)
    expect(layer.layout).toMatchObject({
      'icon-size': 1,
      'icon-anchor': 'top-left',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    })
    expect(Array.isArray(layer.layout['icon-offset'])).toBe(true)
    expect(layer.paint?.['icon-color']).toBeUndefined()
    expect(layer.paint?.['icon-opacity']).toBe(DEFAULT_PIN_STYLE.opacity)

    const faded = pinDrawing({
      id: 'm-fade',
      style: { ...DEFAULT_PIN_STYLE, opacity: 0.4, marker: MARKER_DEFAULTS.pulseDot },
    })
    const [fadedLayer] = drawingLayers(faded, 1) as unknown as { paint?: Record<string, unknown> }[]
    expect(fadedLayer.paint?.['icon-opacity']).toBe(0.4)
  })

  it('builds dim, ring and marker layers filtered by part for spotlight pins', () => {
    const dashed = pinDrawing({
      id: 'sp',
      label: 'Site A',
      style: {
        ...DEFAULT_PIN_STYLE,
        color: '#fbbf24',
        opacity: 0.8,
        marker: { ...MARKER_DEFAULTS.spotlight, radiusM: 500, dim: 0.5, ring: 'dashed', ringWidth: 2 },
      },
    })
    const data = drawingSourceData(dashed)
    expect(data.features.map((f) => f.properties?.part)).toEqual(['dim', 'ring', 'spot'])

    const layers = drawingLayers(dashed, 2) as unknown as {
      id: string
      type: string
      filter?: unknown
      paint?: Record<string, unknown>
    }[]
    expect(layers.map((l) => l.id)).toEqual([
      'map-maker-drawing:sp:dim',
      'map-maker-drawing:sp:ring',
      'map-maker-drawing:sp:marker',
    ])
    expect(layers[0]).toMatchObject({
      type: 'fill',
      filter: ['==', ['get', 'part'], 'dim'],
      paint: { 'fill-color': '#000000', 'fill-opacity': 0.4 },
    })
    expect(layers[1]).toMatchObject({
      type: 'line',
      filter: ['==', ['get', 'part'], 'ring'],
      paint: { 'line-color': '#fbbf24', 'line-width': 4, 'line-dasharray': [3, 2] },
    })
    expect(layers[2]).toMatchObject({
      type: 'symbol',
      filter: ['==', ['get', 'part'], 'spot'],
    })

    const solid = pinDrawing({
      id: 'sp2',
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.spotlight, ring: 'solid' } },
    })
    const solidRing = drawingLayers(solid, 1)[1] as unknown as { paint?: Record<string, unknown> }
    expect(solidRing.paint?.['line-dasharray']).toBeUndefined()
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

type Spec = { id: string; layout: Record<string, unknown>; paint: Record<string, unknown> }
const SHADOW = { color: '#000000', opacity: 0.5, offsetX: 2, offsetY: 3, blur: 3 }
const textWith = (style: Partial<TextStyle>, scale = 2) =>
  drawingLayers(textDrawing({ id: 't', style: { ...DEFAULT_TEXT_STYLE, ...style } }), scale) as unknown as Spec[]

describe('label styles', () => {
  it('applies uppercase, spacing and rotation', () => {
    const [layer] = textWith({ uppercase: true, letterSpacing: 0.3, rotation: -3 })
    expect(layer.layout).toMatchObject({
      'text-transform': 'uppercase', 'text-letter-spacing': 0.3, 'text-rotate': -3, 'text-rotation-alignment': 'map',
    })
  })

  it('lays upright text on the map too, so it turns with a rotated view as rotated text does', () => {
    expect(textWith({})[0].layout['text-rotation-alignment']).toBe('map')
    expect(textWith({ rotation: 20 })[0].layout['text-rotation-alignment']).toBe('map')
  })

  it('never wraps labels', () => {
    expect(textWith({})[0].layout['text-max-width']).toBe(1000)
  })

  it('draws a soft shadow below the text, offset down-right whatever the rotation', () => {
    const layers = textWith({ shadow: SHADOW, rotation: 30 })
    expect(layers.map((layer) => layer.id)).toEqual(['map-maker-drawing:t:shadow', 'map-maker-drawing:t:text'])
    expect(layers[0].layout).toEqual(layers[1].layout)
    expect(layers[0].paint).toMatchObject({
      'text-color': '#000000', 'text-halo-color': '#000000', 'text-halo-blur': 6, 'text-halo-width': 2 * 2 + 3 * 2,
      'text-opacity': 0.5, 'text-translate': [4, 6], 'text-translate-anchor': 'viewport',
    })
  })

  it('puts a tape behind the text that stretches to fit', () => {
    const [layer] = textWith({ background: 'tape', backgroundColor: '#f5f532', size: 20, rotation: -3 })
    expect(layer.layout).toMatchObject({
      'icon-image': 'map-maker-bg-tape', 'icon-text-fit': 'both', 'icon-rotate': -3, 'icon-rotation-alignment': 'map',
      'icon-text-fit-padding': [0.3 * 20 * 2, 0.6 * 20 * 2, 0.3 * 20 * 2, 0.6 * 20 * 2],
      'icon-allow-overlap': true, 'icon-ignore-placement': true,
    })
    expect(layer.paint).toMatchObject({ 'icon-color': '#f5f532' })
  })

  it("the banner's shadow includes the tape", () => {
    const [shadow] = textWith({ background: 'box', shadow: SHADOW })
    expect(shadow.layout['icon-image']).toBe('map-maker-bg-box')
    expect(shadow.paint).toMatchObject({ 'icon-color': '#000000', 'icon-opacity': 0.5, 'icon-translate': [4, 6], 'icon-translate-anchor': 'viewport' })
  })

  it('puts a city label above its dot', () => {
    const layers = drawingLayers(pinDrawing({ id: 'p', label: 'Tehran', style: { ...DEFAULT_PIN_STYLE, shape: 'dot', size: 0.5, labelPosition: 'above' } }), 1) as unknown as Spec[]
    expect(layers[1].layout).toMatchObject({ 'text-anchor': 'bottom', 'text-offset': [0, -1.2 * 0.5] })
  })

  it('star pins use the star image', () => {
    const [icon] = drawingLayers(pinDrawing({ id: 'p', style: { ...DEFAULT_PIN_STYLE, shape: 'star' } }), 1) as unknown as Spec[]
    expect(icon.layout['icon-image']).toBe('map-maker-pin-star')
  })

  it('plain text has no shadow layer and no background', () => {
    const layers = textWith({})
    expect(layers).toHaveLength(1)
    expect(layers[0].layout).toMatchObject({ 'text-transform': 'none', 'text-letter-spacing': 0 })
    expect(layers[0].layout['icon-image']).toBeUndefined()
    expect(layers[0].layout['text-rotate']).toBeUndefined()
  })
})

describe('curved text', () => {
  it('is one rotated symbol per letter', () => {
    const curved = curvedTextDrawing({ id: 'c', text: 'Iran', points: [[50, 30], [55, 31], [60, 30]] })
    const data = drawingSourceData(curved, { zoom: 5, scale: 1, measure: () => 0.6 })
    expect(data.features).toHaveLength(4)
    expect(data.features.map((f) => f.properties)).toEqual(
      ['I', 'r', 'a', 'n'].map((char) => ({ role: 'letter', char, rotate: expect.any(Number) })))
    const layers = drawingLayers(curved, 1) as unknown as Spec[]
    expect(layers.map((layer) => layer.id)).toEqual(['map-maker-drawing:c:text'])
    expect(layers[0].layout).toMatchObject({
      'text-field': ['get', 'char'], 'text-rotate': ['get', 'rotate'], 'text-rotation-alignment': 'map',
      'text-allow-overlap': true, 'text-ignore-placement': true,
    })
    expect(layers[0].layout['icon-image']).toBeUndefined()
    expect(layers[0].layout['text-transform']).toBe('none') // letters already upper-cased when placed
  })

  it('has no letters without a layout zoom', () => {
    expect(drawingSourceData(curvedTextDrawing()).features).toEqual([])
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
    const style = withDrawings(baseStyle, list, 1, 10)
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
    const style = withDrawings(noGlyphs, [textDrawing({ id: 't' }), pinDrawing({ id: 'p', label: 'x' })], 1, 10)
    expect(style.glyphs).toBe(DRAWING_GLYPHS)
    expect(style.layers.map((layer) => layer.id)).toEqual([
      'background', 'water', 'map-maker-drawing:p:icon', 'map-maker-drawing:p:text', 'map-maker-drawing:t:text',
    ])
  })

  it('keeps the style\'s own fonts', () => {
    expect(withDrawings(baseStyle, [textDrawing({ id: 't' })], 1, 10).glyphs).toBe(baseStyle.glyphs)
  })
})

describe('curved lines', () => {
  it('draws a curved line through its flattened points and points its arrow along the curve end', () => {
    const line = { ...lineDrawing({ points: [[0, 0], [1, 0]], style: { ...DEFAULT_STROKE_STYLE, arrow: true } }),
      curves: [{ in: [0, 0], out: [0, 1] }, null] as PointCurves }
    const [main, arrow] = drawingSourceData(line).features
    expect((main.geometry as { coordinates: unknown[] }).coordinates.length).toBe(25)
    expect(arrow.properties!.bearing).not.toBe(drawingSourceData({ ...line, curves: undefined }).features[1].properties!.bearing)
  })
})
