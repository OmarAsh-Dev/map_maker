import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readPsd } from 'ag-psd'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CompositorChunk } from './compositor'
import type { AeExportPayload, AeResult } from './aeTypes'
import { runInAfterEffects } from './afterEffects'
import { ExportSession, type ExportJobSpec, type ExportProgress } from './exportSession'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'map-maker-export-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function solidPng(r: number, g: number, b: number, size = 64): Promise<Buffer> {
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r, g, b, alpha: 1 } },
  })
    .png()
    .toBuffer()
}

function sparsePng(size: number, pixel?: { x: number; y: number; alpha: number }): Promise<Buffer> {
  const rgba = Buffer.alloc(size * size * 4)
  for (let i = 0; i < rgba.length; i += 4) rgba[i] = 200
  if (pixel) rgba[(pixel.y * size + pixel.x) * 4 + 3] = pixel.alpha
  return sharp(rgba, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer()
}

async function writePng(name: string, r: number, g: number, b: number, size = 64): Promise<Buffer> {
  const png = await solidPng(r, g, b, size)
  await writeFile(join(dir, name), png)
  return png
}

function collector(events: ExportProgress[]): (p: ExportProgress) => void {
  return (p) => events.push(p)
}

describe('ExportSession flat mode', () => {
  it('writes a single composited PNG to outPath with 128x128 dims from a 2x2 grid', async () => {
    const outPath = join(dir, 'map.png')
    const spec: ExportJobSpec = {
      mode: 'flat',
      container: 'png-folder',
      cols: 2,
      rows: 2,
      chunkPx: 64,
      actualWidth: 128,
      actualHeight: 128,
      outWidth: 128,
      outHeight: 128,
      groups: [],
      outPath,
      attribution: null,
    }
    const session = new ExportSession(spec, () => {})

    await session.addChunk('whatever-label', { col: 0, row: 0, png: await writePng('tl.png', 255, 0, 0) })
    await session.addChunk('whatever-label', { col: 1, row: 0, png: await writePng('tr.png', 0, 255, 0) })
    await session.addChunk('whatever-label', { col: 0, row: 1, png: await writePng('bl.png', 0, 0, 255) })
    await session.addChunk('whatever-label', { col: 1, row: 1, png: await writePng('br.png', 255, 255, 0) })
    await session.finish()

    const png = await readFile(outPath)
    const meta = await sharp(png).metadata()
    expect(meta.format).toBe('png')
    expect(meta.width).toBe(128)
    expect(meta.height).toBe(128)

    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
    const sample = (x: number, y: number): [number, number, number] => {
      const i = (y * info.width + x) * info.channels
      return [data[i], data[i + 1], data[i + 2]]
    }
    expect(sample(32, 32)).toEqual([255, 0, 0])
    expect(sample(96, 32)).toEqual([0, 255, 0])
    expect(sample(32, 96)).toEqual([0, 0, 255])
    expect(sample(96, 96)).toEqual([255, 255, 0])
  })

  it('rejects finish with an error event when chunks are missing', async () => {
    const outPath = join(dir, 'map.png')
    const spec: ExportJobSpec = {
      mode: 'flat',
      container: 'png-folder',
      cols: 2,
      rows: 2,
      chunkPx: 64,
      actualWidth: 128,
      actualHeight: 128,
      outWidth: 128,
      outHeight: 128,
      groups: [],
      outPath,
      attribution: null,
    }
    const events: ExportProgress[] = []
    const session = new ExportSession(spec, collector(events))

    await session.addChunk('flat', { col: 0, row: 0, png: await solidPng(255, 0, 0) })
    await session.addChunk('flat', { col: 1, row: 0, png: await solidPng(0, 255, 0) })
    await session.addChunk('flat', { col: 0, row: 1, png: await solidPng(0, 0, 255) })

    await expect(session.finish()).rejects.toThrow(/incomplete/i)
    const error = events.find((e) => e.stage === 'error')
    expect(error).toBeDefined()
    expect(error?.message).toMatch(/incomplete/i)
    await expect(stat(outPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

function layeredSpec(container: 'psd' | 'png-folder', outPath: string): ExportJobSpec {
  return {
    mode: 'layered',
    container,
    cols: 1,
    rows: 1,
    chunkPx: 32,
    actualWidth: 32,
    actualHeight: 32,
    outWidth: 32,
    outHeight: 32,
    groups: [
      { id: 'roads', label: 'Roads' },
      { id: 'roads', label: 'Roads labels' },
    ],
    outPath,
    attribution: null,
  }
}

async function feedLayered(session: ExportSession): Promise<void> {
  await session.addChunk('Roads', { col: 0, row: 0, png: await solidPng(0, 0, 255, 32) })
  await session.addChunk('Roads labels', { col: 0, row: 0, png: await solidPng(255, 0, 0, 32) })
}

describe('ExportSession empty chunks', () => {
  it('completes a group from stored and empty chunks, compositing only the stored ones', async () => {
    const outPath = join(dir, 'sparse')
    const spec = { ...layeredSpec('png-folder', outPath), cols: 2, rows: 1, actualWidth: 64, outWidth: 64,
      groups: [{ id: 'pin', label: 'Drawing: Pin' }] }
    const events: ExportProgress[] = []
    const session = new ExportSession(spec, collector(events))
    await session.addEmptyChunk('Drawing: Pin', 0, 0)
    expect(events.some((event) => event.stage === 'compositing')).toBe(false)
    await session.addChunk('Drawing: Pin', { col: 1, row: 0, png: await solidPng(255, 0, 0, 32) })
    await session.finish()
    const image = await sharp(join(outPath, 'Drawing-Pin.png')).raw().toBuffer({ resolveWithObject: true })
    expect(image.info.width).toBe(64)
    expect(image.data[(16 * 64 + 8) * 4 + 3]).toBe(0)
    expect(image.data[(16 * 64 + 40) * 4 + 3]).toBe(255)
  })

  it('treats a group with only empty chunks as an empty layer', async () => {
    const outPath = join(dir, 'empty-only')
    const spec = { ...layeredSpec('png-folder', outPath),
      groups: [{ id: 'roads', label: 'Roads' }, { id: 'pin', label: 'Drawing: Pin' }] }
    const session = new ExportSession(spec, () => {})
    await session.addChunk('Roads', { col: 0, row: 0, png: await solidPng(0, 0, 255, 32) })
    await session.addEmptyChunk('Drawing: Pin', 0, 0)
    await session.finish()
    expect(await readdir(outPath)).toEqual(['Roads.png'])
  })
})

describe('ExportSession drawing layers', () => {
  function drawingSpec(container: 'psd' | 'png-folder', outPath: string, folder?: string): ExportJobSpec {
    return {
      ...layeredSpec(container, outPath),
      groups: [
        { id: 'roads', label: 'Roads' },
        { id: 'a', label: 'Drawing: Water', name: 'Water', ...(folder && { folder }) },
        { id: 'b', label: 'Drawing: Water (2)', name: 'Water', ...(folder && { folder }) },
      ],
    }
  }

  async function feed(session: ExportSession): Promise<void> {
    await session.addChunk('Roads', { col: 0, row: 0, png: await solidPng(0, 0, 255, 32) })
    await session.addChunk('Drawing: Water', { col: 0, row: 0, png: await solidPng(255, 0, 0, 32) })
    await session.addChunk('Drawing: Water (2)', { col: 0, row: 0, png: await solidPng(0, 255, 0, 32) })
  }

  it('writes drawing PNGs into a Drawings folder without overwriting repeated names', async () => {
    const outPath = join(dir, 'folder')
    const session = new ExportSession(drawingSpec('png-folder', outPath, 'Drawings'), () => {})
    await feed(session)
    await session.finish()
    expect((await readdir(outPath)).sort()).toEqual(['Drawings', 'Roads.png'])
    expect((await readdir(join(outPath, 'Drawings'))).sort()).toEqual(['Water-2.png', 'Water.png'])
  })

  it('writes separate drawing PNGs with the Drawing prefix', async () => {
    const outPath = join(dir, 'separate')
    const session = new ExportSession(drawingSpec('png-folder', outPath), () => {})
    await feed(session)
    await session.finish()
    expect((await readdir(outPath)).sort()).toEqual(['Drawing-Water-2.png', 'Drawing-Water.png', 'Roads.png'])
  })

  it('names PSD layers after the drawings and keeps attribution on top outside the folder', async () => {
    const outPath = join(dir, 'drawings.psd')
    const session = new ExportSession({ ...drawingSpec('psd', outPath, 'Drawings'), attribution: '© OpenStreetMap' }, () => {})
    await feed(session)
    await session.finish()
    const psd = readPsd(await readFile(outPath), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true })
    expect(psd.children!.map((layer) => layer.name)).toEqual(['Roads', 'Drawings', 'Attribution'])
    expect(psd.children![1].children!.map((layer) => layer.name)).toEqual(['Water', 'Water'])
  })
})

describe('ExportSession layered mode', () => {
  it('assembles a psd with children ordered top-first over bottom→top group order', async () => {
    const outPath = join(dir, 'map.psd')
    const session = new ExportSession(layeredSpec('psd', outPath), () => {})

    await feedLayered(session)
    await session.finish()

    const psd = readPsd(await readFile(outPath), { useImageData: true })
    expect(psd.width).toBe(32)
    expect(psd.height).toBe(32)
    expect(psd.children).toHaveLength(2)
    expect(psd.children![0].name).toBe('Roads')
    expect(psd.children![1].name).toBe('Roads labels')

    const top = psd.children![1].imageData!
    const data = top.data as Uint8Array
    const i = (16 * 32 + 16) * 4
    expect(data[i]).toBeGreaterThan(data[i + 2])
  })

  it('writes slugified per-group PNG files into the png-folder directory', async () => {
    const outPath = join(dir, 'layers')
    await mkdir(outPath)
    const session = new ExportSession(layeredSpec('png-folder', outPath), () => {})

    await feedLayered(session)
    await session.finish()

    const roads = await stat(join(outPath, 'Roads.png'))
    const labels = await stat(join(outPath, 'Roads-labels.png'))
    expect(roads.isFile()).toBe(true)
    expect(labels.isFile()).toBe(true)

    const meta = await sharp(await readFile(join(outPath, 'Roads.png'))).metadata()
    expect(meta.width).toBe(32)
    expect(meta.height).toBe(32)
  })

  it('writes only PNG layers with visible pixels inside the crop, including faint pixels', async () => {
    const outPath = join(dir, 'cropped-layers')
    const spec = {
      ...layeredSpec('png-folder', outPath), actualWidth: 16, actualHeight: 16, outWidth: 16, outHeight: 16,
      groups: [
        { id: 'road', label: 'Roads' }, { id: 'road', label: 'Roads labels' }, { id: 'water', label: 'Water' },
      ],
    }
    const session = new ExportSession(spec, () => {})
    await session.addChunk('Roads', { col: 0, row: 0, png: await sparsePng(32, { x: 8, y: 8, alpha: 1 }) })
    await session.addChunk('Roads labels', { col: 0, row: 0, png: await sparsePng(32) })
    await session.addChunk('Water', { col: 0, row: 0, png: await sparsePng(32, { x: 7, y: 8, alpha: 255 }) })
    await session.finish()

    expect(await readdir(outPath)).toEqual(['Roads.png'])
    const road = await sharp(join(outPath, 'Roads.png')).raw().toBuffer()
    expect(road[3]).toBe(1)
  })

  it('reports an empty PNG export when the crop has no visible layers', async () => {
    const outPath = join(dir, 'empty-layers')
    const spec = { ...layeredSpec('png-folder', outPath), attribution: 'Map credits' }
    const events: ExportProgress[] = []
    const session = new ExportSession(spec, collector(events))
    const transparent = await sparsePng(32)
    await session.addChunk('Roads', { col: 0, row: 0, png: transparent })
    await session.addChunk('Roads labels', { col: 0, row: 0, png: transparent })

    await expect(session.finish()).rejects.toThrow(/no visible layers/i)
    expect(events.at(-1)).toMatchObject({ stage: 'error', message: 'No visible layers in the selected area.' })
    await expect(stat(outPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('emits compositing per group, then assembling, then done', async () => {
    const outPath = join(dir, 'map.psd')
    const events: ExportProgress[] = []
    const session = new ExportSession(layeredSpec('psd', outPath), collector(events))

    await feedLayered(session)
    await session.finish()

    expect(events).toEqual([
      { stage: 'compositing', group: 'Roads', done: 1, total: 2 },
      { stage: 'compositing', group: 'Roads labels', done: 2, total: 2 },
      { stage: 'assembling' },
      { stage: 'done', path: outPath },
    ])
  })

  it('awaits an in-flight composite when finish arrives before the last addChunk settles', async () => {
    const outPath = join(dir, 'map.psd')
    const events: ExportProgress[] = []
    const session = new ExportSession(layeredSpec('psd', outPath), collector(events))

    await session.addChunk('Roads', { col: 0, row: 0, png: await solidPng(0, 0, 255, 32) })
    const lastChunk = session.addChunk('Roads labels', {
      col: 0,
      row: 0,
      png: await solidPng(255, 0, 0, 32),
    })
    await session.finish()
    await lastChunk

    expect(events).toEqual([
      { stage: 'compositing', group: 'Roads', done: 1, total: 2 },
      { stage: 'compositing', group: 'Roads labels', done: 2, total: 2 },
      { stage: 'assembling' },
      { stage: 'done', path: outPath },
    ])

    const psd = readPsd(await readFile(outPath), { useImageData: true })
    expect(psd.children![0].name).toBe('Roads')
    expect(psd.children![1].name).toBe('Roads labels')
  })

  it('reports an error and rejects finish when a group received zero chunks', async () => {
    const outPath = join(dir, 'map.psd')
    const events: ExportProgress[] = []
    const session = new ExportSession(layeredSpec('psd', outPath), collector(events))

    await expect(session.finish()).rejects.toThrow(/missing chunks/i)
    expect(events).toEqual([
      { stage: 'error', message: expect.stringMatching(/missing chunks/i) },
    ])
    await expect(stat(outPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('ignores cancel, blocks further chunks and finish, and writes no files', async () => {
    const outPath = join(dir, 'map.psd')
    const events: ExportProgress[] = []
    const session = new ExportSession(layeredSpec('psd', outPath), collector(events))

    await feedLayered(session)
    const emittedBeforeCancel = events.length
    session.cancel()

    await expect(
      session.addChunk('Roads', { col: 0, row: 0, png: await solidPng(0, 0, 255, 32) })
    ).rejects.toThrow(/cancelled/i)
    await expect(session.finish()).rejects.toThrow(/cancelled/i)
    expect(events).toHaveLength(emittedBeforeCancel)
    await expect(stat(outPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

describe('ExportSession attribution', () => {
  const ATTRIBUTION = '© OpenStreetMap contributors'

  function flatSpec(outPath: string, attribution: string | null): ExportJobSpec {
    return {
      mode: 'flat',
      container: 'png-folder',
      cols: 2,
      rows: 2,
      chunkPx: 64,
      actualWidth: 128,
      actualHeight: 128,
      outWidth: 128,
      outHeight: 128,
      groups: [],
      outPath,
      attribution,
    }
  }

  async function feedFlat(session: ExportSession): Promise<void> {
    for (const [col, row] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      await session.addChunk('Flat', { col, row, png: await solidPng(20, 40, 60) })
    }
  }

  it('flat: composites attribution into the bottom-right, leaving the rest untouched', async () => {
    const outPath = join(dir, 'map.png')
    const session = new ExportSession(flatSpec(outPath, ATTRIBUTION), () => {})

    await feedFlat(session)
    await session.finish()

    const { data, info } = await sharp(await readFile(outPath))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(info.width).toBe(128)
    expect(info.height).toBe(128)

    const pixelAt = (x: number, y: number): [number, number, number, number] => {
      const i = (y * info.width + x) * 4
      return [data[i], data[i + 1], data[i + 2], data[i + 3]]
    }

    expect(pixelAt(10, 10)).toEqual([20, 40, 60, 255])

    let altered = 0
    for (let y = 96; y < 126; y++) {
      for (let x = 20; x < 124; x++) {
        const [r, g, b] = pixelAt(x, y)
        if (r !== 20 || g !== 40 || b !== 60) altered++
      }
    }
    expect(altered).toBeGreaterThan(30)
  })

  it('flat: attribution null leaves the image uniform', async () => {
    const outPath = join(dir, 'map.png')
    const session = new ExportSession(flatSpec(outPath, null), () => {})

    await feedFlat(session)
    await session.finish()

    const { data, info } = await sharp(await readFile(outPath))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    let altered = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== 20 || data[i + 1] !== 40 || data[i + 2] !== 60) altered++
    }
    expect(info.width).toBe(128)
    expect(altered).toBe(0)
  })

  it('flat: composites attribution at square 16k past sharp default input pixel limit', async () => {
    const size = 16384
    const outPath = join(dir, 'map.png')
    const spec: ExportJobSpec = { ...flatSpec(outPath, ATTRIBUTION), chunkPx: size, actualWidth: size, actualHeight: size, outWidth: size, outHeight: size, cols: 1, rows: 1 }
    const session = new ExportSession(spec, () => {})
    const chunk = await sharp({
      create: { width: size, height: size, channels: 4, background: { r: 20, g: 40, b: 60, alpha: 1 } },
      limitInputPixels: false,
    })
      .png()
      .toBuffer()

    await session.addChunk('Flat', { col: 0, row: 0, png: chunk })
    await session.finish()

    const meta = await sharp(await readFile(outPath), { limitInputPixels: false }).metadata()
    expect(meta.width).toBe(size)
    expect(meta.height).toBe(size)
  }, 240_000)

  it('layered psd: attribution is appended as the topmost layer', async () => {
    const outPath = join(dir, 'map.psd')
    const spec: ExportJobSpec = { ...layeredSpec('psd', outPath), attribution: ATTRIBUTION }
    const session = new ExportSession(spec, () => {})

    await feedLayered(session)
    await session.finish()

    const psd = readPsd(await readFile(outPath), { useImageData: true })
    expect(psd.children).toHaveLength(3)
    expect(psd.children![0].name).toBe('Roads')
    expect(psd.children![1].name).toBe('Roads labels')
    expect(psd.children![2].name).toBe('Attribution')

    const attrData = psd.children![2].imageData!.data as Uint8Array
    let lit = 0
    for (let i = 3; i < attrData.length; i += 4) {
      if (attrData[i] > 0) lit++
    }
    expect(lit).toBeGreaterThan(0)
  })

  it('layered psd: attribution null adds no layer', async () => {
    const outPath = join(dir, 'map.psd')
    const session = new ExportSession(layeredSpec('psd', outPath), () => {})

    await feedLayered(session)
    await session.finish()

    const psd = readPsd(await readFile(outPath), { useImageData: true })
    expect(psd.children).toHaveLength(2)
    expect(psd.children!.map((child) => child.name)).not.toContain('Attribution')
  })

  it('png-folder: writes an extra Attribution.png when attribution is set', async () => {
    const outPath = join(dir, 'layers')
    await mkdir(outPath)
    const spec: ExportJobSpec = { ...layeredSpec('png-folder', outPath), attribution: ATTRIBUTION }
    const session = new ExportSession(spec, () => {})

    await feedLayered(session)
    await session.finish()

    const attrFile = await stat(join(outPath, 'Attribution.png'))
    expect(attrFile.isFile()).toBe(true)
    const meta = await sharp(await readFile(join(outPath, 'Attribution.png'))).metadata()
    expect(meta.width).toBe(32)
    expect(meta.height).toBe(32)

    const { data } = await sharp(await readFile(join(outPath, 'Attribution.png')))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    let lit = 0
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) lit++
    }
    expect(lit).toBeGreaterThan(0)
  })

  it('png-folder: credits the satellite image directly without altering the road layer', async () => {
    const outPath = join(dir, 'satellite-layers')
    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', outPath), cols: 1, rows: 1, chunkPx: 160,
      actualWidth: 160, actualHeight: 160, outWidth: 160, outHeight: 160,
      groups: [{ id: 'background', label: 'Satellite', embedAttribution: true }, { id: 'road', label: 'Road' }],
      attribution: 'EOxCloudless by EOX\n© OpenStreetMap contributors',
    }
    const session = new ExportSession(spec, () => {})
    const tile = await solidPng(20, 40, 60, 160)
    await session.addChunk('Satellite', { png: tile, col: 0, row: 0 })
    await session.addChunk('Road', { png: tile, col: 0, row: 0 })
    await session.finish()

    const satellite = await sharp(join(outPath, 'Satellite.png')).raw().toBuffer()
    const road = await sharp(join(outPath, 'Road.png')).raw().toBuffer()
    expect(satellite.subarray(0, 160 * 65 * 4)).toEqual(road.subarray(0, 160 * 65 * 4))
    expect(satellite.equals(road)).toBe(false)
    await expect(stat(join(outPath, 'Attribution.png'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('png-folder: keeps credits when the layer meant to contain them has no pixels', async () => {
    const outPath = join(dir, 'satellite-layers')
    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', outPath),
      groups: [{ id: 'background', label: 'Satellite', embedAttribution: true }, { id: 'road', label: 'Road' }],
      attribution: 'Map credits',
    }
    const session = new ExportSession(spec, () => {})
    await session.addChunk('Satellite', { png: await sparsePng(32), col: 0, row: 0 })
    await session.addChunk('Road', { png: await solidPng(20, 40, 60, 32), col: 0, row: 0 })
    await session.finish()

    expect((await readdir(outPath)).sort()).toEqual(['Attribution.png', 'Road.png'])
  })

  it('png-folder: attribution null writes no Attribution.png', async () => {
    const outPath = join(dir, 'layers')
    await mkdir(outPath)
    const session = new ExportSession(layeredSpec('png-folder', outPath), () => {})

    await feedLayered(session)
    await session.finish()

    await expect(stat(join(outPath, 'Attribution.png'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

describe('ExportSession after-effects mode', () => {
  function sampleAePayload(): AeExportPayload {
    return {
      name: 'Cairo',
      projectMode: 'new',
      mapComp: { width: 32, height: 32, fps: 30, duration: 10, bg: [0.95, 0.94, 0.9] },
      mainComp: { width: 1920, height: 1080, fps: 30, duration: 10 },
      attribution: '© OpenStreetMap contributors',
      stackOrder: ['background', 'road'],
      images: [],
      controls: [],
      vectors: [],
      texts: [],
      nulls: [],
      overlays: [],
    }
  }

  it('signals the active AE build and returns the retained folder on cancellation', async () => {
    const events: ExportProgress[] = []
    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', join(dir, 'Cairo.aep')),
      container: 'after-effects',
      groups: [{ id: 'background', label: 'Background' }],
    }
    const session: ExportSession = new ExportSession(spec, collector(events), {
      findAfterEffects: async () => ({ found: true, exePath: 'AfterFX.exe', version: '2027' }),
      runInAfterEffects: (exe, folder, script, options) =>
        runInAfterEffects(exe, folder, script, {
          ...options,
          spawnAe: () => session.cancel(),
          timeoutMs: 1000,
        }),
    })
    await session.addChunk('Background', { col: 0, row: 0, png: await solidPng(20, 40, 60, 32) })
    session.setAeData(sampleAePayload())
    await session.finish()

    const folderPath = join(dir, 'Cairo (After Effects)')
    expect(events.at(-2)).toEqual({ stage: 'building-ae' })
    expect(events.at(-1)).toEqual({
      stage: 'done', path: folderPath, aeResult: { status: 'cancelled', folderPath },
    })
    expect(await readdir(folderPath)).toEqual(expect.arrayContaining([
      'cancel.flag', 'build.jsx', 'map-data.jsxinc', 'images',
    ]))
  })

  it('writes numbered images/<NN> <Layer>.png, skips empty passes, writes AE files and runs AE', async () => {
    const outPath = join(dir, 'Cairo.aep')
    const events: ExportProgress[] = []
    let capturedPayload: AeExportPayload | null = null
    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', outPath),
      container: 'after-effects',
      groups: [
        { id: 'background', label: 'Background', stackRole: 'geometry' },
        { id: 'road', label: 'Road (other)', stackRole: 'geometry' },
      ],
      attribution: '© OpenStreetMap contributors',
    }
    const session = new ExportSession(spec, collector(events), {
      findAfterEffects: async () => ({ found: true, exePath: 'C:/AE/AfterFX.exe', version: '2027' }),
      runInAfterEffects: async (_exe, folderPath): Promise<AeResult> => ({
        status: 'ok',
        folderPath,
        aepPath: join(folderPath, 'Cairo.aep'),
        counts: { images: 1, vectors: 0, texts: 0, nulls: 0 },
      }),
      writeAeProject: async (folderPath, data) => {
        capturedPayload = data
        return { dataPath: join(folderPath, 'map-data.jsxinc'), scriptPath: join(folderPath, 'build.jsx') }
      },
    })
    await session.addChunk('Background', { col: 0, row: 0, png: await solidPng(20, 40, 60, 32) })
    await session.addChunk('Road (other)', { col: 0, row: 0, png: await sparsePng(32) })
    session.setAeData(sampleAePayload())
    await session.finish()

    const folderPath = join(dir, 'Cairo (After Effects)')
    expect(await readdir(join(folderPath, 'images'))).toEqual(['01 Background.png'])
    expect(capturedPayload!.images).toEqual([
      { name: 'Background', file: 'images/01 Background.png', stackGroup: 'background', stackRole: 'geometry' },
    ])
    expect(events.some((e) => e.stage === 'building-ae')).toBe(true)
    expect(events.at(-1)).toMatchObject({
      stage: 'done',
      path: folderPath,
      aeResult: { status: 'ok', folderPath, aepPath: join(folderPath, 'Cairo.aep') },
    })
  })

  it('still writes folder, images, map-data.jsxinc and build.jsx when After Effects is not found', async () => {
    const outPath = join(dir, 'Cairo.aep')
    const events: ExportProgress[] = []
    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', outPath),
      container: 'after-effects',
      groups: [{ id: 'background', label: 'Background', stackRole: 'geometry' }],
    }
    const session = new ExportSession(spec, collector(events), {
      findAfterEffects: async () => ({ found: false, exePath: null, version: null }),
    })
    await session.addChunk('Background', { col: 0, row: 0, png: await solidPng(10, 20, 30, 32) })
    session.setAeData(sampleAePayload())
    await session.finish()

    const folderPath = join(dir, 'Cairo (After Effects)')
    expect((await readdir(folderPath)).sort()).toEqual(['build.jsx', 'images', 'map-data.jsxinc'])
    expect(events.at(-1)).toMatchObject({
      stage: 'done',
      path: folderPath,
      aeResult: { status: 'not-found', folderPath },
    })
  })

  it('succeeds with zero non-empty picture passes when vector layers exist', async () => {
    const outPath = join(dir, 'VectorsOnly.aep')
    const events: ExportProgress[] = []
    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', outPath),
      container: 'after-effects',
      groups: [],
    }
    const payload: AeExportPayload = {
      ...sampleAePayload(),
      vectors: [
        {
          name: 'Highway – Ring Road',
          stackGroup: 'road',
          level: 'surface',
          opacity: 1,
          labelColor: 1,
          groups: [{ name: 'Ring Road', stretches: [{ k: 0, vertices: [[0, 0], [10, 10]] }] }],
          strokes: [{ name: 'Road', color: [1, 0, 0], width: 4 }],
        },
      ],
    }
    const session = new ExportSession(spec, collector(events), {
      findAfterEffects: async () => ({ found: false, exePath: null, version: null }),
    })
    session.setAeData(payload)
    await session.finish()
    expect(events.at(-1)).toMatchObject({ stage: 'done', aeResult: { status: 'not-found' } })
  })

  it('writes PNG and SVG markerAssets into images/markers as PNGs and rejects path traversal', async () => {
    const outPath = join(dir, 'Assets.aep')
    const pngBytes = await solidPng(255, 0, 0, 16)
    const pngUrl = `data:image/png;base64,${pngBytes.toString('base64')}`
    const svgUrl = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#00ff00"/></svg>')}`

    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', outPath),
      container: 'after-effects',
      groups: [{ id: 'background', label: 'Background', stackRole: 'geometry' }],
    }
    const session = new ExportSession(spec, () => {}, {
      findAfterEffects: async () => ({ found: false, exePath: null, version: null }),
    })
    await session.addChunk('Background', { col: 0, row: 0, png: await solidPng(10, 20, 30, 32) })
    session.setAeData({
      ...sampleAePayload(),
      markerAssets: [
        { file: 'images/markers/m1-photo.png', dataUrl: pngUrl },
        { file: 'images/markers/m2-logo.png', dataUrl: svgUrl },
      ],
    })
    await session.finish()

    const markersDir = join(dir, 'Assets (After Effects)', 'images', 'markers')
    expect((await readdir(markersDir)).sort()).toEqual(['m1-photo.png', 'm2-logo.png'])
    const svgConverted = await sharp(join(markersDir, 'm2-logo.png')).metadata()
    expect(svgConverted.format).toBe('png')
    expect(svgConverted.width).toBe(24)

    // Reject traversal path outside images/markers/
    const badSpec: ExportJobSpec = {
      ...layeredSpec('png-folder', join(dir, 'BadAsset.aep')),
      container: 'after-effects',
      groups: [],
    }
    const badSession = new ExportSession(badSpec, () => {}, {
      findAfterEffects: async () => ({ found: false, exePath: null, version: null }),
    })
    badSession.setAeData({
      ...sampleAePayload(),
      overlays: [{ kind: 'shape', name: 'S', opacity: 1, groups: [] }] as never,
      markerAssets: [{ file: 'images/markers/../../evil.png', dataUrl: pngUrl }],
    })
    await expect(badSession.finish()).rejects.toThrow(/invalid marker asset/i)
  })

  it('skips corrupt markerAsset payloads gracefully without aborting finish()', async () => {
    const outPath = join(dir, 'CorruptAsset.aep')
    const spec: ExportJobSpec = {
      ...layeredSpec('png-folder', outPath),
      container: 'after-effects',
      groups: [{ id: 'background', label: 'Background', stackRole: 'geometry' }],
    }
    const events: ExportProgress[] = []
    const session = new ExportSession(spec, collector(events), {
      findAfterEffects: async () => ({ found: false, exePath: null, version: null }),
    })
    await session.addChunk('Background', { col: 0, row: 0, png: await solidPng(10, 20, 30, 32) })
    session.setAeData({
      ...sampleAePayload(),
      markerAssets: [{ file: 'images/markers/corrupt.png', dataUrl: 'data:image/png;base64,NOT_A_VALID_PNG' }],
    })
    await expect(session.finish()).resolves.toBeUndefined()
    expect(events.at(-1)).toMatchObject({ stage: 'done' })
    const markersDir = join(dir, 'CorruptAsset (After Effects)', 'images', 'markers')
    expect(await readdir(markersDir)).toEqual([])
  })
})
