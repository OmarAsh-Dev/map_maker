import type { Map as MaplibreMap } from 'maplibre-gl'
import type { PinShape } from './model'

export const PIN_IMAGE_IDS: Record<PinShape, string> = {
  pin: 'map-maker-pin-pin',
  dot: 'map-maker-pin-dot',
  ring: 'map-maker-pin-ring',
  square: 'map-maker-pin-square',
  star: 'map-maker-pin-star',
}

export const ARROW_IMAGE_ID = 'map-maker-arrow'

const SIZE = 64
const C = SIZE / 2

export interface DrawingImage {
  width: number
  height: number
  data: Uint8Array
}

type Coverage = (x: number, y: number) => boolean

const SHAPES: Record<string, Coverage> = {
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
  const covers = SHAPES[id]
  if (!covers) return null
  const data = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let hits = 0
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          if (covers(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) hits++
        }
      }
      const offset = (y * SIZE + x) * 4
      data[offset] = 255
      data[offset + 1] = 255
      data[offset + 2] = 255
      data[offset + 3] = Math.round((hits / 16) * 255)
    }
  }
  return { width: SIZE, height: SIZE, data }
}

export function registerDrawingImages(map: Pick<MaplibreMap, 'on' | 'hasImage' | 'addImage'>): void {
  map.on('styleimagemissing', (event: { id: string }) => {
    if (map.hasImage(event.id)) return
    const image = drawingImage(event.id)
    if (image) map.addImage(event.id, image, { sdf: true, pixelRatio: 2 })
  })
}
