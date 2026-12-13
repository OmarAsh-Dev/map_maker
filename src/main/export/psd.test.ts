import { initializeCanvas, readPsd } from 'ag-psd'
import { createCanvas, createImageData } from 'canvas'
import { mkdtemp, open, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { assemblePsd, type PsdLayer } from './psd'
import { writeLargePsd } from './largePsd'

async function solidPng(r: number, g: number, b: number, size = 32): Promise<Buffer> {
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r, g, b, alpha: 1 } },
  })
    .png()
    .toBuffer()
}

describe('assemblePsd', () => {
  // ag-psd lists children in file order, and Photoshop stores the bottom layer first.
  it('writes bottom→top layers in Photoshop order and preserves top-layer pixels', async () => {
    const layers: PsdLayer[] = [
      { name: 'Roads', png: await solidPng(0, 0, 255) },
      { name: 'Roads labels', png: await solidPng(255, 0, 0) },
    ]

    const buffer = await assemblePsd(layers, 32, 32)
    const psd = readPsd(buffer, { useImageData: true })

    expect(psd.width).toBe(32)
    expect(psd.height).toBe(32)
    expect(psd.children).toHaveLength(2)
    expect(psd.children![0].name).toBe('Roads')
    expect(psd.children![1].name).toBe('Roads labels')

    const top = psd.children![1].imageData!
    expect(top.width).toBe(32)
    const data = top.data as Uint8Array
    const i = (16 * 32 + 16) * 4
    expect(data[i]).toBeGreaterThan(data[i + 2])
    expect(data[i]).toBeGreaterThan(200)
    expect(data[i + 2]).toBeLessThan(50)
  })

  it('keeps three bottom→top layers bottom first', async () => {
    const layers: PsdLayer[] = [
      { name: 'Base', png: await solidPng(200, 200, 200) },
      { name: 'Roads', png: await solidPng(0, 0, 255) },
      { name: 'Markers', png: await solidPng(255, 0, 0) },
    ]

    const buffer = await assemblePsd(layers, 32, 32)
    const psd = readPsd(buffer, { useImageData: true })

    expect(psd.children).toHaveLength(3)
    expect(psd.children!.map((layer) => layer.name)).toEqual(['Base', 'Roads', 'Markers'])
  })

  it('falls back to PSB when a dimension exceeds 30000', async () => {
    const layers: PsdLayer[] = [{ name: 'Huge', png: await solidPng(0, 0, 255) }]

    const buffer = await assemblePsd(layers, 30001, 32)

    expect(buffer.readUInt16BE(4)).toBe(2)
    const psd = readPsd(buffer, { useImageData: true })
    expect(psd.width).toBe(30001)
    expect(psd.height).toBe(32)
    expect(psd.children![0].name).toBe('Huge')
  })

})

describe('writeLargePsd', () => {
  it('assembles a square 16k layer past sharp default input pixel limit', async () => {
    const size = 16384
    const dir = await mkdtemp(join(tmpdir(), 'map-maker-16k-psd-test-'))
    try {
      const png = await sharp({
        create: { width: size, height: size, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } },
        limitInputPixels: false,
      }).png().toBuffer()
      const output = join(dir, 'square.psd')
      await writeLargePsd([{ name: 'Square16k', png }], size, size, output)
      const file = await open(output)
      try {
        const { buffer } = await file.read(Buffer.alloc(26), 0, 26, 0)
        expect(buffer.subarray(0, 4).toString('ascii')).toBe('8BPS')
        expect(buffer.readUInt16BE(4)).toBe(1)
        expect(buffer.readUInt32BE(18)).toBe(size)
        expect(buffer.readUInt32BE(14)).toBe(size)
      } finally {
        await file.close()
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 240_000)

  it('writes geometry, transparency and the merged image across band boundaries', async () => {
    initializeCanvas(
      (w, h) => createCanvas(w, h) as unknown as ReturnType<Parameters<typeof initializeCanvas>[0]>,
      (w, h) => createImageData(w, h)
    )
    const dir = await mkdtemp(join(tmpdir(), 'map-maker-large-psd-test-'))
    const width = 18
    const height = 270
    const output = join(dir, 'export.psd')
    const makePng = (color: { r: number; g: number; b: number; alpha: number }) =>
      sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer()
    try {
      const layers = [
        { name: 'Ground', png: await makePng({ r: 0, g: 0, b: 255, alpha: 1 }) },
        { name: 'Région 水', png: await makePng({ r: 255, g: 0, b: 0, alpha: 0.5 }) },
        { name: 'Empty', png: await makePng({ r: 0, g: 0, b: 0, alpha: 0 }) },
      ]
      await writeLargePsd(layers, width, height, output)
      const psd = readPsd(await readFile(output), { useImageData: true, skipThumbnail: true })
      expect([psd.width, psd.height]).toEqual([width, height])
      expect(psd.children?.map((layer) => layer.name)).toEqual(['Ground', 'Région 水', 'Empty'])
      expect(psd.children?.[2].imageData).toBeUndefined()
      for (const y of [0, 255, 256, 269]) {
        const offset = y * width * 4
        expect(Array.from(psd.children![1].imageData!.data.slice(offset, offset + 4))).toEqual([255, 0, 0, 128])
        expect(Array.from(psd.children![0].imageData!.data.slice(offset, offset + 4))).toEqual([0, 0, 255, 255])
        const composite = Array.from(psd.imageData!.data.slice(offset, offset + 4))
        expect(composite[0]).toBeCloseTo(128, -1)
        expect(composite[2]).toBeCloseTo(127, -1)
        expect(composite[3]).toBe(255)
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('layer folders', () => {
  const layer = async (name: string, folder?: string): Promise<PsdLayer> =>
    ({ name, png: await solidPng(10, 20, 30, 8), ...(folder && { folder }) })

  it('puts drawing layers in a Drawings folder (small PSD)', async () => {
    const psd = readPsd(await assemblePsd(
      [await layer('Water'), await layer('Low', 'Drawings'), await layer('Top', 'Drawings'), await layer('Attribution')], 8, 8))
    expect(psd.children!.map((c) => c.name)).toEqual(['Water', 'Drawings', 'Attribution'])
    expect(psd.children![1].opened).toBe(true)
    expect(psd.children![1].children!.map((c) => c.name)).toEqual(['Low', 'Top'])
  })

  it('writes the same folder tree in the large PSD writer', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'map-maker-folder-psd-'))
    try {
      const out = join(dir, 'folders.psd')
      await writeLargePsd(
        [await layer('Water'), await layer('Low', 'Drawings'), await layer('Top', 'Drawings'), await layer('Attribution')], 8, 8, out)
      const psd = readPsd(await readFile(out), { useImageData: true, skipThumbnail: true })
      expect(psd.children!.map((c) => c.name)).toEqual(['Water', 'Drawings', 'Attribution'])
      expect(psd.children![1].opened).toBe(true)
      expect(psd.children![1].children!.map((c) => c.name)).toEqual(['Low', 'Top'])
      expect(psd.children![1].children![1].imageData!.width).toBe(8)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
