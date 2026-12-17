import type { CardSide, MarkerSettings, Shadow } from '../model'
import {
  MAX_TEXT_PX,
  applyShadow,
  applyTextStyle,
  clearShadow,
  drawGlow,
  drawIcon,
  fitText,
  formatText,
  roundedRectPath,
  scaleLayout,
  shadowPad,
  withAlpha,
  type DrawOptions,
  type MarkerContext,
  type MarkerInput,
  type MarkerLayout,
} from '../render'

type PillSettings = Extract<MarkerSettings, { design: 'iconPill' }>
type CalloutSettings = Extract<MarkerSettings, { design: 'pulseCallout' }>
type ChipSettings = Extract<MarkerSettings, { design: 'glassChip' }>
type FlagSettings = Extract<MarkerSettings, { design: 'flag' }>
type SpotlightSettings = Extract<MarkerSettings, { design: 'spotlight' }>

// ---- Icon pill --------------------------------------------------------

const PILL_PAD_X = 12
const PILL_PAD_Y = 7
const PILL_ICON_SIZE = 16
const PILL_DIVIDER_GAP = 7
const PILL_TAG_POINT = 10
const PILL_TAIL_HALF_W = 6
const PILL_TAIL_H = 7
const PILL_SHADOW: Shadow = { on: true, color: '#00000066', blur: 8, offsetY: 3 }

interface PillMetrics {
  label: string
  textW: number
  boxW: number
  boxH: number
  tagPoint: number
  tailH: number
  outlinePad: number
  pad: ReturnType<typeof shadowPad>
}

function pillMetrics(ctx: MarkerContext, input: MarkerInput, s: PillSettings): PillMetrics {
  ctx.save()
  applyTextStyle(ctx, s.text)
  const label = fitText(ctx, formatText(input.label, s.text), MAX_TEXT_PX)
  const textW = label ? ctx.measureText(label).width : 0
  ctx.restore()

  const hasIcon = s.icon !== null
  const hasText = label.length > 0
  const dividerW = hasIcon && hasText ? PILL_DIVIDER_GAP * 2 + 1 : 0
  const contentW = (hasIcon ? PILL_ICON_SIZE : 0) + dividerW + textW
  const contentH = Math.max(hasIcon ? PILL_ICON_SIZE : 0, s.text.size * 1.25)
  const boxH = Math.max(28, contentH + PILL_PAD_Y * 2)
  const tagPoint = s.shape === 'tag' ? PILL_TAG_POINT : 0
  const minW = s.tail ? boxH + 14 : boxH
  const boxW = Math.max(minW, contentW + PILL_PAD_X * 2) + tagPoint
  const tailH = s.tail ? PILL_TAIL_H : 0
  const outlinePad = Math.ceil(s.outline.width / 2) + 1
  const pad = shadowPad(PILL_SHADOW)

  return { label, textW, boxW, boxH, tagPoint, tailH, outlinePad, pad }
}

function pillShapePath(
  ctx: MarkerContext,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: PillSettings['shape'],
  tail: boolean,
  tagPoint: number,
): void {
  const rightBody = x + w - tagPoint
  const r = shape === 'pill' ? h / 2 : 6
  const tx = x + (w - tagPoint) / 2
  const tailHalf = Math.min(PILL_TAIL_HALF_W, Math.max(2, (w - tagPoint - 2 * r) / 2))

  if (!tail && shape !== 'tag') {
    roundedRectPath(ctx, x, y, w, h, r)
    return
  }

  ctx.beginPath()
  ctx.moveTo(x + r, y)
  if (shape === 'tag') {
    ctx.lineTo(rightBody, y)
    ctx.lineTo(x + w, y + h / 2)
    ctx.lineTo(rightBody, y + h)
  } else {
    ctx.lineTo(x + w - r, y)
    ctx.arcTo(x + w, y, x + w, y + r, r)
    ctx.lineTo(x + w, y + h - r)
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
  }

  if (tail) {
    ctx.lineTo(tx + tailHalf, y + h)
    ctx.lineTo(tx, y + h + PILL_TAIL_H)
    ctx.lineTo(tx - tailHalf, y + h)
  }

  ctx.lineTo(x + r, y + h)
  ctx.arcTo(x, y + h, x, y + h - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

export function measureIconPill(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as PillSettings
  const m = pillMetrics(ctx, input, s)
  const boxX = m.pad.left + m.outlinePad
  const boxY = m.pad.top + m.outlinePad
  const width = boxX + m.boxW + m.outlinePad + m.pad.right
  const height = boxY + m.boxH + m.tailH + m.outlinePad + m.pad.bottom
  const anchorX = s.tail ? boxX + (m.boxW - m.tagPoint) / 2 : boxX + m.boxW / 2
  const anchorY = s.tail ? boxY + m.boxH + m.tailH : boxY + m.boxH / 2
  return scaleLayout({ width, height, anchorX, anchorY }, input.size)
}

export function drawIconPill(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as PillSettings
  const m = pillMetrics(ctx, input, s)
  const boxX = s.tail ? layout.anchorX - (m.boxW - m.tagPoint) / 2 : layout.anchorX - m.boxW / 2
  const boxY = s.tail ? layout.anchorY - m.tailH - m.boxH : layout.anchorY - m.boxH / 2
  const midY = boxY + m.boxH / 2

  ctx.save()
  applyShadow(ctx, PILL_SHADOW, opts.scale)
  pillShapePath(ctx, boxX, boxY, m.boxW, m.boxH, s.shape, s.tail, m.tagPoint)
  ctx.fillStyle = input.color
  ctx.fill()
  clearShadow(ctx)

  if (s.outline.width > 0) {
    pillShapePath(ctx, boxX, boxY, m.boxW, m.boxH, s.shape, s.tail, m.tagPoint)
    ctx.strokeStyle = s.outline.color
    ctx.lineWidth = s.outline.width
    ctx.lineJoin = 'round'
    ctx.stroke()
  }

  let cursorX = boxX + PILL_PAD_X
  if (s.icon !== null) {
    const iconCenterX = m.label ? cursorX + PILL_ICON_SIZE / 2 : boxX + (m.boxW - m.tagPoint) / 2
    drawIcon(ctx, s.icon, iconCenterX, midY, PILL_ICON_SIZE, s.text.color, opts.drawPath)
    cursorX += PILL_ICON_SIZE
    if (m.label) {
      cursorX += PILL_DIVIDER_GAP
      ctx.beginPath()
      ctx.moveTo(cursorX, midY - 7)
      ctx.lineTo(cursorX, midY + 7)
      ctx.strokeStyle = withAlpha(s.text.color, 0.35)
      ctx.lineWidth = 1
      ctx.stroke()
      cursorX += 1 + PILL_DIVIDER_GAP
    }
  }

  if (m.label) {
    applyTextStyle(ctx, s.text)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.label, cursorX, midY)
  }
  ctx.restore()
}

// ---- Pulse callout ----------------------------------------------------

const CALLOUT_OUTER_RING = 16
const CALLOUT_MID_RING = 7.5
const CALLOUT_CORE_DOT = 4
const CALLOUT_PAD_X = 16
const CALLOUT_PAD_Y = 10
const CALLOUT_ARROW_SIZE = 13
const CALLOUT_ARROW_GAP = 10
const CALLOUT_HALO_PAD = 4
const CALLOUT_SHADOW: Shadow = { on: true, color: '#00000073', blur: 12, offsetY: 4 }

const SIDE_VECTORS: Record<CardSide, readonly [number, number]> = {
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
  nw: [-1, -1],
}

interface CalloutGeometry {
  label: string
  textW: number
  cardX: number
  cardY: number
  cardW: number
  cardH: number
  dx: number
  dy: number
  minX: number
  minY: number
  width: number
  height: number
}

function calloutGeometry(ctx: MarkerContext, input: MarkerInput, s: CalloutSettings): CalloutGeometry {
  ctx.save()
  applyTextStyle(ctx, s.text)
  const label = fitText(ctx, formatText(input.label, s.text), MAX_TEXT_PX)
  const textW = label ? ctx.measureText(label).width : 0
  ctx.restore()

  const arrowW = s.arrow ? (label ? CALLOUT_ARROW_GAP : 0) + CALLOUT_ARROW_SIZE : 0
  const cardW = Math.max(48, textW + arrowW + CALLOUT_PAD_X * 2)
  const cardH = Math.max(34, Math.max(s.text.size * 1.25, s.arrow ? CALLOUT_ARROW_SIZE : 0) + CALLOUT_PAD_Y * 2)

  const [dx, dy] = SIDE_VECTORS[s.cardSide]
  const gap = s.leader === 'none' ? 18 : 34

  let cardX = -cardW / 2
  if (dx > 0) cardX = gap
  else if (dx < 0) cardX = -gap - cardW

  let cardY = -cardH / 2
  if (dy < 0) cardY = -gap - cardH
  else if (dy > 0) cardY = gap

  const dotExtent = CALLOUT_OUTER_RING + (s.glow ? 6 : 2)
  const halo = s.glow ? CALLOUT_HALO_PAD : 0
  const sPad = shadowPad(CALLOUT_SHADOW)

  const minX = Math.min(-dotExtent, cardX - halo - sPad.left)
  const maxX = Math.max(dotExtent, cardX + cardW + halo + sPad.right)
  const minY = Math.min(-dotExtent, cardY - halo - sPad.top)
  const maxY = Math.max(dotExtent, cardY + cardH + halo + sPad.bottom)

  return {
    label,
    textW,
    cardX,
    cardY,
    cardW,
    cardH,
    dx,
    dy,
    minX,
    minY,
    width: maxX - minX,
    height: maxY - minY,
  }
}

export function measurePulseCallout(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as CalloutSettings
  const g = calloutGeometry(ctx, input, s)
  return scaleLayout(
    {
      width: g.width,
      height: g.height,
      anchorX: -g.minX,
      anchorY: -g.minY,
    },
    input.size,
  )
}

export function drawPulseCallout(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as CalloutSettings
  const g = calloutGeometry(ctx, input, s)
  const ax = layout.anchorX
  const ay = layout.anchorY
  const cx = ax + g.cardX
  const cy = ay + g.cardY

  ctx.save()

  // 1. Leader line (drawn beneath the dot and card)
  if (s.leader !== 'none') {
    let attachX = ax
    let attachY = ay
    if (g.dx !== 0 && g.dy !== 0) {
      attachX = g.dx > 0 ? cx + Math.min(24, g.cardW / 2) : cx + g.cardW - Math.min(24, g.cardW / 2)
      attachY = g.dy < 0 ? cy + g.cardH : cy
    } else if (g.dx === 0) {
      attachX = ax
      attachY = g.dy < 0 ? cy + g.cardH : cy
    } else {
      attachX = g.dx > 0 ? cx : cx + g.cardW
      attachY = ay
    }

    ctx.beginPath()
    ctx.moveTo(ax, ay)
    if (s.leader === 'elbow' && g.dx !== 0 && g.dy !== 0) {
      ctx.lineTo(attachX, ay)
      ctx.lineTo(attachX, attachY)
    } else {
      ctx.lineTo(attachX, attachY)
    }
    ctx.strokeStyle = withAlpha(s.ringColor, 0.7)
    ctx.lineWidth = 1.25
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
  }

  // 2. Ringed dot at anchor
  if (s.glow) {
    drawGlow(ctx, ax, ay, CALLOUT_OUTER_RING + 5, s.ringColor, 0.35)
  }
  ctx.beginPath()
  ctx.arc(ax, ay, CALLOUT_OUTER_RING, 0, Math.PI * 2)
  ctx.fillStyle = withAlpha(s.ringColor, 0.14)
  ctx.fill()
  ctx.strokeStyle = withAlpha(s.ringColor, 0.5)
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(ax, ay, CALLOUT_MID_RING, 0, Math.PI * 2)
  ctx.fillStyle = s.ringColor
  ctx.fill()

  ctx.beginPath()
  ctx.arc(ax, ay, CALLOUT_CORE_DOT, 0, Math.PI * 2)
  ctx.fillStyle = s.dotColor
  ctx.fill()

  // 3. Card outer glow halo
  const cardRadius = Math.min(s.radius, g.cardH / 2)
  if (s.glow) {
    roundedRectPath(
      ctx,
      cx - CALLOUT_HALO_PAD,
      cy - CALLOUT_HALO_PAD,
      g.cardW + CALLOUT_HALO_PAD * 2,
      g.cardH + CALLOUT_HALO_PAD * 2,
      cardRadius + CALLOUT_HALO_PAD,
    )
    ctx.fillStyle = withAlpha(s.ringColor, 0.14)
    ctx.fill()
  }

  // 4. Card body
  applyShadow(ctx, CALLOUT_SHADOW, opts.scale)
  roundedRectPath(ctx, cx, cy, g.cardW, g.cardH, cardRadius)
  ctx.fillStyle = s.cardColor
  ctx.fill()
  clearShadow(ctx)

  // 5. Card text and optional arrow
  const midY = cy + g.cardH / 2
  let textX = cx + CALLOUT_PAD_X
  if (g.label) {
    applyTextStyle(ctx, s.text)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(g.label, textX, midY)
    textX += g.textW + CALLOUT_ARROW_GAP
  }

  if (s.arrow) {
    const arrowLeft = g.label ? textX : cx + (g.cardW - CALLOUT_ARROW_SIZE) / 2
    const arrowTop = midY - CALLOUT_ARROW_SIZE / 2
    const scale = CALLOUT_ARROW_SIZE / 24
    ctx.save()
    ctx.translate(arrowLeft, arrowTop)
    ctx.scale(scale, scale)
    ctx.strokeStyle = s.text.color
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(7, 17)
    ctx.lineTo(17, 7)
    ctx.moveTo(9, 7)
    ctx.lineTo(17, 7)
    ctx.lineTo(17, 15)
    ctx.stroke()
    ctx.restore()
  }

  ctx.restore()
}

// ---- Glass chip -------------------------------------------------------

const CHIP_DOT_R = 6
const CHIP_HALO_R = 11
const CHIP_GLOW_R = 16
const CHIP_STEM_LEN = 22
const CHIP_PAD_X = 12
const CHIP_PAD_Y = 8
const CHIP_LINE_GAP = 3
const CHIP_RADIUS = 10

interface ChipMetrics {
  title: string
  subtitle: string
  chipW: number
  chipH: number
  dotPad: number
  chipX: number
  chipY: number
  width: number
  height: number
  anchorX: number
  anchorY: number
}

function chipMetrics(ctx: MarkerContext, input: MarkerInput, s: ChipSettings): ChipMetrics {
  ctx.save()
  applyTextStyle(ctx, s.text)
  const title = fitText(ctx, formatText(input.label, s.text), MAX_TEXT_PX)
  const titleW = title ? ctx.measureText(title).width : 0
  ctx.restore()

  let subtitle = ''
  let subW = 0
  if (s.subtitle.trim().length > 0) {
    ctx.save()
    applyTextStyle(ctx, s.subtext)
    subtitle = fitText(ctx, formatText(s.subtitle, s.subtext), MAX_TEXT_PX)
    subW = subtitle ? ctx.measureText(subtitle).width : 0
    ctx.restore()
  }

  const titleH = title ? s.text.size * 1.25 : 0
  const subH = subtitle ? s.subtext.size * 1.25 : 0
  const linesH = titleH + (title && subtitle ? CHIP_LINE_GAP : 0) + subH
  const chipW = Math.max(48, Math.max(titleW, subW) + CHIP_PAD_X * 2)
  const chipH = Math.max(30, linesH + CHIP_PAD_Y * 2)

  const dotPad = s.glow ? CHIP_GLOW_R : CHIP_HALO_R + 2
  const anchorX = dotPad
  const height = Math.max(dotPad * 2, chipH + 6)
  const anchorY = height / 2
  const chipX = anchorX + CHIP_DOT_R + CHIP_STEM_LEN
  const chipY = anchorY - chipH / 2
  const width = chipX + chipW + 4

  return { title, subtitle, chipW, chipH, dotPad, chipX, chipY, width, height, anchorX, anchorY }
}

export function measureGlassChip(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as ChipSettings
  const m = chipMetrics(ctx, input, s)
  return scaleLayout(
    { width: m.width, height: m.height, anchorX: m.anchorX, anchorY: m.anchorY },
    input.size,
  )
}

export function drawGlassChip(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  _opts: DrawOptions,
): void {
  const s = input.settings as ChipSettings
  const m = chipMetrics(ctx, input, s)
  const ax = layout.anchorX
  const ay = layout.anchorY
  const chipX = ax + CHIP_DOT_R + CHIP_STEM_LEN
  const chipY = ay - m.chipH / 2

  ctx.save()

  // Connector stem
  ctx.beginPath()
  ctx.moveTo(ax + CHIP_DOT_R, ay)
  ctx.lineTo(chipX, ay)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
  ctx.lineWidth = 1.2
  ctx.stroke()

  // Glowing dot
  if (s.glow) {
    drawGlow(ctx, ax, ay, CHIP_GLOW_R, s.dotColor, 0.6)
  }
  ctx.beginPath()
  ctx.arc(ax, ay, CHIP_HALO_R, 0, Math.PI * 2)
  ctx.fillStyle = withAlpha(s.dotColor, 0.25)
  ctx.fill()

  ctx.beginPath()
  ctx.arc(ax, ay, CHIP_DOT_R, 0, Math.PI * 2)
  ctx.fillStyle = s.dotColor
  ctx.fill()

  // Tinted glass chip (see-through tint, no backdrop blur)
  roundedRectPath(ctx, chipX, chipY, m.chipW, m.chipH, CHIP_RADIUS)
  ctx.fillStyle = withAlpha(s.tint, s.tintOpacity)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
  ctx.lineWidth = 1
  ctx.stroke()

  // Title & subtitle
  const textX = chipX + CHIP_PAD_X
  if (m.title && m.subtitle) {
    const titleH = s.text.size * 1.25
    const subH = s.subtext.size * 1.25
    const topY = chipY + (m.chipH - (titleH + CHIP_LINE_GAP + subH)) / 2
    applyTextStyle(ctx, s.text)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.title, textX, topY + titleH / 2)

    applyTextStyle(ctx, s.subtext)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.subtitle, textX, topY + titleH + CHIP_LINE_GAP + subH / 2)
  } else if (m.title) {
    applyTextStyle(ctx, s.text)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.title, textX, chipY + m.chipH / 2)
  } else if (m.subtitle) {
    applyTextStyle(ctx, s.subtext)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.subtitle, textX, chipY + m.chipH / 2)
  }

  ctx.restore()
}

// ---- Flag -------------------------------------------------------------

const FLAG_PAD_LEFT = 10
const FLAG_PAD_RIGHT = 12
const FLAG_PAD_Y = 6
const FLAG_NOTCH = 9
const FLAG_POLE_W = 2.5
const FLAG_BASE_SHADOW_RX = 7
const FLAG_BASE_SHADOW_RY = 3
const FLAG_SHADOW: Shadow = { on: true, color: '#00000059', blur: 5, offsetY: 2 }

interface FlagMetrics {
  label: string
  bannerW: number
  bannerH: number
  poleH: number
  pad: ReturnType<typeof shadowPad>
  anchorX: number
  anchorY: number
  width: number
  height: number
}

function flagMetrics(ctx: MarkerContext, input: MarkerInput, s: FlagSettings): FlagMetrics {
  ctx.save()
  applyTextStyle(ctx, s.text)
  const label = fitText(ctx, formatText(input.label, s.text), MAX_TEXT_PX)
  const textW = label ? ctx.measureText(label).width : 0
  ctx.restore()

  const notch = s.flagShape === 'swallowtail' ? FLAG_NOTCH : 0
  const bannerH = Math.max(24, s.text.size * 1.25 + FLAG_PAD_Y * 2)
  const bannerW = Math.max(32, textW + FLAG_PAD_LEFT + FLAG_PAD_RIGHT) + notch
  const poleH = Math.max(bannerH + 6, s.poleHeight)
  const pad = shadowPad(FLAG_SHADOW)

  const anchorX = Math.max(FLAG_BASE_SHADOW_RX + 2, pad.left + FLAG_POLE_W)
  const anchorY = pad.top + 2 + poleH
  const width = anchorX + FLAG_POLE_W / 2 + bannerW + pad.right + 2
  const height = anchorY + FLAG_BASE_SHADOW_RY + 3

  return { label, bannerW, bannerH, poleH, pad, anchorX, anchorY, width, height }
}

export function measureFlag(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as FlagSettings
  const m = flagMetrics(ctx, input, s)
  return scaleLayout(
    { width: m.width, height: m.height, anchorX: m.anchorX, anchorY: m.anchorY },
    input.size,
  )
}

export function drawFlag(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as FlagSettings
  const m = flagMetrics(ctx, input, s)
  const ax = layout.anchorX
  const ay = layout.anchorY
  const poleTop = ay - m.poleH
  const bx = ax + FLAG_POLE_W / 2
  const by = poleTop + 1

  ctx.save()

  // Ground shadow ellipse at pole base
  ctx.save()
  ctx.translate(ax, ay)
  ctx.scale(1, FLAG_BASE_SHADOW_RY / FLAG_BASE_SHADOW_RX)
  ctx.beginPath()
  ctx.arc(0, 0, FLAG_BASE_SHADOW_RX, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
  ctx.fill()
  ctx.restore()

  // Flag banner
  applyShadow(ctx, FLAG_SHADOW, opts.scale)
  ctx.beginPath()
  ctx.moveTo(bx, by)
  ctx.lineTo(bx + m.bannerW, by)
  if (s.flagShape === 'swallowtail') {
    ctx.lineTo(bx + m.bannerW - FLAG_NOTCH, by + m.bannerH / 2)
  }
  ctx.lineTo(bx + m.bannerW, by + m.bannerH)
  ctx.lineTo(bx, by + m.bannerH)
  ctx.closePath()
  ctx.fillStyle = input.color
  ctx.fill()
  clearShadow(ctx)

  // Pole
  ctx.beginPath()
  ctx.moveTo(ax, poleTop)
  ctx.lineTo(ax, ay)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = FLAG_POLE_W
  ctx.lineCap = 'round'
  ctx.stroke()

  // Label inside banner
  if (m.label) {
    applyTextStyle(ctx, s.text)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(m.label, bx + FLAG_PAD_LEFT, by + m.bannerH / 2)
  }

  ctx.restore()
}

// ---- Spotlight (label only; ring & dim are map layers in Task 6) ------

const SPOTLIGHT_GAP = 12
const SPOTLIGHT_PAD_X = 8
const SPOTLIGHT_SHADOW: Shadow = { on: true, color: '#000000cc', blur: 4, offsetY: 1 }

function spotlightLabel(ctx: MarkerContext, input: MarkerInput, s: SpotlightSettings): string {
  const trimmed = input.label.trim()
  if (!trimmed) return ''
  ctx.save()
  applyTextStyle(ctx, s.text)
  const fitted = fitText(ctx, formatText(trimmed, s.text), MAX_TEXT_PX)
  ctx.restore()
  return fitted
}

export function measureSpotlight(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as SpotlightSettings
  const label = spotlightLabel(ctx, input, s)
  if (!label) {
    return scaleLayout({ width: 2, height: 2, anchorX: 1, anchorY: 1 }, input.size)
  }
  ctx.save()
  applyTextStyle(ctx, s.text)
  const textW = ctx.measureText(label).width
  ctx.restore()

  const textH = s.text.size * 1.25
  const pad = shadowPad(SPOTLIGHT_SHADOW)
  const width = textW + SPOTLIGHT_PAD_X * 2 + pad.left + pad.right
  const anchorY = 2
  const height = anchorY + SPOTLIGHT_GAP + textH + pad.bottom
  return scaleLayout({ width, height, anchorX: width / 2, anchorY }, input.size)
}

export function drawSpotlight(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as SpotlightSettings
  const label = spotlightLabel(ctx, input, s)
  if (!label) return

  const textH = s.text.size * 1.25
  ctx.save()
  applyTextStyle(ctx, s.text)
  applyShadow(ctx, SPOTLIGHT_SHADOW, opts.scale)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, layout.anchorX, layout.anchorY + SPOTLIGHT_GAP + textH / 2)
  ctx.restore()
}
