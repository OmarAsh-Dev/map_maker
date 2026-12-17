import { ICONS, type IconName } from './icons'
import type { MarkerSettings, MarkerText, Shadow } from './model'
import {
  drawIconBadge,
  drawNumberedStop,
  drawPulseDot,
  measureIconBadge,
  measureNumberedStop,
  measurePulseDot,
} from './designs/badges'
import {
  drawFlag,
  drawGlassChip,
  drawIconPill,
  drawPulseCallout,
  drawSpotlight,
  measureFlag,
  measureGlassChip,
  measureIconPill,
  measurePulseCallout,
  measureSpotlight,
} from './designs/labels'
import {
  drawInfoCard,
  drawLogoBadge,
  drawPhotoCircle,
  drawPhotoPin,
  measureInfoCard,
  measureLogoBadge,
  measurePhotoCircle,
  measurePhotoPin,
} from './designs/photos'

export type MarkerContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'arcTo'
  | 'bezierCurveTo'
  | 'rect'
  | 'fill'
  | 'stroke'
  | 'clip'
  | 'fillText'
  | 'measureText'
  | 'drawImage'
  | 'translate'
  | 'scale'
  | 'setLineDash'
> & {
  fillStyle: string | CanvasGradient
  strokeStyle: string
  lineWidth: number
  font: string
  globalAlpha: number
  shadowColor: string
  shadowBlur: number
  shadowOffsetY: number
  textAlign: CanvasTextAlign
  textBaseline: CanvasTextBaseline
  letterSpacing: string
  direction: CanvasDirection
  lineCap: CanvasLineCap
  lineJoin: CanvasLineJoin
  createRadialGradient: CanvasRenderingContext2D['createRadialGradient']
}

export interface MarkerInput {
  settings: MarkerSettings
  color: string
  label: string
  size: number
  opacity: number
  stopText?: string
}

/** Logical px, already multiplied by input.size. */
export interface MarkerLayout {
  width: number
  height: number
  anchorX: number
  anchorY: number
}

export interface DrawOptions {
  scale: number
  photos: Map<string, CanvasImageSource | 'failed'>
  drawPath: (ctx: MarkerContext, d: string) => void
}

export const MAX_TEXT_PX = 480

export function cssFont(text: MarkerText, scale: number): string {
  const px = text.size * scale
  return `${text.weight === 'bold' ? 'bold ' : ''}${px}px "${text.font}"`
}

export function formatText(raw: string, text: MarkerText): string {
  return text.uppercase ? raw.toLocaleUpperCase() : raw
}

let graphemeSegmenter: Intl.Segmenter | null = null

function splitGraphemes(text: string): string[] {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return Array.from(text)
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return Array.from(graphemeSegmenter.segment(text), (s) => s.segment)
}

const FIRST_LETTER = /\p{L}/u
const RTL_LETTER = /^[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0780-\u07BF\u0860-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]$/

export function textDirection(text: string): 'rtl' | 'ltr' {
  const match = FIRST_LETTER.exec(text)
  if (!match) return 'ltr'
  return RTL_LETTER.test(match[0]) ? 'rtl' : 'ltr'
}

export function fitText(ctx: MarkerContext, text: string, maxPx: number): string {
  ctx.direction = textDirection(text)
  if (!text || ctx.measureText(text).width <= maxPx) return text
  const clusters = splitGraphemes(text)
  let lo = 0
  let hi = clusters.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(clusters.slice(0, mid).join('') + '…').width <= maxPx) lo = mid
    else hi = mid - 1
  }
  const cut = clusters.slice(0, lo).join('').trimEnd() + '…'
  return ctx.measureText(cut).width <= maxPx ? cut : ''
}

export function applyTextStyle(ctx: MarkerContext, text: MarkerText, content = '', scale = 1): void {
  ctx.font = cssFont(text, scale)
  ctx.fillStyle = text.color
  ctx.direction = textDirection(content)
  ctx.letterSpacing = `${text.letterSpacing * scale}px`
}

export function applyShadow(ctx: MarkerContext, shadow: Shadow, pixelScale: number): void {
  if (!shadow.on) {
    clearShadow(ctx)
    return
  }
  ctx.shadowColor = shadow.color
  ctx.shadowBlur = shadow.blur * pixelScale
  ctx.shadowOffsetY = shadow.offsetY * pixelScale
}

export function clearShadow(ctx: MarkerContext): void {
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 0
}

export interface Insets {
  left: number
  right: number
  top: number
  bottom: number
}

export function shadowPad(shadow: Shadow): Insets {
  if (!shadow.on) return { left: 0, right: 0, top: 0, bottom: 0 }
  const spread = Math.ceil(shadow.blur * 1.5) + 2
  return {
    left: spread,
    right: spread,
    top: spread + Math.max(0, -shadow.offsetY),
    bottom: spread + Math.max(0, shadow.offsetY),
  }
}

export function withAlpha(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha))
  const m = hex.match(/^#([0-9a-f]+)$/i)
  if (!m) return hex
  const h = m[1]
  let r = 0
  let g = 0
  let b = 0
  if (h.length === 3 || h.length === 4) {
    r = parseInt(h[0] + h[0], 16)
    g = parseInt(h[1] + h[1], 16)
    b = parseInt(h[2] + h[2], 16)
  } else if (h.length === 6 || h.length === 8) {
    r = parseInt(h.slice(0, 2), 16)
    g = parseInt(h.slice(2, 4), 16)
    b = parseInt(h.slice(4, 6), 16)
  } else {
    return hex
  }
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

export function roundedRectPath(
  ctx: MarkerContext,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.arcTo(x + w, y, x + w, y + r, r)
  ctx.lineTo(x + w, y + h - r)
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
  ctx.lineTo(x + r, y + h)
  ctx.arcTo(x, y + h, x, y + h - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

export function badgeShapePath(
  ctx: MarkerContext,
  cx: number,
  cy: number,
  radius: number,
  shape: 'circle' | 'rounded' | 'hexagon',
): void {
  if (shape === 'circle') {
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.closePath()
    return
  }
  if (shape === 'rounded') {
    roundedRectPath(ctx, cx - radius, cy - radius, radius * 2, radius * 2, radius * 0.42)
    return
  }
  ctx.beginPath()
  for (let i = 0; i < 6; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 3
    const px = cx + Math.cos(angle) * radius
    const py = cy + Math.sin(angle) * radius
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

export function drawIcon(
  ctx: MarkerContext,
  icon: IconName,
  cx: number,
  cy: number,
  size: number,
  color: string,
  drawPath: DrawOptions['drawPath'],
): void {
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(size / 24, size / 24)
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const d of ICONS[icon].svg) drawPath(ctx, d)
  ctx.restore()
}

export function drawGlow(
  ctx: MarkerContext,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  innerAlpha = 0.55,
): void {
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
  grad.addColorStop(0, withAlpha(color, innerAlpha))
  grad.addColorStop(0.5, withAlpha(color, innerAlpha * 0.35))
  grad.addColorStop(1, withAlpha(color, 0))
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.fillStyle = grad
  ctx.fill()
}

export function scaleLayout(layout: MarkerLayout, size: number): MarkerLayout {
  const s = Math.max(0.01, size)
  return {
    width: layout.width * s,
    height: layout.height * s,
    anchorX: layout.anchorX * s,
    anchorY: layout.anchorY * s,
  }
}

function unscaleLayout(layout: MarkerLayout, size: number): MarkerLayout {
  const s = Math.max(0.01, size)
  return {
    width: layout.width / s,
    height: layout.height / s,
    anchorX: layout.anchorX / s,
    anchorY: layout.anchorY / s,
  }
}

function parsePx(value: string, fallback: number): number {
  const m = value.match(/(-?\d+(?:\.\d+)?)px/)
  return m ? Number(m[1]) : fallback
}

/** Fallback measuring context for environments without a real 2D canvas (Ruling R3). */
export function fallbackMeasureContext(): MarkerContext {
  const stack: { font: string; letterSpacing: string }[] = []
  const noop = (): void => {}
  const ctx: MarkerContext = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '14px "Segoe UI"',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    letterSpacing: '0px',
    direction: 'inherit',
    lineCap: 'butt',
    lineJoin: 'miter',
    save() {
      stack.push({ font: ctx.font, letterSpacing: ctx.letterSpacing })
    },
    restore() {
      const prev = stack.pop()
      if (prev) {
        ctx.font = prev.font
        ctx.letterSpacing = prev.letterSpacing
      }
    },
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    arcTo: noop,
    bezierCurveTo: noop,
    rect: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    fillText: noop,
    drawImage: noop,
    translate: noop,
    scale: noop,
    setLineDash: noop,
    measureText(text: string): TextMetrics {
      const fontSize = parsePx(ctx.font, 14)
      const ls = parsePx(ctx.letterSpacing, 0)
      const width = Math.max(0, text.length * fontSize * 0.6 + Math.max(0, text.length - 1) * ls)
      return { width } as TextMetrics
    },
    createRadialGradient(): CanvasGradient {
      return { addColorStop: noop } as unknown as CanvasGradient
    },
  }
  return ctx
}

export function measureMarker(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  switch (input.settings.design) {
    case 'iconBadge':
      return measureIconBadge(ctx, input)
    case 'numberedStop':
      return measureNumberedStop(ctx, input)
    case 'pulseDot':
      return measurePulseDot(ctx, input)
    case 'iconPill':
      return measureIconPill(ctx, input)
    case 'pulseCallout':
      return measurePulseCallout(ctx, input)
    case 'glassChip':
      return measureGlassChip(ctx, input)
    case 'flag':
      return measureFlag(ctx, input)
    case 'spotlight':
      return measureSpotlight(ctx, input)
    case 'photoCircle':
      return measurePhotoCircle(ctx, input)
    case 'photoPin':
      return measurePhotoPin(ctx, input)
    case 'infoCard':
      return measureInfoCard(ctx, input)
    case 'logoBadge':
      return measureLogoBadge(ctx, input)
  }
}

export function drawMarker(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const size = Math.max(0.01, input.size)
  const pixelScale = opts.scale * size
  const baseLayout = unscaleLayout(layout, size)
  const scaledOpts: DrawOptions = { ...opts, scale: pixelScale }

  ctx.save()
  ctx.scale(pixelScale, pixelScale)
  ctx.globalAlpha = Math.max(0, Math.min(1, input.opacity))

  switch (input.settings.design) {
    case 'iconBadge':
      drawIconBadge(ctx, input, baseLayout, scaledOpts)
      break
    case 'numberedStop':
      drawNumberedStop(ctx, input, baseLayout, scaledOpts)
      break
    case 'pulseDot':
      drawPulseDot(ctx, input, baseLayout, scaledOpts)
      break
    case 'iconPill':
      drawIconPill(ctx, input, baseLayout, scaledOpts)
      break
    case 'pulseCallout':
      drawPulseCallout(ctx, input, baseLayout, scaledOpts)
      break
    case 'glassChip':
      drawGlassChip(ctx, input, baseLayout, scaledOpts)
      break
    case 'flag':
      drawFlag(ctx, input, baseLayout, scaledOpts)
      break
    case 'spotlight':
      drawSpotlight(ctx, input, baseLayout, scaledOpts)
      break
    case 'photoCircle':
      drawPhotoCircle(ctx, input, baseLayout, scaledOpts)
      break
    case 'photoPin':
      drawPhotoPin(ctx, input, baseLayout, scaledOpts)
      break
    case 'infoCard':
      drawInfoCard(ctx, input, baseLayout, scaledOpts)
      break
    case 'logoBadge':
      drawLogoBadge(ctx, input, baseLayout, scaledOpts)
      break
  }

  ctx.restore()
}
