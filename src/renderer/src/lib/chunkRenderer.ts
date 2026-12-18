import { Map as MaplibreMap, setWorkerUrl } from 'maplibre-gl'
import type { StyleSpecification } from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { applyPassMask } from './maskPasses'
import type { PassKind, PassMaskOverrides } from './maskPasses'
import type { Chunk, ChunkPlan } from './chunkPlan'
import { lngLatToWorldPx, worldPxToLngLat } from './chunkPlan'
import type { LayerMap } from './styleMap'
import { applyRequestCaps, MAX_RENDER_ZOOM } from './mapOptions'
import { dataUrlToArrayBuffer } from './pngDataUrl'
import { registerSpriteTint } from './spriteTint'
import { registerDrawingImages } from './drawings/images'

setWorkerUrl(maplibreWorkerUrl)

export interface ChunkImage {
  col: number
  row: number
  png: ArrayBuffer
}

export interface ChunkRendererOptions {
  chunkPx: number
  pixelRatio?: number
  overscanCssPx?: number
  mapWaitTimeoutMs?: number
}

const LOAD_TIMEOUT_MS = 60_000
const EXPORT_TRANSITION = { duration: 0, delay: 0 }
const MAX_OVERSCAN_CANVAS_PX = 8192

class MapWaitTimeoutError extends Error {}

export function waitForMapEvent(
  map: { once(event: 'load' | 'idle', cb: () => void): unknown; off(event: 'load' | 'idle', cb: () => void): unknown },
  event: 'load' | 'idle',
  signal?: AbortSignal,
  timeoutMs = LOAD_TIMEOUT_MS
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Export cancelled'))
      return
    }
    const cleanup = () => {
      clearTimeout(timer)
      map.off(event, onEvent)
      signal?.removeEventListener('abort', onAbort)
    }
    const onEvent = () => {
      cleanup()
      resolve()
    }
    const onAbort = () => {
      cleanup()
      reject(new Error('Export cancelled'))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new MapWaitTimeoutError(`ChunkRenderer: map did not fire '${event}' within ${timeoutMs}ms`))
    }, timeoutMs)
    map.once(event, onEvent)
    signal?.addEventListener('abort', onAbort)
  })
}

function cloneStyle(style: StyleSpecification): StyleSpecification {
  return JSON.parse(JSON.stringify(style)) as StyleSpecification
}

export class ChunkRenderer {
  private readonly chunkPx: number
  private readonly pixelRatio: number
  private readonly overscanCssPx: number
  private readonly cssPx: number
  private readonly mapWaitTimeoutMs: number
  private container: HTMLDivElement | null = null
  private map: MaplibreMap | null = null
  private creating: Promise<void> | null = null
  private appliedStyle: {
    base: StyleSpecification
    pass: string
    layerMap?: LayerMap
    overrides?: PassMaskOverrides
  } | null = null

  constructor(opts: ChunkRendererOptions) {
    this.chunkPx = Math.max(1, Math.round(opts.chunkPx))
    this.pixelRatio = opts.pixelRatio ?? 1
    this.mapWaitTimeoutMs = opts.mapWaitTimeoutMs ?? LOAD_TIMEOUT_MS
    // MapLibre rounds container dimensions to whole CSS pixels. Render enough
    // pixels to cover a chunk plus any overscan border (bounded to 8192 px total
    // so GPU texture limits are respected even at high export pixel ratios),
    // then crop without resampling.
    const baseCssPx = Math.ceil(this.chunkPx / this.pixelRatio)
    const maxTotalCssPx = Math.floor(MAX_OVERSCAN_CANVAS_PX / this.pixelRatio)
    const maxOverscanCssPx = Math.max(0, Math.floor((maxTotalCssPx - baseCssPx) / 2))
    this.overscanCssPx = Math.min(Math.max(0, Math.ceil(opts.overscanCssPx ?? 0)), maxOverscanCssPx)
    this.cssPx = baseCssPx + 2 * this.overscanCssPx
  }

  async ensureStyle(style: StyleSpecification, signal?: AbortSignal): Promise<void> {
    if (this.creating) {
      await this.creating
    }
    if (this.map) {
      return
    }
    this.creating = this.createMap(style, signal).catch((error: unknown) => {
      if (!(error instanceof MapWaitTimeoutError) || signal?.aborted) throw error
      return this.createMap(style, signal)
    })
    try {
      await this.creating
    } finally {
      this.creating = null
    }
  }

  private async createMap(style: StyleSpecification, signal?: AbortSignal): Promise<void> {
    const container = document.createElement('div')
    const css = container.style
    css.position = 'fixed'
    css.left = '-99999px'
    css.top = '0px'
    css.width = `${this.cssPx}px`
    css.height = `${this.cssPx}px`
    css.pointerEvents = 'none'
    document.body.appendChild(container)
    this.container = container

    const expectedPx = Math.round(this.cssPx * this.pixelRatio)
    const options = {
      container,
      style: { ...cloneStyle(style), transition: EXPORT_TRANSITION },
      pitch: 0,
      maxPitch: 0,
      maxZoom: MAX_RENDER_ZOOM,
      renderWorldCopies: false,
      attributionControl: false as const,
      pixelRatio: this.pixelRatio,
      // MapLibre defaults maxCanvasSize to [4096, 4096]; raise it when overscan expands the chunk canvas.
      ...(expectedPx > 4096 && { maxCanvasSize: [expectedPx, expectedPx] as [number, number] }),
      interactive: false,
      trackResize: false,
      fadeDuration: 0,
      preserveDrawingBuffer: true,
      canvasContextAttributes: { preserveDrawingBuffer: true }
    }
    applyRequestCaps()

    let map: MaplibreMap
    try {
      map = new MaplibreMap(options)
      registerSpriteTint(map)
      registerDrawingImages(map)
    } catch (err) {
      container.remove()
      this.container = null
      throw err
    }
    this.map = map
    try {
      await waitForMapEvent(map, 'load', signal, this.mapWaitTimeoutMs)
      this.appliedStyle = { base: style, pass: 'flat' }
    } catch (err) {
      this.destroy()
      throw err
    }
  }

  async renderChunk(
    plan: ChunkPlan,
    chunk: Chunk,
    pass: PassKind,
    layerMap: LayerMap,
    style: StyleSpecification,
    signal?: AbortSignal,
    overrides?: PassMaskOverrides,
  ): Promise<ChunkImage> {
    await this.ensureStyle(style, signal)
    try {
      return await this.renderReadyChunk(plan, chunk, pass, layerMap, style, signal, overrides)
    } catch (error) {
      if (!(error instanceof MapWaitTimeoutError) || signal?.aborted) throw error
      // Retry on a fresh offscreen map before sending any pixels for this chunk.
      this.destroy()
      await this.ensureStyle(style, signal)
      return this.renderReadyChunk(plan, chunk, pass, layerMap, style, signal, overrides)
    }
  }

  async queryChunk(
    plan: ChunkPlan,
    chunk: Chunk,
    style: StyleSpecification,
    signal?: AbortSignal,
  ): Promise<MaplibreMap> {
    await this.ensureStyle(style, signal)
    try {
      return await this.positionChunkMap(plan, chunk, { type: 'flat' }, {}, style, signal)
    } catch (error) {
      if (!(error instanceof MapWaitTimeoutError) || signal?.aborted) throw error
      this.destroy()
      await this.ensureStyle(style, signal)
      return this.positionChunkMap(plan, chunk, { type: 'flat' }, {}, style, signal)
    }
  }

  private async positionChunkMap(
    plan: ChunkPlan,
    chunk: Chunk,
    pass: PassKind,
    layerMap: LayerMap,
    style: StyleSpecification,
    signal?: AbortSignal,
    overrides?: PassMaskOverrides,
  ): Promise<MaplibreMap> {
    const map = this.map
    if (!map) {
      throw new Error('ChunkRenderer: renderer was destroyed before renderChunk completed')
    }

    const passKey = pass.type === 'flat' ? 'flat'
      : pass.type === 'drawing' ? `drawing:${pass.id}` : `${pass.type}:${pass.groupId}`
    const maskLayers = pass.type === 'flat' ? undefined : layerMap
    const applied = this.appliedStyle
    if (
      applied?.base !== style ||
      applied.pass !== passKey ||
      applied.layerMap !== maskLayers ||
      applied.overrides !== overrides
    ) {
      // Reuse loaded sources, sprites and glyphs while applying each pass mask.
      const masked = applyPassMask(style, layerMap, pass, overrides)
      map.setStyle({ ...masked, transition: EXPORT_TRANSITION }, { diff: true })
      this.appliedStyle = { base: style, pass: passKey, layerMap: maskLayers, overrides }
    }
    // Keep the preview zoom so every zoom-dependent style property, visibility
    // threshold and source detail stays the same. Pixel density supplies the
    // extra resolution; scaling widths as well would thicken roads twice.
    const zoom = plan.zoom - Math.log2(this.pixelRatio)
    const centerPx = lngLatToWorldPx(chunk.lng, chunk.lat, plan.zoom)
    const cropPx = Math.round(this.overscanCssPx * this.pixelRatio)
    const excess = this.cssPx * this.pixelRatio - this.chunkPx
    const center = worldPxToLngLat(centerPx.x + excess / 2 - cropPx, centerPx.y + excess / 2 - cropPx, plan.zoom)
    map.jumpTo({ center: [center.lng, center.lat], zoom, bearing: 0, pitch: 0 })
    const idle = waitForMapEvent(map, 'idle', signal, this.mapWaitTimeoutMs)
    map.triggerRepaint()
    await idle
    return map
  }

  private async renderReadyChunk(
    plan: ChunkPlan,
    chunk: Chunk,
    pass: PassKind,
    layerMap: LayerMap,
    style: StyleSpecification,
    signal?: AbortSignal,
    overrides?: PassMaskOverrides,
  ): Promise<ChunkImage> {
    const map = await this.positionChunkMap(plan, chunk, pass, layerMap, style, signal, overrides)
    const cropPx = Math.round(this.overscanCssPx * this.pixelRatio)

    const source = map.getCanvas()
    const expectedPx = Math.round(this.cssPx * this.pixelRatio)
    if (source.width !== expectedPx || source.height !== expectedPx) {
      throw new Error('ChunkRenderer: GPU could not render the requested export resolution')
    }
    const canvas = document.createElement('canvas')
    canvas.width = this.chunkPx
    canvas.height = this.chunkPx
    const context = canvas.getContext('2d')
    if (!context) throw new Error('ChunkRenderer: 2D canvas unavailable')
    context.drawImage(source, cropPx, cropPx, this.chunkPx, this.chunkPx, 0, 0, this.chunkPx, this.chunkPx)
    const png = dataUrlToArrayBuffer(canvas.toDataURL('image/png'))
    return { col: chunk.col, row: chunk.row, png }
  }

  destroy(): void {
    const map = this.map
    this.map = null
    this.appliedStyle = null
    if (map) {
      map.remove()
    }
    const container = this.container
    this.container = null
    if (container) {
      container.remove()
    }
  }
}
