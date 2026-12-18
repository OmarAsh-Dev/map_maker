import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type {
  AeControlDef,
  AeIncludeOptions,
  AeNullMarker,
  AeRoadGrouping,
  AeStrokeSpec,
  AeTextLayer,
  AeVectorGroup,
  AeVectorLayer,
} from '../../../../main/export/aeTypes'
import { CATEGORY_GROUPS } from '../categories'
import { lngLatToWorldPx, type ChunkPlan, type CropBounds } from '../chunkPlan'
import { ROAD_CLASSES } from '../layerMapBuilder'
import { openFreeMapSource } from '../openFreeMapLayers'
import type { LayerMap } from '../styleMap'
import {
  chainSegments,
  clipSegmentsToComp,
  dedupeSegments,
  simplifyPolyline,
  subtractNamedSegments,
  type Pt,
  type Seg,
} from './roadJoin'
import { evalCategoryLineStyle, evalSymbolTextStyle, type LineStyleEval } from './styleEval'

export interface QueryableFeature {
  layer?: { id: string }
  properties?: Record<string, unknown> | null
  geometry: {
    type: string
    coordinates?: unknown
  }
}

export interface QueryableMap {
  queryRenderedFeatures(
    geometry?: unknown,
    options?: { layers?: string[] },
  ): QueryableFeature[]
  querySourceFeatures(
    sourceId: string,
    parameters?: { sourceLayer?: string },
  ): QueryableFeature[]
}

export interface VectorCollectorConfig {
  style: StyleSpecification
  layerMap: LayerMap
  bounds: CropBounds
  plan: ChunkPlan
  renderZoom: number
  factor: number
  include: AeIncludeOptions
  roadGrouping: AeRoadGrouping
  originPlace: { name: string; lng: number; lat: number } | null
}

export interface CollectedAeVectors {
  controls: AeControlDef[]
  vectors: AeVectorLayer[]
  texts: AeTextLayer[]
  nulls: AeNullMarker[]
  vectorizedLineLayerIds: Set<string>
  convertedTextLayerIds: Set<string>
}

type Level = 'tunnel' | 'surface' | 'bridge'

const LEVEL_ORDER: Level[] = ['tunnel', 'surface', 'bridge']
const ROAD_CATEGORIES = [
  'road.highway',
  'road.arterial',
  'road.minor',
  'road.service',
  'road.street-limits',
  'road.path',
  'road.others',
] as const

/** Fixed AE timeline label colors (1..16) per category for "Select Label Group". */
const AE_LABEL_COLORS: Record<string, number> = {
  'road.highway': 1, // Red
  'road.arterial': 2, // Yellow
  'road.minor': 11, // Orange
  'road.service': 8, // Blue
  'road.street-limits': 6, // Peach
  'road.path': 9, // Green
  'road.others': 13, // Sandstone
  'transit.rail': 10, // Purple
  water: 3, // Aqua
  'administrative.country': 14, // Fuchsia
  'administrative.state': 4, // Pink
}

const TUNNEL_RE = /(?:^|[-_])tunnel(?:$|[-_])/i
const BRIDGE_RE = /(?:^|[-_])bridge(?:$|[-_])/i

interface LooseLayer {
  id: string
  type?: string
  'source-layer'?: string
  layout?: Record<string, unknown>
}

export function resolveFeatureDisplayName(props: Record<string, unknown> | null | undefined): string | null {
  if (!props) return null
  const latin = typeof props['name:latin'] === 'string' ? props['name:latin'].trim() : ''
  const nonlatin = typeof props['name:nonlatin'] === 'string' ? props['name:nonlatin'].trim() : ''
  if (latin && nonlatin && latin !== nonlatin) return `${latin} ${nonlatin}`
  if (latin) return latin
  if (nonlatin) return nonlatin
  const en = typeof props.name_en === 'string' ? props.name_en.trim() : ''
  if (en) return en
  const raw = typeof props.name === 'string' ? props.name.trim() : ''
  return raw || null
}

export function classifyRoadClass(roadClass: string | undefined): string {
  if (roadClass) {
    for (const [category, classes] of Object.entries(ROAD_CLASSES)) {
      if ((classes as readonly string[]).includes(roadClass)) return category
    }
  }
  return 'road.others'
}

function categoryLabel(id: string): string {
  for (const group of CATEGORY_GROUPS) {
    if (group.id === id) return group.label
    for (const child of group.children) {
      if (child.id === id) return child.label
    }
  }
  if (id === 'water') return 'River'
  return id
}

function levelSuffix(level: Level): string {
  if (level === 'tunnel') return ' (tunnel)'
  if (level === 'bridge') return ' (bridge)'
  return ''
}

function detectLevel(layerId: string | undefined, props: Record<string, unknown> | null | undefined): Level {
  if (layerId) {
    if (TUNNEL_RE.test(layerId)) return 'tunnel'
    if (BRIDGE_RE.test(layerId)) return 'bridge'
  }
  const brunnel = typeof props?.brunnel === 'string' ? props.brunnel : ''
  if (brunnel === 'tunnel') return 'tunnel'
  if (brunnel === 'bridge') return 'bridge'
  return 'surface'
}

function extractLineCoords(geometry: QueryableFeature['geometry']): [number, number][][] {
  if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
    return [geometry.coordinates as [number, number][]]
  }
  if (geometry.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates as [number, number][][]
  }
  return []
}

function extractPointCoords(geometry: QueryableFeature['geometry']): [number, number] | null {
  if (geometry.type === 'Point' && Array.isArray(geometry.coordinates) && geometry.coordinates.length >= 2) {
    return [Number(geometry.coordinates[0]), Number(geometry.coordinates[1])]
  }
  return null
}

function buildStrokes(styleEval: LineStyleEval, controlKey: string): AeStrokeSpec[] {
  const strokes: AeStrokeSpec[] = []
  // Top stroke first in AE Root Vectors Group order: Hatching (rail) -> Road -> Outline.
  if (styleEval.hatching) {
    strokes.push({
      name: 'Hatching',
      color: styleEval.hatching.color,
      width: styleEval.hatching.widthPx,
      ...(styleEval.hatching.dashes && { dashes: styleEval.hatching.dashes }),
    })
  }
  strokes.push({
    name: 'Road',
    color: styleEval.color,
    width: styleEval.widthPx,
    ...(styleEval.dashes && { dashes: styleEval.dashes }),
    controlKey,
    controlKind: 'color',
  })
  if (styleEval.outline) {
    strokes.push({
      name: 'Outline',
      color: styleEval.outline.color,
      width: styleEval.outline.widthPx,
      ...(styleEval.outline.dashes && { dashes: styleEval.outline.dashes }),
      controlKey,
      controlKind: 'outline',
    })
  }
  return strokes
}

interface PendingLayer {
  name: string
  stackGroup: string
  categoryKey: string
  categoryLabel: string
  level: Level
  styleEval: LineStyleEval
  labelColor: number
  groups: { name: string; paths: Pt[][] }[]
}

export function createVectorCollector(config: VectorCollectorConfig) {
  const { style, layerMap, bounds, plan, renderZoom, factor, include, roadGrouping, originPlace } = config
  const topLeft = lngLatToWorldPx(bounds.west, bounds.north, plan.zoom)
  const layers = (style.layers ?? []) as unknown as LooseLayer[]
  const layerById = new Map(layers.map((l) => [l.id, l]))
  const layerIndex = new Map(layers.map((l, idx) => [l.id, idx]))

  const toCompPx = (lng: number, lat: number): Pt => {
    const world = lngLatToWorldPx(lng, lat, plan.zoom)
    return [world.x - topLeft.x, world.y - topLeft.y]
  }

  const isVisibleLineLayer = (id: string): boolean => {
    const l = layerById.get(id)
    return Boolean(l && l.type === 'line' && l.layout?.visibility !== 'none')
  }

  // Determine which line layers are vectorized (to query and later exclude from raster passes).
  const vectorizedLineLayerIds = new Set<string>()
  const layerToRoadCategory = new Map<string, string>()
  const visibleRoadCategories = new Set<string>()
  const roadQueryLayerIds: string[] = []
  const borderQueryLayerIds: string[] = []
  const riverQueryLayerIds: string[] = []
  const railQueryLayerIds: string[] = []

  const registerCategoryLines = (catId: string, queryBucket: string[], mapToRoad = false) => {
    const entry = layerMap[catId]
    if (!entry) return
    let anyVisible = false
    for (const id of entry.fill) {
      if (isVisibleLineLayer(id)) {
        anyVisible = true
        vectorizedLineLayerIds.add(id)
        queryBucket.push(id)
        if (mapToRoad) layerToRoadCategory.set(id, catId)
      }
    }
    for (const id of entry.casing) {
      if (isVisibleLineLayer(id)) {
        vectorizedLineLayerIds.add(id)
      }
    }
    if (anyVisible && mapToRoad) visibleRoadCategories.add(catId)
  }

  if (include.roads) {
    for (const cat of ROAD_CATEGORIES) registerCategoryLines(cat, roadQueryLayerIds, true)
  }
  if (include.borders) {
    for (const cat of ['administrative.country', 'administrative.state']) {
      const entry = layerMap[cat]
      if (!entry) continue
      for (const id of [...entry.fill, ...entry.casing]) {
        const l = layerById.get(id)
        if (l && l.type === 'line' && l.layout?.visibility !== 'none' && (l['source-layer'] === 'boundary' || id.includes('boundary'))) {
          vectorizedLineLayerIds.add(id)
          if (entry.fill.includes(id)) borderQueryLayerIds.push(id)
        }
      }
    }
  }
  if (include.rivers) {
    const entry = layerMap.water
    if (entry) {
      for (const id of [...entry.fill, ...entry.casing]) {
        const l = layerById.get(id)
        if (l && l.type === 'line' && l.layout?.visibility !== 'none' && (l['source-layer'] === 'waterway' || id.includes('waterway') || id.includes('river'))) {
          vectorizedLineLayerIds.add(id)
          if (entry.fill.includes(id)) riverQueryLayerIds.push(id)
        }
      }
    }
  }
  if (include.rail) {
    registerCategoryLines('transit.rail', railQueryLayerIds, false)
  }

  // Place-name symbol layers (point-placed on `place` and `water_name` source layers).
  const convertedTextLayerIds = new Set<string>()
  const placeQueryLayerIds: string[] = []
  if (include.placeNames) {
    for (const l of layers) {
      if (l.type !== 'symbol' || l.layout?.visibility === 'none') continue
      const sl = l['source-layer']
      if (sl !== 'place' && sl !== 'water_name') continue
      const placement = l.layout?.['symbol-placement']
      if (placement === 'line' || placement === 'line-center') continue
      const layout = l.layout ?? {}
      if ('text-field' in layout && !layout['text-field']) continue
      if (layout['icon-image'] && !('text-field' in layout)) continue
      convertedTextLayerIds.add(l.id)
      placeQueryLayerIds.push(l.id)
    }
  }

  // Raw segment buckets collected across chunks.
  // Roads: all rendered segments per (category, level), plus named source segments per (category, level, name).
  const roadAllSegs = new Map<string, Seg[]>()
  const roadNamedSegs = new Map<string, Map<string, Seg[]>>() // key `${cat}|${level}` -> (name -> Seg[])
  const borderSegs = new Map<string, Seg[]>() // 'administrative.country' | 'administrative.state'
  const riverNamedSegs = new Map<string, Seg[]>()
  const riverUnnamedSegs: Seg[] = []
  const railNamedSegs = new Map<string, Seg[]>()
  const railUnnamedSegs: Seg[] = []
  const textSeen = new Set<string>()
  const texts: AeTextLayer[] = []

  const pushMapSegs = (map: Map<string, Seg[]>, key: string, segs: Seg[]) => {
    if (segs.length === 0) return
    const list = map.get(key)
    if (list) list.push(...segs)
    else map.set(key, [...segs])
  }

  const projectAndClip = (feature: QueryableFeature): Seg[] => {
    const lines = extractLineCoords(feature.geometry).map((ring) => ring.map(([lng, lat]) => toCompPx(lng, lat)))
    return clipSegmentsToComp(lines, plan.actualWidth, plan.actualHeight, 2)
  }

  const sourceId = openFreeMapSource(style) ?? 'openmaptiles'

  const collectFromChunk = (map: QueryableMap): void => {
    const queryLineIds = [
      ...roadQueryLayerIds,
      ...borderQueryLayerIds,
      ...riverQueryLayerIds,
      ...railQueryLayerIds,
    ]
    if (queryLineIds.length > 0) {
      const roadSet = new Set(roadQueryLayerIds)
      const borderSet = new Set(borderQueryLayerIds)
      const riverSet = new Set(riverQueryLayerIds)
      const railSet = new Set(railQueryLayerIds)

      const rendered = map.queryRenderedFeatures(undefined, { layers: queryLineIds })
      for (const feat of rendered) {
        const lid = feat.layer?.id
        if (!lid) continue
        const segs = projectAndClip(feat)
        if (segs.length === 0) continue

        if (roadSet.has(lid)) {
          const cat = layerToRoadCategory.get(lid) ?? classifyRoadClass(feat.properties?.class as string | undefined)
          const level = detectLevel(lid, feat.properties)
          pushMapSegs(roadAllSegs, `${cat}|${level}`, segs)
        } else if (borderSet.has(lid)) {
          const adminLevel = Number(feat.properties?.admin_level ?? 2)
          const cat = adminLevel >= 3 || lid.includes('state') || lid.includes('boundary_3') || lid.includes('boundary_4')
            ? 'administrative.state'
            : 'administrative.country'
          pushMapSegs(borderSegs, cat, segs)
        } else if (riverSet.has(lid)) {
          const name = resolveFeatureDisplayName(feat.properties)
          if (name) pushMapSegs(riverNamedSegs, name, segs)
          else riverUnnamedSegs.push(...segs)
        } else if (railSet.has(lid)) {
          const name = resolveFeatureDisplayName(feat.properties)
          if (name) pushMapSegs(railNamedSegs, name, segs)
          else railUnnamedSegs.push(...segs)
        }
      }
    }

    if (include.roads && visibleRoadCategories.size > 0) {
      const named = map.querySourceFeatures(sourceId, { sourceLayer: 'transportation_name' })
      for (const feat of named) {
        const cat = classifyRoadClass(feat.properties?.class as string | undefined)
        if (!visibleRoadCategories.has(cat)) continue
        const displayName = resolveFeatureDisplayName(feat.properties)
        if (!displayName) continue
        const segs = projectAndClip(feat)
        if (segs.length === 0) continue
        const level = detectLevel(undefined, feat.properties)
        const bucketKey = `${cat}|${level}`
        let byName = roadNamedSegs.get(bucketKey)
        if (!byName) {
          byName = new Map()
          roadNamedSegs.set(bucketKey, byName)
        }
        pushMapSegs(byName, displayName, segs)
      }
    }

    if (placeQueryLayerIds.length > 0) {
      const renderedLabels = map.queryRenderedFeatures(undefined, { layers: placeQueryLayerIds })
      for (const feat of renderedLabels) {
        const lid = feat.layer?.id
        if (!lid) continue
        const pt = extractPointCoords(feat.geometry)
        if (!pt) continue
        const text = resolveFeatureDisplayName(feat.properties)
        if (!text) continue
        const [x, y] = toCompPx(pt[0], pt[1])
        if (x < 0 || x > plan.actualWidth || y < 0 || y > plan.actualHeight) continue
        const dedupeKey = `${text}|${Math.round(x / 4)},${Math.round(y / 4)}`
        if (textSeen.has(dedupeKey)) continue
        textSeen.add(dedupeKey)
        const layerSpec = layerById.get(lid) as unknown as LayerSpecification
        const evalStyle = evalSymbolTextStyle(layerSpec, renderZoom, factor)
        texts.push({
          name: text,
          text,
          x: Math.round(x * 100) / 100,
          y: Math.round(y * 100) / 100,
          font: evalStyle.font,
          size: evalStyle.sizePx,
          color: evalStyle.color,
          ...(evalStyle.haloColor && { haloColor: evalStyle.haloColor }),
          ...(evalStyle.haloWidthPx && { haloWidth: evalStyle.haloWidthPx }),
          opacity: evalStyle.opacity,
        })
      }
    }
  }

  const finalize = (): CollectedAeVectors => {
    const pending: PendingLayer[] = []
    const controlsByKey = new Map<string, AeControlDef>()

    const registerControl = (key: string, label: string, styleEval: LineStyleEval) => {
      if (controlsByKey.has(key)) return
      controlsByKey.set(key, {
        key,
        label,
        color: styleEval.color,
        ...(styleEval.outline && { outline: styleEval.outline.color }),
      })
    }

    const catOrderIndex = (catId: string): number => {
      const ids = layerMap[catId]?.fill ?? []
      let min = Infinity
      for (const id of ids) {
        const idx = layerIndex.get(id)
        if (idx !== undefined && idx < min) min = idx
      }
      return min
    }

    const processPolylines = (segs: Seg[]): Pt[][] =>
      chainSegments(dedupeSegments(segs, 0.25), 0.25, 1)
        .map((poly) => simplifyPolyline(poly, 0.25))
        .filter((poly) => poly.length >= 2)

    // 1. Roads: stack tunnels -> surface -> bridges, style order within each level.
    if (include.roads) {
      const sortedRoadCats = [...ROAD_CATEGORIES].sort((a, b) => catOrderIndex(a) - catOrderIndex(b))
      for (const level of LEVEL_ORDER) {
        for (const cat of sortedRoadCats) {
          const bucketKey = `${cat}|${level}`
          const allSegs = roadAllSegs.get(bucketKey) ?? []
          const namedMap = roadNamedSegs.get(bucketKey)
          if (allSegs.length === 0 && (!namedMap || namedMap.size === 0)) continue

          const surfaceStyle = evalCategoryLineStyle(style, layerMap, cat, 'surface', renderZoom, factor)
          const levelStyle = evalCategoryLineStyle(style, layerMap, cat, level, renderZoom, factor) ?? surfaceStyle
          if (!levelStyle || !surfaceStyle) continue

          const namedGroups: { name: string; paths: Pt[][] }[] = []
          const allNamedPolys: Pt[][] = []
          if (namedMap) {
            for (const [name, segs] of namedMap.entries()) {
              const paths = processPolylines(segs)
              if (paths.length > 0) {
                namedGroups.push({ name, paths })
                allNamedPolys.push(...paths)
              }
            }
          }

          const remainingSegs = subtractNamedSegments(dedupeSegments(allSegs, 0.25), allNamedPolys, 1.5)
          const unnamedPaths = processPolylines(remainingSegs)
          const label = categoryLabel(cat)
          const suffix = levelSuffix(level)

          if (namedGroups.length === 0 && unnamedPaths.length === 0) continue
          registerControl(cat, label, surfaceStyle)

          if (roadGrouping === 'per-type') {
            const groups = [...namedGroups]
            if (unnamedPaths.length > 0) groups.push({ name: 'unnamed', paths: unnamedPaths })
            pending.push({
              name: `${label}${suffix}`,
              stackGroup: 'road',
              categoryKey: cat,
              categoryLabel: label,
              level,
              styleEval: levelStyle,
              labelColor: AE_LABEL_COLORS[cat] ?? 11,
              groups,
            })
          } else {
            for (const ng of namedGroups) {
              pending.push({
                name: `${label} \u2013 ${ng.name}${suffix}`,
                stackGroup: 'road',
                categoryKey: cat,
                categoryLabel: label,
                level,
                styleEval: levelStyle,
                labelColor: AE_LABEL_COLORS[cat] ?? 11,
                groups: [ng],
              })
            }
            if (unnamedPaths.length > 0) {
              pending.push({
                name: `${label} \u2013 unnamed${suffix}`,
                stackGroup: 'road',
                categoryKey: cat,
                categoryLabel: label,
                level,
                styleEval: levelStyle,
                labelColor: AE_LABEL_COLORS[cat] ?? 11,
                groups: [{ name: 'unnamed', paths: unnamedPaths }],
              })
            }
          }
        }
      }
    }

    // 2. Borders (one layer per admin level, not named).
    if (include.borders) {
      for (const cat of ['administrative.country', 'administrative.state'] as const) {
        const segs = borderSegs.get(cat) ?? []
        const paths = processPolylines(segs)
        if (paths.length === 0) continue
        const styleEval =
          evalCategoryLineStyle(style, layerMap, cat, 'surface', renderZoom, factor) ??
          (cat === 'administrative.state'
            ? evalCategoryLineStyle(style, layerMap, 'administrative.country', 'surface', renderZoom, factor)
            : null)
        if (!styleEval) continue
        const label = cat === 'administrative.country' ? 'Country border' : 'State border'
        registerControl(cat, label, styleEval)
        pending.push({
          name: label,
          stackGroup: 'administrative',
          categoryKey: cat,
          categoryLabel: label,
          level: 'surface',
          styleEval,
          labelColor: AE_LABEL_COLORS[cat] ?? 14,
          groups: [{ name: label, paths }],
        })
      }
    }

    // 3. Rivers (named like roads + unnamed grouped; road grouping applies).
    if (include.rivers) {
      const styleEval = evalCategoryLineStyle(style, layerMap, 'water', 'surface', renderZoom, factor)
      if (styleEval) {
        const namedGroups: { name: string; paths: Pt[][] }[] = []
        for (const [name, segs] of riverNamedSegs.entries()) {
          const paths = processPolylines(segs)
          if (paths.length > 0) namedGroups.push({ name, paths })
        }
        const unnamedPaths = processPolylines(riverUnnamedSegs)
        if (namedGroups.length > 0 || unnamedPaths.length > 0) {
          registerControl('water', 'River', styleEval)
          if (roadGrouping === 'per-type') {
            const groups = [...namedGroups]
            if (unnamedPaths.length > 0) groups.push({ name: 'unnamed', paths: unnamedPaths })
            pending.push({
              name: 'River',
              stackGroup: 'water',
              categoryKey: 'water',
              categoryLabel: 'River',
              level: 'surface',
              styleEval,
              labelColor: AE_LABEL_COLORS.water,
              groups,
            })
          } else {
            for (const ng of namedGroups) {
              pending.push({
                name: `River \u2013 ${ng.name}`,
                stackGroup: 'water',
                categoryKey: 'water',
                categoryLabel: 'River',
                level: 'surface',
                styleEval,
                labelColor: AE_LABEL_COLORS.water,
                groups: [ng],
              })
            }
            if (unnamedPaths.length > 0) {
              pending.push({
                name: 'River \u2013 unnamed',
                stackGroup: 'water',
                categoryKey: 'water',
                categoryLabel: 'River',
                level: 'surface',
                styleEval,
                labelColor: AE_LABEL_COLORS.water,
                groups: [{ name: 'unnamed', paths: unnamedPaths }],
              })
            }
          }
        }
      }
    }

    // 4. Rail (named when name exists + unnamed grouped; road grouping applies; Hatching stroke above Road).
    if (include.rail) {
      const styleEval = evalCategoryLineStyle(style, layerMap, 'transit.rail', 'surface', renderZoom, factor)
      if (styleEval) {
        const namedGroups: { name: string; paths: Pt[][] }[] = []
        for (const [name, segs] of railNamedSegs.entries()) {
          const paths = processPolylines(segs)
          if (paths.length > 0) namedGroups.push({ name, paths })
        }
        const unnamedPaths = processPolylines(railUnnamedSegs)
        if (namedGroups.length > 0 || unnamedPaths.length > 0) {
          registerControl('transit.rail', 'Rail', styleEval)
          if (roadGrouping === 'per-type') {
            const groups = [...namedGroups]
            if (unnamedPaths.length > 0) groups.push({ name: 'unnamed', paths: unnamedPaths })
            pending.push({
              name: 'Rail',
              stackGroup: 'transit',
              categoryKey: 'transit.rail',
              categoryLabel: 'Rail',
              level: 'surface',
              styleEval,
              labelColor: AE_LABEL_COLORS['transit.rail'],
              groups,
            })
          } else {
            for (const ng of namedGroups) {
              pending.push({
                name: `Rail \u2013 ${ng.name}`,
                stackGroup: 'transit',
                categoryKey: 'transit.rail',
                categoryLabel: 'Rail',
                level: 'surface',
                styleEval,
                labelColor: AE_LABEL_COLORS['transit.rail'],
                groups: [ng],
              })
            }
            if (unnamedPaths.length > 0) {
              pending.push({
                name: 'Rail \u2013 unnamed',
                stackGroup: 'transit',
                categoryKey: 'transit.rail',
                categoryLabel: 'Rail',
                level: 'surface',
                styleEval,
                labelColor: AE_LABEL_COLORS['transit.rail'],
                groups: [{ name: 'unnamed', paths: unnamedPaths }],
              })
            }
          }
        }
      }
    }

    // Global origin: searched place if inside crop, else crop center.
    let origin: Pt = [plan.actualWidth / 2, plan.actualHeight / 2]
    let originInCrop: { name: string; x: number; y: number } | null = null
    if (originPlace) {
      const [ox, oy] = toCompPx(originPlace.lng, originPlace.lat)
      if (ox >= 0 && ox <= plan.actualWidth && oy >= 0 && oy <= plan.actualHeight) {
        origin = [ox, oy]
        originInCrop = { name: originPlace.name, x: Math.round(ox * 100) / 100, y: Math.round(oy * 100) / 100 }
      }
    }

    // Orient every polyline outward from origin & normalize k globally across the entire export.
    let maxDist = 0
    const orientedLayers = pending.map((layer) => ({
      layer,
      groups: layer.groups.map((grp) => ({
        name: grp.name,
        stretches: grp.paths.map((pts) => {
          const dStart = Math.hypot(pts[0][0] - origin[0], pts[0][1] - origin[1])
          const last = pts[pts.length - 1]
          const dEnd = Math.hypot(last[0] - origin[0], last[1] - origin[1])
          const vertices = dEnd < dStart ? [...pts].reverse() : pts
          const dist = Math.min(dStart, dEnd)
          if (dist > maxDist) maxDist = dist
          return { dist, vertices }
        }),
      })),
    }))

    const vectors: AeVectorLayer[] = orientedLayers.map(({ layer, groups }) => ({
      name: layer.name,
      stackGroup: layer.stackGroup,
      level: layer.level,
      opacity: layer.styleEval.opacity,
      labelColor: layer.labelColor,
      widthControlKey: layer.categoryKey,
      groups: groups.map((g): AeVectorGroup => ({
        name: g.name,
        stretches: g.stretches.map((s) => ({
          k: maxDist > 0 ? Math.round((s.dist / maxDist) * 10000) / 10000 : 0,
          vertices: s.vertices.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]),
        })),
      })),
      strokes: buildStrokes(layer.styleEval, layer.categoryKey),
    }))

    const nulls: AeNullMarker[] = []
    if (include.locationMarkers) {
      if (originInCrop) {
        nulls.push({ name: `Origin \u2013 ${originInCrop.name}`, x: originInCrop.x, y: originInCrop.y })
      }
      for (const t of texts) {
        nulls.push({ name: t.name, x: t.x, y: t.y })
      }
    }

    return {
      controls: [...controlsByKey.values()],
      vectors,
      texts,
      nulls,
      vectorizedLineLayerIds,
      convertedTextLayerIds,
    }
  }

  return {
    collectFromChunk,
    finalize,
    vectorizedLineLayerIds,
    convertedTextLayerIds,
  }
}
