import type { Map as MaplibreMap } from 'maplibre-gl'
import type { PinShape } from './model'
import { MARKER_IMAGE_PREFIX, cachedMarkerImage } from '../markers/images'

export const PIN_IMAGE_IDS: Record<PinShape, string> = {
  pin: 'map-maker-pin-pin',
  dot: 'map-maker-pin-dot',
  ring: 'map-maker-pin-ring',
  square: 'map-maker-pin-square',
  star: 'map-maker-pin-star',
}

export const ARROW_IMAGE_ID = 'map-maker-arrow'

/** Shapes drawn behind label text and stretched to fit it. */
export const BACKGROUND_IMAGE_IDS = {
  tape: 'map-maker-bg-tape',
  box: 'map-maker-bg-box',
} as const

const SIZE = 64
const C = SIZE / 2

export interface DrawingImage {
  width: number
  height: number
  data: Uint8Array
}

type Coverage = (x: number, y: number) => boolean

// Five-pointed star, points up, outer radius 28 and inner radius 11.
const STAR: [number, number][] = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 === 0 ? 28 : 11
  const angle = -Math.PI / 2 + (i * Math.PI) / 5
  return [C + r * Math.cos(angle), C + r * Math.sin(angle)]
})

function inPolygon(x: number, y: number, polygon: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]
    const [xj, yj] = polygon[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// Backgrounds are 64×32: a fixed 12 px end on each side and a 40 px middle that stretches.
const BG_W = 64
const BG_H = 32
const BG_STRETCH_X: [number, number] = [12, 52]
const BG_STRETCH_Y: [number, number] = [6, 26]
// How far in the torn edge starts, per 2-row step, for the left and right ends (always within 10 px).
const TEETH_LEFT = [3, 8, 1, 6, 9, 2, 7, 4, 10, 1, 5, 8, 2, 6, 3, 9]
const TEETH_RIGHT = [7, 2, 9, 4, 1, 8, 3, 10, 5, 2, 7, 1, 9, 4, 6, 2]

const SIZED: Record<string, { width: number; height: number; covers: Coverage }> = {
  [BACKGROUND_IMAGE_IDS.tape]: {
    width: BG_W,
    height: BG_H,
    covers: (x, y) => {
      if (y < 2 || y >= BG_H - 2) return false
      const step = Math.floor(y / 2)
      return x >= TEETH_LEFT[step % 16] && x < BG_W - TEETH_RIGHT[step % 16]
    },
  },
  [BACKGROUND_IMAGE_IDS.box]: {
    width: BG_W,
    height: BG_H,
    covers: (x, y) => x >= 2 && x < BG_W - 2 && y >= 2 && y < BG_H - 2,
  },
}

/** Stretch areas for background images, so their ends keep their shape; null for other images. */
export function backgroundImageOptions(id: string): {
  stretchX: [number, number][]
  stretchY: [number, number][]
  content: [number, number, number, number]
} | null {
  if (!(id in SIZED)) return null
  return {
    stretchX: [BG_STRETCH_X],
    stretchY: [BG_STRETCH_Y],
    content: [BG_STRETCH_X[0], BG_STRETCH_Y[0], BG_STRETCH_X[1], BG_STRETCH_Y[1]],
  }
}

const SHAPES: Record<string, Coverage> = {
  [PIN_IMAGE_IDS.star]: (x, y) => inPolygon(x, y, STAR),
  [PIN_IMAGE_IDS.dot]: (x, y) => Math.hypot(x - C, y - C) <= 20,
  [PIN_IMAGE_IDS.square]: (x, y) => Math.abs(x - C) <= 20 && Math.abs(y - C) <= 20,
  [PIN_IMAGE_IDS.ring]: (x, y) => {
    const r = Math.hypot(x - C, y - C)
    return r >= 22 && r <= 30
  },
  // Teardrop: a round head with its point at the bottom centre (anchor "bottom").
  [PIN_IMAGE_IDS.pin]: (x, y) => {
    const headY = 22
    const r = 16
    if (Math.hypot(x - C, y - headY) <= r) return true
    if (y < headY || y > SIZE - 2) return false
    const halfWidth = (r * (SIZE - 2 - y)) / (SIZE - 2 - headY)
    return Math.abs(x - C) <= halfWidth
  },
  // Arrowhead pointing up (north); icon-rotate turns it to the line's bearing.
  [ARROW_IMAGE_ID]: (x, y) => {
    if (y < 8 || y > 56) return false
    const halfWidth = ((y - 8) / 48) * 24
    return Math.abs(x - C) <= halfWidth
  },
}

/** White RGBA shape with 4×4 supersampled edges, for use as an SDF-tinted icon. */
export function drawingImage(id: string): DrawingImage | null {
  const sized = SIZED[id] ?? (SHAPES[id] && { width: SIZE, height: SIZE, covers: SHAPES[id] })
  if (!sized) return null
  const { width, height, covers } = sized
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hits = 0
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          if (covers(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) hits++
        }
      }
      const offset = (y * width + x) * 4
      data[offset] = 255
      data[offset + 1] = 255
      data[offset + 2] = 255
      data[offset + 3] = Math.round((hits / 16) * 255)
    }
  }
  return { width, height, data }
}

type ImageMap = Pick<MaplibreMap, 'hasImage' | 'addImage'> & Partial<Pick<MaplibreMap, 'getPixelRatio'>>

const ALL_IMAGE_IDS = [...Object.values(PIN_IMAGE_IDS), ARROW_IMAGE_ID, ...Object.values(BACKGROUND_IMAGE_IDS)]

/**
 * Adds the given drawing images the map doesn't have yet. Images must exist before a
 * label using them is laid out: one supplied later (on styleimagemissing) stays missing
 * from that label until the map lays it out again.
 */
export function addDrawingImages(map: ImageMap, ids: readonly string[] = ALL_IMAGE_IDS): void {
  for (const id of ids) {
    if (map.hasImage(id)) continue
    if (id.startsWith(MARKER_IMAGE_PREFIX)) {
      const cached = cachedMarkerImage(id, map.getPixelRatio?.() ?? 1)
      if (cached) map.addImage(id, cached.image, { sdf: false, pixelRatio: cached.pixelRatio })
      continue
    }
    const image = drawingImage(id)
    if (image) map.addImage(id, image, { sdf: true, pixelRatio: 2, ...backgroundImageOptions(id) })
  }
}

export function registerDrawingImages(map: Pick<MaplibreMap, 'on' | 'hasImage' | 'addImage'> & Partial<Pick<MaplibreMap, 'getPixelRatio'>>): void {
  // A new style starts without runtime images; add them all before its labels are laid out.
  map.on('styledata', () => addDrawingImages(map))
  map.on('styleimagemissing', (event: { id: string }) => {
    addDrawingImages(map, [event.id])
  })
}
