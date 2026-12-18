import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { areStrokesHidden, normalizeColorToHex, type LayerMap } from '../styleMap'

export type Rgb01 = [number, number, number]

export interface StrokeStyleEval {
  color: Rgb01
  widthPx: number
  dashes?: number[]
}

export interface LineStyleEval {
  color: Rgb01
  widthPx: number
  opacity: number
  dashes?: number[]
  outline?: StrokeStyleEval
  hatching?: StrokeStyleEval
}

export interface TextStyleEval {
  font: string
  sizePx: number
  color: Rgb01
  haloColor?: Rgb01
  haloWidthPx?: number
  opacity: number
}

interface LooseLayer {
  id: string
  type?: string
  minzoom?: number
  maxzoom?: number
  layout?: Record<string, unknown>
  paint?: Record<string, unknown>
}

const DEFAULT_GREY: Rgb01 = [0.5, 0.5, 0.5]
const DEFAULT_BG: Rgb01 = [0.95, 0.94, 0.9]
const HATCHING_RE = /(?:^|[-_])hatching(?:$|[-_])/i
const TUNNEL_RE = /(?:^|[-_])tunnel(?:$|[-_])/i
const BRIDGE_RE = /(?:^|[-_])bridge(?:$|[-_])/i
const LINK_RE = /(?:^|[-_])link(?:$|[-_])/i

function hexToRgb01(hex: string): Rgb01 {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255
  return [r, g, b]
}

function parseColorLiteral(value: unknown): Rgb01 | null {
  if (typeof value !== 'string') return null
  const hex = normalizeColorToHex(value)
  return hex ? hexToRgb01(hex) : null
}

function interpFactor(t0: number, t1: number, z: number, base: number): number {
  const span = t1 - t0
  if (span <= 0) return 0
  const progress = Math.max(0, Math.min(span, z - t0))
  if (base === 1) return progress / span
  return (Math.pow(base, progress) - 1) / (Math.pow(base, span) - 1)
}

function isZoomInput(expr: unknown): boolean {
  return Array.isArray(expr) && expr.length === 1 && expr[0] === 'zoom'
}

function parseInterpBase(interp: unknown): number {
  if (!Array.isArray(interp)) return 1
  if (interp[0] === 'exponential' && typeof interp[1] === 'number' && interp[1] > 0) return interp[1]
  return 1
}

function firstLiteralNumber(expr: unknown): number | null {
  if (typeof expr === 'number' && Number.isFinite(expr)) return expr
  if (Array.isArray(expr)) {
    const start = expr[0] === 'match' ? 3 : expr[0] === 'case' ? 2 : 1
    for (let i = start; i < expr.length; i++) {
      const found = firstLiteralNumber(expr[i])
      if (found !== null) return found
    }
  }
  return null
}

function firstLiteralColor(expr: unknown): Rgb01 | null {
  const direct = parseColorLiteral(expr)
  if (direct) return direct
  if (Array.isArray(expr)) {
    const start = expr[0] === 'match' ? 3 : expr[0] === 'case' ? 2 : 1
    for (let i = start; i < expr.length; i++) {
      const found = firstLiteralColor(expr[i])
      if (found) return found
    }
  }
  return null
}

function evalStopsNumber(stops: [number, number][], zoom: number, base: number): number {
  if (stops.length === 0) return 1
  if (zoom <= stops[0][0]) return stops[0][1]
  for (let i = 1; i < stops.length; i++) {
    const [z0, v0] = stops[i - 1]
    const [z1, v1] = stops[i]
    if (zoom <= z1) {
      const t = interpFactor(z0, z1, zoom, base)
      return v0 + (v1 - v0) * t
    }
  }
  return stops[stops.length - 1][1]
}

export function evalZoomNumber(expr: unknown, zoom: number, fallback: number): number {
  if (typeof expr === 'number' && Number.isFinite(expr)) return expr
  if (expr && typeof expr === 'object' && !Array.isArray(expr) && 'stops' in expr) {
    const legacy = expr as { base?: number; stops?: unknown[] }
    if (Array.isArray(legacy.stops)) {
      const stops: [number, number][] = []
      for (const pair of legacy.stops) {
        if (Array.isArray(pair) && typeof pair[0] === 'number' && typeof pair[1] === 'number') {
          stops.push([pair[0], pair[1]])
        }
      }
      if (stops.length > 0) return evalStopsNumber(stops, zoom, legacy.base ?? 1)
    }
  }
  if (!Array.isArray(expr) || expr.length === 0) return fallback

  if (expr[0] === 'interpolate' && isZoomInput(expr[2]) && expr.length >= 5) {
    const base = parseInterpBase(expr[1])
    const stops: [number, number][] = []
    for (let i = 3; i + 1 < expr.length; i += 2) {
      const z = expr[i]
      const v = evalZoomNumber(expr[i + 1], zoom, NaN)
      if (typeof z === 'number' && Number.isFinite(v)) stops.push([z, v])
    }
    if (stops.length > 0) return evalStopsNumber(stops, zoom, base)
  }

  if (expr[0] === 'step' && isZoomInput(expr[1]) && expr.length >= 3) {
    let out = evalZoomNumber(expr[2], zoom, fallback)
    for (let i = 3; i + 1 < expr.length; i += 2) {
      const threshold = expr[i]
      if (typeof threshold === 'number' && zoom >= threshold) {
        out = evalZoomNumber(expr[i + 1], zoom, out)
      }
    }
    return out
  }

  if ((expr[0] === '*' || expr[0] === '+' || expr[0] === '-' || expr[0] === '/') && expr.length >= 3) {
    const a = evalZoomNumber(expr[1], zoom, NaN)
    const b = evalZoomNumber(expr[2], zoom, NaN)
    if (Number.isFinite(a) && Number.isFinite(b)) {
      if (expr[0] === '*') return a * b
      if (expr[0] === '+') return a + b
      if (expr[0] === '-') return a - b
      if (b !== 0) return a / b
    }
  }

  return firstLiteralNumber(expr) ?? fallback
}

export function evalZoomColor(expr: unknown, zoom: number, fallback: Rgb01): Rgb01 {
  const direct = parseColorLiteral(expr)
  if (direct) return direct

  if (expr && typeof expr === 'object' && !Array.isArray(expr) && 'stops' in expr) {
    const legacy = expr as { stops?: unknown[] }
    if (Array.isArray(legacy.stops)) {
      const stops: [number, Rgb01][] = []
      for (const pair of legacy.stops) {
        if (Array.isArray(pair) && typeof pair[0] === 'number') {
          const c = parseColorLiteral(pair[1])
          if (c) stops.push([pair[0], c])
        }
      }
      if (stops.length > 0) return evalStopsColor(stops, zoom, 1)
    }
  }

  if (!Array.isArray(expr) || expr.length === 0) return fallback

  if (expr[0] === 'interpolate' && isZoomInput(expr[2]) && expr.length >= 5) {
    const base = parseInterpBase(expr[1])
    const stops: [number, Rgb01][] = []
    for (let i = 3; i + 1 < expr.length; i += 2) {
      const z = expr[i]
      const c = evalZoomColor(expr[i + 1], zoom, fallback)
      if (typeof z === 'number') stops.push([z, c])
    }
    if (stops.length > 0) return evalStopsColor(stops, zoom, base)
  }

  if (expr[0] === 'step' && isZoomInput(expr[1]) && expr.length >= 3) {
    let out = evalZoomColor(expr[2], zoom, fallback)
    for (let i = 3; i + 1 < expr.length; i += 2) {
      const threshold = expr[i]
      if (typeof threshold === 'number' && zoom >= threshold) {
        out = evalZoomColor(expr[i + 1], zoom, out)
      }
    }
    return out
  }

  return firstLiteralColor(expr) ?? fallback
}

function evalStopsColor(stops: [number, Rgb01][], zoom: number, base: number): Rgb01 {
  if (zoom <= stops[0][0]) return stops[0][1]
  for (let i = 1; i < stops.length; i++) {
    const [z0, c0] = stops[i - 1]
    const [z1, c1] = stops[i]
    if (zoom <= z1) {
      const t = interpFactor(z0, z1, zoom, base)
      return [
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
      ]
    }
  }
  return stops[stops.length - 1][1]
}

function evalDashArray(expr: unknown, zoom: number, widthPx: number): number[] | undefined {
  let raw: unknown = expr
  if (Array.isArray(expr) && expr[0] === 'step' && isZoomInput(expr[1])) {
    raw = expr[2]
    for (let i = 3; i + 1 < expr.length; i += 2) {
      if (typeof expr[i] === 'number' && zoom >= (expr[i] as number)) raw = expr[i + 1]
    }
  }
  if (Array.isArray(raw) && raw[0] === 'literal' && Array.isArray(raw[1])) {
    raw = raw[1]
  }
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const nums = raw.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  if (nums.length === 0) return undefined
  // A dasharray with zero gaps (e.g. [1, 0]) draws a solid line in MapLibre.
  const hasGap = nums.some((v, idx) => idx % 2 === 1 && v > 0)
  if (!hasGap) return undefined
  return nums.map((n) => n * widthPx)
}

function layerLevel(id: string): 'tunnel' | 'bridge' | 'surface' {
  if (TUNNEL_RE.test(id)) return 'tunnel'
  if (BRIDGE_RE.test(id)) return 'bridge'
  return 'surface'
}

function isVisibleLine(layer: LooseLayer | undefined): layer is LooseLayer {
  if (!layer || layer.type !== 'line') return false
  if (layer.layout?.visibility === 'none') return false
  return true
}

function pickFromMatches(matches: LooseLayer[], renderZoom: number): LooseLayer | null {
  if (matches.length === 0) return null
  const inZoom = matches.filter(
    (l) => (l.minzoom ?? -Infinity) <= renderZoom && renderZoom < (l.maxzoom ?? Infinity),
  )
  const pool = inZoom.length > 0 ? inZoom : matches
  return pool.find((l) => !LINK_RE.test(l.id)) ?? pool[0]
}

function pickLayerForLevel(
  byId: Map<string, LooseLayer>,
  ids: string[],
  level: 'surface' | 'tunnel' | 'bridge',
  renderZoom: number,
  predicate: (id: string) => boolean = () => true,
): LooseLayer | null {
  const visible = ids
    .filter(predicate)
    .map((id) => byId.get(id))
    .filter(isVisibleLine)

  const exact = pickFromMatches(visible.filter((l) => layerLevel(l.id) === level), renderZoom)
  if (exact) return exact
  if (level !== 'surface') {
    const surface = pickFromMatches(visible.filter((l) => layerLevel(l.id) === 'surface'), renderZoom)
    if (surface) return surface
  }
  return null
}

function evalStroke(layer: LooseLayer, renderZoom: number, factor: number): StrokeStyleEval & { opacity: number } {
  const paint = layer.paint ?? {}
  const color = evalZoomColor(paint['line-color'], renderZoom, DEFAULT_GREY)
  const widthPx = Math.max(0.5, evalZoomNumber(paint['line-width'], renderZoom, 1) * factor)
  const opacity = Math.max(0, Math.min(1, evalZoomNumber(paint['line-opacity'], renderZoom, 1)))
  const dashes = evalDashArray(paint['line-dasharray'], renderZoom, widthPx)
  return { color, widthPx, opacity, ...(dashes && { dashes }) }
}

export function evalCategoryLineStyle(
  style: StyleSpecification,
  layerMap: LayerMap,
  categoryId: string,
  level: 'surface' | 'tunnel' | 'bridge',
  renderZoom: number,
  factor: number,
): LineStyleEval | null {
  const entry = layerMap[categoryId]
  if (!entry) return null
  const layers = (style.layers ?? []) as unknown as LooseLayer[]
  const byId = new Map(layers.map((l) => [l.id, l]))

  const fillLayer = pickLayerForLevel(byId, entry.fill, level, renderZoom)
  if (!fillLayer) return null
  const main = evalStroke(fillLayer, renderZoom, factor)

  const strokesHidden = areStrokesHidden(style)
  const outlineLayer = strokesHidden
    ? null
    : pickLayerForLevel(byId, entry.casing, level, renderZoom, (id) => !HATCHING_RE.test(id))
  const hatchingLayer = strokesHidden
    ? null
    : pickLayerForLevel(byId, entry.casing, level, renderZoom, (id) => HATCHING_RE.test(id))

  const outline = outlineLayer ? evalStroke(outlineLayer, renderZoom, factor) : undefined
  const hatching = hatchingLayer ? evalStroke(hatchingLayer, renderZoom, factor) : undefined

  return {
    color: main.color,
    widthPx: main.widthPx,
    opacity: main.opacity,
    ...(main.dashes && { dashes: main.dashes }),
    ...(outline && { outline: { color: outline.color, widthPx: outline.widthPx, ...(outline.dashes && { dashes: outline.dashes }) } }),
    ...(hatching && { hatching: { color: hatching.color, widthPx: hatching.widthPx, ...(hatching.dashes && { dashes: hatching.dashes }) } }),
  }
}

export function evalBackgroundColor(style: StyleSpecification, zoom: number): Rgb01 {
  const layers = (style.layers ?? []) as unknown as LooseLayer[]
  const bg = layers.find((l) => l.type === 'background' && l.layout?.visibility !== 'none')
  if (!bg) return DEFAULT_BG
  return evalZoomColor(bg.paint?.['background-color'], zoom, DEFAULT_BG)
}

export function evalSymbolTextStyle(layer: LayerSpecification, renderZoom: number, factor: number): TextStyleEval {
  const loose = layer as unknown as LooseLayer
  const layout = loose.layout ?? {}
  const paint = loose.paint ?? {}

  let font = 'Noto Sans Regular'
  const rawFont = layout['text-font']
  if (Array.isArray(rawFont)) {
    const first = rawFont[0] === 'literal' && Array.isArray(rawFont[1]) ? rawFont[1][0] : rawFont[0]
    if (typeof first === 'string' && first.trim()) font = first.trim()
  }

  const sizePx = Math.max(4, evalZoomNumber(layout['text-size'], renderZoom, 14) * factor)
  const color = evalZoomColor(paint['text-color'], renderZoom, [0.15, 0.15, 0.15])
  const haloWidthPx = evalZoomNumber(paint['text-halo-width'], renderZoom, 0) * factor
  const haloColor = haloWidthPx > 0 ? evalZoomColor(paint['text-halo-color'], renderZoom, [1, 1, 1]) : undefined
  const opacity = Math.max(0, Math.min(1, evalZoomNumber(paint['text-opacity'], renderZoom, 1)))

  return {
    font,
    sizePx,
    color,
    ...(haloColor && haloWidthPx > 0 && { haloColor, haloWidthPx }),
    opacity,
  }
}
