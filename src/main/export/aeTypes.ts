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

/** Reserved for Milestone 2 (drawings & 12 native marker precomps); empty in Milestone 1. */
export interface AeOverlayItem {
  kind: 'shape' | 'text' | 'footage' | 'precomp'
  name: string
  [key: string]: unknown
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
}

export interface AeResult {
  status: 'ok' | 'cancelled' | 'error' | 'timeout' | 'not-found'
  aepPath?: string
  folderPath: string
  missingFonts?: string[]
  counts?: { images: number; vectors: number; texts: number; nulls: number }
  durationMs?: number
  message?: string
}
