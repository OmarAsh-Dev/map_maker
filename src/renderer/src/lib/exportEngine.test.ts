import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { StyleSpecification } from 'maplibre-gl'
import { readPsd } from 'ag-psd'
import sharp from 'sharp'
import { planChunks } from './chunkPlan'
import type { Chunk, ChunkPlan, CropBounds } from './chunkPlan'
import type { LayerMap } from './styleMap'
import { withLabelsHidden } from './styleMap'
import type { PassKind } from './maskPasses'
import { chunkNeedsDrawing, exportScaleFactor, runExport } from './exportEngine'
import { lngLatToWorldPx, worldPxToLngLat } from './chunkPlan'
import { drawingIdOf } from './drawings/layers'
import { DEFAULT_PIN_STYLE } from './drawings/model'
import { curvedTextDrawing, lineDrawing, pinDrawing, textDrawing } from './drawings/testFactories'
import { placeLetters } from './drawings/curvedText'
import { MARKER_DEFAULTS } from './markers/model'
import { cachedMarkerImage, clearMarkerImageCache, markerImageId, markerLayout, setCanvasFactory } from './markers/images'
import { recordingContext } from './markers/testContext'
import type { ExportChunkImage, ExportRenderer } from './exportEngine'
import { ExportSession } from '../../../main/export/exportSession'
import { buildLayerMapFromStyle } from './layerMapBuilder'
import { createSatelliteStyle } from './satelliteBasemaps'
import { MAX_RENDER_ZOOM } from './mapSettings'
import type { ExportJobSpec } from '../../../main/export/exportSession'

const { createChunkRenderer } = vi.hoisted(() => ({ createChunkRenderer: vi.fn() }))

vi.mock('./chunkRenderer', () => ({
  ChunkRenderer: class {
    constructor(options: unknown) { return createChunkRenderer(options) }
  },
}))

const fakeApi = {
  beginExport: vi.fn(),
  sendChunk: vi.fn(),
  finishExport: vi.fn(async () => {}),
  cancelExport: vi.fn(),
  sendEmptyChunk: vi.fn(),
  setAeData: vi.fn(async (_payload: unknown) => {}),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', { api: fakeApi })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const STYLE = {
  version: 8,
  sources: {},
  layers: [
    { id: 'water-fill', type: 'fill', paint: { 'fill-color': '#1191bd' } },
    { id: 'water-label', type: 'symbol', paint: { 'text-color': '#22506b' } },
    {
      id: 'road-highway',
      type: 'line',
      paint: { 'line-color': '#e892a2', 'line-width': 2 },
      layout: { 'line-join': 'round' },
    },
    {
      id: 'road-highway-label',
      type: 'symbol',
      paint: { 'text-color': '#333333', 'text-halo-width': 1.5 },
      layout: { 'text-size': 12 },
    },
  ],
} as unknown as StyleSpecification

const LAYER_MAP: LayerMap = {
  water: { fill: ['water-fill'], casing: [], labels: ['water-label'] },
  road: { fill: ['road-highway'], casing: [], labels: ['road-highway-label'] },
}

const BASE_BOUNDS: CropBounds = { west: 0, south: 0, east: 1, north: 1 }

function createFakeRenderer() {
  const calls: { pass: PassKind; col: number; row: number }[] = []
  const renderChunk = vi.fn(
    async (_plan: ChunkPlan, chunk: Chunk, pass: PassKind): Promise<ExportChunkImage> => {
      calls.push({ pass, col: chunk.col, row: chunk.row })
      return { col: chunk.col, row: chunk.row, png: new ArrayBuffer(8) }
    }
  )
  const renderer: ExportRenderer = {
    ensureStyle: vi.fn(async () => {}),
    renderChunk,
    destroy: vi.fn(),
  }
  return { renderer, calls, renderChunk }
}

function baseOpts(overrides?: Partial<Parameters<typeof runExport>[0]>) {
  return {
    bounds: BASE_BOUNDS,
    longEdgePx: 4096,
    mode: 'flat' as const,
    container: 'png-folder' as const,
    style: STYLE,
    layerMap: LAYER_MAP,
    outPath: 'C:/out/map.png',
    attribution: true,
    drawings: [],
    drawingsAsFolder: true,
    sizeScale: 1,
    onProgress: vi.fn(),
    signal: new AbortController().signal,
    ...overrides,
  }
}

describe('runExport', () => {
  it('renders satellite-only imagery at the output zoom instead of enlarging the preview tiles', async () => {
    const { renderer } = createFakeRenderer()
    createChunkRenderer.mockReturnValueOnce(renderer)
    const style = createSatelliteStyle()

    await runExport(baseOpts({ style, layerMap: buildLayerMapFromStyle(style), cropZoom: 7 }))

    expect(createChunkRenderer).toHaveBeenCalledWith(expect.objectContaining({ pixelRatio: 1 }))
  })

  it.each(['flat', 'layered'] as const)('embeds the required satellite credit in a %s export', async (mode) => {
    const { renderer, calls } = createFakeRenderer()
    const style = createSatelliteStyle()
    await runExport(baseOpts({ mode, style, layerMap: buildLayerMapFromStyle(style), renderer, attribution: false }))

    expect(fakeApi.beginExport.mock.calls[0][0].attribution).toMatch(/^Source: Esri, Vantor/)
    if (mode === 'layered') {
      expect(fakeApi.beginExport.mock.calls[0][0].groups).toEqual([
        { id: 'background', label: 'Satellite', embedAttribution: true },
      ])
      expect(calls.every(({ pass }) => pass.type === 'geometry')).toBe(true)
    }
  })

  it.each([
    [4096, undefined],
    [8192, 300_000],
    [10_000, 300_000],
    [16_384, 300_000],
  ])('selects the map wait for a %i px export', async (longEdgePx, mapWaitTimeoutMs) => {
    const { renderer } = createFakeRenderer()
    createChunkRenderer.mockReturnValueOnce(renderer)

    await runExport(baseOpts({ longEdgePx }))

    expect(createChunkRenderer).toHaveBeenCalledWith({
      chunkPx: 2048,
      pixelRatio: 1,
      mapWaitTimeoutMs,
    })
  })

  it.each(['flat', 'layered'] as const)('passes the master label filter to the %s renderer', async (mode) => {
    const { renderer, renderChunk } = createFakeRenderer()
    const style = withLabelsHidden(STYLE, true)
    await runExport(baseOpts({ mode, renderer, style }))
    const [renderedStyle] = vi.mocked(renderer.ensureStyle).mock.calls[0]
    expect(renderedStyle.layers.filter((layer) => layer.type === 'symbol')
      .map((layer) => layer.layout?.visibility)).toEqual(['none', 'none'])
    expect(renderChunk).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), LAYER_MAP, renderedStyle, expect.anything()
    )
    expect(style.layers).toEqual(STYLE.layers)
  })

  it('flat mode renders one flat pass over all chunks in row-major order', async () => {
    const { renderer, calls } = createFakeRenderer()
    const onProgress = vi.fn()

    await runExport(baseOpts({ renderer, onProgress }))

    const plan = planChunks(BASE_BOUNDS, 4096)
    expect(calls).toHaveLength(plan.chunks.length)
    expect(calls.every((call) => call.pass.type === 'flat')).toBe(true)
    expect(calls.map((call) => `${call.col},${call.row}`)).toEqual(
      plan.chunks.map((chunk) => `${chunk.col},${chunk.row}`)
    )
    expect(fakeApi.beginExport).toHaveBeenCalledTimes(1)
    expect(fakeApi.beginExport.mock.calls[0][0]).toMatchObject({
      mode: 'flat',
      container: 'png-folder',
      cols: plan.cols,
      rows: plan.rows,
      chunkPx: plan.chunkPx,
      actualWidth: plan.actualWidth,
      actualHeight: plan.actualHeight,
      outWidth: plan.actualWidth,
      outHeight: plan.actualHeight,
      outPath: 'C:/out/map.png',
      groups: [],
    })
    expect(fakeApi.sendChunk.mock.calls.map((call) => call[0])).toEqual(
      plan.chunks.map(() => 'Flat')
    )
    expect(fakeApi.sendChunk.mock.calls[0][3]).toBeInstanceOf(ArrayBuffer)
    expect(fakeApi.finishExport).toHaveBeenCalledTimes(1)
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
    expect(onProgress.mock.calls).toEqual(
      Array.from({ length: plan.chunks.length + 1 }, (_, index) => [index, plan.chunks.length])
    )
  })

  it('layered mode renders pass-major: per group bottom→top, geometry over all chunks then labels over all chunks', async () => {
    const { renderer, calls } = createFakeRenderer()
    const onProgress = vi.fn()

    await runExport(baseOpts({ renderer, onProgress, mode: 'layered', container: 'psd' }))

    const plan = planChunks(BASE_BOUNDS, 4096)
    const chunkOrder = plan.chunks.map((chunk) => `${chunk.col},${chunk.row}`)
    const expected = [
      ...chunkOrder.map((c) => `geometry:water@${c}`),
      ...chunkOrder.map((c) => `labels:water@${c}`),
      ...chunkOrder.map((c) => `geometry:road@${c}`),
      ...chunkOrder.map((c) => `labels:road@${c}`),
    ]
    expect(
      calls.map(
        (call) =>
          `${call.pass.type}:${'groupId' in call.pass ? call.pass.groupId : ''}@${call.col},${call.row}`
      )
    ).toEqual(expected)

    const total = 4 * plan.chunks.length
    expect(onProgress.mock.calls[0]).toEqual([0, total])
    expect(onProgress.mock.calls[onProgress.mock.calls.length - 1]).toEqual([total, total])
    expect(onProgress).toHaveBeenCalledTimes(total + 1)

    expect(fakeApi.sendChunk.mock.calls.map((call) => call[0])).toEqual([
      ...chunkOrder.map(() => 'Water'),
      ...chunkOrder.map(() => 'Water labels'),
      ...chunkOrder.map(() => 'Road'),
      ...chunkOrder.map(() => 'Road labels'),
    ])
    expect(fakeApi.beginExport.mock.calls[0][0]).toMatchObject({
      mode: 'layered',
      container: 'psd',
      groups: [
        { id: 'water', label: 'Water' },
        { id: 'water', label: 'Water labels' },
        { id: 'road', label: 'Road' },
        { id: 'road', label: 'Road labels' },
      ],
    })
    expect(fakeApi.finishExport).toHaveBeenCalledTimes(1)
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
  })

  it('sends no chunks and still finishes when layered export has no visible groups', async () => {
    const { renderer, calls } = createFakeRenderer()
    const emptyLayerMap: LayerMap = {}

    await runExport(baseOpts({ renderer, mode: 'layered', layerMap: emptyLayerMap }))

    expect(calls).toHaveLength(0)
    expect(fakeApi.beginExport).toHaveBeenCalledTimes(1)
    expect(fakeApi.beginExport.mock.calls[0][0]).toMatchObject({ groups: [] })
    expect(fakeApi.sendChunk).not.toHaveBeenCalled()
    expect(fakeApi.finishExport).toHaveBeenCalledTimes(1)
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
  })

  it('aborts between chunks, destroys the renderer, and never finishes', async () => {
    const { renderer, calls, renderChunk } = createFakeRenderer()
    const controller = new AbortController()
    let rendered = 0
    ;(renderChunk as Mock).mockImplementation(
      async (_plan: ChunkPlan, chunk: Chunk, pass: PassKind): Promise<ExportChunkImage> => {
        rendered += 1
        if (rendered === 2) controller.abort()
        calls.push({ pass, col: chunk.col, row: chunk.row })
        return { col: chunk.col, row: chunk.row, png: new ArrayBuffer(8) }
      }
    )

    await expect(
      runExport(baseOpts({ renderer, signal: controller.signal }))
    ).rejects.toThrow(/cancel/i)

    expect(calls).toHaveLength(2)
    expect(fakeApi.sendChunk).toHaveBeenCalledTimes(2)
    expect(fakeApi.finishExport).not.toHaveBeenCalled()
    expect(fakeApi.cancelExport).not.toHaveBeenCalled()
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
  })

  it('rejects without beginning or rendering when the signal is already aborted', async () => {
    const { renderer } = createFakeRenderer()
    const controller = new AbortController()
    controller.abort()

    await expect(
      runExport(baseOpts({ renderer, signal: controller.signal }))
    ).rejects.toThrow(/cancel/i)

    expect(fakeApi.beginExport).not.toHaveBeenCalled()
    expect(fakeApi.cancelExport).not.toHaveBeenCalled()
    expect(renderer.renderChunk).not.toHaveBeenCalled()
    expect(fakeApi.finishExport).not.toHaveBeenCalled()
  })

  it('cancels the dangling main-side session when rendering fails mid-export', async () => {
    const { renderer, renderChunk } = createFakeRenderer()
    ;(renderChunk as Mock).mockRejectedValue(new Error('render exploded'))

    await expect(runExport(baseOpts({ renderer }))).rejects.toThrow(/render exploded/)

    expect(fakeApi.beginExport).toHaveBeenCalledTimes(1)
    expect(fakeApi.cancelExport).toHaveBeenCalledTimes(1)
    expect(fakeApi.finishExport).not.toHaveBeenCalled()
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
  })

  it('cancels the main-side session when finishExport rejects without a main error event', async () => {
    const { renderer } = createFakeRenderer()
    fakeApi.finishExport.mockRejectedValueOnce(new Error('unexpected main failure'))

    await expect(runExport(baseOpts({ renderer }))).rejects.toThrow(/unexpected main failure/)

    expect(fakeApi.cancelExport).toHaveBeenCalledTimes(1)
    expect(renderer.destroy).toHaveBeenCalledTimes(1)
  })

  it('maps the attribution flag to the standard string or null in the export spec', async () => {
    const { renderer } = createFakeRenderer()

    await runExport(baseOpts({ renderer, attribution: true }))
    expect(fakeApi.beginExport.mock.calls[0][0]).toMatchObject({
      attribution: '© OpenStreetMap contributors',
    })

    await runExport(baseOpts({ renderer, attribution: false }))
    expect(fakeApi.beginExport.mock.calls[1][0]).toMatchObject({ attribution: null })
  })

  it('streams the real pass sequence through a real ExportSession into a complete layered PSD', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'map-maker-engine-'))
    try {
      const outPath = join(dir, 'map.psd')
      const colors: Record<string, [number, number, number]> = {
        'geometry:water': [10, 30, 200],
        'labels:water': [220, 40, 50],
        'geometry:road': [15, 170, 70],
        'labels:road': [250, 205, 30],
      }
      let session: ExportSession | null = null
      const routedApi = {
        beginExport: (spec: ExportJobSpec) => {
          session = new ExportSession(spec, () => {})
        },
        sendChunk: (label: string, col: number, row: number, png: ArrayBuffer) => {
          void session?.addChunk(label, { col, row, png: Buffer.from(png) })
        },
        finishExport: async () => {
          if (!session) throw new Error('no active session')
          await session.finish()
        },
        cancelExport: () => session?.cancel(),
      }
      vi.stubGlobal('window', { api: routedApi })

      const renderer: ExportRenderer = {
        ensureStyle: async () => {},
        renderChunk: async (plan, chunk, pass) => {
          const key = `${pass.type}:${'groupId' in pass ? pass.groupId : ''}`
          const [r, g, b] = colors[key]
          const png = await sharp({
            create: {
              width: plan.chunkPx,
              height: plan.chunkPx,
              channels: 4,
              background: { r, g, b, alpha: 1 },
            },
            limitInputPixels: false,
          })
            .png()
            .toBuffer()
          return {
            col: chunk.col,
            row: chunk.row,
            png: png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer,
          }
        },
        destroy: () => {},
      }

      await runExport(
        baseOpts({
          renderer,
          mode: 'layered',
          container: 'psd',
          longEdgePx: 256,
          outPath,
          attribution: false,
        })
      )

      const psd = readPsd(await readFile(outPath), { useImageData: true })
      expect(psd.children!.map((child) => child.name)).toEqual([
        'Water',
        'Water labels',
        'Road',
        'Road labels',
      ])
      for (const child of psd.children!) {
        expect(child.imageData).toBeDefined()
        expect(child.imageData!.data.length).toBeGreaterThan(0)
      }
      const pixelOf = (name: string): [number, number, number] => {
        const child = psd.children!.find((entry) => entry.name === name)!
        const data = child.imageData!.data as Uint8Array
        const i = (Math.floor(child.imageData!.height / 2) * child.imageData!.width +
          Math.floor(child.imageData!.width / 2)) * 4
        return [data[i], data[i + 1], data[i + 2]]
      }
      expect(pixelOf('Water')).toEqual([10, 30, 200])
      expect(pixelOf('Water labels')).toEqual([220, 40, 50])
      expect(pixelOf('Road')).toEqual([15, 170, 70])
      expect(pixelOf('Road labels')).toEqual([250, 205, 30])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('wysiwyg style scaling', () => {
  it('preserves the preview style instead of multiplying zoom-dependent widths again', async () => {
    const { renderer, renderChunk } = createFakeRenderer()
    const plan = planChunks(BASE_BOUNDS, 4096)
    const cropZoom = plan.zoom - 1 // exactly one zoom level below the derived zoom
    await runExport(baseOpts({ renderer, cropZoom }))

    expect(renderChunk).toHaveBeenCalled()
    const passedStyle = (renderChunk.mock.calls[0] as unknown[])[4] as {
      layers: Array<{ id: string; paint?: Record<string, unknown>; layout?: Record<string, unknown> }>
    }
    const road = passedStyle.layers.find((l) => l.id === 'road-highway')!
    const label = passedStyle.layers.find((l) => l.id === 'road-highway-label')!
    expect(road.paint!['line-width']).toBe(2)
    expect(label.paint!['text-halo-width']).toBe(1.5)
    expect(label.layout!['text-size']).toBe(12)
    expect(passedStyle).toEqual(STYLE)
  })

  it('passes the style through unchanged when no crop zoom is known', async () => {
    const { renderer, renderChunk } = createFakeRenderer()
    await runExport(baseOpts({ renderer, cropZoom: null }))

    const passedStyle = (renderChunk.mock.calls[0] as unknown[])[4] as {
      layers: Array<{ id: string; paint?: Record<string, unknown> }>
    }
    const road = passedStyle.layers.find((l) => l.id === 'road-highway')!
    expect(road.paint!['line-width']).toBe(2)
  })

  it('exportScaleFactor supports smaller outputs and treats missing zoom as 1', () => {
    expect(exportScaleFactor(14, 12)).toBe(4)
    expect(exportScaleFactor(12, 14)).toBe(0.25)
    expect(exportScaleFactor(14, null)).toBe(1)
    expect(exportScaleFactor(14, undefined)).toBe(1)
    expect(exportScaleFactor(14, NaN)).toBe(1)
  })
})

describe('drawings in exports', () => {
  function chunkCenter(plan: ChunkPlan, col: number, row: number): [number, number] {
    const chunk = plan.chunks.find((c) => c.col === col && c.row === row)!
    return [chunk.lng, chunk.lat]
  }

  it('adds one pass per visible drawing above the map groups, bottom drawing first', async () => {
    const { renderer } = createFakeRenderer()
    await runExport(baseOpts({
      mode: 'layered', renderer, drawingsAsFolder: true,
      drawings: [
        pinDrawing({ id: 'top', name: 'Top' }),
        lineDrawing({ id: 'low', name: 'Low' }),
        lineDrawing({ id: 'off', name: 'Off', hidden: true }),
      ],
    }))
    const groups = fakeApi.beginExport.mock.calls[0][0].groups
    expect(groups.slice(-2)).toEqual([
      { id: 'low', label: 'Drawing: Low', name: 'Low', folder: 'Drawings' },
      { id: 'top', label: 'Drawing: Top', name: 'Top', folder: 'Drawings' },
    ])
  })

  it('keeps labels unique when names repeat', async () => {
    const { renderer } = createFakeRenderer()
    await runExport(baseOpts({
      mode: 'layered', renderer, drawingsAsFolder: false,
      drawings: [pinDrawing({ id: 'a', name: 'Water' }), pinDrawing({ id: 'b', name: 'Water' })],
    }))
    const groups = fakeApi.beginExport.mock.calls[0][0].groups
    expect(groups.slice(-2)).toEqual([
      { id: 'b', label: 'Drawing: Water', name: 'Water' },
      { id: 'a', label: 'Drawing: Water (2)', name: 'Water' },
    ])
  })

  it('renders only the chunks a small drawing touches', async () => {
    const { renderer, calls } = createFakeRenderer()
    const plan = planChunks(BASE_BOUNDS, 8192)
    expect(plan.cols * plan.rows).toBe(16)
    await runExport(baseOpts({
      mode: 'layered', renderer, longEdgePx: 8192,
      drawings: [pinDrawing({ id: 'p', name: 'Pin', at: chunkCenter(plan, 1, 1) })],
    }))
    const drawingCalls = calls.filter(({ pass }) => pass.type === 'drawing')
    expect(drawingCalls).toEqual([{ pass: { type: 'drawing', id: 'p' }, col: 1, row: 1 }])
    expect(fakeApi.sendEmptyChunk).toHaveBeenCalledTimes(15)
    expect(fakeApi.sendEmptyChunk).toHaveBeenCalledWith('Drawing: Pin', 0, 0)
  })

  it('renders the next chunk for a pin whose big label reaches into it', async () => {
    const { renderer, calls } = createFakeRenderer()
    const plan = planChunks(BASE_BOUNDS, 8192)
    const pin = pinDrawing({ id: 'p', name: 'Pin', at: chunkCenter(plan, 1, 1), label: 'A' })
    await runExport(baseOpts({
      mode: 'layered', renderer, longEdgePx: 8192,
      drawings: [{ ...pin, style: { ...pin.style, size: 4, label: { ...pin.style.label, size: 200 } } }],
    }))
    expect(calls.filter(({ pass }) => pass.type === 'drawing')).toContainEqual({ pass: { type: 'drawing', id: 'p' }, col: 2, row: 1 })
  })

  it('lays out curved text at the zoom the export renders at', async () => {
    const { renderer } = createFakeRenderer()
    const curved = curvedTextDrawing({ id: 'c', text: 'Iran', points: [[0.01, 0.01], [0.03, 0.02]] })
    await runExport(baseOpts({ renderer, cropZoom: 9, sizeScale: 2, drawings: [curved] }))
    const [rendered] = vi.mocked(renderer.ensureStyle).mock.calls[0]
    const source = rendered.sources['map-maker-drawing:c'] as { data: { features: { geometry: { coordinates: number[] } }[] } }
    const expected = placeLetters(curved.points, curved.text, curved.style, 9, 2)
    expect(source.data.features.map((f) => f.geometry.coordinates)).toEqual(expected.map((letter) => letter.at))
  })

  it('renders the next chunk for a banner whose shadow and tape reach into it', async () => {
    const { renderer, calls } = createFakeRenderer()
    const plan = planChunks(BASE_BOUNDS, 8192)
    const half = plan.chunkPx / 2
    // The letter alone stops short of the next chunk; its tape and shadow cross into it.
    const size = (half - 64) * 0.8
    const text = textDrawing({ id: 'b', text: 'A', at: chunkCenter(plan, 1, 1) })
    await runExport(baseOpts({
      mode: 'layered', renderer, longEdgePx: 8192,
      drawings: [{ ...text, style: { ...text.style, size, haloWidth: 0, background: 'tape', shadow: { color: '#000000', opacity: 0.4, offsetX: 3, offsetY: 4, blur: 4 } } }],
    }))
    expect(calls.filter(({ pass }) => pass.type === 'drawing')).toContainEqual({ pass: { type: 'drawing', id: 'b' }, col: 2, row: 1 })
  })

  it('renders the chunk a curved text runs into past its curve', async () => {
    const { renderer, calls } = createFakeRenderer()
    const plan = planChunks(BASE_BOUNDS, 8192)
    const [lng, lat] = chunkCenter(plan, 1, 1)
    const curved = curvedTextDrawing({ id: 'c', text: 'ABCDEFGHIJ', points: [[lng, lat], [lng + 1e-6, lat]] })
    await runExport(baseOpts({
      mode: 'layered', renderer, longEdgePx: 8192,
      drawings: [{ ...curved, style: { ...curved.style, size: plan.chunkPx / 8, letterSpacing: 1 } }],
    }))
    expect(calls.filter(({ pass }) => pass.type === 'drawing')).toContainEqual({ pass: { type: 'drawing', id: 'c' }, col: 2, row: 1 })
  })

  it('keeps satellite drawings their on-screen size above the render zoom cap', async () => {
    const { renderer } = createFakeRenderer()
    createChunkRenderer.mockReturnValueOnce(renderer)
    const style = createSatelliteStyle()
    const bounds = { west: 0, south: 0, east: 0.00002, north: 0.00002 }
    const plan = planChunks(bounds, 4096)
    expect(plan.zoom).toBeGreaterThan(MAX_RENDER_ZOOM)
    const cropZoom = plan.zoom - 3
    await runExport(baseOpts({
      style, layerMap: buildLayerMapFromStyle(style), bounds, longEdgePx: 4096, cropZoom,
      drawings: [lineDrawing({ id: 'l', style: { ...lineDrawing().style, width: 3 } })],
    }))
    const { pixelRatio } = createChunkRenderer.mock.calls.at(-1)![0] as { pixelRatio: number }
    const [rendered] = vi.mocked(renderer.ensureStyle).mock.calls[0]
    const line = rendered.layers.find((layer) => layer.id.endsWith(':line') && drawingIdOf(layer) === 'l') as unknown as { paint: Record<string, number> }
    // Output pixels = style pixels × pixel ratio; on screen the line was 3 px at cropZoom.
    expect(line.paint['line-width'] * pixelRatio).toBeCloseTo(3 * 2 ** (plan.zoom - cropZoom))
  })

  it('renders both chunks for a drawing spanning a chunk edge', () => {
    const plan = planChunks(BASE_BOUNDS, 8192)
    const first = lngLatToWorldPx(plan.chunks[0].lng, plan.chunks[0].lat, plan.zoom)
    const edge = worldPxToLngLat(first.x + plan.chunkPx / 2, first.y, plan.zoom)
    const bounds: [number, number, number, number] = [edge.lng - 0.001, edge.lat, edge.lng + 0.001, edge.lat]
    const left = plan.chunks.find((c) => c.col === 0 && c.row === 0)!
    const right = plan.chunks.find((c) => c.col === 1 && c.row === 0)!
    const far = plan.chunks.find((c) => c.col === 3 && c.row === 0)!
    expect(chunkNeedsDrawing(plan, left, bounds, 0)).toBe(true)
    expect(chunkNeedsDrawing(plan, right, bounds, 0)).toBe(true)
    expect(chunkNeedsDrawing(plan, far, bounds, 0)).toBe(false)
  })

  it('flat export includes drawings in the single pass', async () => {
    const { renderer, calls } = createFakeRenderer()
    await runExport(baseOpts({ renderer, drawings: [pinDrawing({ id: 'p' })] }))
    const [style] = vi.mocked(renderer.ensureStyle).mock.calls[0]
    expect(style.layers.some((layer) => drawingIdOf(layer) === 'p')).toBe(true)
    expect(calls.every(({ pass }) => pass.type === 'flat')).toBe(true)
  })

  it('keeps satellite-only drawings the size they are on screen', async () => {
    const { renderer } = createFakeRenderer()
    const style = createSatelliteStyle()
    const plan = planChunks(BASE_BOUNDS, 4096)
    await runExport(baseOpts({
      renderer, style, layerMap: buildLayerMapFromStyle(style), cropZoom: plan.zoom - 2, sizeScale: 2,
      drawings: [lineDrawing({ id: 'l', style: { ...lineDrawing().style, width: 3 } })],
    }))
    const [rendered] = vi.mocked(renderer.ensureStyle).mock.calls[0]
    const line = rendered.layers.find((layer) => layer.id.endsWith(':line') && drawingIdOf(layer) === 'l') as { paint: Record<string, unknown> }
    expect(line.paint['line-width']).toBeCloseTo(3 * 2 * 4)
  })

  it('gives a pulse-callout pin a drawing pass margin covering its full picture width', async () => {
    const { renderer, calls } = createFakeRenderer()
    const plan = planChunks(BASE_BOUNDS, 8192)
    // Empty label: classic pin reach would be 32 * 14 = 448 (< half chunk 1024),
    // while pulseCallout layout width at size 14 exceeds half a chunk.
    const pin = pinDrawing({
      id: 'callout',
      name: 'Callout',
      at: chunkCenter(plan, 1, 1),
      label: '',
      style: { ...DEFAULT_PIN_STYLE, size: 14, marker: MARKER_DEFAULTS.pulseCallout },
    })
    expect(markerLayout(pin, 1).width).toBeGreaterThan(plan.chunkPx / 2)
    await runExport(baseOpts({
      mode: 'layered',
      renderer,
      longEdgePx: 8192,
      drawings: [pin],
    }))
    expect(calls.filter(({ pass }) => pass.type === 'drawing')).toContainEqual({
      pass: { type: 'drawing', id: 'callout' },
      col: 2,
      row: 1,
    })
  })

  it('prepares marker pictures at the export pixelRatio before the first renderChunk and reports warnings', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => recordingContext() }) as never)
    try {
      const plan = planChunks(BASE_BOUNDS, 4096)
      const cropZoom = plan.zoom - 2 // factor = 4
      const giant = pinDrawing({
        id: 'big',
        name: 'Hero Callout',
        at: chunkCenter(plan, 0, 0),
        label: 'A'.repeat(200),
        style: { ...DEFAULT_PIN_STYLE, size: 3, marker: MARKER_DEFAULTS.pulseCallout },
      })
      const id = markerImageId(giant, 1)
      let cachedBeforeFirstChunk = false
      const { renderer, renderChunk } = createFakeRenderer()
      renderChunk.mockImplementation(async (_p, chunk) => {
        if (!cachedBeforeFirstChunk) {
          cachedBeforeFirstChunk = cachedMarkerImage(id, 4) !== null
        }
        return { col: chunk.col, row: chunk.row, png: new ArrayBuffer(8) }
      })
      const warnings: string[] = []
      await runExport(baseOpts({
        renderer,
        cropZoom,
        drawings: [giant],
        onWarning: (msg) => warnings.push(msg),
      }))
      expect(cachedBeforeFirstChunk).toBe(true)
      expect(warnings).toEqual([
        'Hero Callout is drawn at reduced detail (its picture would be wider than 4096 px).',
      ])
      // Export-resolution entries must be dropped in finally after runExport finishes
      expect(cachedMarkerImage(id, 4)).toBeNull()
    } finally {
      setCanvasFactory()
      clearMarkerImageCache()
    }
  })

  it('releases export-resolution marker pictures in finally even when export fails', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => recordingContext() }) as never)
    try {
      const plan = planChunks(BASE_BOUNDS, 4096)
      const cropZoom = plan.zoom - 2 // factor = 4
      const marker = pinDrawing({
        id: 'm-fail',
        name: 'Failing Marker',
        at: chunkCenter(plan, 0, 0),
        label: 'Spot',
        style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconPill },
      })
      const id = markerImageId(marker, 1)
      const { renderer, renderChunk } = createFakeRenderer()
      renderChunk.mockRejectedValueOnce(new Error('chunk boom'))

      await expect(runExport(baseOpts({ renderer, cropZoom, drawings: [marker] }))).rejects.toThrow('chunk boom')
      expect(cachedMarkerImage(id, 4)).toBeNull()
    } finally {
      setCanvasFactory()
      clearMarkerImageCache()
    }
  })

  it('passes overscanCssPx from max drawing reach (capped at 512) and omits it when no visible drawings exist', async () => {
    const { renderer } = createFakeRenderer()
    createChunkRenderer.mockReturnValue(renderer)

    // No drawings -> no overscanCssPx (unchanged from non-drawing exports)
    await runExport(baseOpts({ drawings: [] }))
    expect(createChunkRenderer.mock.calls.at(-1)![0]).not.toHaveProperty('overscanCssPx')

    // Visible callout marker -> overscanCssPx = ceil(max(w, h) * sizeScale)
    const callout = pinDrawing({
      id: 'c1',
      label: 'Station',
      style: { ...DEFAULT_PIN_STYLE, size: 1, marker: MARKER_DEFAULTS.pulseCallout },
    })
    const layout = markerLayout(callout, 1)
    const expectedM = Math.min(512, Math.ceil(Math.max(layout.width, layout.height) * 2))
    await runExport(baseOpts({ drawings: [callout], sizeScale: 2 }))
    expect(createChunkRenderer.mock.calls.at(-1)![0]).toMatchObject({ overscanCssPx: expectedM })

    // Huge drawing -> capped at 512
    const giant = pinDrawing({
      id: 'c2',
      label: 'A'.repeat(100),
      style: { ...DEFAULT_PIN_STYLE, size: 4, marker: MARKER_DEFAULTS.pulseCallout },
    })
    await runExport(baseOpts({ drawings: [giant], sizeScale: 2 }))
    expect(createChunkRenderer.mock.calls.at(-1)![0]).toMatchObject({ overscanCssPx: 512 })
  })
})

describe('After Effects export in runExport', () => {
  const AE_STYLE = {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#f0ece0' } },
      { id: 'water-fill', type: 'fill', source: 'openmaptiles', paint: { 'fill-color': '#1191bd' } },
      { id: 'road-highway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#e892a2', 'line-width': 4 } },
      { id: 'road-pedestrian-fill', type: 'fill', source: 'openmaptiles', paint: { 'fill-color': '#cccccc' } },
      { id: 'road-highway-label', type: 'symbol', source: 'openmaptiles', paint: { 'text-color': '#333333' } },
      { id: 'place_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-size': 16 }, paint: { 'text-color': '#111111' } },
    ],
  } as unknown as StyleSpecification

  const AE_LAYER_MAP: LayerMap = {
    background: { fill: ['bg'], casing: [], labels: [] },
    water: { fill: ['water-fill'], casing: [], labels: [] },
    road: { fill: ['road-highway', 'road-pedestrian-fill'], casing: [], labels: ['road-highway-label'] },
    'road.highway': { fill: ['road-highway'], casing: [], labels: ['road-highway-label'] },
    administrative: { fill: [], casing: [], labels: ['place_city'] },
    'administrative.settlement': { fill: [], casing: [], labels: ['place_city'] },
  }

  it('masks vectorized lines, renames road non-line pass to Road (other), collects vectors/texts, and sends setAeData before finishExport', async () => {
    const stages: string[] = []
    const mockMap = {
      queryRenderedFeatures: (_g: unknown, opts?: { layers?: string[] }) => {
        const layers = new Set(opts?.layers ?? [])
        const feats = []
        if (layers.has('road-highway')) {
          feats.push({
            layer: { id: 'road-highway' },
            properties: { class: 'motorway' },
            geometry: { type: 'LineString', coordinates: [[0.1, 0.5], [0.9, 0.5]] },
          })
        }
        if (layers.has('place_city')) {
          feats.push({
            layer: { id: 'place_city' },
            properties: { name: 'Cairo' },
            geometry: { type: 'Point', coordinates: [0.5, 0.5] },
          })
        }
        return feats
      },
      querySourceFeatures: () => [
        {
          properties: { class: 'motorway', name: 'Ring Road' },
          geometry: { type: 'LineString', coordinates: [[0.1, 0.5], [0.9, 0.5]] },
        },
      ],
    }

    const { renderer, renderChunk } = createFakeRenderer()
    renderer.queryChunk = vi.fn(async () => mockMap)

    await runExport(baseOpts({
      mode: 'layered',
      container: 'after-effects',
      style: AE_STYLE,
      layerMap: AE_LAYER_MAP,
      outPath: 'C:/out/Cairo.aep',
      drawings: [pinDrawing({ id: 'p1', at: [0.5, 0.5] })],
      renderer,
      ae: {
        projectMode: 'new',
        roadGrouping: 'per-street',
        deliveryWidth: 1920,
        deliveryHeight: 1080,
        include: { roads: true, borders: false, rivers: false, rail: false, placeNames: true, locationMarkers: true, drawings: false },
        originPlace: null,
        onStage: (s) => stages.push(s),
      },
    }))

    expect(stages).toEqual(['rendering', 'collecting'])

    const beginSpec = fakeApi.beginExport.mock.calls[0][0] as ExportJobSpec
    expect(beginSpec.container).toBe('after-effects')
    // Road geometry pass renamed to Road (other) since road-pedestrian-fill remains; no drawing passes in M1
    expect(beginSpec.groups.map((g) => g.label)).toContain('Road (other)')
    expect(beginSpec.groups.some((g) => g.label.startsWith('Drawing:'))).toBe(false)

    // Render chunk received PassMaskOverrides excluding road-highway and hiding place_city text
    const lastRenderCall = renderChunk.mock.calls[0] as unknown[]
    expect(lastRenderCall[6]).toMatchObject({
      excludeDrawings: true,
    })

    // setAeData called before finishExport with collected vector road & text label
    expect(fakeApi.setAeData).toHaveBeenCalledTimes(1)
    const payload = fakeApi.setAeData.mock.calls[0][0] as {
      vectors: { name: string }[]
      texts: { text: string }[]
      overlays: unknown[]
    }
    expect(payload.vectors.some((v) => v.name === 'Highway – Ring Road')).toBe(true)
    expect(payload.texts.some((t) => t.text === 'Cairo')).toBe(true)
    expect(payload.overlays).toEqual([])
    expect(fakeApi.setAeData.mock.invocationCallOrder[0]).toBeLessThan(
      fakeApi.finishExport.mock.invocationCallOrder[0],
    )
  })

  it('exports satellite-only AE project with satellite plate and empty vector collections', async () => {
    const satStyle = createSatelliteStyle(undefined)
    const satMap = buildLayerMapFromStyle(satStyle)
    const { renderer } = createFakeRenderer()
    const queryChunk = vi.fn()
    renderer.queryChunk = queryChunk

    await runExport(baseOpts({
      mode: 'layered',
      container: 'after-effects',
      style: satStyle,
      layerMap: satMap,
      outPath: 'C:/out/Sat.aep',
      renderer,
      ae: {
        projectMode: 'add',
        roadGrouping: 'per-type',
        deliveryWidth: 1920,
        deliveryHeight: 1080,
        include: { roads: true, borders: true, rivers: true, rail: true, placeNames: true, locationMarkers: true, drawings: true },
        originPlace: null,
      },
    }))

    expect(queryChunk).not.toHaveBeenCalled()
    const payload = fakeApi.setAeData.mock.calls[0][0] as {
      vectors: unknown[]
      texts: unknown[]
      controls: unknown[]
    }
    expect(payload.vectors).toEqual([])
    expect(payload.texts).toEqual([])
    expect(payload.controls).toEqual([])
  })

  it('builds scaled AE overlays, markerAssets, and shy marker nulls when drawings=true', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => recordingContext() }) as never)
    try {
      const { renderer } = createFakeRenderer()
      const photoPin = pinDrawing({
        id: 'photo-pin',
        name: 'Citadel View',
        at: [0.5, 0.5],
        label: 'Citadel',
        style: {
          ...DEFAULT_PIN_STYLE,
          marker: {
            ...MARKER_DEFAULTS.photoCircle,
            photo: { src: 'data:image/png;base64,AAAA', zoom: 1, x: 0, y: 0 },
          },
        },
      })
      const route = lineDrawing({ id: 'route-1', name: 'Nile Walk', points: [[0.2, 0.2], [0.8, 0.8]] })
      const plan = planChunks(BASE_BOUNDS, 4096)

      await runExport(baseOpts({
        mode: 'layered',
        container: 'after-effects',
        style: STYLE,
        layerMap: LAYER_MAP,
        cropZoom: plan.zoom - 2, // factor = 4 -> drawingScale * factor = 4
        outPath: 'C:/out/Overlays.aep',
        drawings: [route, photoPin],
        renderer,
        ae: {
          projectMode: 'new',
          roadGrouping: 'per-street',
          deliveryWidth: 1920,
          deliveryHeight: 1080,
          include: {
            roads: false,
            borders: false,
            rivers: false,
            rail: false,
            placeNames: false,
            locationMarkers: true,
            drawings: true,
          },
          originPlace: { name: 'Origin', lng: 0.25, lat: 0.25 },
        },
      }))

      const payload = fakeApi.setAeData.mock.calls[0][0] as {
        overlays: { kind: string; name: string }[]
        markerAssets?: { file: string }[]
        nulls: { name: string }[]
      }
      // Drawings list is top-first ([route, photoPin]), so overlays emits bottom -> top: [photoPin, route]
      expect(payload.overlays.length).toBe(2)
      expect(payload.overlays[0]).toMatchObject({ kind: 'precomp', name: 'Citadel View' })
      expect(payload.overlays[1]).toMatchObject({ kind: 'shape', name: 'Nile Walk' })
      // Stroke width reflects drawingScale * factor (1 * 4 = 4 * style.width)
      const strokeShape = payload.overlays[1] as unknown as {
        groups: { strokes?: { width: number }[] }[]
      }
      expect(strokeShape.groups[0].strokes![0].width).toBeCloseTo(route.style.width * 4, 4)

      expect(payload.markerAssets).toHaveLength(1)
      expect(payload.markerAssets![0].file).toMatch(/^images\/markers\/.*\.png$/)
      expect(payload.nulls.map((n) => n.name)).toContain('Origin – Origin')
      expect(payload.nulls.map((n) => n.name)).toContain('Citadel View')
    } finally {
      setCanvasFactory()
      clearMarkerImageCache()
    }
  })

  it('omits pin nulls when drawings=true and locationMarkers=false', async () => {
    const { renderer } = createFakeRenderer()
    const pin = pinDrawing({ id: 'p-nomarker', name: 'NoNullPin', at: [0.5, 0.5] })

    await runExport(baseOpts({
      mode: 'layered',
      container: 'after-effects',
      style: STYLE,
      layerMap: LAYER_MAP,
      outPath: 'C:/out/NoNulls.aep',
      drawings: [pin],
      renderer,
      ae: {
        projectMode: 'new',
        roadGrouping: 'per-street',
        deliveryWidth: 1920,
        deliveryHeight: 1080,
        include: {
          roads: false,
          borders: false,
          rivers: false,
          rail: false,
          placeNames: false,
          locationMarkers: false,
          drawings: true,
        },
        originPlace: { name: 'Origin', lng: 0.25, lat: 0.25 },
      },
    }))

    const payload = fakeApi.setAeData.mock.calls[0][0] as {
      overlays: { kind: string; name: string }[]
      nulls: { name: string }[]
    }
    expect(payload.overlays).toHaveLength(1)
    expect(payload.nulls).toEqual([])
  })

  it('omits overlays, markerAssets, and pin nulls when drawings=false', async () => {
    const { renderer } = createFakeRenderer()
    const pin = pinDrawing({ id: 'p-off', name: 'HiddenPin', at: [0.5, 0.5] })
    const route = lineDrawing({ id: 'l-off', name: 'HiddenLine', points: [[0.2, 0.2], [0.8, 0.8]] })

    await runExport(baseOpts({
      mode: 'layered',
      container: 'after-effects',
      style: STYLE,
      layerMap: LAYER_MAP,
      outPath: 'C:/out/NoDrawings.aep',
      drawings: [route, pin],
      renderer,
      ae: {
        projectMode: 'new',
        roadGrouping: 'per-street',
        deliveryWidth: 1920,
        deliveryHeight: 1080,
        include: {
          roads: false,
          borders: false,
          rivers: false,
          rail: false,
          placeNames: false,
          locationMarkers: true,
          drawings: false,
        },
        originPlace: { name: 'Origin', lng: 0.25, lat: 0.25 },
      },
    }))

    const payload = fakeApi.setAeData.mock.calls[0][0] as {
      overlays: unknown[]
      markerAssets?: unknown[]
      nulls: { name: string }[]
    }
    expect(payload.overlays).toEqual([])
    expect(payload.markerAssets ?? []).toEqual([])
    expect(payload.nulls.map((n) => n.name)).toEqual(['Origin – Origin'])
  })

  it('keeps drawings and pin nulls enabled on satellite-only AE exports', async () => {
    const satStyle = createSatelliteStyle(undefined)
    const satMap = buildLayerMapFromStyle(satStyle)
    const { renderer } = createFakeRenderer()
    const pin = pinDrawing({ id: 'sat-pin', name: 'Pyramids', at: [0.5, 0.5], label: 'Pyramids' })

    await runExport(baseOpts({
      mode: 'layered',
      container: 'after-effects',
      style: satStyle,
      layerMap: satMap,
      outPath: 'C:/out/SatDrawings.aep',
      drawings: [pin],
      renderer,
      ae: {
        projectMode: 'new',
        roadGrouping: 'per-type',
        deliveryWidth: 1920,
        deliveryHeight: 1080,
        include: {
          roads: true,
          borders: true,
          rivers: true,
          rail: true,
          placeNames: true,
          locationMarkers: true,
          drawings: true,
        },
        originPlace: null,
      },
    }))

    const payload = fakeApi.setAeData.mock.calls[0][0] as {
      vectors: unknown[]
      overlays: { kind: string; name: string }[]
      nulls: { name: string }[]
    }
    expect(payload.vectors).toEqual([])
    expect(payload.overlays).toHaveLength(1)
    expect(payload.overlays[0]).toMatchObject({ kind: 'precomp', name: 'Pyramids' })
    expect(payload.nulls.map((n) => n.name)).toEqual(['Pyramids'])
  })
})
