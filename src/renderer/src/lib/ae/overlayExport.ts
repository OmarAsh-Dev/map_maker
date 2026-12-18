import type {
  AeBezierPath,
  AeDropShadowEffect,
  AeMarkerAsset,
  AeNullMarker,
  AeOverlayChildLayer,
  AeOverlayFootageLayer,
  AeOverlayItem,
  AeOverlayPrecompLayer,
  AeOverlayShapeLayer,
  AeOverlayStroke,
  AeOverlayTextLayer,
  AeRgb01,
  AeShapeGroup,
  AeShapeItem,
  AeTextBackground,
} from '../../../../main/export/aeTypes'
import { lngLatToWorldPx, type ChunkPlan, type CropBounds } from '../chunkPlan'
import { drawingBounds, metresPerDegree } from '../drawings/geometry'
import {
  displayName,
  type Dash,
  type Drawing,
  type FontWeight,
  type LngLat,
  type PinDrawing,
  type PointCurves,
  type TextShadow,
  type TextStyle,
} from '../drawings/model'
import { ICONS, type IconName } from '../markers/icons'
import { getMeasureContext, markerLayout } from '../markers/images'
import {
  INFO_CARD_THEME_COLORS,
  defaultCardOffset,
  type MarkerPhoto,
  type MarkerSettings,
  type MarkerText,
  type Shadow,
} from '../markers/model'
import { stopTexts } from '../markers/numbering'
import {
  MAX_TEXT_PX,
  applyTextStyle,
  fitText,
  formatText,
} from '../markers/render'
import { normalizeColorToHex } from '../styleMap'
import { svgPathToBeziers } from './svgPathToBeziers'

type Pt = [number, number]

export interface AeOverlayBuildOptions {
  drawings: Drawing[]
  bounds: CropBounds
  plan: ChunkPlan
  drawingScale: number
  renderEmojiPng?: (emoji: string, sizePx: number) => string | null
}

export interface AeOverlayBuildResult {
  overlays: AeOverlayItem[]
  markerAssets: AeMarkerAsset[]
  markerNulls: AeNullMarker[]
}

const KAPPA = 0.5522847498
const DATA_URL_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|svg\+xml)(?:;[^,]*)?,(.+)$/i

function isSupportedImageDataUrl(src: string | undefined | null): src is string {
  return typeof src === 'string' && DATA_URL_IMAGE_RE.test(src.trim())
}

function defaultRenderEmojiPng(emoji: string, sizePx: number): string | null {
  try {
    if (typeof document === 'undefined') return null
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return null
    const canvas = document.createElement('canvas')
    canvas.width = sizePx
    canvas.height = sizePx
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.clearRect(0, 0, sizePx, sizePx)
    ctx.font = `${Math.round(sizePx * (24 / 36))}px "Segoe UI Emoji", "Segoe UI"`
    ctx.fillStyle = '#0f172a'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(emoji, sizePx / 2, sizePx / 2)
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}

export function parseColorWithAlpha(color: string): { rgb: AeRgb01; alpha: number } {
  const trimmed = color.trim()
  const hexMatch = /^#([0-9a-f]+)$/i.exec(trimmed)
  if (hexMatch) {
    const h = hexMatch[1]
    if (h.length === 3 || h.length === 4) {
      const r = Number.parseInt(h[0] + h[0], 16) / 255
      const g = Number.parseInt(h[1] + h[1], 16) / 255
      const b = Number.parseInt(h[2] + h[2], 16) / 255
      const alpha = h.length === 4 ? Number.parseInt(h[3] + h[3], 16) / 255 : 1
      return { rgb: [round4(r), round4(g), round4(b)], alpha: round4(alpha) }
    }
    if (h.length === 6 || h.length === 8) {
      const r = Number.parseInt(h.slice(0, 2), 16) / 255
      const g = Number.parseInt(h.slice(2, 4), 16) / 255
      const b = Number.parseInt(h.slice(4, 6), 16) / 255
      const alpha = h.length === 8 ? Number.parseInt(h.slice(6, 8), 16) / 255 : 1
      return { rgb: [round4(r), round4(g), round4(b)], alpha: round4(alpha) }
    }
  }

  const rgbaMatch = /^rgba\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)$/i.exec(trimmed)
  const hslaMatch = /^hsla\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*([^)]+)\)$/i.exec(trimmed)
  const normalized = normalizeColorToHex(trimmed)
  if (normalized) {
    const r = Number.parseInt(normalized.slice(1, 3), 16) / 255
    const g = Number.parseInt(normalized.slice(3, 5), 16) / 255
    const b = Number.parseInt(normalized.slice(5, 7), 16) / 255
    let alpha = 1
    if (rgbaMatch) {
      const parsed = Number.parseFloat(rgbaMatch[4])
      if (Number.isFinite(parsed)) alpha = Math.max(0, Math.min(1, parsed))
    } else if (hslaMatch) {
      const parsed = Number.parseFloat(hslaMatch[1])
      if (Number.isFinite(parsed)) alpha = Math.max(0, Math.min(1, parsed))
    }
    return { rgb: [round4(r), round4(g), round4(b)], alpha: round4(alpha) }
  }

  return { rgb: [0, 0, 0], alpha: 1 }
}

function makeToCompPx(bounds: CropBounds, zoom: number): (lngLat: LngLat) => Pt {
  const topLeft = lngLatToWorldPx(bounds.west, bounds.north, zoom)
  return ([lng, lat]) => {
    const world = lngLatToWorldPx(lng, lat, zoom)
    return [round2(world.x - topLeft.x), round2(world.y - topLeft.y)]
  }
}

function curvesToBezierPath(
  points: LngLat[],
  curves: PointCurves | undefined,
  closed: boolean,
  toCompPx: (p: LngLat) => Pt,
): AeBezierPath {
  const vertices: Pt[] = []
  const inTangents: Pt[] = []
  const outTangents: Pt[] = []

  for (let i = 0; i < points.length; i++) {
    const v = toCompPx(points[i])
    vertices.push(v)
    const h = curves?.[i]
    if (h) {
      const hi = toCompPx(h.in)
      const ho = toCompPx(h.out)
      inTangents.push([round2(hi[0] - v[0]), round2(hi[1] - v[1])])
      outTangents.push([round2(ho[0] - v[0]), round2(ho[1] - v[1])])
    } else {
      inTangents.push([0, 0])
      outTangents.push([0, 0])
    }
  }
  return { vertices, inTangents, outTangents, closed }
}

function reverseBezierPath(path: AeBezierPath): AeBezierPath {
  const n = path.vertices.length
  const vertices = [...path.vertices].reverse()
  const inTangents: Pt[] = []
  const outTangents: Pt[] = []
  for (let i = 0; i < n; i++) {
    const src = n - 1 - i
    inTangents.push(path.outTangents?.[src] ?? [0, 0])
    outTangents.push(path.inTangents?.[src] ?? [0, 0])
  }
  return { vertices, inTangents, outTangents, closed: path.closed }
}

function computeDashArray(dash: Dash, widthPx: number): number[] | undefined {
  if (dash === 'dashed') return [round2(2 * widthPx), round2(2 * widthPx)]
  if (dash === 'dotted') return [round2(Math.max(0.1, 0.1 * widthPx)), round2(2 * widthPx)]
  return undefined
}

function endTangentPoint(
  points: LngLat[],
  curves: PointCurves | undefined,
  toCompPx: (p: LngLat) => Pt,
): { tip: Pt; angleRad: number } | null {
  if (points.length < 2) return null
  const last = points.length - 1
  const end = toCompPx(points[last])
  const inH = curves?.[last]?.in ? toCompPx(curves[last]!.in) : null
  const outH = curves?.[last - 1]?.out ? toCompPx(curves[last - 1]!.out) : null
  const prev = toCompPx(points[last - 1])

  for (const cand of [inH, outH, prev]) {
    if (!cand) continue
    const dx = end[0] - cand[0]
    const dy = end[1] - cand[1]
    if (Math.hypot(dx, dy) > 1e-4) {
      return { tip: end, angleRad: Math.atan2(dy, dx) }
    }
  }
  return null
}

function arrowheadGroup(
  tip: Pt,
  angleRad: number,
  styleWidth: number,
  drawingScale: number,
  color: AeRgb01,
  alpha: number,
): AeShapeGroup {
  const scale = Math.max(0.5, styleWidth / 3) * drawingScale * 0.5
  const halfLen = 12 * scale
  const halfBase = 12 * scale
  const cos = Math.cos(angleRad)
  const sin = Math.sin(angleRad)
  const rot = (lx: number, ly: number): Pt => [
    round2(tip[0] + lx * cos - ly * sin),
    round2(tip[1] + lx * sin + ly * cos),
  ]
  const pTip = rot(halfLen, 0)
  const pLeft = rot(-halfLen, -halfBase)
  const pRight = rot(-halfLen, halfBase)
  return {
    name: 'Arrowhead',
    shapes: [{
      kind: 'bezier',
      path: {
        vertices: [pTip, pRight, pLeft],
        inTangents: [[0, 0], [0, 0], [0, 0]],
        outTangents: [[0, 0], [0, 0], [0, 0]],
        closed: true,
      },
    }],
    fill: { color, opacity: alpha },
  }
}

function drawingFontName(weight: FontWeight): string {
  if (weight === 'bold') return 'Noto Sans Bold'
  if (weight === 'italic') return 'Noto Sans Italic'
  return 'Noto Sans Regular'
}

function markerFontName(mt: MarkerText, forceBold = false): string {
  return mt.weight === 'bold' || forceBold ? `${mt.font} Bold` : mt.font
}

function textShadowToDropShadow(shadow: TextShadow | null, scale: number): AeDropShadowEffect | undefined {
  if (!shadow) return undefined
  const { rgb, alpha } = parseColorWithAlpha(shadow.color)
  const ox = shadow.offsetX * scale
  const oy = shadow.offsetY * scale
  const distance = round2(Math.hypot(ox, oy))
  const direction = round2((((Math.atan2(ox, -oy) * 180) / Math.PI) + 360) % 360)
  return {
    color: rgb,
    opacity: round4(Math.max(0, Math.min(1, shadow.opacity * alpha))),
    direction,
    distance,
    blur: round2(shadow.blur * scale),
  }
}

function markerShadowToDropShadow(shadow: Shadow, scale: number): AeDropShadowEffect | undefined {
  if (!shadow.on) return undefined
  const { rgb, alpha } = parseColorWithAlpha(shadow.color)
  const oy = shadow.offsetY * scale
  return {
    color: rgb,
    opacity: round4(alpha),
    direction: oy >= 0 ? 180 : 0,
    distance: round2(Math.abs(oy)),
    blur: round2(shadow.blur * scale),
  }
}

function buildTextLayerFromDrawing(
  name: string,
  text: string,
  pos: Pt,
  style: TextStyle,
  fontScale: number,
  options: {
    rotatable: boolean
    pathMask?: AeBezierPath
    justify?: 'left' | 'center' | 'right'
    anchorAlign?: AeOverlayTextLayer['anchorAlign']
  } = { rotatable: true },
): AeOverlayTextLayer {
  const { rgb: textRgb, alpha: textAlpha } = parseColorWithAlpha(style.color)
  const { rgb: haloRgb } = parseColorWithAlpha(style.haloColor)
  const content = style.uppercase ? text.toLocaleUpperCase() : text
  const dropShadow = textShadowToDropShadow(style.shadow, fontScale)
  const haloWidth = style.haloWidth > 0 ? round2(style.haloWidth * fontScale) : undefined

  let backgroundBox: AeTextBackground | undefined
  if (options.rotatable && style.background !== 'none') {
    const { rgb: bgRgb, alpha: bgAlpha } = parseColorWithAlpha(style.backgroundColor)
    backgroundBox = {
      kind: style.background,
      color: bgRgb,
      padX: round2(0.6 * style.size * fontScale),
      padY: round2(0.3 * style.size * fontScale),
      opacity: round4(Math.max(0, Math.min(1, style.opacity * bgAlpha))),
      tiltDeg: style.background === 'tape' ? -1.5 : 0,
      ...(dropShadow && { shadow: dropShadow }),
    }
  }

  return {
    kind: 'text',
    name,
    text: options.pathMask ? content.replace(/\s*\n\s*/g, ' ') : content,
    x: pos[0],
    y: pos[1],
    ...(options.rotatable && style.rotation !== 0 && { rotation: style.rotation }),
    font: drawingFontName(style.font),
    size: round2(style.size * fontScale),
    color: textRgb,
    ...(haloWidth && { haloColor: haloRgb, haloWidth }),
    ...(style.letterSpacing !== 0 && { tracking: round2(style.letterSpacing * 1000) }),
    justify: options.justify ?? 'center',
    anchorAlign: options.anchorAlign ?? (options.pathMask ? 'baseline' : 'center-middle'),
    opacity: round4(Math.max(0, Math.min(1, style.opacity * textAlpha))),
    ...(options.pathMask && { pathMask: options.pathMask }),
    ...(dropShadow && { effects: { dropShadow } }),
    ...(backgroundBox && { backgroundBox }),
  }
}

function buildMarkerTextLayer(
  name: string,
  text: string,
  x: number,
  y: number,
  mt: MarkerText,
  scale: number,
  opts: {
    justify: 'left' | 'center' | 'right'
    anchorAlign: AeOverlayTextLayer['anchorAlign']
    dropShadow?: AeDropShadowEffect
    sizeOverride?: number
    forceBold?: boolean
    opacityMultiplier?: number
  },
): AeOverlayTextLayer {
  const { rgb, alpha } = parseColorWithAlpha(mt.color)
  const logicalSize = opts.sizeOverride ?? mt.size
  const tracking = mt.letterSpacing !== 0 && logicalSize > 0
    ? round2((mt.letterSpacing / logicalSize) * 1000)
    : 0
  return {
    kind: 'text',
    name,
    text,
    x: round2(x),
    y: round2(y),
    font: markerFontName(mt, opts.forceBold),
    size: round2(logicalSize * scale),
    color: rgb,
    ...(tracking !== 0 && { tracking }),
    justify: opts.justify,
    anchorAlign: opts.anchorAlign,
    opacity: round4(Math.max(0, Math.min(1, alpha * (opts.opacityMultiplier ?? 1)))),
    ...(opts.dropShadow && { effects: { dropShadow: opts.dropShadow } }),
  }
}

function measureLogicalLabel(raw: string, mt: MarkerText, trim = true): { text: string; width: number; height: number } {
  const base = trim ? raw.trim() : raw
  if (!base) return { text: '', width: 0, height: 0 }
  const ctx = getMeasureContext()
  const formatted = formatText(base, mt)
  ctx.save()
  applyTextStyle(ctx, mt, formatted)
  const fitted = fitText(ctx, formatted, MAX_TEXT_PX)
  const width = fitted ? ctx.measureText(fitted).width : 0
  ctx.restore()
  return { text: fitted, width, height: fitted ? mt.size * 1.25 : 0 }
}

function circleBezierPath(cx: number, cy: number, r: number): AeBezierPath {
  const k = round2(KAPPA * r)
  return {
    vertices: [
      [round2(cx + r), round2(cy)],
      [round2(cx), round2(cy + r)],
      [round2(cx - r), round2(cy)],
      [round2(cx), round2(cy - r)],
    ],
    inTangents: [[0, -k], [k, 0], [0, k], [-k, 0]],
    outTangents: [[0, k], [-k, 0], [0, -k], [k, 0]],
    closed: true,
  }
}

function badgeShapeItem(cx: number, cy: number, radius: number, shape: 'circle' | 'rounded' | 'hexagon'): AeShapeItem {
  if (shape === 'circle') {
    return { kind: 'ellipse', width: round2(radius * 2), height: round2(radius * 2), position: [round2(cx), round2(cy)] }
  }
  if (shape === 'rounded') {
    return {
      kind: 'rect',
      width: round2(radius * 2),
      height: round2(radius * 2),
      roundness: round2(radius * 0.42),
      position: [round2(cx), round2(cy)],
    }
  }
  const vertices: Pt[] = []
  for (let i = 0; i < 6; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 3
    vertices.push([round2(cx + Math.cos(angle) * radius), round2(cy + Math.sin(angle) * radius)])
  }
  return {
    kind: 'bezier',
    path: {
      vertices,
      inTangents: vertices.map(() => [0, 0]),
      outTangents: vertices.map(() => [0, 0]),
      closed: true,
    },
  }
}

function buildIconVectorLayer(
  name: string,
  icon: IconName,
  cx: number,
  cy: number,
  iconSizePx: number,
  colorStr: string,
): AeOverlayShapeLayer {
  const { rgb, alpha } = parseColorWithAlpha(colorStr)
  const scale = iconSizePx / 24
  const offset: Pt = [cx - iconSizePx / 2, cy - iconSizePx / 2]
  const groups: AeShapeGroup[] = []
  let subIdx = 1
  for (const d of ICONS[icon].svg) {
    for (const path of svgPathToBeziers(d, { scale, offset })) {
      groups.push({
        name: `Path ${subIdx++}`,
        shapes: [{ kind: 'bezier', path }],
        strokes: [{
          name: 'Stroke',
          color: rgb,
          width: round2(2 * scale),
          opacity: alpha,
          lineCap: 'round',
          lineJoin: 'round',
        }],
      })
    }
  }
  return { kind: 'shape', name, position: [0, 0], opacity: 1, groups }
}

function buildPillShapeItem(
  x: number,
  y: number,
  w: number,
  h: number,
  shape: 'pill' | 'box' | 'tag',
  tail: boolean,
  tagPoint: number,
  tailHalfW: number,
  tailH: number,
  scale: number,
): AeShapeItem {
  const r = shape === 'pill' ? h / 2 : 6 * scale
  if (!tail && shape !== 'tag') {
    return {
      kind: 'rect',
      width: round2(w),
      height: round2(h),
      roundness: round2(Math.min(r, w / 2, h / 2)),
      position: [round2(x + w / 2), round2(y + h / 2)],
    }
  }

  const rightBody = x + w - tagPoint
  const tx = x + (w - tagPoint) / 2
  const tailHalf = Math.min(tailHalfW, Math.max(2 * scale, (w - tagPoint - 2 * r) / 2))
  const cr = Math.max(0, Math.min(r, (rightBody - x) / 2, h / 2))
  const k = round2(KAPPA * cr)

  const vertices: Pt[] = []
  const inTangents: Pt[] = []
  const outTangents: Pt[] = []
  const pushV = (px: number, py: number, ix = 0, iy = 0, ox = 0, oy = 0) => {
    vertices.push([round2(px), round2(py)])
    inTangents.push([round2(ix), round2(iy)])
    outTangents.push([round2(ox), round2(oy)])
  }

  pushV(x + cr, y, -k, 0, 0, 0)
  if (shape === 'tag') {
    pushV(rightBody, y)
    pushV(x + w, y + h / 2)
    pushV(rightBody, y + h)
  } else {
    pushV(x + w - cr, y, 0, 0, k, 0)
    pushV(x + w, y + cr, 0, -k, 0, 0)
    pushV(x + w, y + h - cr, 0, 0, 0, k)
    pushV(x + w - cr, y + h, k, 0, 0, 0)
  }
  if (tail) {
    pushV(tx + tailHalf, y + h)
    pushV(tx, y + h + tailH)
    pushV(tx - tailHalf, y + h)
  }
  pushV(x + cr, y + h, 0, 0, -k, 0)
  pushV(x, y + h - cr, 0, k, 0, 0)
  pushV(x, y + cr, 0, 0, 0, -k)

  return { kind: 'bezier', path: { vertices, inTangents, outTangents, closed: true } }
}

function buildAreaFillAndStrokes(
  drawing: Extract<Drawing, { kind: 'polygon' | 'rectangle' | 'circle' }>,
  drawingScale: number,
): Pick<AeShapeGroup, 'fill' | 'strokes'> {
  const { style } = drawing
  const { rgb: fillRgb, alpha: fillAlpha } = parseColorWithAlpha(style.fillColor)
  const { rgb: strokeRgb, alpha: strokeAlpha } = parseColorWithAlpha(style.strokeColor)
  const widthPx = round2(style.strokeWidth * drawingScale)
  const dashes = computeDashArray(style.dash, widthPx)

  const strokes: AeOverlayStroke[] = style.strokeWidth > 0
    ? [{
        name: 'Stroke',
        color: strokeRgb,
        width: widthPx,
        opacity: strokeAlpha,
        lineCap: style.dash === 'dotted' ? 'round' : 'butt',
        lineJoin: 'round',
        ...(dashes && { dashes }),
      }]
    : []

  return {
    ...(strokes.length > 0 && { strokes }),
    ...(style.fillOpacity > 0 && {
      fill: { color: fillRgb, opacity: round4(Math.max(0, Math.min(1, style.fillOpacity * fillAlpha))) },
    }),
  }
}

function splitRouteLegs(drawing: Extract<Drawing, { kind: 'route' }>): { coords: LngLat[]; routed: boolean }[] {
  const legs: { coords: LngLat[]; routed: boolean }[] = []
  let cursor = 0
  drawing.legs.forEach((leg, index) => {
    const target = drawing.stops[index + 1]
    let end = cursor + 1
    while (
      end < drawing.path.length - 1 &&
      (drawing.path[end][0] !== target[0] || drawing.path[end][1] !== target[1])
    ) {
      end++
    }
    const coords = drawing.path.slice(cursor, end + 1)
    if (coords.length >= 2) {
      legs.push({ coords, routed: leg.routed })
    }
    cursor = end
  })
  return legs
}

function drawingIntersectsCrop(
  drawing: Drawing,
  toCompPx: (p: LngLat) => Pt,
  compW: number,
  compH: number,
  drawingScale: number,
): boolean {
  const [west, south, east, north] = drawingBounds(drawing)
  if (!Number.isFinite(west) || !Number.isFinite(east)) return false
  const tl = toCompPx([west, north])
  const br = toCompPx([east, south])
  const minX = Math.min(tl[0], br[0])
  const maxX = Math.max(tl[0], br[0])
  const minY = Math.min(tl[1], br[1])
  const maxY = Math.max(tl[1], br[1])

  let margin = 32 * drawingScale
  if (drawing.kind === 'text' || drawing.kind === 'curvedText') {
    const maxLine = Math.max(1, ...drawing.text.split('\n').map((l) => l.length))
    margin = (64 + drawing.style.size * Math.max(maxLine * (1 + Math.max(0, drawing.style.letterSpacing)), 2)) * drawingScale
  } else if (drawing.kind === 'pin') {
    if (drawing.style.marker?.design === 'spotlight') {
      margin = 64 * drawingScale
    } else if (drawing.style.marker !== null) {
      const l = markerLayout(drawing, 1)
      margin = (Math.max(l.width, l.height) + 32) * drawingScale
    } else {
      margin = (64 * Math.max(1, drawing.style.size) + (drawing.label ? drawing.label.length * drawing.style.label.size + 48 : 0)) * drawingScale
    }
  } else if (drawing.kind === 'line' || drawing.kind === 'route') {
    margin = (drawing.style.width * 6 + 32) * drawingScale
  } else {
    margin = (drawing.style.strokeWidth * 4 + 32) * drawingScale
  }

  return maxX + margin >= 0 && minX - margin <= compW && maxY + margin >= 0 && minY - margin <= compH
}

function buildClassicPinPrecomp(
  drawing: PinDrawing,
  name: string,
  compName: string,
  pos: Pt,
  drawingScale: number,
): AeOverlayPrecompLayer {
  const { style } = drawing
  const s = Math.max(0.01, style.size) * drawingScale
  const { rgb, alpha } = parseColorWithAlpha(style.color)
  const iconBox = 32 * s
  const labelText = drawing.label.trim()
  const labelFontPx = style.label.size * drawingScale
  const labelEstW = labelText ? Math.max(1, labelText.length) * labelFontPx * 0.75 + 24 * drawingScale : 0
  const labelEstH = labelText ? labelFontPx * 1.5 + 24 * drawingScale : 0

  const pad = Math.ceil(16 * s + (labelText ? Math.max(labelFontPx * 2.5, labelEstH) : 0))
  const width = Math.ceil(iconBox + pad * 2 + (style.labelPosition === 'right' ? labelEstW : Math.max(0, labelEstW - iconBox) / 2))
  const height = Math.ceil(iconBox + pad * 2 + (style.labelPosition === 'above' ? labelEstH : 0))

  const anchorX = round2(style.labelPosition === 'right' ? pad + iconBox / 2 : width / 2)
  const anchorY = round2(style.shape === 'pin' ? height - pad : height / 2)

  let shapeGroup: AeShapeGroup
  if (style.shape === 'pin') {
    const headY = 11
    const r = 8
    const tipY = 31
    const theta = Math.asin(Math.min(0.95, r / (tipY - headY)))
    const leftX = 16 - r * Math.cos(theta)
    const leftY = headY + r * Math.sin(theta)
    const rightX = 16 + r * Math.cos(theta)
    const d = `M ${leftX} ${leftY} A ${r} ${r} 0 1 1 ${rightX} ${leftY} L 16 ${tipY} Z`
    const paths = svgPathToBeziers(d, { scale: s, offset: [anchorX - 16 * s, anchorY - 31 * s] })
    shapeGroup = {
      name: 'Pin',
      shapes: paths.map((path) => ({ kind: 'bezier', path })),
      fill: { color: rgb, opacity: alpha },
    }
  } else if (style.shape === 'dot') {
    shapeGroup = {
      name: 'Dot',
      shapes: [{ kind: 'ellipse', width: round2(20 * s), height: round2(20 * s), position: [anchorX, anchorY] }],
      fill: { color: rgb, opacity: alpha },
    }
  } else if (style.shape === 'square') {
    shapeGroup = {
      name: 'Square',
      shapes: [{ kind: 'rect', width: round2(20 * s), height: round2(20 * s), position: [anchorX, anchorY] }],
      fill: { color: rgb, opacity: alpha },
    }
  } else if (style.shape === 'ring') {
    shapeGroup = {
      name: 'Ring',
      shapes: [{ kind: 'ellipse', width: round2(26 * s), height: round2(26 * s), position: [anchorX, anchorY] }],
      strokes: [{ name: 'Ring', color: rgb, width: round2(4 * s), opacity: alpha, lineCap: 'round', lineJoin: 'round' }],
    }
  } else {
    const vertices: Pt[] = []
    for (let i = 0; i < 10; i++) {
      const r = (i % 2 === 0 ? 14 : 5.5) * s
      const angle = -Math.PI / 2 + (i * Math.PI) / 5
      vertices.push([round2(anchorX + r * Math.cos(angle)), round2(anchorY + r * Math.sin(angle))])
    }
    shapeGroup = {
      name: 'Star',
      shapes: [{
        kind: 'bezier',
        path: {
          vertices,
          inTangents: vertices.map(() => [0, 0]),
          outTangents: vertices.map(() => [0, 0]),
          closed: true,
        },
      }],
      fill: { color: rgb, opacity: alpha },
    }
  }

  const layers: AeOverlayChildLayer[] = [{
    kind: 'shape',
    name: `Icon (${style.shape})`,
    position: [0, 0],
    opacity: 1,
    groups: [shapeGroup],
  }]

  if (labelText) {
    const above = style.labelPosition === 'above'
    const lx = above ? anchorX : round2(anchorX + 1.2 * style.size * labelFontPx)
    const ly = above
      ? round2(anchorY - (style.shape === 'pin' ? 2.2 : 1.2) * style.size * labelFontPx)
      : round2(anchorY + (style.shape === 'pin' ? -1 : 0) * labelFontPx)
    layers.push(buildTextLayerFromDrawing('Label', labelText, [lx, ly], style.label, drawingScale, {
      rotatable: false,
      justify: above ? 'center' : 'left',
      anchorAlign: above ? 'center-bottom' : 'left-middle',
    }))
  }

  return {
    kind: 'precomp',
    name,
    compName,
    width: Math.max(1, width),
    height: Math.max(1, height),
    anchor: [anchorX, anchorY],
    position: pos,
    opacity: round4(style.opacity),
    layers,
  }
}

function buildSpotlightOverlays(
  drawing: PinDrawing,
  name: string,
  center: Pt,
  toCompPx: (p: LngLat) => Pt,
  compW: number,
  compH: number,
  drawingScale: number,
): AeOverlayItem[] {
  const s = drawing.style.marker as Extract<MarkerSettings, { design: 'spotlight' }>
  const [mx] = metresPerDegree(drawing.at[1])
  const edge = toCompPx([drawing.at[0] + s.radiusM / mx, drawing.at[1]])
  const radiusPx = Math.max(1, round2(Math.hypot(edge[0] - center[0], edge[1] - center[1])))
  const { rgb, alpha } = parseColorWithAlpha(drawing.style.color)
  const ringWidthPx = round2(s.ringWidth * drawingScale)
  const items: AeOverlayItem[] = []

  // 1. Full-comp black dim layer with circular Subtract mask
  items.push({
    kind: 'shape',
    name: `${name} Dim`,
    position: [0, 0],
    opacity: round4(Math.max(0, Math.min(1, s.dim * drawing.style.opacity))),
    groups: [{
      name: 'Dim',
      shapes: [{ kind: 'rect', width: compW, height: compH, position: [round2(compW / 2), round2(compH / 2)] }],
      fill: { color: [0, 0, 0], opacity: 1 },
    }],
    masks: [{ path: circleBezierPath(center[0], center[1], radiusPx), mode: 'subtract' }],
  })

  // 2. Spotlight ring with Trim Paths
  items.push({
    kind: 'shape',
    name: `${name} Ring`,
    position: center,
    opacity: round4(Math.max(0, Math.min(1, drawing.style.opacity * alpha))),
    groups: [{
      name: 'Ring',
      shapes: [{ kind: 'ellipse', width: round2(radiusPx * 2), height: round2(radiusPx * 2) }],
      trim: { start: 0, end: 100, offset: 0 },
      strokes: [{
        name: 'Ring',
        color: rgb,
        width: ringWidthPx,
        lineCap: 'round',
        lineJoin: 'round',
        ...(s.ring === 'dashed' && { dashes: [round2(3 * ringWidthPx), round2(2 * ringWidthPx)] }),
      }],
    }],
  })

  // 3. Optional editable AE text layer below center
  const lbl = measureLogicalLabel(drawing.label, s.text)
  if (lbl.text) {
    const sizeScalePx = Math.max(0.01, drawing.style.size) * drawingScale
    const labelY = center[1] + (12 + (s.text.size * 1.25) / 2) * sizeScalePx
    const shadow: AeDropShadowEffect = {
      color: [0, 0, 0],
      opacity: 0.8,
      direction: 180,
      distance: round2(1 * sizeScalePx),
      blur: round2(4 * sizeScalePx),
    }
    items.push(buildMarkerTextLayer(`${name} Label`, lbl.text, center[0], labelY, s.text, sizeScalePx, {
      justify: 'center',
      anchorAlign: 'center-middle',
      dropShadow: shadow,
      opacityMultiplier: drawing.style.opacity,
    }))
  }

  return items
}

function buildTeardropBezierPath(cx: number, headY: number, tipY: number, r: number): AeBezierPath {
  const theta = Math.asin(Math.min(0.95, r / (tipY - headY)))
  const leftX = cx - r * Math.cos(theta)
  const leftY = headY + r * Math.sin(theta)
  const rightX = cx + r * Math.cos(theta)
  const arcPaths = svgPathToBeziers(`M ${leftX} ${leftY} A ${r} ${r} 0 1 1 ${rightX} ${leftY}`)
  const arc = arcPaths[0]
  const vertices = [...arc.vertices]
  const inTangents = [...(arc.inTangents ?? vertices.map(() => [0, 0] as Pt))]
  const outTangents = [...(arc.outTangents ?? vertices.map(() => [0, 0] as Pt))]

  const last = vertices.length - 1
  const c1x = cx + r * 0.72
  const c1y = headY + r * 1.15
  const c2x = cx + r * 0.18
  const c2y = tipY - 6 * (r / 26)
  outTangents[last] = [round2(c1x - vertices[last][0]), round2(c1y - vertices[last][1])]

  vertices.push([round2(cx), round2(tipY)])
  inTangents.push([round2(c2x - cx), round2(c2y - tipY)])
  const c3x = cx - r * 0.18
  const c3y = c2y
  outTangents.push([round2(c3x - cx), round2(c3y - tipY)])

  const c4x = cx - r * 0.72
  const c4y = c1y
  inTangents[0] = [round2(c4x - vertices[0][0]), round2(c4y - vertices[0][1])]

  return { vertices, inTangents, outTangents, closed: true }
}

function buildCardBubbleShape(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  tailSide: 'top' | 'right' | 'bottom' | 'left',
  tailLen: number,
  tailHalf: number,
): AeShapeItem {
  const cr = Math.max(0, Math.min(r, w / 2, h / 2))
  const k = round2(KAPPA * cr)
  const midX = x + w / 2
  const midY = y + h / 2
  const vertices: Pt[] = []
  const inTangents: Pt[] = []
  const outTangents: Pt[] = []
  const pushV = (px: number, py: number, ix = 0, iy = 0, ox = 0, oy = 0) => {
    vertices.push([round2(px), round2(py)])
    inTangents.push([round2(ix), round2(iy)])
    outTangents.push([round2(ox), round2(oy)])
  }

  pushV(x + cr, y, -k, 0, 0, 0)
  if (tailSide === 'top') {
    pushV(midX - tailHalf, y)
    pushV(midX, y - tailLen)
    pushV(midX + tailHalf, y)
  }
  pushV(x + w - cr, y, 0, 0, k, 0)
  pushV(x + w, y + cr, 0, -k, 0, 0)
  if (tailSide === 'right') {
    pushV(x + w, midY - tailHalf)
    pushV(x + w + tailLen, midY)
    pushV(x + w, midY + tailHalf)
  }
  pushV(x + w, y + h - cr, 0, 0, 0, k)
  pushV(x + w - cr, y + h, k, 0, 0, 0)
  if (tailSide === 'bottom') {
    pushV(midX + tailHalf, y + h)
    pushV(midX, y + h + tailLen)
    pushV(midX - tailHalf, y + h)
  }
  pushV(x + cr, y + h, 0, 0, -k, 0)
  pushV(x, y + h - cr, 0, k, 0, 0)
  if (tailSide === 'left') {
    pushV(x, midY + tailHalf)
    pushV(x - tailLen, midY)
    pushV(x, midY - tailHalf)
  }
  pushV(x, y + cr, 0, 0, 0, -k)

  return { kind: 'bezier', path: { vertices, inTangents, outTangents, closed: true } }
}

function buildLogoTileShapeItem(
  x: number,
  y: number,
  size: number,
  tile: 'circle' | 'rounded' | 'square',
): AeShapeItem {
  if (tile === 'circle') {
    return { kind: 'ellipse', width: round2(size), height: round2(size), position: [round2(x + size / 2), round2(y + size / 2)] }
  }
  const r = tile === 'rounded' ? Math.min(size * 0.25, size / 4) : size * (2 / 48)
  return {
    kind: 'rect',
    width: round2(size),
    height: round2(size),
    roundness: round2(r),
    position: [round2(x + size / 2), round2(y + size / 2)],
  }
}

function buildPhotoOrPlaceholderLayers(opts: {
  photo: MarkerPhoto | null
  frameX: number
  frameY: number
  frameW: number
  frameH: number
  fit: 'cover' | 'contain'
  clipName: string
  clipShapes: AeShapeItem[]
  placeholderBgShape?: AeShapeItem
  allocAssetFile: (role: string, dataUrl: string) => string
}): AeOverlayChildLayer[] {
  if (opts.photo && isSupportedImageDataUrl(opts.photo.src)) {
    const file = opts.allocAssetFile(opts.fit === 'contain' ? 'logo' : 'photo', opts.photo.src)
    const footage: AeOverlayFootageLayer = {
      kind: 'footage',
      name: opts.fit === 'contain' ? 'Logo' : 'Photo',
      file,
      opacity: 1,
      fitBox: {
        frameX: round2(opts.frameX),
        frameY: round2(opts.frameY),
        frameW: round2(opts.frameW),
        frameH: round2(opts.frameH),
        fit: opts.fit,
        zoom: Math.max(1, opts.photo.zoom),
        panX: Math.max(-1, Math.min(1, opts.photo.x)),
        panY: Math.max(-1, Math.min(1, opts.photo.y)),
      },
      clipMask: {
        name: opts.clipName,
        shapes: opts.clipShapes,
      },
    }
    return [footage]
  }

  const { rgb, alpha } = parseColorWithAlpha('#94a3b8')
  const bgShape: AeShapeItem = opts.placeholderBgShape ?? opts.clipShapes[0]
  const iconSize = Math.max(12, Math.min(opts.frameW, opts.frameH) * 0.45)
  return [
    {
      kind: 'shape',
      name: 'Placeholder',
      position: [0, 0],
      opacity: 1,
      groups: [{
        name: 'Placeholder',
        shapes: [bgShape],
        fill: { color: rgb, opacity: alpha },
      }],
    },
    buildIconVectorLayer(
      'Placeholder Icon',
      'info',
      opts.frameX + opts.frameW / 2,
      opts.frameY + opts.frameH / 2,
      iconSize,
      '#ffffff',
    ),
  ]
}

function buildDesignedMarkerPrecomp(
  drawing: PinDrawing,
  name: string,
  compName: string,
  pos: Pt,
  drawingScale: number,
  stopText: string | undefined,
  allocAssetFile: (role: string, dataUrl: string) => string,
  renderEmojiPng: (emoji: string, sizePx: number) => string | null,
): AeOverlayPrecompLayer | null {
  const marker = drawing.style.marker
  if (!marker || marker.design === 'spotlight') return null

  const baseScale = Math.max(0.01, drawing.style.size)
  const sizeScalePx = baseScale * drawingScale
  const scaled = markerLayout(drawing, 1, stopText)
  const width = Math.max(1, Math.ceil((scaled.width / baseScale) * sizeScalePx))
  const height = Math.max(1, Math.ceil((scaled.height / baseScale) * sizeScalePx))
  const ax = round2((scaled.anchorX / baseScale) * sizeScalePx)
  const ay = round2((scaled.anchorY / baseScale) * sizeScalePx)
  const { rgb: styleRgb, alpha: styleAlpha } = parseColorWithAlpha(drawing.style.color)
  const layers: AeOverlayChildLayer[] = []

  switch (marker.design) {
    case 'iconBadge': {
      const r = 18 * sizeScalePx
      const ds = markerShadowToDropShadow(marker.shadow, sizeScalePx)
      const border = parseColorWithAlpha(marker.border.color)
      layers.push({
        kind: 'shape',
        name: 'Badge',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Badge',
          shapes: [badgeShapeItem(ax, ay, r, marker.shape)],
          ...(marker.border.width > 0 && {
            strokes: [{
              name: 'Border',
              color: border.rgb,
              width: round2(marker.border.width * sizeScalePx),
              opacity: border.alpha,
              lineCap: 'round',
              lineJoin: 'round',
            }],
          }),
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
        ...(ds && { effects: { dropShadow: ds } }),
      })
      layers.push(buildIconVectorLayer('Icon', marker.icon, ax, ay, 18 * sizeScalePx, marker.iconColor))
      break
    }

    case 'numberedStop': {
      const r = 15 * sizeScalePx
      const border = 2.5 * sizeScalePx
      const ds = markerShadowToDropShadow({ on: true, color: '#00000066', blur: 6, offsetY: 2 }, sizeScalePx)
      const badgeText = stopText && stopText.length > 0 ? stopText : '?'
      layers.push({
        kind: 'shape',
        name: 'Badge',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Badge',
          shapes: [badgeShapeItem(ax, ay, r, marker.shape)],
          strokes: [{
            name: 'Border',
            color: [1, 1, 1],
            width: round2(border),
            lineCap: 'round',
            lineJoin: 'round',
          }],
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
        ...(ds && { effects: { dropShadow: ds } }),
      })
      const numSize = badgeText.length > 2 ? 10 : 13
      layers.push(buildMarkerTextLayer(
        'Number',
        badgeText,
        ax,
        ay,
        { ...marker.text, color: marker.numberColor, letterSpacing: 0 },
        sizeScalePx,
        { justify: 'center', anchorAlign: 'center-middle', sizeOverride: numSize, forceBold: true },
      ))
      const lbl = measureLogicalLabel(drawing.label, marker.text)
      if (lbl.text) {
        layers.push(buildMarkerTextLayer(
          'Label',
          lbl.text,
          ax,
          ay + (15 + 2.5 / 2 + 6) * sizeScalePx,
          marker.text,
          sizeScalePx,
          {
            justify: 'center',
            anchorAlign: 'center-top',
            dropShadow: { color: [0, 0, 0], opacity: 0.8, direction: 180, distance: round2(1 * sizeScalePx), blur: round2(4 * sizeScalePx) },
          },
        ))
      }
      break
    }

    case 'pulseDot': {
      const ringsByCount: Record<1 | 2 | 3, readonly number[]> = { 1: [16], 2: [16, 26], 3: [16, 26, 36] }
      const rings = ringsByCount[marker.rings]
      const outer = rings[rings.length - 1]
      if (marker.glow) {
        const glowR = (outer + 4) * sizeScalePx
        layers.push({
          kind: 'shape',
          name: 'Glow',
          position: [ax, ay],
          opacity: 0.45,
          groups: [{
            name: 'Glow',
            shapes: [{ kind: 'ellipse', width: round2(glowR * 2), height: round2(glowR * 2) }],
            fill: { color: styleRgb, opacity: styleAlpha },
          }],
          effects: { blur: round2(glowR * 0.7) },
        })
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i] * sizeScalePx
        const alpha = round4(0.34 - i * 0.09)
        layers.push({
          kind: 'shape',
          name: `Ring ${i + 1}`,
          position: [ax, ay],
          opacity: 1,
          groups: [{
            name: 'Ring',
            shapes: [{ kind: 'ellipse', width: round2(r * 2), height: round2(r * 2) }],
            strokes: [{
              name: 'Stroke',
              color: styleRgb,
              width: round2(1 * sizeScalePx),
              opacity: round4(Math.min(1, alpha + 0.14)),
            }],
            fill: { color: styleRgb, opacity: alpha },
          }],
        })
      }
      const dotR = 7 * sizeScalePx
      layers.push({
        kind: 'shape',
        name: 'Dot',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Dot',
          shapes: [{ kind: 'ellipse', width: round2(dotR * 2), height: round2(dotR * 2) }],
          strokes: [{ name: 'Border', color: [1, 1, 1], width: round2(2.5 * sizeScalePx) }],
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
      })
      break
    }

    case 'iconPill': {
      const padX = 12 * sizeScalePx
      const padY = 7 * sizeScalePx
      const iconSize = 16 * sizeScalePx
      const divGap = 7 * sizeScalePx
      const tagPoint = marker.shape === 'tag' ? 10 * sizeScalePx : 0
      const tailHalfW = 6 * sizeScalePx
      const tailH = 7 * sizeScalePx
      const lbl = measureLogicalLabel(drawing.label, marker.text, false)
      const textW = lbl.width * sizeScalePx
      const hasIcon = marker.icon !== null
      const hasText = lbl.text.length > 0
      const divW = hasIcon && hasText ? divGap * 2 + 1 * sizeScalePx : 0
      const contentW = (hasIcon ? iconSize : 0) + divW + textW
      const contentH = Math.max(hasIcon ? iconSize : 0, marker.text.size * 1.25 * sizeScalePx)
      const boxH = Math.max(28 * sizeScalePx, contentH + padY * 2)
      const minW = marker.tail ? boxH + 14 * sizeScalePx : boxH
      const boxW = Math.max(minW, contentW + padX * 2) + tagPoint
      const boxX = marker.tail ? ax - (boxW - tagPoint) / 2 : ax - boxW / 2
      const boxY = marker.tail ? ay - tailH - boxH : ay - boxH / 2
      const midY = boxY + boxH / 2
      const outline = parseColorWithAlpha(marker.outline.color)
      const ds = markerShadowToDropShadow({ on: true, color: '#00000066', blur: 8, offsetY: 3 }, sizeScalePx)

      layers.push({
        kind: 'shape',
        name: 'Pill',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Pill',
          shapes: [buildPillShapeItem(boxX, boxY, boxW, boxH, marker.shape, marker.tail, tagPoint, tailHalfW, tailH, sizeScalePx)],
          ...(marker.outline.width > 0 && {
            strokes: [{
              name: 'Outline',
              color: outline.rgb,
              width: round2(marker.outline.width * sizeScalePx),
              opacity: outline.alpha,
              lineCap: 'round',
              lineJoin: 'round',
            }],
          }),
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
        ...(ds && { effects: { dropShadow: ds } }),
      })

      let cursorX = boxX + padX
      if (marker.icon !== null) {
        const iconCx = hasText ? cursorX + iconSize / 2 : boxX + (boxW - tagPoint) / 2
        layers.push(buildIconVectorLayer('Icon', marker.icon, iconCx, midY, iconSize, marker.text.color))
        cursorX += iconSize
        if (hasText) {
          cursorX += divGap
          const tCol = parseColorWithAlpha(marker.text.color)
          layers.push({
            kind: 'shape',
            name: 'Divider',
            position: [0, 0],
            opacity: 1,
            groups: [{
              name: 'Divider',
              shapes: [{
                kind: 'bezier',
                path: {
                  vertices: [[round2(cursorX), round2(midY - 7 * sizeScalePx)], [round2(cursorX), round2(midY + 7 * sizeScalePx)]],
                  inTangents: [[0, 0], [0, 0]],
                  outTangents: [[0, 0], [0, 0]],
                  closed: false,
                },
              }],
              strokes: [{
                name: 'Stroke',
                color: tCol.rgb,
                width: round2(1 * sizeScalePx),
                opacity: round4(0.35 * tCol.alpha),
              }],
            }],
          })
          cursorX += 1 * sizeScalePx + divGap
        }
      }

      if (hasText) {
        layers.push(buildMarkerTextLayer('Label', lbl.text, cursorX, midY, marker.text, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      }
      break
    }

    case 'pulseCallout': {
      const outerRing = 16 * sizeScalePx
      const midRing = 7.5 * sizeScalePx
      const coreDot = 4 * sizeScalePx
      const padX = 16 * sizeScalePx
      const padY = 10 * sizeScalePx
      const arrowSize = 13 * sizeScalePx
      const arrowGap = 10 * sizeScalePx
      const haloPad = 4 * sizeScalePx
      const lbl = measureLogicalLabel(drawing.label, marker.text, false)
      const textW = lbl.width * sizeScalePx
      const arrowW = marker.arrow ? (lbl.text ? arrowGap : 0) + arrowSize : 0
      const cardW = Math.max(48 * sizeScalePx, textW + arrowW + padX * 2)
      const cardH = Math.max(34 * sizeScalePx, Math.max(marker.text.size * 1.25 * sizeScalePx, marker.arrow ? arrowSize : 0) + padY * 2)
      const off = marker.cardOffset ?? defaultCardOffset(marker.cardSide)
      const ox = off.x * sizeScalePx
      const oy = off.y * sizeScalePx
      const cx = ax + (ox > 0 ? ox : ox < 0 ? ox - cardW : -cardW / 2)
      const cy = ay + (oy > 0 ? oy : oy < 0 ? oy - cardH : -cardH / 2)

      // 1. Leader line with Trim Paths
      if (marker.leader !== 'none') {
        const attachX = Math.max(cx, Math.min(ax, cx + cardW))
        const attachY = Math.max(cy, Math.min(ay, cy + cardH))
        if (attachX !== ax || attachY !== ay) {
          const verts: Pt[] = marker.leader === 'elbow' && attachX !== ax && attachY !== ay
            ? [[ax, ay], [round2(attachX), ay], [round2(attachX), round2(attachY)]]
            : [[ax, ay], [round2(attachX), round2(attachY)]]
          layers.push({
            kind: 'shape',
            name: 'Leader',
            position: [0, 0],
            opacity: 1,
            groups: [{
              name: 'Leader',
              shapes: [{
                kind: 'bezier',
                path: {
                  vertices: verts,
                  inTangents: verts.map(() => [0, 0]),
                  outTangents: verts.map(() => [0, 0]),
                  closed: false,
                },
              }],
              trim: { start: 0, end: 100, offset: 0 },
              strokes: [{
                name: 'Leader',
                color: styleRgb,
                width: round2(2 * sizeScalePx),
                opacity: styleAlpha,
                lineCap: 'round',
                lineJoin: 'round',
              }],
            }],
          })
        }
      }

      // 2. Ringed dot at anchor
      const ringCol = parseColorWithAlpha(marker.ringColor)
      const dotCol = parseColorWithAlpha(marker.dotColor)
      if (marker.glow) {
        const gr = outerRing + 5 * sizeScalePx
        layers.push({
          kind: 'shape',
          name: 'Dot Glow',
          position: [ax, ay],
          opacity: 0.35,
          groups: [{
            name: 'Glow',
            shapes: [{ kind: 'ellipse', width: round2(gr * 2), height: round2(gr * 2) }],
            fill: { color: ringCol.rgb, opacity: ringCol.alpha },
          }],
          effects: { blur: round2(gr * 0.7) },
        })
      }
      layers.push({
        kind: 'shape',
        name: 'Outer Ring',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Outer Ring',
          shapes: [{ kind: 'ellipse', width: round2(outerRing * 2), height: round2(outerRing * 2) }],
          strokes: [{ name: 'Stroke', color: ringCol.rgb, width: round2(1 * sizeScalePx), opacity: round4(0.5 * ringCol.alpha) }],
          fill: { color: ringCol.rgb, opacity: round4(0.14 * ringCol.alpha) },
        }],
      })
      layers.push({
        kind: 'shape',
        name: 'Mid Ring',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Mid Ring',
          shapes: [{ kind: 'ellipse', width: round2(midRing * 2), height: round2(midRing * 2) }],
          fill: { color: ringCol.rgb, opacity: ringCol.alpha },
        }],
      })
      layers.push({
        kind: 'shape',
        name: 'Core Dot',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Core Dot',
          shapes: [{ kind: 'ellipse', width: round2(coreDot * 2), height: round2(coreDot * 2) }],
          fill: { color: dotCol.rgb, opacity: dotCol.alpha },
        }],
      })

      // 3. Card halo + body
      const cardRadius = Math.min(marker.radius * sizeScalePx, cardH / 2)
      if (marker.glow) {
        layers.push({
          kind: 'shape',
          name: 'Card Halo',
          position: [round2(cx + cardW / 2), round2(cy + cardH / 2)],
          opacity: 1,
          groups: [{
            name: 'Halo',
            shapes: [{
              kind: 'rect',
              width: round2(cardW + haloPad * 2),
              height: round2(cardH + haloPad * 2),
              roundness: round2(cardRadius + haloPad),
            }],
            fill: { color: ringCol.rgb, opacity: round4(0.14 * ringCol.alpha) },
          }],
        })
      }

      const cardDs = markerShadowToDropShadow({ on: true, color: '#00000073', blur: 12, offsetY: 4 }, sizeScalePx)
      layers.push({
        kind: 'shape',
        name: 'Card',
        position: [round2(cx + cardW / 2), round2(cy + cardH / 2)],
        opacity: 1,
        groups: [{
          name: 'Card',
          shapes: [{ kind: 'rect', width: round2(cardW), height: round2(cardH), roundness: round2(cardRadius) }],
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
        ...(cardDs && { effects: { dropShadow: cardDs } }),
      })

      // 4. Card label & optional diagonal arrow
      const midY = cy + cardH / 2
      let textX = cx + padX
      if (lbl.text) {
        layers.push(buildMarkerTextLayer('Label', lbl.text, textX, midY, marker.text, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
        textX += textW + arrowGap
      }
      if (marker.arrow) {
        const aLeft = lbl.text ? textX : cx + (cardW - arrowSize) / 2
        const aTop = midY - arrowSize / 2
        const aScale = arrowSize / 24
        const tCol = parseColorWithAlpha(marker.text.color)
        const arrowPaths = svgPathToBeziers('M7 17 L17 7 M9 7 L17 7 L17 15', { scale: aScale, offset: [aLeft, aTop] })
        layers.push({
          kind: 'shape',
          name: 'Arrow',
          position: [0, 0],
          opacity: 1,
          groups: arrowPaths.map((p, idx) => ({
            name: `Stroke ${idx + 1}`,
            shapes: [{ kind: 'bezier', path: p }],
            strokes: [{
              name: 'Arrow',
              color: tCol.rgb,
              width: round2(2.2 * aScale),
              opacity: tCol.alpha,
              lineCap: 'round',
              lineJoin: 'round',
            }],
          })),
        })
      }
      break
    }

    case 'glassChip': {
      const dotR = 6 * sizeScalePx
      const haloR = 11 * sizeScalePx
      const glowR = 16 * sizeScalePx
      const stemLen = 22 * sizeScalePx
      const padX = 12 * sizeScalePx
      const padY = 8 * sizeScalePx
      const lineGap = 3 * sizeScalePx
      const chipRadius = 10 * sizeScalePx
      const titleObj = measureLogicalLabel(drawing.label, marker.text, false)
      const subObj = marker.subtitle.trim().length > 0
        ? measureLogicalLabel(marker.subtitle, marker.subtext, false)
        : { text: '', width: 0, height: 0 }
      const titleH = titleObj.text ? marker.text.size * 1.25 * sizeScalePx : 0
      const subH = subObj.text ? marker.subtext.size * 1.25 * sizeScalePx : 0
      const linesH = titleH + (titleObj.text && subObj.text ? lineGap : 0) + subH
      const chipW = Math.max(48 * sizeScalePx, Math.max(titleObj.width, subObj.width) * sizeScalePx + padX * 2)
      const chipH = Math.max(30 * sizeScalePx, linesH + padY * 2)
      const chipX = ax + dotR + stemLen
      const chipY = ay - chipH / 2

      // 1. Connector stem
      layers.push({
        kind: 'shape',
        name: 'Stem',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Stem',
          shapes: [{
            kind: 'bezier',
            path: {
              vertices: [[round2(ax + dotR), ay], [round2(chipX), ay]],
              inTangents: [[0, 0], [0, 0]],
              outTangents: [[0, 0], [0, 0]],
              closed: false,
            },
          }],
          trim: { start: 0, end: 100, offset: 0 },
          strokes: [{ name: 'Stem', color: [1, 1, 1], width: round2(1.2 * sizeScalePx), opacity: 0.7 }],
        }],
      })

      // 2. Glow + halo + dot
      if (marker.glow) {
        layers.push({
          kind: 'shape',
          name: 'Glow',
          position: [ax, ay],
          opacity: 0.6,
          groups: [{
            name: 'Glow',
            shapes: [{ kind: 'ellipse', width: round2(glowR * 2), height: round2(glowR * 2) }],
            fill: { color: styleRgb, opacity: styleAlpha },
          }],
          effects: { blur: round2(glowR * 0.7) },
        })
      }
      layers.push({
        kind: 'shape',
        name: 'Halo',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Halo',
          shapes: [{ kind: 'ellipse', width: round2(haloR * 2), height: round2(haloR * 2) }],
          fill: { color: styleRgb, opacity: round4(0.25 * styleAlpha) },
        }],
      })
      layers.push({
        kind: 'shape',
        name: 'Dot',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Dot',
          shapes: [{ kind: 'ellipse', width: round2(dotR * 2), height: round2(dotR * 2) }],
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
      })

      // 3. Tinted glass backdrop
      const tint = parseColorWithAlpha(marker.tint)
      layers.push({
        kind: 'shape',
        name: 'Chip',
        position: [round2(chipX + chipW / 2), round2(chipY + chipH / 2)],
        opacity: 1,
        groups: [{
          name: 'Chip',
          shapes: [{ kind: 'rect', width: round2(chipW), height: round2(chipH), roundness: round2(chipRadius) }],
          strokes: [{ name: 'Border', color: [1, 1, 1], width: round2(1 * sizeScalePx), opacity: 0.35 }],
          fill: { color: tint.rgb, opacity: round4(marker.tintOpacity * tint.alpha) },
        }],
      })

      // 4. Title & subtitle
      const tx = chipX + padX
      if (titleObj.text && subObj.text) {
        const topY = chipY + (chipH - (titleH + lineGap + subH)) / 2
        layers.push(buildMarkerTextLayer('Title', titleObj.text, tx, topY + titleH / 2, marker.text, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
        layers.push(buildMarkerTextLayer('Subtitle', subObj.text, tx, topY + titleH + lineGap + subH / 2, marker.subtext, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      } else if (titleObj.text) {
        layers.push(buildMarkerTextLayer('Title', titleObj.text, tx, chipY + chipH / 2, marker.text, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      } else if (subObj.text) {
        layers.push(buildMarkerTextLayer('Subtitle', subObj.text, tx, chipY + chipH / 2, marker.subtext, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      }
      break
    }

    case 'flag': {
      const padLeft = 10 * sizeScalePx
      const padRight = 12 * sizeScalePx
      const padY = 6 * sizeScalePx
      const notch = marker.flagShape === 'swallowtail' ? 9 * sizeScalePx : 0
      const poleW = 2.5 * sizeScalePx
      const baseRx = 7 * sizeScalePx
      const baseRy = 3 * sizeScalePx
      const lbl = measureLogicalLabel(drawing.label, marker.text, false)
      const textW = lbl.width * sizeScalePx
      const bannerH = Math.max(24 * sizeScalePx, marker.text.size * 1.25 * sizeScalePx + padY * 2)
      const bannerW = Math.max(32 * sizeScalePx, textW + padLeft + padRight) + notch
      const poleH = Math.max(bannerH + 6 * sizeScalePx, marker.poleHeight * sizeScalePx)
      const poleTop = ay - poleH
      const bx = ax + poleW / 2
      const by = poleTop + 1 * sizeScalePx
      const ds = markerShadowToDropShadow({ on: true, color: '#00000059', blur: 5, offsetY: 2 }, sizeScalePx)

      layers.push({
        kind: 'shape',
        name: 'Ground Shadow',
        position: [ax, ay],
        opacity: 0.45,
        groups: [{
          name: 'Shadow',
          shapes: [{ kind: 'ellipse', width: round2(baseRx * 2), height: round2(baseRy * 2) }],
          fill: { color: [0, 0, 0], opacity: 1 },
        }],
      })

      const bannerVerts: Pt[] = marker.flagShape === 'swallowtail'
        ? [
            [round2(bx), round2(by)],
            [round2(bx + bannerW), round2(by)],
            [round2(bx + bannerW - notch), round2(by + bannerH / 2)],
            [round2(bx + bannerW), round2(by + bannerH)],
            [round2(bx), round2(by + bannerH)],
          ]
        : [
            [round2(bx), round2(by)],
            [round2(bx + bannerW), round2(by)],
            [round2(bx + bannerW), round2(by + bannerH)],
            [round2(bx), round2(by + bannerH)],
          ]
      layers.push({
        kind: 'shape',
        name: 'Banner',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Banner',
          shapes: [{
            kind: 'bezier',
            path: {
              vertices: bannerVerts,
              inTangents: bannerVerts.map(() => [0, 0]),
              outTangents: bannerVerts.map(() => [0, 0]),
              closed: true,
            },
          }],
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
        ...(ds && { effects: { dropShadow: ds } }),
      })

      layers.push({
        kind: 'shape',
        name: 'Pole',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Pole',
          shapes: [{
            kind: 'bezier',
            path: {
              vertices: [[ax, round2(poleTop)], [ax, ay]],
              inTangents: [[0, 0], [0, 0]],
              outTangents: [[0, 0], [0, 0]],
              closed: false,
            },
          }],
          trim: { start: 0, end: 100, offset: 0 },
          strokes: [{ name: 'Pole', color: [1, 1, 1], width: round2(poleW), lineCap: 'round', lineJoin: 'round' }],
        }],
      })

      if (lbl.text) {
        layers.push(buildMarkerTextLayer('Label', lbl.text, bx + padLeft, by + bannerH / 2, marker.text, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      }
      break
    }

    case 'photoCircle': {
      const r = 32 * sizeScalePx
      const ringW = marker.ringWidth * sizeScalePx
      const outerR = r + ringW / 2
      const ds = markerShadowToDropShadow(marker.shadow, sizeScalePx)
      const baseCol = parseColorWithAlpha('#1e293b')

      layers.push({
        kind: 'shape',
        name: 'Base',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Base',
          shapes: [{ kind: 'ellipse', width: round2(r * 2), height: round2(r * 2) }],
          fill: { color: baseCol.rgb, opacity: baseCol.alpha },
        }],
        ...(ds && { effects: { dropShadow: ds } }),
      })

      layers.push(...buildPhotoOrPlaceholderLayers({
        photo: marker.photo,
        frameX: ax - r,
        frameY: ay - r,
        frameW: r * 2,
        frameH: r * 2,
        fit: 'cover',
        clipName: 'Photo Clip',
        clipShapes: [{ kind: 'ellipse', width: round2(r * 2), height: round2(r * 2), position: [ax, ay] }],
        allocAssetFile,
      }))

      if (ringW > 0) {
        layers.push({
          kind: 'shape',
          name: 'Ring',
          position: [ax, ay],
          opacity: 1,
          groups: [{
            name: 'Ring',
            shapes: [{ kind: 'ellipse', width: round2(r * 2), height: round2(r * 2) }],
            strokes: [{ name: 'Ring', color: styleRgb, width: round2(ringW), opacity: styleAlpha }],
          }],
        })
      }

      const lbl = measureLogicalLabel(drawing.label, marker.text)
      if (lbl.text) {
        const lblShadow: AeDropShadowEffect = {
          color: [0, 0, 0],
          opacity: 0.85,
          direction: 180,
          distance: round2(1 * sizeScalePx),
          blur: round2(4 * sizeScalePx),
        }
        if (marker.labelSide === 'right') {
          layers.push(buildMarkerTextLayer('Label', lbl.text, ax + outerR + 10 * sizeScalePx, ay, marker.text, sizeScalePx, {
            justify: 'left',
            anchorAlign: 'left-middle',
            dropShadow: lblShadow,
          }))
        } else {
          layers.push(buildMarkerTextLayer('Label', lbl.text, ax, ay + outerR + 6 * sizeScalePx, marker.text, sizeScalePx, {
            justify: 'center',
            anchorAlign: 'center-top',
            dropShadow: lblShadow,
          }))
        }
      }
      break
    }

    case 'photoPin': {
      const headR = 26 * sizeScalePx
      const innerR = 21 * sizeScalePx
      const tipDist = 42 * sizeScalePx
      const headY = ay - tipDist
      const groundRx = 10 * sizeScalePx
      const groundRy = 4 * sizeScalePx
      const ds = markerShadowToDropShadow({ on: true, color: '#00000066', blur: 8, offsetY: 3 }, sizeScalePx)

      if (marker.groundShadow) {
        layers.push({
          kind: 'shape',
          name: 'Ground Shadow',
          position: [ax, round2(ay + 1 * sizeScalePx)],
          opacity: 0.45,
          groups: [{
            name: 'Shadow',
            shapes: [{ kind: 'ellipse', width: round2(groundRx * 2), height: round2(groundRy * 2) }],
            fill: { color: [0, 0, 0], opacity: 1 },
          }],
        })
      }

      layers.push({
        kind: 'shape',
        name: 'Teardrop',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Teardrop',
          shapes: [{ kind: 'bezier', path: buildTeardropBezierPath(ax, headY, ay, headR) }],
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
        ...(ds && { effects: { dropShadow: ds } }),
      })

      if (marker.photo !== null) {
        layers.push(...buildPhotoOrPlaceholderLayers({
          photo: marker.photo,
          frameX: ax - innerR,
          frameY: headY - innerR,
          frameW: innerR * 2,
          frameH: innerR * 2,
          fit: 'cover',
          clipName: 'Photo Clip',
          clipShapes: [{ kind: 'ellipse', width: round2(innerR * 2), height: round2(innerR * 2), position: [ax, round2(headY)] }],
          allocAssetFile,
        }))
      } else if (marker.icon !== null) {
        layers.push({
          kind: 'shape',
          name: 'Icon Backing',
          position: [ax, round2(headY)],
          opacity: 1,
          groups: [{
            name: 'Backing',
            shapes: [{ kind: 'ellipse', width: round2(innerR * 2), height: round2(innerR * 2) }],
            fill: { color: [0, 0, 0], opacity: 0.18 },
          }],
        })
        layers.push(buildIconVectorLayer('Icon', marker.icon, ax, headY, 22 * sizeScalePx, '#ffffff'))
      } else {
        layers.push(...buildPhotoOrPlaceholderLayers({
          photo: null,
          frameX: ax - innerR,
          frameY: headY - innerR,
          frameW: innerR * 2,
          frameH: innerR * 2,
          fit: 'cover',
          clipName: 'Placeholder Clip',
          clipShapes: [{ kind: 'ellipse', width: round2(innerR * 2), height: round2(innerR * 2), position: [ax, round2(headY)] }],
          allocAssetFile,
        }))
      }

      const lbl = measureLogicalLabel(drawing.label, marker.text)
      if (lbl.text) {
        const labelY = ay + 6 * sizeScalePx + (marker.groundShadow ? groundRy : 0)
        layers.push(buildMarkerTextLayer('Label', lbl.text, ax, labelY, marker.text, sizeScalePx, {
          justify: 'center',
          anchorAlign: 'center-top',
          dropShadow: { color: [0, 0, 0], opacity: 0.85, direction: 180, distance: round2(1 * sizeScalePx), blur: round2(4 * sizeScalePx) },
        }))
      }
      break
    }

    case 'infoCard': {
      const pad = 10 * sizeScalePx
      const radius = 12 * sizeScalePx
      const thumbSize = 46 * sizeScalePx
      const thumbRadius = 8 * sizeScalePx
      const thumbGap = 10 * sizeScalePx
      const lineGap = 3 * sizeScalePx
      const tailLen = 9 * sizeScalePx
      const tailHalf = 8 * sizeScalePx
      const dotR = 5 * sizeScalePx
      const dotGap = 4 * sizeScalePx
      const titleObj = measureLogicalLabel(drawing.label, marker.text)
      const detailObj = measureLogicalLabel(marker.detail, marker.subtext)
      const hasThumb = marker.photo !== null
      const textColW = Math.max(titleObj.width, detailObj.width) * sizeScalePx
      const titleH = titleObj.height * sizeScalePx
      const detailH = detailObj.height * sizeScalePx
      const textColH = titleH + (titleObj.text && detailObj.text ? lineGap : 0) + detailH
      const innerW = (hasThumb ? thumbSize + (textColW > 0 ? thumbGap : 0) : 0) + textColW
      const innerH = Math.max(hasThumb ? thumbSize : 0, textColH, 24 * sizeScalePx)
      const cardW = Math.max(64 * sizeScalePx, innerW + pad * 2)
      const cardH = Math.max(40 * sizeScalePx, innerH + pad * 2)
      const tailOffset = tailLen + dotGap + dotR

      let cx = ax - cardW / 2
      let cy = ay - cardH / 2
      if (marker.tailSide === 'bottom') cy = ay - tailOffset - cardH
      else if (marker.tailSide === 'top') cy = ay + tailOffset
      else if (marker.tailSide === 'left') cx = ax + tailOffset
      else cx = ax - tailOffset - cardW

      const bgCol = parseColorWithAlpha(marker.theme === 'dark' ? '#0f172a' : '#ffffff')
      const dotBorderCol = parseColorWithAlpha(marker.theme === 'dark' ? '#ffffff' : INFO_CARD_THEME_COLORS.light.text)
      const ds = markerShadowToDropShadow({ on: true, color: '#00000066', blur: 12, offsetY: 4 }, sizeScalePx)

      layers.push({
        kind: 'shape',
        name: 'Card',
        position: [0, 0],
        opacity: 1,
        groups: [{
          name: 'Card',
          shapes: [buildCardBubbleShape(cx, cy, cardW, cardH, radius, marker.tailSide, tailLen, tailHalf)],
          strokes: [{ name: 'Accent Border', color: styleRgb, width: round2(1.5 * sizeScalePx), opacity: styleAlpha }],
          fill: { color: bgCol.rgb, opacity: bgCol.alpha },
        }],
        ...(ds && { effects: { dropShadow: ds } }),
      })

      layers.push({
        kind: 'shape',
        name: 'Anchor Dot',
        position: [ax, ay],
        opacity: 1,
        groups: [{
          name: 'Dot',
          shapes: [{ kind: 'ellipse', width: round2(dotR * 2), height: round2(dotR * 2) }],
          strokes: [{ name: 'Border', color: dotBorderCol.rgb, width: round2(2 * sizeScalePx), opacity: dotBorderCol.alpha }],
          fill: { color: styleRgb, opacity: styleAlpha },
        }],
      })

      let textX = cx + pad
      if (hasThumb) {
        const thumbX = cx + pad
        const thumbY = cy + (cardH - thumbSize) / 2
        layers.push(...buildPhotoOrPlaceholderLayers({
          photo: marker.photo,
          frameX: thumbX,
          frameY: thumbY,
          frameW: thumbSize,
          frameH: thumbSize,
          fit: 'cover',
          clipName: 'Thumb Clip',
          clipShapes: [{
            kind: 'rect',
            width: round2(thumbSize),
            height: round2(thumbSize),
            roundness: round2(thumbRadius),
            position: [round2(thumbX + thumbSize / 2), round2(thumbY + thumbSize / 2)],
          }],
          allocAssetFile,
        }))
        textX += thumbSize + thumbGap
      }

      if (titleObj.text && detailObj.text) {
        const topY = cy + (cardH - (titleH + lineGap + detailH)) / 2
        layers.push(buildMarkerTextLayer('Title', titleObj.text, textX, topY + titleH / 2, marker.text, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
        layers.push(buildMarkerTextLayer('Detail', detailObj.text, textX, topY + titleH + lineGap + detailH / 2, marker.subtext, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      } else if (titleObj.text) {
        layers.push(buildMarkerTextLayer('Title', titleObj.text, textX, cy + cardH / 2, marker.text, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      } else if (detailObj.text) {
        layers.push(buildMarkerTextLayer('Detail', detailObj.text, textX, cy + cardH / 2, marker.subtext, sizeScalePx, {
          justify: 'left',
          anchorAlign: 'left-middle',
        }))
      }
      break
    }

    case 'logoBadge': {
      const tileSize = 48 * sizeScalePx
      const inset = 4 * sizeScalePx
      const tailHalf = 7 * sizeScalePx
      const tailH = 8 * sizeScalePx
      const tileX = ax - tileSize / 2
      const tileY = marker.tail ? ay - tailH - tileSize : ay - tileSize / 2
      const cy = tileY + tileSize / 2
      const ds = markerShadowToDropShadow({ on: true, color: '#00000066', blur: 8, offsetY: 3 }, sizeScalePx)

      const tileGroups: AeShapeGroup[] = [{
        name: 'Tile',
        shapes: [buildLogoTileShapeItem(tileX, tileY, tileSize, marker.tile)],
        fill: { color: styleRgb, opacity: styleAlpha },
      }]
      if (marker.tail) {
        const tailVerts: Pt[] = [
          [round2(ax - tailHalf), round2(tileY + tileSize - 2 * sizeScalePx)],
          [ax, round2(tileY + tileSize + tailH)],
          [round2(ax + tailHalf), round2(tileY + tileSize - 2 * sizeScalePx)],
        ]
        tileGroups.push({
          name: 'Tail',
          shapes: [{
            kind: 'bezier',
            path: {
              vertices: tailVerts,
              inTangents: tailVerts.map(() => [0, 0]),
              outTangents: tailVerts.map(() => [0, 0]),
              closed: true,
            },
          }],
          fill: { color: styleRgb, opacity: styleAlpha },
        })
      }

      layers.push({
        kind: 'shape',
        name: 'Tile',
        position: [0, 0],
        opacity: 1,
        groups: tileGroups,
        ...(ds && { effects: { dropShadow: ds } }),
      })

      if (marker.image !== null) {
        const innerSize = tileSize - inset * 2
        const ix = tileX + inset
        const iy = tileY + inset
        layers.push(...buildPhotoOrPlaceholderLayers({
          photo: marker.image,
          frameX: ix,
          frameY: iy,
          frameW: innerSize,
          frameH: innerSize,
          fit: 'contain',
          clipName: 'Logo Clip',
          clipShapes: [buildLogoTileShapeItem(ix, iy, innerSize, marker.tile)],
          allocAssetFile,
        }))
      } else if (marker.emoji) {
        const emojiBox = Math.max(24, Math.round(36 * sizeScalePx))
        const emojiUrl = renderEmojiPng(marker.emoji, emojiBox)
        if (emojiUrl && isSupportedImageDataUrl(emojiUrl)) {
          const file = allocAssetFile('emoji', emojiUrl)
          layers.push({
            kind: 'footage',
            name: 'Emoji',
            file,
            opacity: 1,
            fitBox: {
              frameX: round2(ax - 18 * sizeScalePx),
              frameY: round2(cy - 18 * sizeScalePx),
              frameW: round2(36 * sizeScalePx),
              frameH: round2(36 * sizeScalePx),
              fit: 'contain',
              zoom: 1,
              panX: 0,
              panY: 0,
            },
          })
        }
      }
      break
    }
  }

  return {
    kind: 'precomp',
    name,
    compName,
    width,
    height,
    anchor: [ax, ay],
    position: pos,
    opacity: round4(drawing.style.opacity),
    layers,
  }
}

export function buildAeOverlays(opts: AeOverlayBuildOptions): AeOverlayBuildResult {
  const { drawings, bounds, plan, drawingScale } = opts
  const renderEmojiPng = opts.renderEmojiPng ?? defaultRenderEmojiPng
  const toCompPx = makeToCompPx(bounds, plan.zoom)
  const stops = stopTexts(drawings)
  const overlays: AeOverlayItem[] = []
  const markerAssets: AeMarkerAsset[] = []
  const markerNulls: AeNullMarker[] = []
  const usedCompNames = new Set<string>()
  const usedAssetFiles = new Set<string>()

  const allocCompName = (baseName: string): string => {
    const base = `Marker \u2013 ${baseName}`
    let cand = base
    for (let n = 2; usedCompNames.has(cand); n++) cand = `${base} (${n})`
    usedCompNames.add(cand)
    return cand
  }

  const makeAssetAllocator = (drawingId: string) => {
    const slug = drawingId.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'marker'
    return (role: string, dataUrl: string): string => {
      const safeRole = role.replace(/[^a-zA-Z0-9_-]+/g, '-') || 'asset'
      let file = `images/markers/${slug}-${safeRole}.png`
      for (let n = 2; usedAssetFiles.has(file.toLowerCase()); n++) {
        file = `images/markers/${slug}-${safeRole}-${n}.png`
      }
      usedAssetFiles.add(file.toLowerCase())
      markerAssets.push({ file, dataUrl })
      return file
    }
  }

  // Drawings list is top-first; push bottom -> top so index 0 ends topmost in AE.
  for (let i = drawings.length - 1; i >= 0; i--) {
    const drawing = drawings[i]
    if (drawing.hidden) continue
    if (!drawingIntersectsCrop(drawing, toCompPx, plan.actualWidth, plan.actualHeight, drawingScale)) continue

    const name = displayName(drawing)

    switch (drawing.kind) {
      case 'line': {
        const { style } = drawing
        const { rgb, alpha } = parseColorWithAlpha(style.color)
        const widthPx = round2(style.width * drawingScale)
        const dashes = computeDashArray(style.dash, widthPx)
        const groups: AeShapeGroup[] = [{
          name: 'Line',
          shapes: [{ kind: 'bezier', path: curvesToBezierPath(drawing.points, drawing.curves, false, toCompPx) }],
          trim: { start: 0, end: 100, offset: 0 },
          strokes: [{
            name: 'Stroke',
            color: rgb,
            width: widthPx,
            lineCap: style.dash === 'dotted' ? 'round' : 'butt',
            lineJoin: 'round',
            ...(dashes && { dashes }),
          }],
        }]
        if (style.arrow) {
          const endTan = endTangentPoint(drawing.points, drawing.curves, toCompPx)
          if (endTan) groups.push(arrowheadGroup(endTan.tip, endTan.angleRad, style.width, drawingScale, rgb, 1))
        }
        const layer: AeOverlayShapeLayer = {
          kind: 'shape',
          name,
          position: [0, 0],
          opacity: round4(Math.max(0, Math.min(1, style.opacity * alpha))),
          groups,
        }
        overlays.push(layer)
        break
      }

      case 'route': {
        const { style } = drawing
        const { rgb, alpha } = parseColorWithAlpha(style.color)
        const widthPx = round2(style.width * drawingScale)
        const mainDashes = computeDashArray(style.dash, widthPx)
        const gapDashes = computeDashArray('dashed', widthPx)
        const legs = splitRouteLegs(drawing)
        if (legs.length === 0) break

        const groups: AeShapeGroup[] = legs.map((leg, idx) => ({
          name: `Leg ${idx + 1}${leg.routed ? '' : ' (gap)'}`,
          shapes: [{ kind: 'bezier', path: curvesToBezierPath(leg.coords, undefined, false, toCompPx) }],
          strokes: [{
            name: leg.routed ? 'Route' : 'Gap',
            color: rgb,
            width: widthPx,
            opacity: leg.routed ? 1 : 0.6,
            lineCap: 'round',
            lineJoin: 'round',
            ...(leg.routed ? (mainDashes && { dashes: mainDashes }) : (gapDashes && { dashes: gapDashes })),
          }],
        }))

        if (style.arrow) {
          const endTan = endTangentPoint(drawing.path, undefined, toCompPx)
          if (endTan) groups.push(arrowheadGroup(endTan.tip, endTan.angleRad, style.width, drawingScale, rgb, 1))
        }

        overlays.push({
          kind: 'shape',
          name,
          position: [0, 0],
          opacity: round4(Math.max(0, Math.min(1, style.opacity * alpha))),
          trim: { start: 0, end: 100, offset: 0, trimType: 'simultaneously' },
          groups,
        })
        break
      }

      case 'polygon': {
        const styleProps = buildAreaFillAndStrokes(drawing, drawingScale)
        overlays.push({
          kind: 'shape',
          name,
          position: [0, 0],
          opacity: 1,
          groups: [{
            name: 'Polygon',
            shapes: [{ kind: 'bezier', path: curvesToBezierPath(drawing.points, drawing.curves, true, toCompPx) }],
            ...styleProps,
          }],
        })
        break
      }

      case 'rectangle': {
        const a = toCompPx(drawing.corners[0])
        const b = toCompPx(drawing.corners[1])
        const cx = round2((a[0] + b[0]) / 2)
        const cy = round2((a[1] + b[1]) / 2)
        const width = round2(Math.abs(b[0] - a[0]))
        const height = round2(Math.abs(b[1] - a[1]))
        const styleProps = buildAreaFillAndStrokes(drawing, drawingScale)
        overlays.push({
          kind: 'shape',
          name,
          position: [cx, cy],
          ...(drawing.rotation ? { rotation: drawing.rotation } : {}),
          opacity: 1,
          groups: [{
            name: 'Rectangle',
            shapes: [{ kind: 'rect', width, height }],
            ...styleProps,
          }],
        })
        break
      }

      case 'circle': {
        const center = toCompPx(drawing.center)
        const [mx, my] = metresPerDegree(drawing.center[1])
        const east = toCompPx([drawing.center[0] + drawing.radiiM[0] / mx, drawing.center[1]])
        const north = toCompPx([drawing.center[0], drawing.center[1] + drawing.radiiM[1] / my])
        const rxPx = Math.abs(east[0] - center[0])
        const ryPx = Math.abs(north[1] - center[1])
        const styleProps = buildAreaFillAndStrokes(drawing, drawingScale)
        overlays.push({
          kind: 'shape',
          name,
          position: center,
          ...(drawing.rotation ? { rotation: drawing.rotation } : {}),
          opacity: 1,
          groups: [{
            name: 'Ellipse',
            shapes: [{ kind: 'ellipse', width: round2(rxPx * 2), height: round2(ryPx * 2) }],
            ...styleProps,
          }],
        })
        break
      }

      case 'text': {
        if (!drawing.text.trim()) break
        const pos = toCompPx(drawing.at)
        overlays.push(buildTextLayerFromDrawing(name, drawing.text, pos, drawing.style, drawingScale, { rotatable: true }))
        break
      }

      case 'curvedText': {
        if (!drawing.text.trim()) break
        let pathMask = curvesToBezierPath(drawing.points, drawing.curves, false, toCompPx)
        const n = pathMask.vertices.length
        if (n < 2) break
        if (pathMask.vertices[n - 1][0] < pathMask.vertices[0][0]) {
          pathMask = reverseBezierPath(pathMask)
        }
        overlays.push(buildTextLayerFromDrawing(name, drawing.text, [0, 0], drawing.style, drawingScale, {
          rotatable: false,
          pathMask,
        }))
        break
      }

      case 'pin': {
        const pos = toCompPx(drawing.at)
        if (pos[0] >= 0 && pos[0] <= plan.actualWidth && pos[1] >= 0 && pos[1] <= plan.actualHeight) {
          markerNulls.push({ name, x: pos[0], y: pos[1] })
        }

        if (drawing.style.marker === null) {
          overlays.push(buildClassicPinPrecomp(drawing, name, allocCompName(name), pos, drawingScale))
        } else if (drawing.style.marker.design === 'spotlight') {
          overlays.push(
            ...buildSpotlightOverlays(drawing, name, pos, toCompPx, plan.actualWidth, plan.actualHeight, drawingScale),
          )
        } else {
          const precomp = buildDesignedMarkerPrecomp(
            drawing,
            name,
            allocCompName(name),
            pos,
            drawingScale,
            stops.get(drawing.id),
            makeAssetAllocator(drawing.id),
            renderEmojiPng,
          )
          if (precomp) overlays.push(precomp)
        }
        break
      }
    }
  }

  return { overlays, markerAssets, markerNulls }
}
