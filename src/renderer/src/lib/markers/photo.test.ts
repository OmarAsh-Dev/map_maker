import { describe, expect, it, vi } from 'vitest'
import { shrinkImage } from './photo'

describe('shrinkImage', () => {
  it('shrinks a 4000x2000 PNG to 1024x512 and returns a PNG data URL', async () => {
    const fakeSource = {} as CanvasImageSource
    const draw = vi.fn()
    const toDataUrl = vi.fn((mime: string) => `data:${mime};base64,OUT`)
    const createCanvas = vi.fn((w: number, h: number) => ({ draw, toDataUrl, w, h }))
    const decode = vi.fn(async () => ({ source: fakeSource, width: 4000, height: 2000 }))

    const url = await shrinkImage({ mime: 'image/png', base64: 'AAA' }, 1024, { decode, createCanvas })
    expect(createCanvas).toHaveBeenCalledWith(1024, 512)
    expect(draw).toHaveBeenCalledWith(fakeSource, 1024, 512)
    expect(toDataUrl).toHaveBeenCalledWith('image/png', undefined)
    expect(url).toBe('data:image/png;base64,OUT')
  })

  it('keeps a 300x200 JPEG at 300x200 and encodes as image/jpeg at quality 0.9', async () => {
    const fakeSource = {} as CanvasImageSource
    const draw = vi.fn()
    const toDataUrl = vi.fn((mime: string) => `data:${mime};base64,JPG`)
    const createCanvas = vi.fn(() => ({ draw, toDataUrl }))
    const decode = vi.fn(async () => ({ source: fakeSource, width: 300, height: 200 }))

    const url = await shrinkImage({ mime: 'image/jpeg', base64: 'BBB' }, 1024, { decode, createCanvas })
    expect(createCanvas).toHaveBeenCalledWith(300, 200)
    expect(draw).toHaveBeenCalledWith(fakeSource, 300, 200)
    expect(toDataUrl).toHaveBeenCalledWith('image/jpeg', 0.9)
    expect(url).toBe('data:image/jpeg;base64,JPG')
  })

  it('rasterizes an SVG to a PNG data URL at long side maxPx', async () => {
    const fakeSource = {} as CanvasImageSource
    const draw = vi.fn()
    const toDataUrl = vi.fn((mime: string) => `data:${mime};base64,SVG`)
    const createCanvas = vi.fn(() => ({ draw, toDataUrl }))
    const decode = vi.fn(async () => ({ source: fakeSource, width: 100, height: 50 }))

    const url = await shrinkImage({ mime: 'image/svg+xml', base64: 'CCC' }, 1024, { decode, createCanvas })
    expect(createCanvas).toHaveBeenCalledWith(1024, 512)
    expect(toDataUrl).toHaveBeenCalledWith('image/png', undefined)
    expect(url).toBe('data:image/png;base64,SVG')
  })

  it('throws a clear message when decoding fails', async () => {
    const decode = vi.fn(async () => {
      throw new Error('corrupt image')
    })
    await expect(
      shrinkImage({ mime: 'image/png', base64: 'BAD' }, 1024, { decode }),
    ).rejects.toThrow('This image could not be read.')
  })
})
