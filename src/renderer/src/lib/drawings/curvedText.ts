import type { LngLat, TextStyle } from './model'

/** A character's advance width in ems (at size 1). */
export type MeasureChar = (char: string, bold: boolean) => number

export interface PlacedLetter {
  char: string
  at: LngLat
  /** Degrees clockwise from east, on screen. */
  rotate: number
}

const FALLBACK_EM = 0.6
const widths = new Map<string, number>()
let context: CanvasRenderingContext2D | null | undefined

/** Measures letters with a canvas in a font close to Noto Sans; 0.6 em when there is no canvas. */
export const defaultMeasure: MeasureChar = (char, bold) => {
  const key = `${bold ? 'b' : 'r'}${char}`
  const known = widths.get(key)
  if (known !== undefined) return known
  if (context === undefined) {
    try {
      context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    } catch {
      context = null
    }
  }
  let width = FALLBACK_EM
  if (context) {
    context.font = `${bold ? 'bold ' : ''}100px "Noto Sans", Arial, sans-serif`
    const measured = context.measureText(char).width / 100
    if (Number.isFinite(measured) && measured > 0) width = measured
  }
  widths.set(key, width)
  return width
}

const worldSize = (zoom: number) => 512 * 2 ** zoom

function project([lng, lat]: LngLat, size: number): [number, number] {
  const sin = Math.sin((lat * Math.PI) / 180)
  const y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)
  return [((lng + 180) / 360) * size, y * size]
}

function unproject([x, y]: [number, number], size: number): LngLat {
  const lng = (x / size) * 360 - 180
  const n = Math.PI - (2 * Math.PI * y) / size
  return [lng, (Math.atan(Math.sinh(n)) * 180) / Math.PI]
}

/**
 * Places each letter of `text` along the curve, centred on the curve's middle,
 * in screen pixels at `zoom` with text sizes multiplied by `scale`.
 * Letters past either end continue along the end segment, so none are dropped.
 */
export function placeLetters(
  points: LngLat[], text: string, style: TextStyle, zoom: number, scale: number,
  measure: MeasureChar = defaultMeasure,
): PlacedLetter[] {
  const size = worldSize(zoom)
  let px = points.map((point) => project(point, size))
  // Read left to right: a curve drawn right to left is walked from its other end.
  if (px.length >= 2 && px[px.length - 1][0] < px[0][0]) px = [...px].reverse()
  const lengths = [0]
  for (let i = 1; i < px.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(px[i][0] - px[i - 1][0], px[i][1] - px[i - 1][1]))
  }
  const total = lengths[lengths.length - 1]
  if (px.length < 2 || total === 0) return []

  const chars = Array.from((style.uppercase ? text.toUpperCase() : text).replace(/\s*\n\s*/g, ' '))
  const em = style.size * scale
  const bold = style.font === 'bold'
  const widthsPx = chars.map((char) => measure(char, bold) * em)
  const spacing = style.letterSpacing * em
  const run = widthsPx.reduce((sum, width) => sum + width, 0) + spacing * Math.max(0, chars.length - 1)

  const at = (distance: number): { point: [number, number]; angle: number } => {
    let i = 1
    while (i < px.length - 1 && lengths[i] < distance) i++
    const [a, b] = [px[i - 1], px[i]]
    const segment = lengths[i] - lengths[i - 1]
    const t = segment === 0 ? 0 : (distance - lengths[i - 1]) / segment
    return {
      point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
      angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI,
    }
  }

  const letters: PlacedLetter[] = []
  let cursor = total / 2 - run / 2
  chars.forEach((char, index) => {
    const centre = cursor + widthsPx[index] / 2
    cursor += widthsPx[index] + spacing
    if (char.trim() === '') return
    const { point, angle } = at(centre)
    letters.push({ char, at: unproject(point, size), rotate: angle })
  })
  return letters
}
