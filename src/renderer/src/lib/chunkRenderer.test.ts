// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { ChunkRenderer } from './chunkRenderer'
import { lngLatToWorldPx, planChunks } from './chunkPlan'

const { maps, dropMapEvent } = vi.hoisted(() => ({ dropMapEvent: vi.fn(), maps: [] as Array<{
  options: Record<string, unknown>
  jumpTo: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
  setStyle: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  triggerRepaint: ReturnType<typeof vi.fn>
}> }))

vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  setMaxParallelImageRequests: vi.fn(),
  Map: class {
    jumpTo = vi.fn()
    remove = vi.fn()
    setStyle = vi.fn()
    triggerRepaint = vi.fn()
    setMissingStyleImageResolver = vi.fn()
    on = vi.fn()
    hasImage = vi.fn(() => false)
    addImage = vi.fn()
    off = vi.fn()
    constructor(public options: Record<string, unknown>) { maps.push(this) }
    once(event: string, cb: () => void) {
      if (!dropMapEvent(event)) queueMicrotask(cb)
    }
    getCanvas() {
      const size = Math.round(Number(this.options.pixelRatio) *
        parseFloat((this.options.container as HTMLElement).style.width))
      return { width: size, height: size, toDataURL: () => 'data:image/png;base64,AQ==' }
    }
  },
}))

const style: StyleSpecification = {
  version: 8, sources: {}, layers: [{ id: 'bg', type: 'background' }],
}

afterEach(() => {
  maps.length = 0
  dropMapEvent.mockReset()
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('preview zoom export rendering', () => {
  it('diffs styles once per pass and reuses each mask across chunks', async () => {
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    const layerMap = { background: { fill: ['bg'], casing: [], labels: [] } }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx })
    try {
      await renderer.renderChunk(plan, plan.chunks[0], { type: 'flat' }, layerMap, style)
      expect(maps[0].setStyle).not.toHaveBeenCalled()
      expect(maps[0].options.style).toMatchObject({ transition: { duration: 0, delay: 0 } })

      for (const chunk of plan.chunks.slice(0, 2)) {
        await renderer.renderChunk(plan, chunk, { type: 'geometry', groupId: 'background' }, layerMap, style)
      }
      await renderer.renderChunk(plan, plan.chunks[0], { type: 'labels', groupId: 'background' }, layerMap, style)

      expect(maps[0].setStyle).toHaveBeenCalledTimes(2)
      expect(maps[0].setStyle).toHaveBeenNthCalledWith(1, expect.objectContaining({
        transition: { duration: 0, delay: 0 },
        layers: style.layers,
      }), { diff: true })
      expect(maps[0].setStyle).toHaveBeenNthCalledWith(2, expect.objectContaining({
        layers: [{ id: 'bg', type: 'background', paint: { 'background-opacity': 0 } }],
      }), { diff: true })
      expect(maps[0].triggerRepaint).toHaveBeenCalledTimes(4)
    } finally {
      renderer.destroy()
    }
  })

  it('applies a separate mask for each drawing pass', async () => {
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx })
    const layerMap = {}
    try {
      await renderer.renderChunk(plan, plan.chunks[0], { type: 'drawing', id: 'a' }, layerMap, style)
      await renderer.renderChunk(plan, plan.chunks[0], { type: 'drawing', id: 'b' }, layerMap, style)
      expect(maps[0].setStyle).toHaveBeenCalledTimes(2)
    } finally {
      renderer.destroy()
    }
  })

  it.each([0.5, 2, 3.7])('renders at preview zoom with pixel ratio %s and aligned chunks', async (factor) => {
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    const cropZoom = plan.zoom - Math.log2(factor)
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx, pixelRatio: factor })
    try {
      for (const chunk of [plan.chunks[0], plan.chunks.at(-1)!]) {
        await renderer.renderChunk(plan, chunk, { type: 'flat' }, {}, style)
        const map = maps[0]
        expect(map.options.pixelRatio).toBeCloseTo(factor)
        const camera = map.jumpTo.mock.lastCall![0]
        expect(camera.zoom).toBeCloseTo(cropZoom, 12)
        const size = parseFloat((map.options.container as HTMLElement).style.width)
        const center = lngLatToWorldPx(camera.center[0], camera.center[1], plan.zoom)
        const wanted = lngLatToWorldPx(chunk.lng, chunk.lat, plan.zoom)
        // Cropping the top-left output square must keep the chunk's exact world bounds,
        // even when CSS dimensions must be rounded to whole pixels.
        expect(center.x - size * factor / 2).toBeCloseTo(wanted.x - plan.chunkPx / 2, 6)
        expect(center.y - size * factor / 2).toBeCloseTo(wanted.y - plan.chunkPx / 2, 6)
      }
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2048, 2048, 0, 0, 2048, 2048)
    } finally { renderer.destroy() }
    expect(maps[0].remove).toHaveBeenCalledOnce()
  })

  it.each([0.5, 1, 2, 3.7])('grows the container by 2M CSS px and crops the centre chunk with identical world bounds (factor %s)', async (factor) => {
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    const overscanCssPx = 120
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')

    const plain = new ChunkRenderer({ chunkPx: plan.chunkPx, pixelRatio: factor })
    const overscanned = new ChunkRenderer({ chunkPx: plan.chunkPx, pixelRatio: factor, overscanCssPx })
    try {
      const chunk = plan.chunks[0]
      await plain.renderChunk(plan, chunk, { type: 'flat' }, {}, style)
      const plainMap = maps[0]
      const plainSize = parseFloat((plainMap.options.container as HTMLElement).style.width)
      const plainCam = plainMap.jumpTo.mock.lastCall![0]
      const plainCenter = lngLatToWorldPx(plainCam.center[0], plainCam.center[1], plan.zoom)
      const plainLeftWorld = plainCenter.x - (plainSize * factor) / 2
      const plainTopWorld = plainCenter.y - (plainSize * factor) / 2

      drawImage.mockClear()
      await overscanned.renderChunk(plan, chunk, { type: 'flat' }, {}, style)
      const overMap = maps[1]
      const overSize = parseFloat((overMap.options.container as HTMLElement).style.width)
      expect(overSize).toBe(plainSize + 2 * overscanCssPx)
      expect(parseFloat((overMap.options.container as HTMLElement).style.height)).toBe(overSize)

      const cropPx = Math.round(overscanCssPx * factor)
      expect(drawImage).toHaveBeenCalledWith(
        expect.anything(),
        cropPx,
        cropPx,
        plan.chunkPx,
        plan.chunkPx,
        0,
        0,
        plan.chunkPx,
        plan.chunkPx,
      )

      const overCam = overMap.jumpTo.mock.lastCall![0]
      expect(overCam.zoom).toBeCloseTo(plainCam.zoom, 12)
      const overCenter = lngLatToWorldPx(overCam.center[0], overCam.center[1], plan.zoom)
      const overLeftWorld = overCenter.x - (overSize * factor) / 2 + cropPx
      const overTopWorld = overCenter.y - (overSize * factor) / 2 + cropPx
      expect(overLeftWorld).toBeCloseTo(plainLeftWorld, 6)
      expect(overTopWorld).toBeCloseTo(plainTopWorld, 6)
    } finally {
      plain.destroy()
      overscanned.destroy()
    }
  })

  it('raises MapLibre maxCanvasSize for overscanned chunks over 4096 px and caps total canvas at 8192 px', async () => {
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')

    // factor 5, overscan 512 -> cssPx = ceil(2048/5) + 1024 = 1434 -> 7170 px (> MapLibre's 4096 default)
    const mid = new ChunkRenderer({ chunkPx: plan.chunkPx, pixelRatio: 5, overscanCssPx: 512 })
    // factor 16, overscan 512 -> would be 18432 px without cap; must stay <= 8192 px
    const huge = new ChunkRenderer({ chunkPx: plan.chunkPx, pixelRatio: 16, overscanCssPx: 512 })
    try {
      await mid.renderChunk(plan, plan.chunks[0], { type: 'flat' }, {}, style)
      const midPx = Math.round(parseFloat((maps[0].options.container as HTMLElement).style.width) * 5)
      expect(midPx).toBeGreaterThan(4096)
      expect(midPx).toBeLessThanOrEqual(8192)
      expect(maps[0].options.maxCanvasSize).toEqual([midPx, midPx])

      await huge.renderChunk(plan, plan.chunks[0], { type: 'flat' }, {}, style)
      const hugePx = Math.round(parseFloat((maps[1].options.container as HTMLElement).style.width) * 16)
      expect(hugePx).toBeLessThanOrEqual(8192)
      expect(maps[1].options.maxCanvasSize).toEqual([hugePx, hugePx])
    } finally {
      mid.destroy()
      huge.destroy()
    }
  })

  it('supports queryChunk with unmasked style and passes mask overrides on renderChunk', async () => {
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 2048)
    const chunk = plan.chunks[0]
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx, pixelRatio: 2 })
    try {
      await renderer.renderChunk(
        plan,
        chunk,
        { type: 'geometry', groupId: 'road' },
        { road: { fill: ['bg'], casing: [], labels: [] } },
        style,
        undefined,
        { excludeLayerIds: new Set(['bg']) },
      )
      const queried = await renderer.queryChunk(plan, chunk, style)
      expect(queried).toBe(maps[0])
      expect(maps[0].setStyle).toHaveBeenCalledTimes(2)
      expect(maps[0].jumpTo).toHaveBeenCalledTimes(2)
    } finally {
      renderer.destroy()
    }
  })

  it.each(['load', 'idle'])('recreates the export map and retries a single %s timeout', async (event) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let dropped = false
    dropMapEvent.mockImplementation((name: string) => {
      if (name !== event || dropped) return false
      dropped = true
      return true
    })
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    const chunk = plan.chunks[0]
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx })
    try {
      const result = renderer.renderChunk(plan, chunk, { type: 'flat' }, {}, style)
        .then((image) => image, (error: unknown) => error)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(await result).toMatchObject({ col: chunk.col, row: chunk.row })
      expect(maps).toHaveLength(2)
      expect(maps[0].remove).toHaveBeenCalledOnce()
      expect(drawImage).toHaveBeenCalledOnce()
    } finally { renderer.destroy() }
  })

  it('gives up after a retry and releases both stalled maps', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    dropMapEvent.mockImplementation((event: string) => event === 'idle')
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx })
    try {
      const result = expect(renderer.renderChunk(plan, plan.chunks[0], { type: 'flat' }, {}, style))
        .rejects.toThrow("map did not fire 'idle'")
      await vi.advanceTimersByTimeAsync(120_000)
      await result
      expect(maps).toHaveLength(2)
    } finally { renderer.destroy() }
    expect(maps.every((map) => map.remove.mock.calls.length === 1)).toBe(true)
  })

  it.each(['load', 'idle'])('allows a five-minute %s wait and responds to cancellation', async (event) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    dropMapEvent.mockImplementation((name: string) => name === event)
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 8192)
    const controller = new AbortController()
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx, mapWaitTimeoutMs: 300_000 })
    const result = renderer.renderChunk(plan, plan.chunks[0], { type: 'flat' }, {}, style, controller.signal)
      .catch((error: unknown) => error)
    try {
      await vi.advanceTimersByTimeAsync(299_999)
      expect(maps).toHaveLength(1)
      expect(maps[0].remove).not.toHaveBeenCalled()
      controller.abort()
      expect(await result).toMatchObject({ message: 'Export cancelled' })
      expect(maps).toHaveLength(1)
    } finally {
      controller.abort()
      await result
      renderer.destroy()
    }
  })
})

describe('drawing images', () => {
  it('registers pin and arrow images on the export map', async () => {
    const plan = planChunks({ west: 0, east: 1, south: 0, north: 1 }, 4096)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AQ==')
    const renderer = new ChunkRenderer({ chunkPx: plan.chunkPx })
    try {
      await renderer.ensureStyle(style)
      expect(maps[0].on).toHaveBeenCalledWith('styleimagemissing', expect.any(Function))
    } finally {
      renderer.destroy()
    }
  })
})
