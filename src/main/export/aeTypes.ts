export interface AeInfo {
  found: boolean
  exePath: string | null
  version: string | null
}

export type AeProjectMode = 'new' | 'add'
export type AeRoadGrouping = 'per-street' | 'per-type'

export interface AeIncludeOptions {
  roads: boolean
  borders: boolean
  rivers: boolean
  rail: boolean
  placeNames: boolean
  locationMarkers: boolean
  drawings: boolean
}

export type AeRgb01 = [number, number, number]

export interface AeStrokeSpec {
  name: string
  color: AeRgb01
  width: number
  dashes?: number[]
  controlKey?: string
  controlKind?: 'color' | 'outline'
}

export interface AeStretch {
  name?: string
  k: number
  vertices: [number, number][]
}

export interface AeVectorGroup {
  name: string
  stretches: AeStretch[]
}

export interface AeVectorLayer {
  name: string
  stackGroup: string
  level?: 'tunnel' | 'surface' | 'bridge'
  opacity: number
  labelColor: number
  groups: AeVectorGroup[]
  strokes: AeStrokeSpec[]
  widthControlKey?: string
}

export interface AeControlDef {
  key: string
  label: string
  color: AeRgb01
  outline?: AeRgb01
}

export interface AeTextLayer {
  name: string
  text: string
  x: number
  y: number
  font: string
  size: number
  color: AeRgb01
  haloColor?: AeRgb01
  haloWidth?: number
  opacity: number
}

export interface AeNullMarker {
  name: string
  x: number
  y: number
}

export interface AeImageLayer {
  name: string
  file: string
  stackGroup: string
  stackRole: 'geometry' | 'labels'
}

export interface AeBezierPath {
  vertices: [number, number][]
  inTangents?: [number, number][]
  outTangents?: [number, number][]
  closed: boolean
}

export type AeShapeItem =
  | { kind: 'bezier'; path: AeBezierPath }
  | { kind: 'rect'; width: number; height: number; roundness?: number; position?: [number, number] }
  | { kind: 'ellipse'; width: number; height: number; position?: [number, number] }

export interface AeOverlayStroke {
  name?: string
  color: AeRgb01
  width: number
  opacity?: number
  lineCap?: 'round' | 'butt'
  lineJoin?: 'round' | 'miter'
  dashes?: number[]
}

export interface AeShapeFill {
  color: AeRgb01
  opacity?: number
}

export interface AeShapeGroup {
  name: string
  shapes: AeShapeItem[]
  trim?: { start: number; end: number; offset?: number }
  strokes?: AeOverlayStroke[]
  fill?: AeShapeFill
}

export interface AeOverlayMask {
  path: AeBezierPath
  mode: 'subtract' | 'add' | 'none'
}

export interface AeDropShadowEffect {
  color: AeRgb01
  opacity: number
  direction: number
  distance: number
  blur: number
}

export interface AeGlowEffect {
  radius: number
  intensity: number
  color?: AeRgb01
}

export interface AeOverlayEffects {
  dropShadow?: AeDropShadowEffect
  glow?: AeGlowEffect
  blur?: number
}

export interface AeTextBackground {
  kind: 'box' | 'tape'
  color: AeRgb01
  padX: number
  padY: number
  opacity: number
  tiltDeg?: number
  shadow?: AeDropShadowEffect
}

export interface AeFitBox {
  frameX: number
  frameY: number
  frameW: number
  frameH: number
  fit: 'cover' | 'contain'
  zoom: number
  panX: number
  panY: number
}

export interface AeOverlayShapeLayer {
  kind: 'shape'
  name: string
  position?: [number, number]
  anchor?: [number, number]
  rotation?: number
  opacity: number
  trim?: { start: number; end: number; offset?: number; trimType?: 'simultaneously' | 'individually' }
  groups: AeShapeGroup[]
  masks?: AeOverlayMask[]
  effects?: AeOverlayEffects
}

export interface AeOverlayTextLayer {
  kind: 'text'
  name: string
  text: string
  x: number
  y: number
  rotation?: number
  font: string
  size: number
  color: AeRgb01
  haloColor?: AeRgb01
  haloWidth?: number
  tracking?: number
  justify?: 'left' | 'center' | 'right'
  anchorAlign?: 'baseline' | 'center-middle' | 'left-middle' | 'center-top' | 'center-bottom'
  opacity: number
  pathMask?: AeBezierPath
  effects?: { dropShadow?: AeDropShadowEffect }
  backgroundBox?: AeTextBackground
}

export interface AeOverlayFootageLayer {
  kind: 'footage'
  name: string
  file: string
  position?: [number, number]
  scale?: [number, number]
  opacity: number
  fitBox?: AeFitBox
  clipMask?: { name: string; shapes: AeShapeItem[] }
}

export type AeOverlayChildLayer = AeOverlayShapeLayer | AeOverlayTextLayer | AeOverlayFootageLayer

export interface AeOverlayPrecompLayer {
  kind: 'precomp'
  name: string
  compName: string
  width: number
  height: number
  anchor: [number, number]
  position: [number, number]
  opacity: number
  layers: AeOverlayChildLayer[]
}

export type AeOverlayItem = AeOverlayChildLayer | AeOverlayPrecompLayer

export interface AeMarkerAsset {
  file: string
  dataUrl: string
}

export interface AeCompSpec {
  width: number
  height: number
  fps: number
  duration: number
}

export interface AeExportPayload {
  name: string
  projectMode: AeProjectMode
  mapComp: AeCompSpec & { bg: AeRgb01 }
  mainComp: AeCompSpec
  attribution: string | null
  stackOrder: string[]
  images: AeImageLayer[]
  controls: AeControlDef[]
  vectors: AeVectorLayer[]
  texts: AeTextLayer[]
  nulls: AeNullMarker[]
  overlays: AeOverlayItem[]
  markerAssets?: AeMarkerAsset[]
}

export interface AeResult {
  status: 'ok' | 'cancelled' | 'error' | 'timeout' | 'not-found'
  aepPath?: string
  folderPath: string
  missingFonts?: string[]
  counts?: { images: number; vectors: number; texts: number; nulls: number; overlays?: number }
  durationMs?: number
  message?: string
}
