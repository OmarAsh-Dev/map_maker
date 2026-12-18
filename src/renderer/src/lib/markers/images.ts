import type { Drawing, PinDrawing } from '../drawings/model'
import type { MarkerSettings } from './model'
import { stopTexts } from './numbering'
import {
  drawMarker,
  fallbackMeasureContext,
  measureMarker,
  type MarkerContext,
  type MarkerInput,
  type MarkerLayout,
} from './render'

export const MARKER_IMAGE_PREFIX = 'map-maker-marker:'
export const MAX_PICTURE_PX = 4096
export const MAX_CACHE_BYTES = 256 * 1024 * 1024

export type MarkerPixelData =
  | ImageData
  | { width: number; height: number; data: Uint8ClampedArray }

export interface CachedMarkerPicture {
  image: MarkerPixelData
  pixelRatio: number
}

interface CacheEntry {
  picture: CachedMarkerPicture
  bytes: number
}

export type MarkerCanvas = {
  getContext(type: '2d'): MarkerContext | null
} & CanvasImageSource

export type CanvasFactory = (w: number, h: number) => MarkerCanvas

function isJsdom(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)
}

function defaultCanvasFactory(w: number, h: number): MarkerCanvas {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h) as unknown as MarkerCanvas
  }
  if (typeof document !== 'undefined' && !isJsdom()) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    return canvas as unknown as MarkerCanvas
  }
  return { getContext: () => null } as unknown as MarkerCanvas
}

let canvasFactory: CanvasFactory = defaultCanvasFactory
let sharedMeasureCtx: MarkerContext | null = null
let maxCacheBytes = MAX_CACHE_BYTES
let cacheBytes = 0

const pictureCache = new Map<string, CacheEntry>()
const photoCache = new Map<string, CanvasImageSource | 'failed'>()
const inFlightPhotos = new Map<string, Promise<CanvasImageSource | 'failed'>>()

export function setCanvasFactory(make?: CanvasFactory): void {
  canvasFactory = make ?? defaultCanvasFactory
  sharedMeasureCtx = null
}

/** Overrides the picture cache byte bound (intended for tests). */
export function setMaxCacheBytes(bytes = MAX_CACHE_BYTES): void {
  maxCacheBytes = Math.max(0, bytes)
}

function closePhoto(entry: CanvasImageSource | 'failed'): void {
  if (entry !== 'failed' && typeof (entry as { close?: unknown }).close === 'function') {
    ;(entry as { close: () => void }).close()
  }
}

/** Clears cached rendered marker pictures and decoded photos (intended for tests). */
export function clearMarkerImageCache(): void {
  pictureCache.clear()
  cacheBytes = 0
  maxCacheBytes = MAX_CACHE_BYTES
  for (const entry of photoCache.values()) closePhoto(entry)
  photoCache.clear()
  inFlightPhotos.clear()
}

export function getMeasureContext(): MarkerContext {
  if (sharedMeasureCtx) return sharedMeasureCtx
  const ctx = canvasFactory(1, 1).getContext('2d')
  sharedMeasureCtx = ctx ?? fallbackMeasureContext()
  return sharedMeasureCtx
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`
}

/** Dual 32-bit FNV-1a hash (16 hex chars) for stable, collision-resistant cache keys. */
function hashString(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b)
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

function markerInput(drawing: PinDrawing, sizeScale: number, stopText?: string): MarkerInput {
  return {
    settings: drawing.style.marker!,
    color: drawing.style.color,
    label: drawing.label,
    size: drawing.style.size * sizeScale,
    // Pictures are always drawn at full opacity; MapLibre icon-opacity applies drawing.style.opacity.
    opacity: 1,
    stopText,
  }
}

const settingsHashCache = new WeakMap<MarkerSettings, string>()

function settingsHash(marker: MarkerSettings | null): string {
  if (!marker) return 'classic'
  let cached = settingsHashCache.get(marker)
  if (cached === undefined) {
    cached = hashString(canonicalJson(marker))
    settingsHashCache.set(marker, cached)
  }
  return cached
}

export function markerImageId(drawing: PinDrawing, sizeScale: number, stopText?: string): string {
  const payload = canonicalJson({
    design: drawing.style.marker?.design ?? 'classic',
    settings: settingsHash(drawing.style.marker),
    color: drawing.style.color,
    label: drawing.label,
    size: drawing.style.size,
    sizeScale,
    stopText: stopText ?? null,
  })
  return MARKER_IMAGE_PREFIX + hashString(payload)
}

export function markerLayout(drawing: PinDrawing, sizeScale: number, stopText?: string): MarkerLayout {
  if (!drawing.style.marker) {
    return { width: 0, height: 0, anchorX: 0, anchorY: 0 }
  }
  return measureMarker(getMeasureContext(), markerInput(drawing, sizeScale, stopText))
}

function photoSrcOf(settings: MarkerSettings): string | null {
  switch (settings.design) {
    case 'photoCircle':
    case 'photoPin':
    case 'infoCard':
      return settings.photo?.src ?? null
    case 'logoBadge':
      return settings.image?.src ?? null
    default:
      return null
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  if (comma < 0 || !dataUrl.startsWith('data:')) throw new Error('Invalid data URL')
  const header = dataUrl.slice(5, comma)
  const payload = dataUrl.slice(comma + 1)
  const mime = header.split(';')[0] || 'application/octet-stream'
  if (header.includes(';base64')) {
    const bin = atob(payload)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: mime })
  }
  return new Blob([decodeURIComponent(payload)], { type: mime })
}

async function decodePhoto(src: string): Promise<CanvasImageSource | 'failed'> {
  const existing = photoCache.get(src)
  if (existing) return existing
  const pending = inFlightPhotos.get(src)
  if (pending) return pending

  const task = (async (): Promise<CanvasImageSource | 'failed'> => {
    try {
      if (typeof createImageBitmap !== 'function') throw new Error('No createImageBitmap')
      const blob = dataUrlToBlob(src)
      const bitmap = await createImageBitmap(blob)
      photoCache.set(src, bitmap)
      return bitmap
    } catch {
      photoCache.set(src, 'failed')
      return 'failed'
    } finally {
      inFlightPhotos.delete(src)
    }
  })()

  inFlightPhotos.set(src, task)
  return task
}

function cacheKey(id: string, pixelRatio: number): string {
  return `${id}@${pixelRatio}`
}

function deleteCacheKey(key: string): void {
  const existing = pictureCache.get(key)
  if (!existing) return
  pictureCache.delete(key)
  cacheBytes -= existing.bytes
}

function touchCache(key: string): CacheEntry | undefined {
  const entry = pictureCache.get(key)
  if (!entry) return undefined
  pictureCache.delete(key)
  pictureCache.set(key, entry)
  return entry
}

function putCache(key: string, picture: CachedMarkerPicture): void {
  if (pictureCache.has(key)) deleteCacheKey(key)
  const bytes = picture.image.width * picture.image.height * 4
  if (cacheBytes + bytes > maxCacheBytes) {
    // Drop oversized entries first before evicting normal LRU entries.
    for (const [k, entry] of [...pictureCache.entries()]) {
      if (cacheBytes + bytes <= maxCacheBytes) break
      if (entry.bytes > maxCacheBytes) deleteCacheKey(k)
    }
    while (cacheBytes + bytes > maxCacheBytes && pictureCache.size > 0) {
      const oldest = pictureCache.keys().next().value
      if (oldest === undefined) break
      deleteCacheKey(oldest)
    }
  }
  pictureCache.set(key, { picture, bytes })
  cacheBytes += bytes
}

export function evictMarkerImages(keys: Iterable<string>): void {
  for (const key of keys) deleteCacheKey(key)
}

export function pruneUnusedPhotos(drawings: Drawing[]): void {
  if (photoCache.size === 0) return
  const used = new Set<string>()
  for (const drawing of drawings) {
    if (drawing.kind === 'pin' && drawing.style.marker !== null) {
      const src = photoSrcOf(drawing.style.marker)
      if (src) used.add(src)
    }
  }
  for (const [src, entry] of [...photoCache.entries()]) {
    if (used.has(src)) continue
    photoCache.delete(src)
    closePhoto(entry)
  }
}

function defaultDrawPath(ctx: MarkerContext, d: string): void {
  if (typeof Path2D !== 'undefined') {
    ;(ctx as unknown as CanvasRenderingContext2D).stroke(new Path2D(d))
  }
}

function readPixels(ctx: MarkerContext, width: number, height: number): MarkerPixelData {
  const withImageData = ctx as MarkerContext & {
    getImageData?: (x: number, y: number, w: number, h: number) => MarkerPixelData
  }
  if (typeof withImageData.getImageData === 'function') {
    return withImageData.getImageData(0, 0, width, height)
  }
  return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

export function cachedMarkerImage(id: string, pixelRatio: number): CachedMarkerPicture | null {
  return touchCache(cacheKey(id, pixelRatio))?.picture ?? null
}

export interface PrepareMarkerOptions {
  /** Keys newly added to the cache by this prepare call (for export cleanup). */
  trackAdded?: Set<string>
}

export async function prepareMarkerImages(
  drawings: Drawing[],
  sizeScale: number,
  pixelRatio: number,
  options?: PrepareMarkerOptions,
): Promise<string[]> {
  const warnings: string[] = []
  pruneUnusedPhotos(drawings)
  const stops = stopTexts(drawings)
  const visibleMarkers = drawings.filter(
    (d): d is PinDrawing => !d.hidden && d.kind === 'pin' && d.style.marker !== null,
  )
  if (visibleMarkers.length === 0) return warnings

  // Decode each unique photo src once.
  const srcs = new Set<string>()
  for (const drawing of visibleMarkers) {
    const src = photoSrcOf(drawing.style.marker!)
    if (src) srcs.add(src)
  }
  if (srcs.size > 0) {
    await Promise.all([...srcs].map(decodePhoto))
  }

  for (const drawing of visibleMarkers) {
    try {
      const stopText = stops.get(drawing.id)
      const id = markerImageId(drawing, sizeScale, stopText)
      const layout = markerLayout(drawing, sizeScale, stopText)
      const rawW = Math.max(1, Math.ceil(layout.width * pixelRatio))
      const rawH = Math.max(1, Math.ceil(layout.height * pixelRatio))

      let actualRatio = pixelRatio
      if (rawW > MAX_PICTURE_PX || rawH > MAX_PICTURE_PX) {
        const maxDim = Math.max(layout.width, layout.height)
        actualRatio = maxDim > 0 ? Math.floor((MAX_PICTURE_PX / maxDim) * 1e6) / 1e6 : pixelRatio
        warnings.push(
          `${drawing.name} is drawn at reduced detail (its picture would be wider than 4096 px).`,
        )
      }

      const key = cacheKey(id, pixelRatio)
      if (touchCache(key)) continue

      const width = Math.max(1, Math.min(MAX_PICTURE_PX, Math.ceil(layout.width * actualRatio)))
      const height = Math.max(1, Math.min(MAX_PICTURE_PX, Math.ceil(layout.height * actualRatio)))
      const canvas = canvasFactory(width, height)
      const ctx = canvas.getContext('2d')
      if (!ctx) continue

      drawMarker(ctx, markerInput(drawing, sizeScale, stopText), layout, {
        scale: actualRatio,
        photos: photoCache,
        drawPath: defaultDrawPath,
      })

      putCache(key, {
        image: readPixels(ctx, width, height),
        pixelRatio: actualRatio,
      })
      options?.trackAdded?.add(key)
    } catch {
      warnings.push(`${drawing.name} could not be drawn and was skipped.`)
    }
  }

  return warnings
}
