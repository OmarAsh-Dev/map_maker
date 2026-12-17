import type { MarkerSettings, Shadow } from '../model'
import {
  MAX_TEXT_PX,
  applyShadow,
  applyTextStyle,
  badgeShapePath,
  clearShadow,
  drawGlow,
  drawIcon,
  fitText,
  formatText,
  scaleLayout,
  shadowPad,
  textDirection,
  withAlpha,
  type DrawOptions,
  type MarkerContext,
  type MarkerInput,
  type MarkerLayout,
} from '../render'

type BadgeSettings = Extract<MarkerSettings, { design: 'iconBadge' }>
type StopSettings = Extract<MarkerSettings, { design: 'numberedStop' }>
type DotSettings = Extract<MarkerSettings, { design: 'pulseDot' }>

const ICON_BADGE_RADIUS = 18
const ICON_BADGE_ICON_SIZE = 18
const STOP_RADIUS = 15
const STOP_BORDER = 2.5
const STOP_SHADOW: Shadow = { on: true, color: '#00000066', blur: 6, offsetY: 2 }
const STOP_LABEL_GAP = 6
const DOT_RADIUS = 7
const PULSE_RING_RADII: Record<1 | 2 | 3, readonly number[]> = {
  1: [16],
  2: [16, 26],
  3: [16, 26, 36],
}

// ---- Icon badge -------------------------------------------------------

export function measureIconBadge(_ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as BadgeSettings
  const pad = shadowPad(s.shadow)
  const half = ICON_BADGE_RADIUS + s.border.width / 2 + 2
  const width = half * 2 + pad.left + pad.right
  const height = half * 2 + pad.top + pad.bottom
  return scaleLayout(
    {
      width,
      height,
      anchorX: pad.left + half,
      anchorY: pad.top + half,
    },
    input.size,
  )
}

export function drawIconBadge(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as BadgeSettings
  const cx = layout.anchorX
  const cy = layout.anchorY

  ctx.save()
  applyShadow(ctx, s.shadow, opts.scale)
  badgeShapePath(ctx, cx, cy, ICON_BADGE_RADIUS, s.shape)
  ctx.fillStyle = input.color
  ctx.fill()
  clearShadow(ctx)

  if (s.border.width > 0) {
    badgeShapePath(ctx, cx, cy, ICON_BADGE_RADIUS, s.shape)
    ctx.strokeStyle = s.border.color
    ctx.lineWidth = s.border.width
    ctx.stroke()
  }

  drawIcon(ctx, s.icon, cx, cy, ICON_BADGE_ICON_SIZE, s.iconColor, opts.drawPath)
  ctx.restore()
}

// ---- Numbered stop ----------------------------------------------------

function resolveStopLabel(ctx: MarkerContext, input: MarkerInput, s: StopSettings): string {
  const trimmed = input.label.trim()
  if (!trimmed) return ''
  const raw = formatText(trimmed, s.text)
  ctx.save()
  applyTextStyle(ctx, s.text, raw)
  const fitted = fitText(ctx, raw, MAX_TEXT_PX)
  ctx.restore()
  return fitted
}

export function measureNumberedStop(ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as StopSettings
  const pad = shadowPad(STOP_SHADOW)
  const half = STOP_RADIUS + STOP_BORDER / 2 + 2

  const label = resolveStopLabel(ctx, input, s)
  let labelW = 0
  let labelH = 0
  if (label) {
    ctx.save()
    applyTextStyle(ctx, s.text, label)
    labelW = ctx.measureText(label).width + 8
    labelH = STOP_LABEL_GAP + s.text.size * 1.25 + 4
    ctx.restore()
  }

  const badgeW = half * 2 + pad.left + pad.right
  const width = Math.max(badgeW, labelW)
  const anchorX = width / 2
  const anchorY = pad.top + half
  const height = anchorY + Math.max(half + pad.bottom, half + labelH)

  return scaleLayout({ width, height, anchorX, anchorY }, input.size)
}

export function drawNumberedStop(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  opts: DrawOptions,
): void {
  const s = input.settings as StopSettings
  const cx = layout.anchorX
  const cy = layout.anchorY
  const badgeText = input.stopText && input.stopText.length > 0 ? input.stopText : '?'

  ctx.save()
  applyShadow(ctx, STOP_SHADOW, opts.scale)
  badgeShapePath(ctx, cx, cy, STOP_RADIUS, s.shape)
  ctx.fillStyle = input.color
  ctx.fill()
  clearShadow(ctx)

  badgeShapePath(ctx, cx, cy, STOP_RADIUS, s.shape)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = STOP_BORDER
  ctx.stroke()

  const numFontSize = badgeText.length > 2 ? 10 : 13
  ctx.font = `bold ${numFontSize}px "${s.text.font}"`
  ctx.fillStyle = s.numberColor
  ctx.direction = textDirection(badgeText)
  ctx.letterSpacing = '0px'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(badgeText, cx, cy)

  const label = resolveStopLabel(ctx, input, s)
  if (label) {
    applyTextStyle(ctx, s.text, label)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)'
    ctx.shadowBlur = 4 * opts.scale
    ctx.shadowOffsetY = 1 * opts.scale
    ctx.fillText(label, cx, cy + STOP_RADIUS + STOP_BORDER / 2 + STOP_LABEL_GAP)
  }
  ctx.restore()
}

// ---- Pulse dot --------------------------------------------------------

export function measurePulseDot(_ctx: MarkerContext, input: MarkerInput): MarkerLayout {
  const s = input.settings as DotSettings
  const rings = PULSE_RING_RADII[s.rings]
  const outer = rings[rings.length - 1]
  const half = outer + (s.glow ? 6 : 2)
  return scaleLayout(
    {
      width: half * 2,
      height: half * 2,
      anchorX: half,
      anchorY: half,
    },
    input.size,
  )
}

export function drawPulseDot(
  ctx: MarkerContext,
  input: MarkerInput,
  layout: MarkerLayout,
  _opts: DrawOptions,
): void {
  const s = input.settings as DotSettings
  const cx = layout.anchorX
  const cy = layout.anchorY
  const rings = PULSE_RING_RADII[s.rings]
  const outer = rings[rings.length - 1]

  ctx.save()
  if (s.glow) {
    drawGlow(ctx, cx, cy, outer + 4, input.color, 0.45)
  }

  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]
    const alpha = 0.34 - i * 0.09
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = withAlpha(input.color, alpha)
    ctx.fill()
    ctx.strokeStyle = withAlpha(input.color, alpha + 0.14)
    ctx.lineWidth = 1
    ctx.stroke()
  }

  ctx.beginPath()
  ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2)
  ctx.fillStyle = input.color
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2.5
  ctx.stroke()
  ctx.restore()
}
