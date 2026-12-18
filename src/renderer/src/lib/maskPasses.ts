import type { StyleSpecification } from 'maplibre-gl'
import { CATEGORY_GROUPS } from './categories'
import { geometryOpacityProp, type LayerMap } from './styleMap'
import { STROKE_SOURCE } from './geometryStroke'
import { isSatelliteImageryVisible } from './satelliteBasemaps'
import { drawingIdOf } from './drawings/layers'

export type PassKind =
  | { type: 'flat' }
  | { type: 'geometry'; groupId: string }
  | { type: 'labels'; groupId: string }
  | { type: 'drawing'; id: string }

export interface PassMaskOverrides {
  excludeLayerIds?: ReadonlySet<string>
  hideTextLayerIds?: ReadonlySet<string>
  excludeDrawings?: boolean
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

interface CategorySets {
  fill: Set<string>
  casing: Set<string>
  labels: Set<string>
}

function cloneStyle(style: StyleSpecification): StyleSpecification {
  return JSON.parse(JSON.stringify(style)) as StyleSpecification
}

function layersOf(style: StyleSpecification): LooseLayer[] {
  return (style as unknown as LooseStyle).layers ?? []
}

function categorySets(layerMap: LayerMap, groupId: string): CategorySets {
  const entry = layerMap[groupId]
  return {
    fill: new Set(entry?.fill ?? []),
    casing: new Set(entry?.casing ?? []),
    labels: new Set(entry?.labels ?? []),
  }
}

function isHidden(layer: LooseLayer): boolean {
  return layer.layout?.visibility === 'none'
}

function setPaint(layer: LooseLayer, prop: string, value: unknown): void {
  if (!layer.paint) layer.paint = {}
  layer.paint[prop] = value
}

function maskLayer(layer: LooseLayer): void {
  if (isHidden(layer)) return
  // Keep tile buckets active between passes. Changing layout visibility can
  // leave re-enabled layers without renderable tiles in an otherwise idle map.
  if (layer.type === 'symbol') {
    setPaint(layer, 'icon-opacity', 0)
    setPaint(layer, 'text-opacity', 0)
    return
  }
  const opacityProp = geometryOpacityProp(layer)
  if (opacityProp) {
    setPaint(layer, opacityProp, 0)
    if (layer.type === 'circle') setPaint(layer, 'circle-stroke-opacity', 0)
  } else {
    layer.layout = { ...layer.layout, visibility: 'none' }
  }
}

export function applyPassMask(
  style: StyleSpecification,
  layerMap: LayerMap,
  pass: PassKind,
  overrides?: PassMaskOverrides,
): StyleSpecification {
  const next = cloneStyle(style)
  const layers = layersOf(next)

  if (pass.type === 'flat') {
    if (overrides?.excludeDrawings) {
      for (const layer of layers) {
        if (drawingIdOf(layer) !== null) maskLayer(layer)
      }
    }
    return next
  }
  if (pass.type === 'drawing') {
    for (const layer of layers) {
      if (drawingIdOf(layer) !== pass.id) maskLayer(layer)
    }
    return next
  }

  const { fill, casing, labels } = categorySets(layerMap, pass.groupId)

  if (pass.type === 'geometry') {
    const keep = new Set([...fill, ...casing])
    for (const layer of layers) {
      const strokeSource = layer.metadata?.[STROKE_SOURCE]
      const effectiveId = typeof strokeSource === 'string' ? strokeSource : layer.id
      if (!keep.has(effectiveId) || overrides?.excludeLayerIds?.has(effectiveId)) maskLayer(layer)
    }
    return next
  }

  for (const layer of layers) {
    if (layer.type !== 'symbol' || !labels.has(layer.id)) {
      maskLayer(layer)
    } else if (overrides?.hideTextLayerIds?.has(layer.id) && !isHidden(layer)) {
      setPaint(layer, 'text-opacity', 0)
    }
  }
  return next
}

export function hasRemainingGeometryLayers(
  style: StyleSpecification,
  layerMap: LayerMap,
  groupId: string,
  excludeLayerIds?: ReadonlySet<string>,
): boolean {
  const { fill, casing } = categorySets(layerMap, groupId)
  const keep = new Set([...fill, ...casing])
  for (const layer of layersOf(style)) {
    if (isHidden(layer)) continue
    const strokeSource = layer.metadata?.[STROKE_SOURCE]
    const effectiveId = typeof strokeSource === 'string' ? strokeSource : layer.id
    if (keep.has(effectiveId) && !excludeLayerIds?.has(effectiveId)) return true
  }
  return false
}

const TOP_LEVEL_IDS = new Set(CATEGORY_GROUPS.map((group) => group.id))

export interface ExportGroup {
  id: string
  label: string
  geometryOnly?: boolean
}

export function exportGroups(
  layerMap: LayerMap,
  style: StyleSpecification
): ExportGroup[] {
  const layers = layersOf(style)
  const indexOf = new Map(layers.map((layer, index): [string, number] => [layer.id, index]))

  const labelOf = new Map<string, string>()
  for (const group of CATEGORY_GROUPS) {
    labelOf.set(group.id, group.label)
    for (const child of group.children) labelOf.set(child.id, child.label)
  }

  const firstIndex = new Map<string, number>()
  for (const [id, entry] of Object.entries(layerMap)) {
    if (!TOP_LEVEL_IDS.has(id)) continue
    let min: number | null = null
    let anyVisible = false
    for (const layerId of [...entry.fill, ...entry.casing, ...entry.labels]) {
      const index = indexOf.get(layerId)
      if (index === undefined) continue
      if (min === null || index < min) min = index
      if (layers[index].layout?.visibility !== 'none') anyVisible = true
    }
    if (min !== null && anyVisible) firstIndex.set(id, min)
  }

  return [...firstIndex.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => id === 'background' && isSatelliteImageryVisible(style)
      ? { id, label: 'Satellite', geometryOnly: true }
      : { id, label: labelOf.get(id) ?? id })
}
