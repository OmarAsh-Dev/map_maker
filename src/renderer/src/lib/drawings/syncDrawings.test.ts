import { describe, expect, it, vi } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { replaceCurvedText, syncDrawings } from './syncDrawings'
import { DRAWING_GLYPHS, isDrawingLayer, withDrawings } from './layers'
import { DEFAULT_PIN_STYLE } from './model'
import { curvedTextDrawing, lineDrawing, pinDrawing, polygonDrawing, textDrawing } from './testFactories'
import { MARKER_DEFAULTS } from '../markers/model'
import { clearMarkerImageCache, markerImageId, prepareMarkerImages, setCanvasFactory } from '../markers/images'
import { recordingContext } from '../markers/testContext'

const baseStyle = {
  version: 8,
  glyphs: 'https://example.com/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'background', type: 'background' }],
} as unknown as StyleSpecification

type Layer = { id: string; metadata?: unknown }

/**
 * styleReady: whether the style document has loaded (MapLibre throws "Style is not done loading" otherwise).
 * tilesLoaded: isStyleLoaded(), which is also false while any source, even a drawing's GeoJSON, is loading.
 */
function fakeMap(initialStyle: StyleSpecification, { styleReady = true, tilesLoaded = true, pixelRatio = 1 } = {}) {
  let style = initialStyle
  let zoom = 10
  let layers: Layer[] = style.layers.map((layer) => ({ ...layer }))
  const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>()
  const check = () => { if (!styleReady) throw new Error('Style is not done loading.') }
  return {
    isStyleLoaded: vi.fn(() => styleReady && tilesLoaded),
    getZoom: () => zoom,
    getPixelRatio: () => pixelRatio,
    images: new Set<string>(),
    hasImage(id: string) { return this.images.has(id) },
    listImages() { return [...this.images] },
    addImage: vi.fn(function (this: { images: Set<string> }, id: string, _img?: unknown, _opts?: unknown) { this.images.add(id) }),
    removeImage: vi.fn(function (this: { images: Set<string> }, id: string) { this.images.delete(id) }),
    setZoom: (next: number) => { zoom = next },
    getStyle: () => styleReady
      ? ({ ...style, layers, sources: Object.fromEntries([...sources.keys()].map((id) => [id, {}])) })
      : undefined,
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    addLayer: vi.fn((layer: Layer) => { check(); layers.push(layer) }),
    removeLayer: vi.fn((id: string) => { layers = layers.filter((layer) => layer.id !== id) }),
    moveLayer: vi.fn((id: string) => {
      const layer = layers.find((entry) => entry.id === id)!
      layers = [...layers.filter((entry) => entry.id !== id), layer]
    }),
    getSource: (id: string) => sources.get(id),
    addSource: vi.fn((id: string) => { check(); sources.set(id, { setData: vi.fn() }) }),
    removeSource: vi.fn((id: string) => { sources.delete(id) }),
    setGlyphs: vi.fn((url: string) => { style = { ...style, glyphs: url } }),
    /** Simulates a style swap, which drops runtime layers and sources. */
    resetStyle: () => { layers = style.layers.map((layer) => ({ ...layer })); sources.clear() },
    layerIds: () => layers.map((layer) => layer.id),
    sourceIds: () => [...sources.keys()],
  }
}

function asMap(map: ReturnType<typeof fakeMap>) {
  return map as unknown as Parameters<typeof syncDrawings>[0]
}

describe('syncDrawings', () => {
  it('matches withDrawings layer order exactly', () => {
    const map = fakeMap(baseStyle)
    const list = [pinDrawing({ id: 'p' }), lineDrawing({ id: 'l' }), polygonDrawing({ id: 'a' })]
    syncDrawings(asMap(map), list, 1)
    expect(map.layerIds()).toEqual(withDrawings(baseStyle, list, 1, 10).layers.map((layer) => layer.id))
    const reordered = [list[2], list[0], list[1]]
    syncDrawings(asMap(map), reordered, 1)
    expect(map.layerIds()).toEqual(withDrawings(baseStyle, reordered, 1, 10).layers.map((layer) => layer.id))
  })

  it('updates data in place and removes drawings no longer listed', () => {
    const map = fakeMap(baseStyle)
    syncDrawings(asMap(map), [pinDrawing({ id: 'p' }), lineDrawing({ id: 'l' })], 1)
    map.addLayer.mockClear()
    syncDrawings(asMap(map), [lineDrawing({ id: 'l', points: [[0, 0], [3, 3]] })], 1)
    expect(map.getSource('map-maker-drawing:l')!.setData).toHaveBeenCalled()
    expect(map.addLayer).not.toHaveBeenCalled()
    expect(map.layerIds().some((id) => id.startsWith('map-maker-drawing:p:'))).toBe(false)
    expect(map.sourceIds()).toEqual(['map-maker-drawing:l'])
  })

  it('re-adds drawings after a style swap dropped them', () => {
    const map = fakeMap(baseStyle)
    const list = [lineDrawing({ id: 'l' })]
    syncDrawings(asMap(map), list, 1)
    map.resetStyle()
    syncDrawings(asMap(map), list, 1)
    expect(map.layerIds()).toEqual(['background', 'map-maker-drawing:l:line'])
  })

  it('restyles when the size scale changes', () => {
    const map = fakeMap(baseStyle)
    const list = [lineDrawing({ id: 'l' })]
    syncDrawings(asMap(map), list, 1)
    syncDrawings(asMap(map), list, 4)
    const line = map.getLayer('map-maker-drawing:l:line') as unknown as { paint: Record<string, unknown> }
    expect(line.paint['line-width']).toBe(12)
  })

  it('waits until the style document is loaded', () => {
    const map = fakeMap(baseStyle, { styleReady: false })
    expect(() => syncDrawings(asMap(map), [lineDrawing({ id: 'l' })], 1)).not.toThrow()
    expect(map.sourceIds()).toEqual([])
  })

  it('syncs while tiles or other drawings are still loading', () => {
    const map = fakeMap(baseStyle, { tilesLoaded: false })
    syncDrawings(asMap(map), [lineDrawing({ id: 'l' })], 1)
    expect(map.getStyle()!.layers.some(isDrawingLayer)).toBe(true)
  })
  it('loads OpenFreeMap fonts on a style without any so text shows', () => {
    const map = fakeMap({ ...baseStyle, glyphs: undefined })
    syncDrawings(asMap(map), [textDrawing({ id: 't' })], 1)
    expect(map.setGlyphs).toHaveBeenCalledWith(DRAWING_GLYPHS)
    expect(map.layerIds()).toContain('map-maker-drawing:t:text')
  })

  it('re-places curved text when the map zooms', () => {
    const map = fakeMap(baseStyle)
    const drawings = [curvedTextDrawing({ id: 'c', text: 'Iran', points: [[50, 30], [60, 30]] })]
    syncDrawings(asMap(map), drawings, 1)
    const source = map.getSource('map-maker-drawing:c')!
    syncDrawings(asMap(map), drawings, 1)
    expect(source.setData).not.toHaveBeenCalled()
    map.setZoom(11)
    syncDrawings(asMap(map), drawings, 1)
    expect(source.setData).toHaveBeenCalledTimes(1)
  })

  it("adds a drawing's images before its layers, so a tape shows the first time", () => {
    const map = fakeMap(baseStyle)
    const order: string[] = []
    map.addImage.mockImplementation(function (this: { images: Set<string> }, id: string) { this.images.add(id); order.push(`image ${id}`) })
    map.addLayer.mockImplementation((layer: { id: string }) => { order.push(`layer ${layer.id}`) })
    const banner = textDrawing({ id: 'b' })
    syncDrawings(asMap(map), [{ ...banner, style: { ...banner.style, background: 'tape' } }], 1)
    expect(order.indexOf('image map-maker-bg-tape')).toBeGreaterThan(-1)
    expect(order.indexOf('image map-maker-bg-tape')).toBeLessThan(order.indexOf('layer map-maker-drawing:b:text'))
  })

  it('on zoom, places only the curved text again and leaves other drawings alone', () => {
    const map = fakeMap(baseStyle)
    const route = lineDrawing({ id: 'r' })
    const curve = curvedTextDrawing({ id: 'c', text: 'Iran', points: [[50, 30], [60, 30]] })
    syncDrawings(asMap(map), [route, curve], 1)
    map.addLayer.mockClear()
    map.removeLayer.mockClear()
    map.setZoom(11)
    replaceCurvedText(asMap(map), [route, curve], 1)
    expect(map.getSource('map-maker-drawing:c')!.setData).toHaveBeenCalledTimes(1)
    expect(map.getSource('map-maker-drawing:r')!.setData).not.toHaveBeenCalled()
    expect(map.addLayer).not.toHaveBeenCalled()
    expect(map.removeLayer).not.toHaveBeenCalled()
    // The next full sync sees the letters as already applied.
    syncDrawings(asMap(map), [route, curve], 1)
    expect(map.getSource('map-maker-drawing:c')!.setData).toHaveBeenCalledTimes(1)
  })

  it('adds a cached designed marker image with sdf: false before its layer, and omits uncached markers', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => recordingContext() }) as never)
    try {
      const pin = pinDrawing({
        id: 'm1',
        label: 'Point',
        style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot },
      })
      const map = fakeMap(baseStyle, { pixelRatio: 2 })
      const order: string[] = []
      const imageOpts: Record<string, unknown> = {}
      map.addImage.mockImplementation(function (this: { images: Set<string> }, id: string, _img: unknown, opts: unknown) {
        this.images.add(id)
        imageOpts[id] = opts
        order.push(`image ${id}`)
      })
      map.addLayer.mockImplementation((layer: { id: string }) => {
        order.push(`layer ${layer.id}`)
      })

      // Before preparing, the uncached marker layer is omitted (Ruling R4).
      syncDrawings(asMap(map), [pin], 1)
      expect(map.layerIds()).not.toContain('map-maker-drawing:m1:marker')

      // After preparing at the map's pixelRatio, the image is added with sdf: false before the layer.
      await prepareMarkerImages([pin], 1, 2)
      syncDrawings(asMap(map), [pin], 1)
      const imgId = markerImageId(pin, 1)
      expect(order.indexOf(`image ${imgId}`)).toBeGreaterThan(-1)
      expect(order.indexOf(`image ${imgId}`)).toBeLessThan(order.indexOf('layer map-maker-drawing:m1:marker'))
      expect(imageOpts[imgId]).toEqual({ sdf: false, pixelRatio: 2 })
    } finally {
      setCanvasFactory()
      clearMarkerImageCache()
    }
  })

  it('prunes stale map-maker-marker images after replacement layers are added and keeps live ones', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => recordingContext() }) as never)
    try {
      const map = fakeMap(baseStyle, { pixelRatio: 1 })
      const events: string[] = []
      const origAddLayer = map.addLayer.getMockImplementation()!
      map.addImage.mockImplementation(function (this: { images: Set<string> }, id: string) {
        this.images.add(id)
        events.push(`addImage:${id}`)
      })
      map.addLayer.mockImplementation((layer: Layer) => {
        origAddLayer(layer)
        events.push(`addLayer:${layer.id}`)
      })
      map.removeImage.mockImplementation(function (this: { images: Set<string> }, id: string) {
        this.images.delete(id)
        events.push(`removeImage:${id}`)
      })

      const pinV1 = pinDrawing({ id: 'm1', label: 'First', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill } })
      const pinKeep = pinDrawing({ id: 'm2', label: 'Keep', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot } })
      await prepareMarkerImages([pinV1, pinKeep], 1, 1)
      syncDrawings(asMap(map), [pinV1, pinKeep], 1)

      const idV1 = markerImageId(pinV1, 1)
      const idKeep = markerImageId(pinKeep, 1)
      expect(map.hasImage(idV1)).toBe(true)
      expect(map.hasImage(idKeep)).toBe(true)

      events.length = 0
      map.removeImage.mockClear()

      const pinV2 = pinDrawing({ id: 'm1', label: 'Second', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill } })
      await prepareMarkerImages([pinV2, pinKeep], 1, 1)
      syncDrawings(asMap(map), [pinV2, pinKeep], 1)

      const idV2 = markerImageId(pinV2, 1)
      expect(idV2).not.toBe(idV1)
      expect(map.removeImage).toHaveBeenCalledWith(idV1)
      expect(map.removeImage).not.toHaveBeenCalledWith(idV2)
      expect(map.removeImage).not.toHaveBeenCalledWith(idKeep)
      expect(map.hasImage(idV1)).toBe(false)
      expect(map.hasImage(idV2)).toBe(true)
      expect(map.hasImage(idKeep)).toBe(true)
      // Stale image is removed only after replacement image & layer are in place
      expect(events.indexOf(`addLayer:map-maker-drawing:m1:marker`)).toBeGreaterThan(-1)
      expect(events.indexOf(`addLayer:map-maker-drawing:m1:marker`)).toBeLessThan(events.indexOf(`removeImage:${idV1}`))
    } finally {
      setCanvasFactory()
      clearMarkerImageCache()
    }
  })
})
