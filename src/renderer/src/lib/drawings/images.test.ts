import { describe, expect, it, vi } from 'vitest'
import { ARROW_IMAGE_ID, BACKGROUND_IMAGE_IDS, PIN_IMAGE_IDS, backgroundImageOptions, drawingImage, registerDrawingImages } from './images'
import { DEFAULT_PIN_STYLE } from './model'
import { pinDrawing } from './testFactories'
import { MARKER_DEFAULTS } from '../markers/model'
import { clearMarkerImageCache, markerImageId, prepareMarkerImages, setCanvasFactory } from '../markers/images'
import { recordingContext } from '../markers/testContext'

function alphaAt(img: { width: number; data: Uint8Array }, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3]
}

describe('drawingImage', () => {
  it('returns a 64x64 shape with a filled middle for every solid pin', () => {
    for (const shape of ['pin', 'dot', 'square'] as const) {
      const img = drawingImage(PIN_IMAGE_IDS[shape])!
      expect(img.width).toBe(64)
      expect(img.height).toBe(64)
      expect(img.data).toHaveLength(64 * 64 * 4)
      expect(alphaAt(img, 32, shape === 'pin' ? 24 : 32)).toBeGreaterThan(0)
      expect(alphaAt(img, 0, 0)).toBe(0)
    }
  })

  it('leaves the middle of the ring empty', () => {
    const img = drawingImage(PIN_IMAGE_IDS.ring)!
    expect(alphaAt(img, 32, 32)).toBe(0)
    expect(alphaAt(img, 32 + 26, 32)).toBeGreaterThan(0)
  })

  it('draws a five-pointed star', () => {
    const img = drawingImage(PIN_IMAGE_IDS.star)!
    expect(alphaAt(img, 32, 32)).toBe(255)
    expect(alphaAt(img, 32, 6)).toBeGreaterThan(0) // top arm
    expect(alphaAt(img, 46, 13)).toBe(0) // between the top and upper-right arms
  })

  it('tape has torn ends inside its fixed parts', () => {
    const img = drawingImage(BACKGROUND_IMAGE_IDS.tape)!
    expect([img.width, img.height]).toEqual([64, 32])
    const { stretchX, stretchY, content } = backgroundImageOptions(BACKGROUND_IMAGE_IDS.tape)!
    // The stretched middle is solid.
    for (let x = stretchX[0][0]; x < stretchX[0][1]; x++) {
      for (let y = stretchY[0][0]; y < stretchY[0][1]; y++) expect(alphaAt(img, x, y)).toBe(255)
    }
    // The left end is ragged: how far in it starts differs from row to row.
    const starts = new Set<number>()
    for (let y = stretchY[0][0]; y < stretchY[0][1]; y++) {
      let x = 0
      while (alphaAt(img, x, y) < 128) x++
      starts.add(x)
    }
    expect(starts.size).toBeGreaterThan(2)
    expect(Math.max(...starts)).toBeLessThanOrEqual(stretchX[0][0])
    expect(content).toEqual([stretchX[0][0], stretchY[0][0], stretchX[0][1], stretchY[0][1]])
  })

  it('box is a full rectangle', () => {
    const img = drawingImage(BACKGROUND_IMAGE_IDS.box)!
    expect(alphaAt(img, 4, 4)).toBe(255)
    expect(alphaAt(img, 59, 27)).toBe(255)
    expect(backgroundImageOptions(BACKGROUND_IMAGE_IDS.box)).not.toBeNull()
    expect(backgroundImageOptions(PIN_IMAGE_IDS.dot)).toBeNull()
  })

  it('draws an arrow and knows nothing else', () => {
    expect(drawingImage(ARROW_IMAGE_ID)).not.toBeNull()
    expect(drawingImage('nope')).toBeNull()
  })
})

describe('registerDrawingImages', () => {
  it('adds known images as SDF on demand and ignores others', () => {
    const listeners: Record<string, (event: { id: string }) => void> = {}
    const map = {
      on: vi.fn((type: string, fn: (event: { id: string }) => void) => { listeners[type] = fn }),
      hasImage: vi.fn(() => false),
      addImage: vi.fn(),
    }
    registerDrawingImages(map as never)
    listeners.styleimagemissing({ id: 'map-maker-pin-dot' })
    listeners.styleimagemissing({ id: 'something-else' })
    expect(map.addImage).toHaveBeenCalledTimes(1)
    expect(map.addImage).toHaveBeenCalledWith('map-maker-pin-dot', expect.objectContaining({ width: 64 }), { sdf: true, pixelRatio: 2 })
  })

  it('adds backgrounds as stretchable images', () => {
    const listeners: Record<string, (event: { id: string }) => void> = {}
    const map = {
      on: vi.fn((type: string, fn: (event: { id: string }) => void) => { listeners[type] = fn }),
      hasImage: vi.fn(() => false),
      addImage: vi.fn(),
    }
    registerDrawingImages(map as never)
    listeners.styleimagemissing({ id: 'map-maker-bg-tape' })
    expect(map.addImage).toHaveBeenCalledWith('map-maker-bg-tape', expect.objectContaining({ width: 64, height: 32 }),
      expect.objectContaining({ sdf: true, pixelRatio: 2, stretchX: expect.any(Array), stretchY: expect.any(Array), content: expect.any(Array) }))
  })

  it('adds every drawing image as soon as a style loads, before any label is laid out', () => {
    const listeners: Record<string, () => void> = {}
    const added = new Set<string>()
    const map = {
      on: vi.fn((type: string, fn: () => void) => { listeners[type] = fn }),
      hasImage: vi.fn((id: string) => added.has(id)),
      addImage: vi.fn((id: string) => { added.add(id) }),
    }
    registerDrawingImages(map as never)
    listeners.styledata()
    expect([...added].sort()).toEqual([
      'map-maker-arrow', 'map-maker-bg-box', 'map-maker-bg-tape', 'map-maker-pin-dot',
      'map-maker-pin-pin', 'map-maker-pin-ring', 'map-maker-pin-square', 'map-maker-pin-star',
    ])
    listeners.styledata()
    expect(map.addImage).toHaveBeenCalledTimes(8)
  })

  it('serves cached gallery marker pictures at the map pixelRatio with sdf: false on styleimagemissing', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => recordingContext() }) as never)
    try {
      const pin = pinDrawing({ id: 'm', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot } })
      await prepareMarkerImages([pin], 1, 4)
      const id = markerImageId(pin, 1)
      const listeners: Record<string, (event: { id: string }) => void> = {}
      const map = {
        on: vi.fn((type: string, fn: (event: { id: string }) => void) => { listeners[type] = fn }),
        hasImage: vi.fn(() => false),
        addImage: vi.fn(),
        getPixelRatio: () => 4,
      }
      registerDrawingImages(map as never)
      listeners.styleimagemissing({ id })
      expect(map.addImage).toHaveBeenCalledWith(id, expect.objectContaining({ width: expect.any(Number) }), { sdf: false, pixelRatio: 4 })
    } finally {
      setCanvasFactory()
      clearMarkerImageCache()
    }
  })
})
