import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { applyCategoryPatch } from './styleMap'
import type { LayerMap } from './styleMap'
import { applyPassMask, exportGroups, hasRemainingGeometryLayers } from './maskPasses'
import { drawingIdOf, withDrawings } from './drawings/layers'
import { lineDrawing, pinDrawing } from './drawings/testFactories'

const MAP: LayerMap = {
  water: { fill: ['water-fill'], casing: [], labels: ['water-label'] },
  road: { fill: ['road-highway'], casing: ['road-highway-casing'], labels: ['road-highway-label'] },
  'road.highway': { fill: ['road-highway'], casing: ['road-highway-casing'], labels: ['road-highway-label'] },
  poi: { fill: [], casing: [], labels: ['poi-icon', 'poi-label'] },
}

const baseStyle = { version: 8, sources: {}, layers: [
  { id: 'bg', type: 'background' },
  { id: 'water-fill', type: 'fill', layout: { visibility: 'none' }, paint: { 'fill-color': '#aaaaaa', 'fill-opacity': 1 } },
  { id: 'water-label', type: 'symbol', layout: { visibility: 'none' }, paint: { 'text-color': '#000000', 'text-halo-color': '#ffffff', 'text-opacity': 1, 'icon-color': '#000000' } },
  { id: 'poi-icon', type: 'symbol', paint: { 'icon-color': '#555555', 'icon-opacity': 1 } },
  { id: 'poi-label', type: 'symbol', paint: { 'text-color': '#333333' } },
  { id: 'road-highway-casing', type: 'line', paint: { 'line-color': '#777777', 'line-opacity': 1 } },
  { id: 'road-highway', type: 'line', paint: { 'line-color': '#eecc66', 'line-opacity': 1 } },
  { id: 'road-highway-label', type: 'symbol', paint: { 'text-color': '#000000', 'text-halo-color': '#ffffff', 'text-opacity': 1 } },
] } as unknown as StyleSpecification

function layerOf(style: StyleSpecification, id: string): Record<string, unknown> {
  return style.layers.find((entry) => entry.id === id) as unknown as Record<string, unknown>
}

function paintOf(style: StyleSpecification, id: string): Record<string, unknown> {
  return (layerOf(style, id)?.paint as Record<string, unknown> | undefined) ?? {}
}

function layoutOf(style: StyleSpecification, id: string): Record<string, unknown> {
  return (layerOf(style, id)?.layout as Record<string, unknown> | undefined) ?? {}
}

describe('applyPassMask', () => {
  it('returns the style unchanged for the flat pass without mutating the input', () => {
    const snapshot = JSON.parse(JSON.stringify(baseStyle))
    const masked = applyPassMask(baseStyle, MAP, { type: 'flat' })

    expect(masked).not.toBe(baseStyle)
    expect(masked.layers).toEqual(baseStyle.layers)
    expect(baseStyle).toEqual(snapshot)
  })

  it('geometry pass shows only the group fill and casing layers and never unhides pre-hidden layers', () => {
    const snapshot = JSON.parse(JSON.stringify(baseStyle))
    const masked = applyPassMask(baseStyle, MAP, { type: 'geometry', groupId: 'road.highway' })

    expect(masked.layers.map((layer) => layer.layout)).toEqual(baseStyle.layers.map((layer) => layer.layout))
    expect(paintOf(masked, 'road-highway')['line-opacity']).toBe(1)
    expect(paintOf(masked, 'road-highway-casing')['line-opacity']).toBe(1)
    expect(layoutOf(masked, 'water-fill').visibility).toBe('none')
    expect(layoutOf(masked, 'water-label').visibility).toBe('none')
    expect(paintOf(masked, 'road-highway-label')['text-opacity']).toBe(0)
    expect(paintOf(masked, 'poi-icon')['icon-opacity']).toBe(0)
    expect(paintOf(masked, 'bg')['background-opacity']).toBe(0)
    expect(baseStyle).toEqual(snapshot)

    const hiddenRoad = applyCategoryPatch(baseStyle, MAP, 'road.highway', { visible: false })
    const maskedHidden = applyPassMask(hiddenRoad, MAP, { type: 'geometry', groupId: 'road.highway' })

    expect(layoutOf(maskedHidden, 'road-highway').visibility).toBe('none')
    expect(layoutOf(maskedHidden, 'road-highway-casing').visibility).toBe('none')
  })

  it('labels pass hides geometry, keeps in-group label paint, zeroes out-of-group symbols, and never unhides', () => {
    const snapshot = JSON.parse(JSON.stringify(baseStyle))
    const masked = applyPassMask(baseStyle, MAP, { type: 'labels', groupId: 'road.highway' })

    expect(masked.layers.map((layer) => layer.layout)).toEqual(baseStyle.layers.map((layer) => layer.layout))
    expect(paintOf(masked, 'road-highway')['line-opacity']).toBe(0)
    expect(paintOf(masked, 'road-highway-casing')['line-opacity']).toBe(0)
    expect(layoutOf(masked, 'water-fill').visibility).toBe('none')
    expect(paintOf(masked, 'road-highway-label')['text-color']).toBe('#000000')
    expect(paintOf(masked, 'road-highway-label')['text-opacity']).toBe(1)
    expect(layoutOf(masked, 'water-label').visibility).toBe('none')
    expect(baseStyle).toEqual(snapshot)

    const waterShown = applyCategoryPatch(baseStyle, MAP, 'water', { visible: true })
    const maskedShown = applyPassMask(waterShown, MAP, { type: 'labels', groupId: 'road.highway' })

    expect(layoutOf(maskedShown, 'water-label').visibility).toBe('visible')
    expect(paintOf(maskedShown, 'water-label')['text-opacity']).toBe(0)
  })

  it('labels pass forces icon and text opacity to 0 on out-of-group symbols lacking explicit opacity props', () => {
    const masked = applyPassMask(baseStyle, MAP, { type: 'labels', groupId: 'road.highway' })

    expect(paintOf(masked, 'poi-label')['text-opacity']).toBe(0)
    expect(paintOf(masked, 'poi-label')['icon-opacity']).toBe(0)
    expect(paintOf(masked, 'poi-icon')['icon-opacity']).toBe(0)
    expect(paintOf(masked, 'poi-icon')['text-opacity']).toBe(0)
  })
})

describe('exportGroups', () => {
  it('returns visible top-level categories ordered bottom to top by first layer index', () => {
    const groups = exportGroups(MAP, baseStyle)

    expect(groups).toEqual([
      { id: 'poi', label: 'Points of interest' },
      { id: 'road', label: 'Road' },
    ])
    expect(groups.map((group) => group.id)).not.toContain('road.highway')
  })

  it('excludes parent+child duplicates: a child-only entry never produces a second group', () => {
    const waterShown = applyCategoryPatch(baseStyle, MAP, 'water', { visible: true })
    const childOnly: LayerMap = {
      water: { fill: ['water-fill'], casing: [], labels: ['water-label'] },
      'road.highway': { fill: ['road-highway'], casing: [], labels: [] },
    }
    const groups = exportGroups(childOnly, waterShown)

    expect(groups).toEqual([{ id: 'water', label: 'Water' }])
  })

  it('includes a category once its layers become visible again', () => {
    const waterShown = applyCategoryPatch(baseStyle, MAP, 'water', { visible: true })
    const groups = exportGroups(MAP, waterShown)

    expect(groups).toEqual([
      { id: 'water', label: 'Water' },
      { id: 'poi', label: 'Points of interest' },
      { id: 'road', label: 'Road' },
    ])
  })
})

describe('drawing passes', () => {
  const styleWithDrawings = withDrawings(baseStyle, [
    pinDrawing({ id: 'a', at: [0, 0] }),
    lineDrawing({ id: 'b', points: [[0, 0], [1, 1]] }),
  ], 1, 10)

  function visibleDrawingLayers(style: StyleSpecification): string[] {
    return style.layers
      .filter((layer) => drawingIdOf(layer) !== null)
      .filter((layer) => {
        const paint = (layer as { paint?: Record<string, unknown> }).paint ?? {}
        const layout = (layer as { layout?: Record<string, unknown> }).layout ?? {}
        return layout.visibility !== 'none' && !Object.entries(paint).some(([key, value]) => key.endsWith('opacity') && value === 0)
      })
      .map((layer) => drawingIdOf(layer)!)
  }

  it('masks everything but the one drawing in a drawing pass', () => {
    const masked = applyPassMask(styleWithDrawings, MAP, { type: 'drawing', id: 'a' })
    expect(new Set(visibleDrawingLayers(masked))).toEqual(new Set(['a']))
    expect(paintOf(masked, 'road-highway')['line-opacity']).toBe(0)
    expect(paintOf(masked, 'poi-label')['text-opacity']).toBe(0)
  })

  it('map passes hide drawing layers', () => {
    expect(visibleDrawingLayers(applyPassMask(styleWithDrawings, MAP, { type: 'geometry', groupId: 'road' }))).toEqual([])
    expect(visibleDrawingLayers(applyPassMask(styleWithDrawings, MAP, { type: 'labels', groupId: 'poi' }))).toEqual([])
  })
})

describe('AE pass mask overrides', () => {
  it('excludes vectorized line layers from geometry pass while leaving non-line layers visible', () => {
    const styleWithPedestrian: StyleSpecification = {
      ...baseStyle,
      layers: [
        ...baseStyle.layers,
        { id: 'road-pedestrian-fill', type: 'fill', source: 'openmaptiles', paint: { 'fill-color': '#dddddd', 'fill-opacity': 1 } },
      ],
    }
    const mapWithPed: LayerMap = {
      ...MAP,
      road: { fill: ['road-highway', 'road-pedestrian-fill'], casing: [], labels: ['road-label'] },
    }
    const excluded = new Set(['road-highway', 'road-highway-casing'])
    const masked = applyPassMask(
      styleWithPedestrian,
      mapWithPed,
      { type: 'geometry', groupId: 'road' },
      { excludeLayerIds: excluded },
    )
    expect(paintOf(masked, 'road-highway')['line-opacity']).toBe(0)
    expect(paintOf(masked, 'road-pedestrian-fill')['fill-opacity']).toBe(1)
    expect(hasRemainingGeometryLayers(styleWithPedestrian, mapWithPed, 'road', excluded)).toBe(true)
    expect(hasRemainingGeometryLayers(baseStyle, MAP, 'road', excluded)).toBe(false)
  })

  it('hides converted label text while keeping symbol icons visible in labels pass', () => {
    const masked = applyPassMask(
      baseStyle,
      MAP,
      { type: 'labels', groupId: 'poi' },
      { hideTextLayerIds: new Set(['poi-label']) },
    )
    expect(paintOf(masked, 'poi-label')['text-opacity']).toBe(0)
    expect(paintOf(masked, 'poi-label')['icon-opacity']).toBeUndefined()
    expect(paintOf(masked, 'poi-icon')['icon-opacity']).toBe(1)
  })

  it('masks drawings on flat pass when excludeDrawings is true', () => {
    const styleWithDrawings = withDrawings(baseStyle, [pinDrawing({ id: 'a', at: [0, 0] })], 1, 10)
    const masked = applyPassMask(styleWithDrawings, MAP, { type: 'flat' }, { excludeDrawings: true })
    const pinLayers = masked.layers.filter((l) => drawingIdOf(l) === 'a')
    expect(pinLayers.length).toBeGreaterThan(0)
    for (const l of pinLayers) {
      const paint = (l as { paint?: Record<string, unknown> }).paint ?? {}
      expect(Object.values(paint)).toContain(0)
    }
  })
})
