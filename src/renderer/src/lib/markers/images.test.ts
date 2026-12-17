import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PIN_STYLE } from '../drawings/model'
import { pinDrawing } from '../drawings/testFactories'
import { MARKER_DEFAULTS } from './model'
import { recordingContext } from './testContext'
import {
  MARKER_IMAGE_PREFIX,
  MAX_CACHE_BYTES,
  MAX_PICTURE_PX,
  cachedMarkerImage,
  clearMarkerImageCache,
  markerImageId,
  markerLayout,
  prepareMarkerImages,
  setCanvasFactory,
  setMaxCacheBytes,
} from './images'

function installFakeCanvas() {
  setCanvasFactory((w, h) => {
    const ctx = recordingContext()
    return {
      width: w,
      height: h,
      getContext: () => ctx,
    } as never
  })
}

afterEach(() => {
  setCanvasFactory()
  clearMarkerImageCache()
})

describe('marker images', () => {
  it('renders cached pixel data sized to ceil(layout * pixelRatio) and shares ids for identical settings', async () => {
    installFakeCanvas()
    const a = pinDrawing({
      id: 'a',
      label: 'Hotel',
      style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill },
    })
    const b = pinDrawing({
      id: 'b',
      label: 'Hotel',
      at: [35, 35],
      style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill },
    })
    const renamed = pinDrawing({
      id: 'c',
      label: 'Other',
      style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill },
    })

    const idA = markerImageId(a, 1)
    const idB = markerImageId(b, 1)
    const idRenamed = markerImageId(renamed, 1)
    expect(idA.startsWith(MARKER_IMAGE_PREFIX)).toBe(true)
    expect(idA).toBe(idB)
    expect(idRenamed).not.toBe(idA)

    const layout = markerLayout(a, 1)
    const warnings = await prepareMarkerImages([a], 1, 2)
    expect(warnings).toEqual([])

    const cached = cachedMarkerImage(idA, 2)
    expect(cached).not.toBeNull()
    expect(cached!.pixelRatio).toBe(2)
    expect(cached!.image.width).toBe(Math.ceil(layout.width * 2))
    expect(cached!.image.height).toBe(Math.ceil(layout.height * 2))
    expect(cachedMarkerImage(idA, 1)).toBeNull()
  })

  it('caps pictures over 4096 px, lowers their pixelRatio, and returns a warning naming the drawing', async () => {
    installFakeCanvas()
    const giant = pinDrawing({
      id: 'big',
      name: 'Hero Callout',
      label: 'A'.repeat(200),
      style: {
        ...DEFAULT_PIN_STYLE,
        size: 3,
        marker: MARKER_DEFAULTS.pulseCallout,
      },
    })
    const layout = markerLayout(giant, 1)
    expect(Math.ceil(layout.width * 4)).toBeGreaterThan(MAX_PICTURE_PX)

    const warnings = await prepareMarkerImages([giant], 1, 4)
    expect(warnings).toEqual([
      'Hero Callout is drawn at reduced detail (its picture would be wider than 4096 px).',
    ])

    const id = markerImageId(giant, 1)
    const cached = cachedMarkerImage(id, 4)
    expect(cached).not.toBeNull()
    expect(cached!.image.width).toBeLessThanOrEqual(MAX_PICTURE_PX)
    expect(cached!.image.height).toBeLessThanOrEqual(MAX_PICTURE_PX)
    expect(cached!.pixelRatio).toBeLessThan(4)
  })

  it('measures via fallback context without throwing when no 2D canvas is available', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => null }) as never)
    const pin = pinDrawing({
      id: 'jsdom-pin',
      label: 'Cafe',
      style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill },
    })
    const layout = markerLayout(pin, 1)
    expect(layout.width).toBeGreaterThan(0)
    expect(layout.height).toBeGreaterThan(0)
    await expect(prepareMarkerImages([pin], 1, 1)).resolves.toEqual([])
    expect(cachedMarkerImage(markerImageId(pin, 1), 1)).toBeNull()
  })

  it('bounds the picture cache by bytes (256 MB default) with LRU order and keeps one oversized entry until dropped first', async () => {
    expect(MAX_CACHE_BYTES).toBe(256 * 1024 * 1024)
    installFakeCanvas()

    const mk = (id: string, label: string, size = 1) =>
      pinDrawing({ id, label, style: { ...DEFAULT_PIN_STYLE, size, marker: MARKER_DEFAULTS.pulseDot } })
    const a = mk('a', 'A')
    const b = mk('b', 'B')
    const c = mk('c', 'C')
    const layout = markerLayout(a, 1)
    const entryBytes = Math.ceil(layout.width) * Math.ceil(layout.height) * 4

    // Budget fits 2 pulseDots, not 3
    setMaxCacheBytes(Math.floor(entryBytes * 2.2))

    // Make distinct ids via different colors
    const pa = { ...a, style: { ...a.style, color: '#111111' } }
    const pb = { ...b, style: { ...b.style, color: '#222222' } }
    const pc = { ...c, style: { ...c.style, color: '#333333' } }
    await prepareMarkerImages([pa, pb], 1, 1)

    // Touch pa -> pb is now least recently used
    expect(cachedMarkerImage(markerImageId(pa, 1), 1)).not.toBeNull()
    await prepareMarkerImages([pc], 1, 1)
    expect(cachedMarkerImage(markerImageId(pb, 1), 1)).toBeNull()
    expect(cachedMarkerImage(markerImageId(pa, 1), 1)).not.toBeNull()
    expect(cachedMarkerImage(markerImageId(pc, 1), 1)).not.toBeNull()

    // One entry larger than the bound is still kept while in use, then dropped first on next insert
    const huge = mk('h', 'Huge', 3)
    const hugeLayout = markerLayout(huge, 1)
    expect(Math.ceil(hugeLayout.width) * Math.ceil(hugeLayout.height) * 4).toBeGreaterThan(entryBytes * 2.2)
    await prepareMarkerImages([huge], 1, 1)
    expect(cachedMarkerImage(markerImageId(huge, 1), 1)).not.toBeNull()

    await prepareMarkerImages([pb], 1, 1)
    expect(cachedMarkerImage(markerImageId(huge, 1), 1)).toBeNull()
    expect(cachedMarkerImage(markerImageId(pb, 1), 1)).not.toBeNull()
  })

  it('memoises markerImageId hashing per marker settings object and matches cloned equal settings', () => {
    let photoReads = 0
    const settings = { ...MARKER_DEFAULTS.photoCircle }
    const photo = { src: 'data:image/png;base64,AAAA', zoom: 1, x: 0, y: 0 }
    Object.defineProperty(settings, 'photo', {
      enumerable: true,
      get() {
        photoReads++
        return photo
      },
    })
    const pin = pinDrawing({ id: 'p1', label: 'Photo', style: { ...DEFAULT_PIN_STYLE, marker: settings } })
    const cloned = pinDrawing({
      id: 'p2',
      label: 'Photo',
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.photoCircle, photo: { ...photo } } },
    })

    const id1 = markerImageId(pin, 1)
    const id2 = markerImageId(pin, 1)
    const idScaled = markerImageId(pin, 2)
    expect(id1).toBe(id2)
    expect(idScaled).not.toBe(id1)
    expect(photoReads).toBe(1)
    expect(markerImageId(cloned, 1)).toBe(id1)
  })

  it('draws pictures at full opacity and excludes opacity from markerImageId', async () => {
    const contexts: ReturnType<typeof recordingContext>[] = []
    setCanvasFactory((w, h) => {
      const ctx = recordingContext()
      contexts.push(ctx)
      return { width: w, height: h, getContext: () => ctx } as never
    })
    const opaque = pinDrawing({ id: 'o1', label: 'A', style: { ...DEFAULT_PIN_STYLE, opacity: 1, marker: MARKER_DEFAULTS.iconPill } })
    const faded = pinDrawing({ id: 'o2', label: 'A', style: { ...DEFAULT_PIN_STYLE, opacity: 0.35, marker: MARKER_DEFAULTS.iconPill } })
    expect(markerImageId(faded, 1)).toBe(markerImageId(opaque, 1))

    await prepareMarkerImages([faded], 1, 1)
    const drawCtx = contexts.at(-1)!
    const fillCall = drawCtx.calls.find((c) => c.name === 'fill')
    expect(fillCall?.state.globalAlpha).toBe(1)
  })

  it('evicts and closes decoded photo bitmaps once no drawing uses their src', async () => {
    installFakeCanvas()
    const bitmaps = new Map<string, { width: number; height: number; close: ReturnType<typeof vi.fn> }>()
    let nextIdx = 0
    vi.stubGlobal('createImageBitmap', vi.fn(async () => {
      const bmp = { width: 64, height: 64, close: vi.fn() }
      bitmaps.set(`b${nextIdx++}`, bmp)
      return bmp
    }))
    try {
      const src1 = 'data:image/png;base64,AA=='
      const src2 = 'data:image/png;base64,BB=='
      const p1 = pinDrawing({
        id: 'ph1',
        style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.photoCircle, photo: { src: src1, zoom: 1, x: 0, y: 0 } } },
      })
      await prepareMarkerImages([p1], 1, 1)
      const bmp1 = bitmaps.get('b0')!
      expect(bmp1.close).not.toHaveBeenCalled()

      // Switch to src2 -> src1 bitmap is evicted and closed
      const p2 = pinDrawing({
        id: 'ph1',
        style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.photoCircle, photo: { src: src2, zoom: 1, x: 0, y: 0 } } },
      })
      await prepareMarkerImages([p2], 1, 1)
      const bmp2 = bitmaps.get('b1')!
      expect(bmp1.close).toHaveBeenCalledTimes(1)
      expect(bmp2.close).not.toHaveBeenCalled()

      // Remove all photo markers -> src2 bitmap is evicted and closed too
      await prepareMarkerImages([], 1, 1)
      expect(bmp2.close).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('skips a marker whose render throws, adds a warning naming it, and still prepares the rest (M1)', async () => {
    let calls = 0
    setCanvasFactory((w, h) => {
      calls++
      if (calls === 2) throw new Error('canvas OOM') // call 1 is getMeasureContext(1,1), call 2 is first marker
      return { width: w, height: h, getContext: () => recordingContext() } as never
    })
    const bad = pinDrawing({ id: 'bad', name: 'Broken Marker', label: 'Bad', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill } })
    const good = pinDrawing({ id: 'good', name: 'Good Marker', label: 'Good', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot } })

    const warnings = await prepareMarkerImages([bad, good], 1, 1)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Broken Marker')
    expect(cachedMarkerImage(markerImageId(bad, 1), 1)).toBeNull()
    expect(cachedMarkerImage(markerImageId(good, 1), 1)).not.toBeNull()
  })
})
