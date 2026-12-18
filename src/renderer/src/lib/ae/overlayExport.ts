import type {
  AeBezierPath,
  AeDropShadowEffect,
  AeMarkerAsset,
  AeNullMarker,
  AeOverlayItem,
  AeOverlayShapeLayer,
  AeOverlayStroke,
  AeOverlayTextLayer,
  AeRgb01,
  AeShapeGroup,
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
  type PointCurves,
  type TextShadow,
  type TextStyle,
} from '../drawings/model'
import { markerLayout } from '../markers/images'
import { normalizeColorToHex } from '../styleMap'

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

  const candidates = [inH, outH, prev]
  for (const cand of candidates) {
    if (!cand) continue
    const dx = end[0] - cand[0]
    const dy = end[1] - cand[1]
    if (Math.hypot(dx, dy) > 1e-4) {
      return { tip: end, angleRad: Math.atan2(dy, dx) }
    }
  }
  return null
}

function arrowheadGroup(tip: Pt, angleRad: number, widthPx: number, color: AeRgb01, alpha: number): AeShapeGroup {
  // Matches MapLibre layers.ts:360 + images.ts:107-111 arrowhead proportions.
  const scale = Math.max(0.5, widthPx / 3) * 0.5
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

function buildTextLayerFromDrawing(
  name: string,
  text: string,
  pos: Pt,
  style: TextStyle,
  drawingScale: number,
  options: { rotatable: boolean; pathMask?: AeBezierPath } = { rotatable: true },
): AeOverlayTextLayer {
  const { rgb: textRgb, alpha: textAlpha } = parseColorWithAlpha(style.color)
  const { rgb: haloRgb } = parseColorWithAlpha(style.haloColor)
  const content = style.uppercase ? text.toLocaleUpperCase() : text
  const dropShadow = textShadowToDropShadow(style.shadow, drawingScale)
  const haloWidth = style.haloWidth > 0 ? round2(style.haloWidth * drawingScale) : undefined

  let backgroundBox: AeTextBackground | undefined
  if (options.rotatable && style.background !== 'none') {
    const { rgb: bgRgb, alpha: bgAlpha } = parseColorWithAlpha(style.backgroundColor)
    backgroundBox = {
      kind: style.background,
      color: bgRgb,
      padX: round2(0.6 * style.size * drawingScale),
      padY: round2(0.3 * style.size * drawingScale),
      opacity: round4(bgAlpha),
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
    size: round2(style.size * drawingScale),
    color: textRgb,
    ...(haloWidth && { haloColor: haloRgb, haloWidth }),
    ...(style.letterSpacing !== 0 && { tracking: round2(style.letterSpacing * 1000) }),
    justify: 'center',
    anchorAlign: options.pathMask ? 'baseline' : 'center-middle',
    opacity: round4(Math.max(0, Math.min(1, style.opacity * textAlpha))),
    ...(options.pathMask && { pathMask: options.pathMask }),
    ...(dropShadow && { effects: { dropShadow } }),
    ...(backgroundBox && { backgroundBox }),
  }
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

export function buildAeOverlays(opts: AeOverlayBuildOptions): AeOverlayBuildResult {
  const { drawings, bounds, plan, drawingScale } = opts
  const toCompPx = makeToCompPx(bounds, plan.zoom)
  const overlays: AeOverlayItem[] = []
  const markerAssets: AeMarkerAsset[] = []
  const markerNulls: AeNullMarker[] = []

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
          if (endTan) groups.push(arrowheadGroup(endTan.tip, endTan.angleRad, widthPx, rgb, 1))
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
            lineCap: leg.routed && style.dash === 'dotted' ? 'round' : 'round',
            lineJoin: 'round',
            ...(leg.routed ? (mainDashes && { dashes: mainDashes }) : (gapDashes && { dashes: gapDashes })),
          }],
        }))

        if (style.arrow) {
          const endTan = endTangentPoint(drawing.path, undefined, toCompPx)
          if (endTan) groups.push(arrowheadGroup(endTan.tip, endTan.angleRad, widthPx, rgb, 1))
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
        const pos = toCompPx(drawing.at)
        overlays.push(buildTextLayerFromDrawing(name, drawing.text, pos, drawing.style, drawingScale, { rotatable: true }))
        break
      }

      case 'curvedText': {
        let pathMask = curvesToBezierPath(drawing.points, drawing.curves, false, toCompPx)
        const n = pathMask.vertices.length
        if (n >= 2 && pathMask.vertices[n - 1][0] < pathMask.vertices[0][0]) {
          pathMask = reverseBezierPath(pathMask)
        }
        overlays.push(buildTextLayerFromDrawing(name, drawing.text, [0, 0], drawing.style, drawingScale, {
          rotatable: false,
          pathMask,
        }))
        break
      }

      case 'pin': {
        // Implemented in Tasks 4 & 5.
        break
      }
    }
  }

  return { overlays, markerAssets, markerNulls }
}
