import type { MarkerPhoto, MarkerSettings, Shadow } from '../model'
import {
  MAX_TEXT_PX,
  applyShadow,
  applyTextStyle,
  clearShadow,
  drawIcon,
  fitText,
  formatText,
  roundedRectPath,
  scaleLayout,
  shadowPad,
  textDirection,
  type DrawOptions,
  type MarkerContext,
  type MarkerInput,
  type MarkerLayout,
} from '../render'

type PhotoCircleSettings = Extract<MarkerSettings, { design: 'photoCircle' }>
type PhotoPinSettings = Extract<MarkerSettings, { design: 'photoPin' }>
type InfoCardSettings = Extract<MarkerSettings, { design: 'infoCard' }>
type LogoBadgeSettings = Extract<MarkerSettings, { design: 'logoBadge' }>

const PLACEHOLDER_BG = '#94a3b8'
const PLACEHOLDER_ICON_COLOR = '#ffffff'

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function imageDimensions(img: CanvasImageSource): { width: number; height: number } {
  const anyImg = img as {
    naturalWidth?: number
    naturalHeight?: number
    width?: number | { baseVal?: { value: number } }
    height?: number | { baseVal?: { value: number } }
  }
  const width =
    typeof anyImg.naturalWidth === 'number' && anyImg.naturalWidth > 0
      ? anyImg.naturalWidth
      : typeof anyImg.width === 'number'
        ? anyImg.width
        : anyImg.width?.baseVal?.value ?? 0
  const height =
    typeof anyImg.naturalHeight === 'number' && anyImg.naturalHeight > 0
      ? anyImg.naturalHeight
      : typeof anyImg.height === 'number'
        ? anyImg.height
        : anyImg.height?.baseVal?.value ?? 0
  return { width, height }
}

function drawPhotoOrPlaceholder(
  ctx: MarkerContext,
  photo: MarkerPhoto | null,
  frameX: number,
  frameY: number,
  frameW: number,
  frameH: number,
  opts: DrawOptions,
  fit: 'cover' | 'contain' = 'cover',
): void {
  const img = photo ? opts.photos.get(photo.src) : undefined
  if (photo && img && img !== 'failed') {
    const { width: srcW, height: srcH } = imageDimensions(img)
    if (srcW > 0 && srcH > 0) {
      const zoom = Math.max(1, photo.zoom)
      const baseScale =
        fit === 'contain' ? Math.min(frameW / srcW, frameH / srcH) : Math.max(frameW / srcW, frameH / srcH)
      const drawW = srcW * baseScale * zoom
      const drawH = srcH * baseScale * zoom
      const spareW = Math.max(0, drawW - frameW)
      const spareH = Math.max(0, drawH - frameH)
      const drawX = frameX + (frameW - drawW) / 2 + (clamp(photo.x, -1, 1) * spareW) / 2
      const drawY = frameY + (frameH - drawH) / 2 + (clamp(photo.y, -1, 1) * spareH) / 2
      ctx.drawImage(img, drawX, drawY, drawW, drawH)
      return
    }
  }

  ctx.beginPath()
  ctx.rect(frameX, frameY, frameW, frameH)
  ctx.fillStyle = PLACEHOLDER_BG
  ctx.fill()
  const iconSize = Math.max(12, Math.min(frameW, frameH) * 0.45)
  drawIcon(ctx, 'info', frameX + frameW / 2, frameY + frameH / 2, iconSize, PLACEHOLDER_ICON_COLOR, opts.drawPath)
}

function measureFittedLabel(
  ctx: MarkerContext,
  raw: string,
  text: PhotoCircleSettings['text'],
): { label: string; width: number; height: number } {
  const trimmed = raw.trim()
  if (!trimmed) return { label: '', width: 0, height: 0 }
  const formatted = formatText(trimmed, text)
  ctx.save()
  applyTextStyle(ctx, text, formatted)
  const label = fitText(ctx, formatted, MAX_TEXT_PX)
  const width = label ? ctx.measureText(label).width : 0
  ctx.restore()
  return { label, width, height: label ? text.size * 1.25 : 0 }
}

// ---- Photo circle -----------------------------------------------------

const CIRCLE_R = 32
const CIRCLE_LABEL_GAP = 6
const CIRCLE_RIGHT_GAP = 10

export function measurePhotoCircle(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as PhotoCircleSettings
  const pad = shadowPad(s.shadow)
  const outerR = CIRCLE_R + s.ringWidth / 2 + 2
  const lbl = measureFittedLabel(ctx, input.label, s.text)

  const leftCircle = outerR + pad.left
  const rightCircle = outerR + pad.right
  const topCircle = outerR + pad.top
  const bottomCircle = outerR + pad.bottom

  if (!lbl.label) {
    return scaleLayout(
      {
        width: leftCircle + rightCircle,
        height: topCircle + bottomCircle,
        anchorX: leftCircle,
        anchorY: topCircle,
      },
      input.size,
    )
  }

  if (s.labelSide === 'right') {
    const rightExtent = Math.max(rightCircle, outerR + CIRCLE_RIGHT_GAP + lbl.width + 6)
    const halfLabelH = lbl.height / 2 + 4
    const topExtent = Math.max(topCircle, halfLabelH)
    const bottomExtent = Math.max(bottomCircle, halfLabelH)
    return scaleLayout(
      {
        width: leftCircle + rightExtent,
        height: topExtent + bottomExtent,
        anchorX: leftCircle,
        anchorY: topExtent,
      },
      input.size,
    )
  }

  const halfLabelW = lbl.width / 2 + 6
  const leftExtent = Math.max(leftCircle, halfLabelW)
  const rightExtent = Math.max(rightCircle, halfLabelW)
  const bottomExtent = Math.max(bottomCircle, outerR + CIRCLE_LABEL_GAP + lbl.height + 6)
  return scaleLayout(
    {
      width: leftExtent + rightExtent,
      height: topCircle + bottomExtent,
      anchorX: leftExtent,
      anchorY: topCircle,
    },
    input.size,
  )
}

export function drawPhotoCircle(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as PhotoCircleSettings
  const cx = layout.anchorX
  const cy = layout.anchorY
  const outerR = CIRCLE_R + s.ringWidth / 2

  ctx.save()

  // Shadowed base circle
  applyShadow(ctx, s.shadow, opts.scale)
  ctx.beginPath()
  ctx.arc(cx, cy, CIRCLE_R, 0, Math.PI * 2)
  ctx.fillStyle = '#1e293b'
  ctx.fill()
  clearShadow(ctx)

  // Clipped photo or placeholder
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, CIRCLE_R, 0, Math.PI * 2)
  ctx.clip()
  drawPhotoOrPlaceholder(ctx, s.photo, cx - CIRCLE_R, cy - CIRCLE_R, CIRCLE_R * 2, CIRCLE_R * 2, opts)
  ctx.restore()

  // Ring border
  if (s.ringWidth > 0) {
    ctx.beginPath()
    ctx.arc(cx, cy, CIRCLE_R, 0, Math.PI * 2)
    ctx.strokeStyle = input.color
    ctx.lineWidth = s.ringWidth
    ctx.stroke()
  }

  // Optional label
  const lbl = measureFittedLabel(ctx, input.label, s.text)
  if (lbl.label) {
    applyTextStyle(ctx, s.text, lbl.label)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)'
    ctx.shadowBlur = 4 * opts.scale
    ctx.shadowOffsetY = 1 * opts.scale
    if (s.labelSide === 'right') {
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(lbl.label, cx + outerR + CIRCLE_RIGHT_GAP, cy)
    } else {
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillText(lbl.label, cx, cy + outerR + CIRCLE_LABEL_GAP)
    }
  }

  ctx.restore()
}

// ---- Photo pin --------------------------------------------------------

const PIN_HEAD_R = 26
const PIN_INNER_R = 21
const PIN_TIP_DIST = 42
const PIN_SHADOW: Shadow = { on: true, color: '#00000066', blur: 8, offsetY: 3 }
const PIN_GROUND_RX = 10
const PIN_GROUND_RY = 4
const PIN_LABEL_GAP = 6

function teardropPath(ctx: MarkerContext, cx: number, headY: number, tipY: number, r: number): void {
  const theta = Math.asin(Math.min(0.95, r / (tipY - headY)))
  const leftX = cx - r * Math.cos(theta)
  const leftY = headY + r * Math.sin(theta)
  ctx.beginPath()
  ctx.arc(cx, headY, r, Math.PI - theta, Math.PI * 2 + theta, false)
  ctx.bezierCurveTo(cx + r * 0.72, headY + r * 1.15, cx + r * 0.18, tipY - 6, cx, tipY)
  ctx.bezierCurveTo(cx - r * 0.18, tipY - 6, cx - r * 0.72, headY + r * 1.15, leftX, leftY)
  ctx.closePath()
}

export function measurePhotoPin(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as PhotoPinSettings
  const pad = shadowPad(PIN_SHADOW)
  const lbl = measureFittedLabel(ctx, input.label, s.text)

  const halfPinW = PIN_HEAD_R + 2
  const leftExtent = Math.max(halfPinW + pad.left, lbl.label ? lbl.width / 2 + 6 : 0)
  const rightExtent = Math.max(halfPinW + pad.right, lbl.label ? lbl.width / 2 + 6 : 0)
  const topExtent = PIN_TIP_DIST + PIN_HEAD_R + pad.top + 2
  const groundBottom = s.groundShadow ? PIN_GROUND_RY + 4 : pad.bottom
  const labelBottom = lbl.label ? PIN_LABEL_GAP + (s.groundShadow ? PIN_GROUND_RY : 0) + lbl.height + 6 : 0
  const bottomExtent = Math.max(groundBottom, labelBottom, 4)

  return scaleLayout(
    {
      width: leftExtent + rightExtent,
      height: topExtent + bottomExtent,
      anchorX: leftExtent,
      anchorY: topExtent,
    },
    input.size,
  )
}

export function drawPhotoPin(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as PhotoPinSettings
  const cx = layout.anchorX
  const tipY = layout.anchorY
  const headY = tipY - PIN_TIP_DIST

  ctx.save()

  if (s.groundShadow) {
    ctx.save()
    ctx.translate(cx, tipY + 1)
    ctx.scale(1, PIN_GROUND_RY / PIN_GROUND_RX)
    ctx.beginPath()
    ctx.arc(0, 0, PIN_GROUND_RX, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
    ctx.fill()
    ctx.restore()
  }

  // Teardrop pin body
  applyShadow(ctx, PIN_SHADOW, opts.scale)
  teardropPath(ctx, cx, headY, tipY, PIN_HEAD_R)
  ctx.fillStyle = input.color
  ctx.fill()
  clearShadow(ctx)

  // Inner photo or icon
  if (s.photo !== null) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, headY, PIN_INNER_R, 0, Math.PI * 2)
    ctx.clip()
    drawPhotoOrPlaceholder(
      ctx,
      s.photo,
      cx - PIN_INNER_R,
      headY - PIN_INNER_R,
      PIN_INNER_R * 2,
      PIN_INNER_R * 2,
      opts,
    )
    ctx.restore()
  } else if (s.icon !== null) {
    ctx.beginPath()
    ctx.arc(cx, headY, PIN_INNER_R, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)'
    ctx.fill()
    drawIcon(ctx, s.icon, cx, headY, 22, '#ffffff', opts.drawPath)
  } else {
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, headY, PIN_INNER_R, 0, Math.PI * 2)
    ctx.clip()
    drawPhotoOrPlaceholder(
      ctx,
      null,
      cx - PIN_INNER_R,
      headY - PIN_INNER_R,
      PIN_INNER_R * 2,
      PIN_INNER_R * 2,
      opts,
    )
    ctx.restore()
  }

  const lbl = measureFittedLabel(ctx, input.label, s.text)
  if (lbl.label) {
    applyTextStyle(ctx, s.text, lbl.label)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)'
    ctx.shadowBlur = 4 * opts.scale
    ctx.shadowOffsetY = 1 * opts.scale
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillText(lbl.label, cx, tipY + PIN_LABEL_GAP + (s.groundShadow ? PIN_GROUND_RY : 0))
  }

  ctx.restore()
}

// ---- Info card --------------------------------------------------------

const CARD_PAD = 10
const CARD_RADIUS = 12
const CARD_THUMB = 46
const CARD_THUMB_RADIUS = 8
const CARD_THUMB_GAP = 10
const CARD_LINE_GAP = 3
const CARD_TAIL_LEN = 9
const CARD_TAIL_HALF = 8
const CARD_DOT_R = 5
const CARD_DOT_GAP = 4
const CARD_SHADOW: Shadow = { on: true, color: '#00000066', blur: 12, offsetY: 4 }
const CARD_DARK_BG = '#0f172a'
const CARD_LIGHT_BG = '#ffffff'

interface CardMetrics {
  title: string
  detail: string
  cardW: number
  cardH: number
  hasThumb: boolean
  cardX: number
  cardY: number
  anchorX: number
  anchorY: number
  width: number
  height: number
}

function cardMetrics(ctx: MarkerContext, input: MarkerInput, s: InfoCardSettings): CardMetrics {
  const titleObj = measureFittedLabel(ctx, input.label, s.text)
  const detailObj = measureFittedLabel(ctx, s.detail, s.subtext)
  const hasThumb = s.photo !== null

  const textColW = Math.max(titleObj.width, detailObj.width)
  const textColH =
    titleObj.height + (titleObj.label && detailObj.label ? CARD_LINE_GAP : 0) + detailObj.height

  const innerW = (hasThumb ? CARD_THUMB + (textColW > 0 ? CARD_THUMB_GAP : 0) : 0) + textColW
  const innerH = Math.max(hasThumb ? CARD_THUMB : 0, textColH, 24)
  const cardW = Math.max(64, innerW + CARD_PAD * 2)
  const cardH = Math.max(40, innerH + CARD_PAD * 2)

  const tailOffset = CARD_TAIL_LEN + CARD_DOT_GAP + CARD_DOT_R
  let cardX = -cardW / 2
  let cardY = -cardH / 2
  if (s.tailSide === 'bottom') {
    cardX = -cardW / 2
    cardY = -tailOffset - cardH
  } else if (s.tailSide === 'top') {
    cardX = -cardW / 2
    cardY = tailOffset
  } else if (s.tailSide === 'left') {
    cardX = tailOffset
    cardY = -cardH / 2
  } else {
    cardX = -tailOffset - cardW
    cardY = -cardH / 2
  }

  const pad = shadowPad(CARD_SHADOW)
  const dotExtent = CARD_DOT_R + 3
  const minX = Math.min(-dotExtent, cardX - pad.left)
  const maxX = Math.max(dotExtent, cardX + cardW + pad.right)
  const minY = Math.min(-dotExtent, cardY - pad.top)
  const maxY = Math.max(dotExtent, cardY + cardH + pad.bottom)

  return {
    title: titleObj.label,
    detail: detailObj.label,
    cardW,
    cardH,
    hasThumb,
    cardX,
    cardY,
    anchorX: -minX,
    anchorY: -minY,
    width: maxX - minX,
    height: maxY - minY,
  }
}

function cardBubblePath(
  ctx: MarkerContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  tailSide: InfoCardSettings['tailSide'],
): void {
  const cr = Math.max(0, Math.min(r, w / 2, h / 2))
  const midX = x + w / 2
  const midY = y + h / 2

  ctx.beginPath()
  ctx.moveTo(x + cr, y)
  if (tailSide === 'top') {
    ctx.lineTo(midX - CARD_TAIL_HALF, y)
    ctx.lineTo(midX, y - CARD_TAIL_LEN)
    ctx.lineTo(midX + CARD_TAIL_HALF, y)
  }
  ctx.lineTo(x + w - cr, y)
  ctx.arcTo(x + w, y, x + w, y + cr, cr)
  if (tailSide === 'right') {
    ctx.lineTo(x + w, midY - CARD_TAIL_HALF)
    ctx.lineTo(x + w + CARD_TAIL_LEN, midY)
    ctx.lineTo(x + w, midY + CARD_TAIL_HALF)
  }
  ctx.lineTo(x + w, y + h - cr)
  ctx.arcTo(x + w, y + h, x + w - cr, y + h, cr)
  if (tailSide === 'bottom') {
    ctx.lineTo(midX + CARD_TAIL_HALF, y + h)
    ctx.lineTo(midX, y + h + CARD_TAIL_LEN)
    ctx.lineTo(midX - CARD_TAIL_HALF, y + h)
  }
  ctx.lineTo(x + cr, y + h)
  ctx.arcTo(x, y + h, x, y + h - cr, cr)
  if (tailSide === 'left') {
    ctx.lineTo(x, midY + CARD_TAIL_HALF)
    ctx.lineTo(x - CARD_TAIL_LEN, midY)
    ctx.lineTo(x, midY - CARD_TAIL_HALF)
  }
  ctx.lineTo(x, y + cr)
  ctx.arcTo(x, y, x + cr, y, cr)
  ctx.closePath()
}

export function measureInfoCard(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as InfoCardSettings
  const m = cardMetrics(ctx, input, s)
  return scaleLayout(
    { width: m.width, height: m.height, anchorX: m.anchorX, anchorY: m.anchorY },
    input.size,
  )
}

export function drawInfoCard(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as InfoCardSettings
  const m = cardMetrics(ctx, input, s)
  const ax = layout.anchorX
  const ay = layout.anchorY
  const cx = ax + m.cardX
  const cy = ay + m.cardY
  const bg = s.theme === 'dark' ? CARD_DARK_BG : CARD_LIGHT_BG

  ctx.save()

  // Card bubble with pointer tail and accent border
  applyShadow(ctx, CARD_SHADOW, opts.scale)
  cardBubblePath(ctx, cx, cy, m.cardW, m.cardH, CARD_RADIUS, s.tailSide)
  ctx.fillStyle = bg
  ctx.fill()
  clearShadow(ctx)

  cardBubblePath(ctx, cx, cy, m.cardW, m.cardH, CARD_RADIUS, s.tailSide)
  ctx.strokeStyle = input.color
  ctx.lineWidth = 1.5
  ctx.stroke()

  // Anchor dot at marked spot (filled with accent colour)
  ctx.beginPath()
  ctx.arc(ax, ay, CARD_DOT_R, 0, Math.PI * 2)
  ctx.fillStyle = input.color
  ctx.fill()
  ctx.strokeStyle = s.theme === 'dark' ? '#ffffff' : '#0f172a'
  ctx.lineWidth = 2
  ctx.stroke()

  // Optional thumbnail
  let textX = cx + CARD_PAD
  if (m.hasThumb) {
    const thumbX = cx + CARD_PAD
    const thumbY = cy + (m.cardH - CARD_THUMB) / 2
    ctx.save()
    roundedRectPath(ctx, thumbX, thumbY, CARD_THUMB, CARD_THUMB, CARD_THUMB_RADIUS)
    ctx.clip()
    drawPhotoOrPlaceholder(ctx, s.photo, thumbX, thumbY, CARD_THUMB, CARD_THUMB, opts)
    ctx.restore()
    textX += CARD_THUMB + CARD_THUMB_GAP
  }

  // Title & detail text
  if (m.title && m.detail) {
    const titleH = s.text.size * 1.25
    const detailH = s.subtext.size * 1.25
    const topY = cy + (m.cardH - (titleH + CARD_LINE_GAP + detailH)) / 2
    applyTextStyle(ctx, s.text, m.title)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.title, textX, topY + titleH / 2)

    applyTextStyle(ctx, s.subtext, m.detail)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.detail, textX, topY + titleH + CARD_LINE_GAP + detailH / 2)
  } else if (m.title) {
    applyTextStyle(ctx, s.text, m.title)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.title, textX, cy + m.cardH / 2)
  } else if (m.detail) {
    applyTextStyle(ctx, s.subtext, m.detail)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.detail, textX, cy + m.cardH / 2)
  }

  ctx.restore()
}

// ---- Logo / emoji badge -----------------------------------------------

const LOGO_TILE_SIZE = 48
const LOGO_INSET = 4
const LOGO_TAIL_HALF = 7
const LOGO_TAIL_H = 8
const LOGO_SHADOW: Shadow = { on: true, color: '#00000066', blur: 8, offsetY: 3 }

function logoTilePath(
  ctx: MarkerContext,
  x: number,
  y: number,
  size: number,
  tile: LogoBadgeSettings['tile'],
): void {
  if (tile === 'circle') {
    ctx.beginPath()
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
    ctx.closePath()
    return
  }
  const r = tile === 'rounded' ? Math.min(12, size * 0.25) : 2
  roundedRectPath(ctx, x, y, size, size, r)
}

export function measureLogoBadge(_ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as LogoBadgeSettings
  const pad = shadowPad(LOGO_SHADOW)
  const tailH = s.tail ? LOGO_TAIL_H : 0
  const tileX = pad.left + 2
  const tileY = pad.top + 2
  const width = tileX + LOGO_TILE_SIZE + pad.right + 2
  const height = tileY + LOGO_TILE_SIZE + tailH + pad.bottom + 2
  const anchorX = tileX + LOGO_TILE_SIZE / 2
  const anchorY = s.tail ? tileY + LOGO_TILE_SIZE + tailH : tileY + LOGO_TILE_SIZE / 2
  return scaleLayout({ width, height, anchorX, anchorY }, input.size)
}

export function drawLogoBadge(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as LogoBadgeSettings
  const cx = layout.anchorX
  const tileX = cx - LOGO_TILE_SIZE / 2
  const tileY = s.tail
    ? layout.anchorY - LOGO_TAIL_H - LOGO_TILE_SIZE
    : layout.anchorY - LOGO_TILE_SIZE / 2
  const cy = tileY + LOGO_TILE_SIZE / 2

  ctx.save()

  applyShadow(ctx, LOGO_SHADOW, opts.scale)
  logoTilePath(ctx, tileX, tileY, LOGO_TILE_SIZE, s.tile)
  ctx.fillStyle = input.color
  ctx.fill()

  if (s.tail) {
    ctx.beginPath()
    ctx.moveTo(cx - LOGO_TAIL_HALF, tileY + LOGO_TILE_SIZE - 2)
    ctx.lineTo(cx, tileY + LOGO_TILE_SIZE + LOGO_TAIL_H)
    ctx.lineTo(cx + LOGO_TAIL_HALF, tileY + LOGO_TILE_SIZE - 2)
    ctx.closePath()
    ctx.fillStyle = input.color
    ctx.fill()
  }

  clearShadow(ctx)
  if (s.tail) {
    logoTilePath(ctx, tileX, tileY, LOGO_TILE_SIZE, s.tile)
    ctx.fillStyle = input.color
    ctx.fill()
  }

  if (s.image !== null) {
    const innerSize = LOGO_TILE_SIZE - LOGO_INSET * 2
    const ix = tileX + LOGO_INSET
    const iy = tileY + LOGO_INSET
    ctx.save()
    logoTilePath(ctx, ix, iy, innerSize, s.tile)
    ctx.clip()
    drawPhotoOrPlaceholder(ctx, s.image, ix, iy, innerSize, innerSize, opts, 'contain')
    ctx.restore()
  } else if (s.emoji) {
    ctx.font = '24px "Segoe UI Emoji", "Segoe UI"'
    ctx.fillStyle = '#0f172a'
    ctx.direction = textDirection(s.emoji)
    ctx.letterSpacing = '0px'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(s.emoji, cx, cy)
  }

  ctx.restore()
}
