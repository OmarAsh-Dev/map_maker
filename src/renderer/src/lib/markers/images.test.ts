import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PIN_STYLE } from '../drawings/model'
import { pinDrawing } from '../drawings/testFactories'
import { MARKER_DEFAULTS } from './model'
import { recordingContext } from './testContext'
import {
  MARKER_IMAGE_PREFIX,
  MAX_PICTURE_PX,
  cachedMarkerImage,
  clearMarkerImageCache,
  markerImageId,
  markerLayout,
  prepareMarkerImages,
  setCanvasFactory,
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

  it('evicts the oldest cached pictures once the 300-entry limit is exceeded', async () => {
    installFakeCanvas()
    const pins = Array.from({ length: 305 }, (_, i) =>
      pinDrawing({
        id: `p${i}`,
        label: `Label ${i}`,
        style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill },
      }),
    )
    await prepareMarkerImages(pins, 1, 1)
    expect(cachedMarkerImage(markerImageId(pins[0], 1), 1)).toBeNull()
    expect(cachedMarkerImage(markerImageId(pins[4], 1), 1)).toBeNull()
    expect(cachedMarkerImage(markerImageId(pins[5], 1), 1)).not.toBeNull()
    expect(cachedMarkerImage(markerImageId(pins[304], 1), 1)).not.toBeNull()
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
})
