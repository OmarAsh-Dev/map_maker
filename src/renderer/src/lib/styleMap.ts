import type { StyleSpecification } from 'maplibre-gl'
import { CATEGORY_GROUPS } from './categories'
import { addSpriteTint } from './spriteTint'
import { addGeometryStrokes, STROKE_COLOR, STROKE_SOURCE } from './geometryStroke'
import { isCasingId } from './layerMapBuilder'
import { scalePxValue } from './scaleStyle'

export interface CategoryLayers {
  fill: string[]
  casing: string[]
  labels: string[]
}

export type LayerMap = Record<string, CategoryLayers>

export interface CategoryPatch {
  geometryFill?: string
  geometryStroke?: string
  geometryOpacity?: number
  labelFill?: string
  labelStroke?: string
  labelOpacity?: number
  labelIconColor?: string
  visible?: boolean
  geometryVisible?: boolean
  labelVisible?: boolean
  labelIconVisible?: boolean
  widthScale?: number
}

export type Val<T> = T | 'mixed'

export interface CategoryState {
  geometryFill: Val<string>
  geometryStroke: Val<string>
  geometryOpacity: Val<number>
  labelFill: Val<string>
  labelStroke: Val<string>
  labelOpacity: Val<number>
  labelIconColor: Val<string>
  visible: boolean
  geometryVisible: boolean
  labelVisible: boolean
  labelIconVisible: boolean
  hasGeometry: boolean
  hasLabels: boolean
  hasText: boolean
  hasIcons: boolean
  canSetFill: boolean
  canSetStroke: boolean
  widthScale: Val<number>
  canSetWidth: boolean
}

interface LooseLayer {
  id: string
  type?: string
  layout?: Record<string, unknown>
  paint?: Record<string, unknown>
  metadata?: Record<string, unknown>
}

interface LooseStyle {
  layers?: LooseLayer[]
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = (((h % 360) + 360) % 360) / 360
  const sat = Math.max(0, Math.min(1, s / 100))
  const light = Math.max(0, Math.min(1, l / 100))
  if (sat === 0) {
    const gray = light * 255
    return [gray, gray, gray]
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat
  const p = 2 * light - q
  const hue2rgb = (t: number) => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  return [hue2rgb(hue + 1 / 3) * 255, hue2rgb(hue) * 255, hue2rgb(hue - 1 / 3) * 255]
}

export function normalizeColorToHex(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase()
    const shortHex = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(trimmed)
    if (shortHex) {
      return `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`.toLowerCase()
    }
    const rgbMatch =
      /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(trimmed)
    if (rgbMatch) {
      return rgbToHex(Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]))
    }
    const hslMatch =
      /^hsla?\(\s*([-\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(trimmed)
    if (hslMatch) {
      const [r, g, b] = hslToRgb(Number(hslMatch[1]), Number(hslMatch[2]), Number(hslMatch[3]))
      return rgbToHex(r, g, b)
    }
    return null
  }
  if (Array.isArray(value)) {
    if (value[0] === 'interpolate' && value.length >= 5) {
      for (let i = 4; i < value.length; i += 2) {
        const parsed = normalizeColorToHex(value[i])
        if (parsed) return parsed
      }
    }
    if (value[0] === 'step' && value.length >= 3) {
      const parsed = normalizeColorToHex(value[2])
      if (parsed) return parsed
    }
    if (value[0] === 'match' && value.length >= 4) {
      for (let i = 3; i < value.length; i += 2) {
        const parsed = normalizeColorToHex(value[i])
        if (parsed) return parsed
      }
      const fallback = normalizeColorToHex(value[value.length - 1])
      if (fallback) return fallback
    }
  }
  return null
}

function cloneStyle(style: StyleSpecification): StyleSpecification {
  return JSON.parse(JSON.stringify(style)) as StyleSpecification
}

function layersOf(style: StyleSpecification): LooseLayer[] {
  return (style as unknown as LooseStyle).layers ?? []
}

function resolveLayers(layers: LooseLayer[], ids: string[]): LooseLayer[] {
  const byId = new Map(layers.map((layer): [string, LooseLayer] => [layer.id, layer]))
  const found: LooseLayer[] = []
  for (const id of ids) {
    const layer = byId.get(id)
    if (layer) found.push(layer)
  }
  return found
}

function geometryFillProp(layer: LooseLayer): string | null {
  if (layer.type === 'background') return 'background-color'
  if (layer.type === 'fill') return 'fill-color'
  if (layer.type === 'fill-extrusion') return 'fill-extrusion-color'
  if (layer.type === 'line') return 'line-color'
  if (layer.type === 'circle') return 'circle-color'
  return null
}

function geometryStrokeProp(layer: LooseLayer): string | null {
  if (layer.type === 'line') return 'line-color'
  if (layer.type === 'fill' && !layer.paint?.['fill-pattern']) return 'fill-outline-color'
  if (layer.type === 'circle') return 'circle-stroke-color'
  return null
}

export function geometryOpacityProp(layer: Pick<LooseLayer, 'type'>): string | null {
  if (layer.type === 'background') return 'background-opacity'
  if (layer.type === 'fill') return 'fill-opacity'
  if (layer.type === 'fill-extrusion') return 'fill-extrusion-opacity'
  if (layer.type === 'line') return 'line-opacity'
  if (layer.type === 'raster') return 'raster-opacity'
  if (layer.type === 'circle') return 'circle-opacity'
  return null
}

function setPaint(layer: LooseLayer, prop: string, value: unknown): void {
  if (!layer.paint) layer.paint = {}
  layer.paint[prop] = value
}

function setVisibility(layer: LooseLayer, visible: boolean): void {
  if (!layer.layout) layer.layout = {}
  layer.layout.visibility = visible ? 'visible' : 'none'
}

const VISIBILITY_FILTERS = 'map-maker:visibility-filters'

interface VisibilityFilters {
  original: unknown
  hiddenBy: string[]
}

function visibilityFiltersOf(layer: LooseLayer): VisibilityFilters | undefined {
  return layer.metadata?.[VISIBILITY_FILTERS] as VisibilityFilters | undefined
}

function isFilterVisible(layer: LooseLayer, filter: string): boolean {
  const saved = visibilityFiltersOf(layer)
  if (saved) return saved.original !== 'none' && !saved.hiddenBy.includes(filter)
  return layer.layout?.visibility !== 'none'
}

function setFilterVisibility(layers: LooseLayer[], filter: string, visible: boolean): void {
  // Opt into layers that start hidden, including while an ancestor is masking them.
  const startsHidden = visible && layers.every((layer) => {
    const saved = visibilityFiltersOf(layer)
    return (saved?.original ?? layer.layout?.visibility) === 'none' && !saved?.hiddenBy.includes(filter)
  })
  for (const layer of layers) {
    const saved = visibilityFiltersOf(layer)
    if (!visible) {
      if (saved?.hiddenBy.includes(filter)) continue
      layer.metadata ??= {}
      layer.metadata[VISIBILITY_FILTERS] = {
        original: saved?.original ?? layer.layout?.visibility ?? 'visible',
        hiddenBy: [...(saved?.hiddenBy ?? []), filter],
      }
      setVisibility(layer, false)
    } else if (saved?.hiddenBy.includes(filter)) {
      saved.hiddenBy = saved.hiddenBy.filter((name) => name !== filter)
      if (saved.hiddenBy.length === 0) {
        layer.layout!.visibility = saved.original
        delete layer.metadata![VISIBILITY_FILTERS]
      }
    } else if (startsHidden) {
      if (saved) saved.original = 'visible'
      else setVisibility(layer, true)
    }
  }
}

const HIDE_LABELS = 'map-maker:hide-labels'
const HIDE_STROKES = 'map-maker:hide-strokes'

export function withLabelsHidden(style: StyleSpecification, hidden: boolean): StyleSpecification {
  return { ...style, metadata: { ...(style.metadata as object | undefined), [HIDE_LABELS]: hidden } }
}

export function areLabelsHidden(style: StyleSpecification): boolean {
  return (style.metadata as Record<string, unknown> | undefined)?.[HIDE_LABELS] === true
}

export function withStrokesHidden(style: StyleSpecification, hidden: boolean): StyleSpecification {
  return { ...style, metadata: { ...(style.metadata as object | undefined), [HIDE_STROKES]: hidden } }
}

export function areStrokesHidden(style: StyleSpecification): boolean {
  return (style.metadata as Record<string, unknown> | undefined)?.[HIDE_STROKES] === true
}

function hideStrokes(layer: LooseLayer): void {
  const { type, paint } = layer
  if (type === 'line' && (isCasingId(layer.id) || layer.metadata?.[STROKE_SOURCE])) {
    setVisibility(layer, false)
  }
  if (!paint) return
  if (type === 'fill') delete paint['fill-outline-color']
  if (type === 'circle') delete paint['circle-stroke-width']
  if (type === 'symbol') {
    // MapLibre uses halo width to choose whether to draw a separate halo pass.
    if ('text-halo-width' in paint) paint['text-halo-width'] = 0
    if ('icon-halo-width' in paint) paint['icon-halo-width'] = 0
  }
}

export function styleForRendering(style: StyleSpecification): StyleSpecification {
  const labelsHidden = areLabelsHidden(style)
  const strokesHidden = areStrokesHidden(style)
  const outlined = strokesHidden ? style : addGeometryStrokes(style)
  if (!labelsHidden && !strokesHidden) return addSpriteTint(outlined)
  const next = cloneStyle(outlined)
  for (const layer of layersOf(next)) {
    if (labelsHidden && layer.type === 'symbol') setVisibility(layer, false)
    if (strokesHidden) hideStrokes(layer)
  }
  return labelsHidden ? next : addSpriteTint(next)
}

type SymbolField = 'text-field' | 'icon-image'

function hasSymbolField(layer: LooseLayer, field: SymbolField): boolean {
  return Boolean(layer.layout?.[field] || layer.metadata?.[`map-maker:${field}`])
}

function setSymbolVisible(layer: LooseLayer, field: SymbolField, visible: boolean): void {
  if (!layer.layout) return
  const key = `map-maker:${field}`
  if (visible && layer.metadata && key in layer.metadata) {
    layer.layout[field] = layer.metadata[key]
    delete layer.metadata[key]
  } else if (!visible && layer.layout[field]) {
    layer.metadata ??= {}
    layer.metadata[key] = layer.layout[field]
    layer.layout[field] = ''
  }
}

function mergeCategoryLayers(entries: CategoryLayers[]): CategoryLayers {
  const fill = new Set<string>()
  const casing = new Set<string>()
  const labels = new Set<string>()
  for (const entry of entries) {
    for (const id of entry.fill) fill.add(id)
    for (const id of entry.casing) casing.add(id)
    for (const id of entry.labels) labels.add(id)
  }
  return { fill: [...fill], casing: [...casing], labels: [...labels] }
}

function categoryLayers(style: StyleSpecification, layerMap: LayerMap, categoryId: string) {
  const group = CATEGORY_GROUPS.find((g) => g.id === categoryId)
  const entries: CategoryLayers[] = []
  if (layerMap[categoryId]) entries.push(layerMap[categoryId])
  if (group && group.children.length > 0) {
    for (const child of group.children) {
      if (layerMap[child.id]) entries.push(layerMap[child.id])
    }
  }
  const entry = mergeCategoryLayers(entries)
  const layers = layersOf(style)
  const fill = resolveLayers(layers, entry.fill)
  const casing = resolveLayers(layers, entry.casing)
  const labels = resolveLayers(layers, entry.labels)
  const geometry = [...fill, ...casing]
  const outlines = [...casing, ...fill.filter((layer) => layer.type === 'fill' || layer.type === 'circle')]
  const generatedStrokes = fill.filter((layer) =>
    layer.metadata?.[STROKE_COLOR] !== undefined ||
    (layer.type === 'fill' && Boolean(layer.paint?.['fill-pattern'])) ||
    (layer.type === 'line' && !casing.some(geometryStrokeProp))
  )
  return {
    fill, labels, geometry, outlines, generatedStrokes,
    text: labels.filter((layer) => hasSymbolField(layer, 'text-field')),
    icons: labels.filter((layer) => hasSymbolField(layer, 'icon-image')),
  }
}

const WIDTH_BASE = 'map-maker:width-base'
const WIDTH_SCALE = 'map-maker:width-scale'
export const MIN_WIDTH_SCALE = 0.25
export const MAX_WIDTH_SCALE = 4

/** Scale a line layer's width from its original value, so repeated changes never compound. */
function setWidthScale(layer: LooseLayer, scale: number): void {
  const clamped = Math.min(MAX_WIDTH_SCALE, Math.max(MIN_WIDTH_SCALE, scale))
  const base = layer.metadata && WIDTH_BASE in layer.metadata
    ? layer.metadata[WIDTH_BASE]
    : layer.paint?.['line-width'] ?? 1
  if (clamped === 1) {
    if (layer.metadata) {
      delete layer.metadata[WIDTH_BASE]
      delete layer.metadata[WIDTH_SCALE]
    }
    setPaint(layer, 'line-width', base)
    return
  }
  layer.metadata ??= {}
  layer.metadata[WIDTH_BASE] = base
  layer.metadata[WIDTH_SCALE] = clamped
  setPaint(layer, 'line-width', scalePxValue(base, clamped))
}

export function applyCategoryPatch(
  style: StyleSpecification,
  layerMap: LayerMap,
  categoryId: string,
  patch: CategoryPatch
): StyleSpecification {
  const next = cloneStyle(style)
  const { fill, labels, geometry, outlines, generatedStrokes, text, icons } = categoryLayers(next, layerMap, categoryId)

  if (patch.geometryFill !== undefined) {
    for (const layer of fill) {
      const prop = geometryFillProp(layer)
      if (!prop) continue
      delete layer.paint?.[prop.replace(/-color$/, '-pattern')]
      setPaint(layer, prop, patch.geometryFill)
    }
  }
  if (patch.geometryStroke !== undefined) {
    for (const layer of outlines) {
      const prop = geometryStrokeProp(layer)
      if (!prop || generatedStrokes.includes(layer)) continue
      if (layer.type === 'fill' && layer.paint?.['fill-antialias'] === false) setPaint(layer, 'fill-antialias', true)
      if (layer.type === 'circle' && !layer.paint?.['circle-stroke-width']) setPaint(layer, 'circle-stroke-width', 1)
      if (layer.type === 'line') {
        delete layer.paint?.['line-pattern']
        delete layer.paint?.['line-gradient']
      }
      setPaint(layer, prop, patch.geometryStroke)
    }
    for (const layer of generatedStrokes) {
      // A fill edit may have removed the pattern in this same patch.
      if (layer.type === 'fill' && geometryStrokeProp(layer) && layer.metadata?.[STROKE_COLOR] === undefined) {
        if (layer.paint?.['fill-antialias'] === false) setPaint(layer, 'fill-antialias', true)
        setPaint(layer, 'fill-outline-color', patch.geometryStroke)
        continue
      }
      layer.metadata ??= {}
      layer.metadata[STROKE_COLOR] = patch.geometryStroke
    }
  }
  if (patch.geometryOpacity !== undefined) {
    for (const layer of geometry) {
      const prop = geometryOpacityProp(layer)
      if (prop) setPaint(layer, prop, patch.geometryOpacity)
      if (layer.type === 'circle') setPaint(layer, 'circle-stroke-opacity', patch.geometryOpacity)
    }
  }
  if (patch.labelFill !== undefined) {
    for (const layer of text) setPaint(layer, 'text-color', patch.labelFill)
  }
  if (patch.labelStroke !== undefined) {
    for (const layer of text) {
      if (!layer.paint?.['text-halo-width']) setPaint(layer, 'text-halo-width', 1)
      setPaint(layer, 'text-halo-color', patch.labelStroke)
    }
  }
  if (patch.labelOpacity !== undefined) {
    for (const layer of text) setPaint(layer, 'text-opacity', patch.labelOpacity)
  }
  if (patch.labelIconColor !== undefined) {
    for (const layer of icons) setPaint(layer, 'icon-color', patch.labelIconColor)
  }
  if (patch.visible !== undefined) {
    setFilterVisibility([...geometry, ...labels], categoryId, patch.visible)
  }
  if (patch.geometryVisible !== undefined) {
    setFilterVisibility(geometry, `${categoryId}:geometry`, patch.geometryVisible)
  }
  if (patch.labelVisible !== undefined) {
    for (const layer of text) setSymbolVisible(layer, 'text-field', patch.labelVisible)
  }
  if (patch.labelIconVisible !== undefined) {
    for (const layer of icons) {
      setSymbolVisible(layer, 'icon-image', patch.labelIconVisible)
      if (patch.labelIconVisible && layer.paint?.['icon-opacity'] === 0) delete layer.paint['icon-opacity']
    }
  }
  if (patch.widthScale !== undefined) {
    for (const layer of geometry) {
      if (layer.type === 'line') setWidthScale(layer, patch.widthScale)
    }
  }
  return next
}

function readProp(
  layers: LooseLayer[],
  propFor: (layer: LooseLayer) => string | null,
  isColor = false,
  defaultValue?: number
): unknown[] {
  const values: unknown[] = []
  for (const layer of layers) {
    const prop = propFor(layer)
    if (!prop) continue
    const value = layer.paint?.[prop] ?? defaultValue
    if (value !== undefined) {
      values.push(isColor ? (normalizeColorToHex(value) ?? value) : value)
    }
  }
  return values
}

function singleVal<T>(values: unknown[]): Val<T> {
  if (values.length === 0) return 'mixed'
  const first = values[0]
  return values.every((value) => value === first) ? (first as T) : 'mixed'
}

export function readCategory(
  style: StyleSpecification,
  layerMap: LayerMap,
  categoryId: string
): CategoryState {
  const { fill, labels, geometry, outlines, generatedStrokes, text, icons } = categoryLayers(style, layerMap, categoryId)
  const strokeColors = readProp(outlines.filter((layer) => !generatedStrokes.includes(layer)), geometryStrokeProp, true)
  for (const layer of generatedStrokes) {
    const color = layer.metadata?.[STROKE_COLOR]
    if (typeof color === 'string') strokeColors.push(color)
  }
  const lineLayers = geometry.filter((layer) => layer.type === 'line')
  return {
    geometryFill: singleVal<string>(readProp(fill, geometryFillProp, true)),
    geometryStroke: singleVal<string>(strokeColors),
    geometryOpacity: singleVal<number>(readProp(geometry, geometryOpacityProp, false, 1)),
    labelFill: singleVal<string>(readProp(text, () => 'text-color', true)),
    labelStroke: singleVal<string>(readProp(text, () => 'text-halo-color', true)),
    labelOpacity: singleVal<number>(readProp(text, () => 'text-opacity', false, 1)),
    labelIconColor: singleVal<string>(readProp(icons, () => 'icon-color', true)),
    visible: [...geometry, ...labels].some((layer) => isFilterVisible(layer, categoryId)),
    geometryVisible: geometry.some((layer) => isFilterVisible(layer, `${categoryId}:geometry`)),
    labelVisible: text.some((layer) => Boolean(layer.layout?.['text-field'])),
    labelIconVisible: icons.some((layer) => Boolean(layer.layout?.['icon-image']) && layer.paint?.['icon-opacity'] !== 0),
    hasGeometry: geometry.length > 0,
    hasLabels: labels.length > 0,
    hasText: text.length > 0,
    hasIcons: icons.length > 0,
    canSetFill: fill.some(geometryFillProp),
    canSetStroke: generatedStrokes.length > 0 || outlines.some(geometryStrokeProp),
    widthScale: singleVal<number>(lineLayers.map((layer) => layer.metadata?.[WIDTH_SCALE] ?? 1)),
    canSetWidth: lineLayers.length > 0,
  }
}
