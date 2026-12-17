import { checkMarker, defaultCardOffset } from '../markers/model'
import type { MarkerSettings } from '../markers/model'
import { checkLngLat, fail, isColor, isNum, isRecord } from './validate'

export type LngLat = [number, number]
export type DrawingKind = 'text' | 'curvedText' | 'pin' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'route'
export type Dash = 'none' | 'dashed' | 'dotted'
export type FontWeight = 'regular' | 'bold' | 'italic'
export type PinShape = 'pin' | 'dot' | 'ring' | 'square' | 'star'
export type TextBackground = 'none' | 'tape' | 'box'
export type LabelPosition = 'right' | 'above'

export interface TextShadow {
  color: string
  opacity: number
  offsetX: number
  offsetY: number
  blur: number
}

export interface TextStyle {
  font: FontWeight
  size: number
  color: string
  haloColor: string
  haloWidth: number
  opacity: number
  uppercase: boolean
  /** Extra space between letters, in ems. */
  letterSpacing: number
  /** Degrees clockwise; text drawings only. */
  rotation: number
  shadow: TextShadow | null
  background: TextBackground
  backgroundColor: string
}

export interface StrokeStyle {
  color: string
  width: number
  dash: Dash
  opacity: number
  arrow: boolean
}

export interface AreaStyle {
  fillColor: string
  fillOpacity: number
  strokeColor: string
  strokeWidth: number
  dash: Dash
}

export interface PinStyle {
  shape: PinShape
  color: string
  size: number
  opacity: number
  /** Null is the Classic marker. */
  marker: MarkerSettings | null
  labelPosition: LabelPosition
  label: TextStyle
}

/** Bezier handles of one point, as absolute positions. */
export interface CurveHandles {
  in: LngLat
  out: LngLat
}

/** Parallel to a path's points; null means a corner (no handles). */
export type PointCurves = (CurveHandles | null)[]

export interface RouteLeg {
  routed: boolean
}

interface DrawingBase {
  id: string
  name: string
  /** True once the user renamed it; text drawings then stop showing their text as name. */
  named: boolean
  hidden: boolean
}

export type Drawing = DrawingBase & (
  | { kind: 'text'; at: LngLat; text: string; style: TextStyle }
  | { kind: 'curvedText'; points: LngLat[]; curves?: PointCurves; text: string; style: TextStyle }
  | { kind: 'pin'; at: LngLat; label: string; style: PinStyle }
  | { kind: 'line'; points: LngLat[]; curves?: PointCurves; style: StrokeStyle }
  | { kind: 'polygon'; points: LngLat[]; curves?: PointCurves; style: AreaStyle }
  | { kind: 'rectangle'; corners: [LngLat, LngLat]; /** Degrees clockwise; missing means 0. */ rotation?: number; style: AreaStyle }
  | { kind: 'circle'; center: LngLat; radiiM: [number, number]; /** Degrees clockwise; missing means 0. */ rotation?: number; style: AreaStyle }
  | { kind: 'route'; stops: LngLat[]; path: LngLat[]; legs: RouteLeg[]; style: StrokeStyle }
)

export type PinDrawing = Extract<Drawing, { kind: 'pin' }>

export const ACCENT_COLOR = '#e11d48'

export const DEFAULT_TEXT_STYLE: TextStyle = {
  font: 'regular',
  size: 16,
  color: ACCENT_COLOR,
  haloColor: '#ffffff',
  haloWidth: 2,
  opacity: 1,
  uppercase: false,
  letterSpacing: 0,
  rotation: 0,
  shadow: null,
  background: 'none',
  backgroundColor: '#f5f532',
}

export const DEFAULT_STROKE_STYLE: StrokeStyle = {
  color: ACCENT_COLOR,
  width: 3,
  dash: 'none',
  opacity: 1,
  arrow: false,
}

export const DEFAULT_AREA_STYLE: AreaStyle = {
  fillColor: ACCENT_COLOR,
  fillOpacity: 0.25,
  strokeColor: ACCENT_COLOR,
  strokeWidth: 3,
  dash: 'none',
}

export const DEFAULT_PIN_STYLE: PinStyle = {
  shape: 'pin',
  color: ACCENT_COLOR,
  size: 1,
  opacity: 1,
  marker: null,
  labelPosition: 'right',
  label: DEFAULT_TEXT_STYLE,
}

export const KIND_NAMES: Record<DrawingKind, string> = {
  text: 'Text',
  curvedText: 'Curved text',
  pin: 'Marker',
  line: 'Line',
  polygon: 'Area',
  rectangle: 'Rectangle',
  circle: 'Circle',
  route: 'Route',
}

export function nextDrawingName(kind: DrawingKind, existing: Drawing[]): string {
  const prefix = KIND_NAMES[kind]
  const pattern = new RegExp(`^${prefix} (\\d+)$`)
  let highest = 0
  for (const drawing of existing) {
    if (drawing.kind !== kind) continue
    const match = pattern.exec(drawing.name)
    if (match) highest = Math.max(highest, Number(match[1]))
  }
  return `${prefix} ${highest + 1}`
}

export function displayName(drawing: Drawing): string {
  if ((drawing.kind === 'text' || drawing.kind === 'curvedText') && !drawing.named) {
    return drawing.text.trim() || KIND_NAMES[drawing.kind]
  }
  return drawing.name
}

// ---- validation -------------------------------------------------------

function checkPoints(value: unknown, min: number): void {
  if (!Array.isArray(value) || value.length < min) fail()
  value.forEach(checkLngLat)
}

/** Curves are optional; when present there is one entry per point, each null or a pair of handles. */
function checkCurves(value: unknown, pointCount: number): void {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length !== pointCount) fail()
  for (let i = 0; i < value.length; i++) {
    const entry: unknown = value[i]
    if (entry === null) continue
    if (!isRecord(entry)) fail()
    checkLngLat(entry.in)
    checkLngLat(entry.out)
  }
}

function checkRotation(value: unknown): void {
  if (!optional(value, isNum)) fail()
}

const DASHES: readonly unknown[] = ['none', 'dashed', 'dotted']
const FONTS: readonly unknown[] = ['regular', 'bold', 'italic']
const SHAPES: readonly unknown[] = ['pin', 'dot', 'ring', 'square', 'star']
const BACKGROUNDS: readonly unknown[] = ['none', 'tape', 'box']
const POSITIONS: readonly unknown[] = ['right', 'above']

/** A field saved files may lack: missing is fine, anything else must pass the check. */
const optional = (value: unknown, check: (v: unknown) => boolean) => value === undefined || check(value)

function isShadow(value: unknown): boolean {
  return value === null || (isRecord(value) && isColor(value.color) && isNum(value.opacity) &&
    isNum(value.offsetX) && isNum(value.offsetY) && isNum(value.blur))
}

function checkText(style: unknown): void {
  if (!isRecord(style) || !FONTS.includes(style.font) || !isNum(style.size) || !isColor(style.color) ||
      !isColor(style.haloColor) || !isNum(style.haloWidth) || !isNum(style.opacity)) fail()
  if (!optional(style.uppercase, (v) => typeof v === 'boolean') || !optional(style.letterSpacing, isNum) ||
      !optional(style.rotation, isNum) || !optional(style.shadow, isShadow) ||
      !optional(style.background, (v) => BACKGROUNDS.includes(v)) || !optional(style.backgroundColor, isColor)) fail()
}

function checkStroke(style: unknown): void {
  if (!isRecord(style) || !isColor(style.color) || !isNum(style.width) || !DASHES.includes(style.dash) ||
      !isNum(style.opacity) || typeof style.arrow !== 'boolean') fail()
}

function checkArea(style: unknown): void {
  if (!isRecord(style) || !isColor(style.fillColor) || !isNum(style.fillOpacity) || !isColor(style.strokeColor) ||
      !isNum(style.strokeWidth) || !DASHES.includes(style.dash)) fail()
}

function checkDrawing(value: unknown): void {
  if (!isRecord(value)) fail()
  if (typeof value.id !== 'string' || value.id.length === 0 || typeof value.name !== 'string' ||
      typeof value.named !== 'boolean' || typeof value.hidden !== 'boolean') fail()
  switch (value.kind) {
    case 'text':
      checkLngLat(value.at)
      if (typeof value.text !== 'string') fail()
      checkText(value.style)
      return
    case 'curvedText':
      checkPoints(value.points, 2)
      checkCurves(value.curves, (value.points as unknown[]).length)
      if (typeof value.text !== 'string') fail()
      checkText(value.style)
      return
    case 'pin': {
      checkLngLat(value.at)
      if (typeof value.label !== 'string') fail()
      const style = value.style
      if (!isRecord(style) || !SHAPES.includes(style.shape) || !isColor(style.color) || !isNum(style.size) || style.size < 0 ||
          !optional(style.labelPosition, (v) => POSITIONS.includes(v)) ||
          !optional(style.opacity, (v) => isNum(v) && v >= 0 && v <= 1)) fail()
      if (style.marker !== undefined && style.marker !== null) checkMarker(style.marker)
      checkText(style.label)
      return
    }
    case 'line':
      checkPoints(value.points, 2)
      checkCurves(value.curves, (value.points as unknown[]).length)
      checkStroke(value.style)
      return
    case 'polygon':
      checkPoints(value.points, 3)
      checkCurves(value.curves, (value.points as unknown[]).length)
      checkArea(value.style)
      return
    case 'rectangle':
      checkPoints(value.corners, 2)
      if ((value.corners as unknown[]).length !== 2) fail()
      checkRotation(value.rotation)
      checkArea(value.style)
      return
    case 'circle': {
      checkLngLat(value.center)
      const radii = value.radiiM
      if (!Array.isArray(radii) || radii.length !== 2 || !radii.every((r) => isNum(r) && r > 0)) fail()
      checkRotation(value.rotation)
      checkArea(value.style)
      return
    }
    case 'route': {
      checkPoints(value.stops, 2)
      checkPoints(value.path, 2)
      const legs = value.legs
      if (!Array.isArray(legs) || legs.length !== (value.stops as unknown[]).length - 1 ||
          !legs.every((leg) => isRecord(leg) && typeof leg.routed === 'boolean')) fail()
      checkStroke(value.style)
      return
    }
    default:
      fail()
  }
}

function withDefaults(drawing: Drawing): Drawing {
  const text = (style: TextStyle): TextStyle => ({ ...DEFAULT_TEXT_STYLE, ...style })
  if (drawing.kind === 'text' || drawing.kind === 'curvedText') return { ...drawing, style: text(drawing.style) }
  if (drawing.kind === 'pin') {
    const { opacity = 1, marker: rawMarker = null } = drawing.style
    const marker =
      rawMarker?.design === 'pulseCallout' && rawMarker.cardOffset === undefined
        ? { ...rawMarker, cardOffset: defaultCardOffset(rawMarker.cardSide) }
        : rawMarker
    return { ...drawing, style: { ...DEFAULT_PIN_STYLE, ...drawing.style, opacity, marker, label: text(drawing.style.label) } }
  }
  return drawing
}

/**
 * Checks drawings read from a file and returns them with fields added since
 * the file was saved filled from the defaults. Throws "Invalid drawing data.".
 */
export function normalizeDrawings(value: unknown): Drawing[] {
  if (!Array.isArray(value)) fail()
  const ids = new Set<string>()
  for (const drawing of value) {
    checkDrawing(drawing)
    const id = (drawing as Drawing).id
    if (ids.has(id)) fail()
    ids.add(id)
  }
  return (value as Drawing[]).map(withDefaults)
}
