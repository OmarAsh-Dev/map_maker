import { describe, expect, it, vi } from 'vitest'
import { ARROW_IMAGE_ID, PIN_IMAGE_IDS, drawingImage, registerDrawingImages } from './images'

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
})
