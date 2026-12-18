import type { FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { CATEGORY_GROUPS } from './categories'
import type { CategoryLayers, LayerMap } from './styleMap'
import { addMissingOpenFreeMapLayers, LAYER_CATEGORY_KEY, openFreeMapSource, POI_CLASSES } from './openFreeMapLayers'

type Slot = keyof CategoryLayers

const GEOMETRY_TYPES = new Set(['fill', 'line', 'fill-extrusion', 'circle', 'background', 'raster'])
const SPLIT_ID = ':map-maker:'

export const ROAD_CLASSES = {
  'road.highway': ['motorway', 'trunk'],
  'road.arterial': ['primary', 'secondary', 'tertiary'],
  'road.minor': ['minor', 'street'],
  'road.service': ['service', 'track'],
  'road.street-limits': ['street_limited'],
  'road.path': ['path', 'pedestrian'],
}

const ROAD_TRIGGERS = ['road', 'bridge', 'tunnel', 'highway']

const ROAD_SUBS: Array<{ id: string; words: string[] }> = [
  { id: 'road.highway', words: ['motorway', 'trunk', 'link'] },
  { id: 'road.arterial', words: ['primary', 'secondary', 'tertiary', 'arterial'] },
  { id: 'road.street-limits', words: ['street_limit', 'street-limits', 'street_limiter'] },
  { id: 'road.minor', words: ['minor', 'street', 'residential', 'unclassified', 'living'] },
  { id: 'road.service', words: ['service'] },
  { id: 'road.path', words: ['path', 'pedestrian', 'footway', 'cycleway', 'steps', 'trail', 'piste'] },
  { id: 'road.highway', words: ['highway'] },
]

const POI_TRIGGERS = [
  'poi',
  'amenity',
  'shop',
  'retail',
  'landmark',
  'attraction',
  'monument',
  'historic',
  'tourism',
  'office',
  'station',
]

const TRANSIT_TRIGGERS = ['rail', 'transit', 'aeroway', 'airport', 'ferry', 'aerialway', 'bus', 'cablecar']

const ADMIN_TRIGGERS = ['boundary', 'label_country', 'label_state', 'label_city', 'label_town', 'label_village', 'admin']

const LANDSCAPE_TRIGGERS = ['landcover', 'landuse', 'park', 'forest', 'natural', 'wetland', 'wood', 'grass', 'sand', 'ice_', 'ice-', 'glacier']

export function isCasingId(id: string): boolean {
  return /(?:^|[-_])(casing|outline|subtle|hatching|dashline)(?:$|[-_])/.test(id.toLowerCase().split(SPLIT_ID)[0])
}

function slotFor(type: string, id: string): Slot | null {
  if (type === 'symbol') return 'labels'
  if (!GEOMETRY_TYPES.has(type)) return null
  return isCasingId(id) ? 'casing' : 'fill'
}

function roadSubId(id: string): string {
  for (const sub of ROAD_SUBS) {
    if (sub.words.some((word) => id.includes(word))) return sub.id
  }
  return 'road.others'
}

function poiSubId(id: string): string {
  if (id.includes('transport') || id.includes('transit') || id.includes('station')) return 'poi.transport'
  if (id.includes('shop') || id.includes('retail')) return 'poi.shop'
  if (
    id.includes('landmark') ||
    id.includes('attraction') ||
    id.includes('monument') ||
    id.includes('historic') ||
    id.includes('tourism')
  ) {
    return 'poi.landmark'
  }
  return 'poi.amenity'
}

function transitSubId(id: string): string {
  if (id.includes('ferry')) return 'transit.ferry'
  if (id.includes('aerialway') || id.includes('cablecar')) return 'transit.aerialway'
  if (id.includes('bus')) return 'transit.bus'
  if (id.includes('rail') || id.includes('transit')) return 'transit.rail'
  return 'transit'
}

function adminSubId(id: string): string {
  if (id.includes('label_state') || id.includes('boundary_3') || id.includes('boundary_4') || id.includes('state')) {
    return 'administrative.state'
  }
  if (/(?:city|town|village|suburb|settlement|(?:label|place)_other)/.test(id)) {
    return 'administrative.settlement'
  }
  return 'administrative.country'
}

function landscapeSubId(id: string): string {
  if (id.includes('park')) return 'landscape.park'
  if (id.includes('landuse')) return 'landscape.landuse'
  return 'landscape.landcover'
}

function categoriesForLayer(id: string): string[] {
  if (id.includes('background')) return ['background']
  if (id.includes('water')) return ['water']
  if (id.includes('building')) return ['buildings']
  if (id.includes('label_other')) return ['administrative.settlement', 'administrative']
  if (POI_TRIGGERS.some((word) => id.includes(word))) return [poiSubId(id), 'poi']
  if (TRANSIT_TRIGGERS.some((word) => id.includes(word))) return categoryAndParent(transitSubId(id))
  if (ROAD_TRIGGERS.some((word) => id.includes(word))) return [roadSubId(id), 'road']
  if (ADMIN_TRIGGERS.some((word) => id.includes(word))) return [adminSubId(id), 'administrative']
  if (LANDSCAPE_TRIGGERS.some((word) => id.includes(word))) return [landscapeSubId(id), 'landscape']
  return []
}

function categoryAndParent(id: string): string[] {
  return id.includes('.') ? [id, id.split('.')[0]] : [id]
}

function sourceLayerOf(layer: LayerSpecification): string | undefined {
  return 'source-layer' in layer ? layer['source-layer'] : undefined
}

function metadataCategoryOf(layer: LayerSpecification): string | undefined {
  const category = (layer.metadata as Record<string, unknown> | undefined)?.[LAYER_CATEGORY_KEY]
  return typeof category === 'string' ? category : undefined
}

// OpenFreeMap uses positive class checks inside "all" to group several road classes in one layer.
function filterClasses(filter: unknown): string[] {
  if (!Array.isArray(filter)) return []
  if (filter[0] === 'all') return filter.slice(1).flatMap(filterClasses)
  if (!Array.isArray(filter[1]) || filter[1][0] !== 'get' || filter[1][1] !== 'class') return []
  if (filter[0] === '==' && typeof filter[2] === 'string') return [filter[2]]
  if (filter[0] === 'match' && filter.length === 5 && filter[3] === true && filter[4] === false) {
    return [filter[2]].flat().filter((value): value is string => typeof value === 'string')
  }
  return []
}

function classMatch(values: string[], matches = true): FilterSpecification {
  return ['match', ['get', 'class'], values, matches, !matches]
}

function layersByClass(
  layer: LayerSpecification,
  buckets: Record<string, string[]>,
  remainder?: string
): LayerSpecification[] {
  if (!('source' in layer)) return [layer]
  const groups = Object.entries(buckets)
  const baseFilter = 'filter' in layer ? layer.filter : undefined
  const selections = groups.map(([id, values]) => ({ id, filter: classMatch(values) }))
  if (remainder) {
    selections.push({ id: remainder, filter: classMatch(groups.flatMap(([, values]) => values), false) })
  }
  return selections.map(({ id, filter }) => ({
    ...layer,
    id: selections.length === 1 ? layer.id : layer.id + SPLIT_ID + id,
    filter: selections.length === 1 ? baseFilter : baseFilter ? ['all', baseFilter, filter] : filter,
    metadata: { ...(layer.metadata as object | undefined), [LAYER_CATEGORY_KEY]: id },
  } as LayerSpecification))
}

export function prepareEditableStyle(style: StyleSpecification): StyleSpecification {
  const sharedSource = openFreeMapSource(style)
  const layers = style.layers.flatMap((layer) => {
    const id = layer.id.toLowerCase()
    // Liberty's legacy street casing matches old road classes. Keep it with Minor,
    // so Street limits can opt into the current access-restriction layer independently.
    if (sharedSource && 'source' in layer && layer.source === sharedSource &&
        /^(tunnel|bridge)_street_casing(?::map-maker:.*)?$/.test(id)) {
      return [{ ...layer, metadata: { ...(layer.metadata as object | undefined), [LAYER_CATEGORY_KEY]: 'road.minor' } }]
    }
    if (metadataCategoryOf(layer)) return [layer]
    const source = sourceLayerOf(layer)
    if (source === 'poi' && /^poi_r\d+$/.test(id)) {
      return layersByClass(layer, POI_CLASSES, 'poi.amenity')
    }
    if (source === 'poi' && id === 'poi_transit') {
      // These styles draw bus stops as POIs. Bus routes have no separate source layer.
      return layersByClass(layer, { 'transit.bus': POI_CLASSES['transit.bus'] }, 'poi.transport')
    }
    if (source !== 'transportation' && source !== 'transportation_name') return [layer]
    if (/ferry|cablecar|aerialway|rail|transit|bus/.test(id)) return [layer]
    if (/^highway[_-]name[_-]other$/.test(id)) {
      const { 'road.street-limits': _streetLimits, ...namedRoadClasses } = ROAD_CLASSES
      return layersByClass(layer, namedRoadClasses, 'road.others')
    }
    const classes = filterClasses('filter' in layer ? layer.filter : undefined)
    if (classes.length === 0) return [layer]
    const buckets: Record<string, string[]> = {}
    for (const value of new Set(classes)) {
      const category = Object.entries(ROAD_CLASSES).find(([, values]) => values.includes(value))?.[0]
        ?? roadSubId(id)
      const values = buckets[category] ??= []
      values.push(value)
    }
    return layersByClass(layer, buckets)
  })
  const editable = { ...style, layers }
  return sharedSource ? addMissingOpenFreeMapLayers(editable, buildLayerMapFromStyle(editable), sharedSource) : editable
}

function layerCategories(layer: LayerSpecification, id: string): string[] {
  const category = metadataCategoryOf(layer)
  if (category) return categoryAndParent(category)
  if (layer.type === 'background' || layer.type === 'raster') return ['background']
  switch (sourceLayerOf(layer)) {
    case 'place':
    case 'boundary': return categoryAndParent(adminSubId(id))
    case 'water':
    case 'waterway':
    case 'water_name': return ['water']
    case 'building': return ['buildings']
    case 'aerodrome_label': return ['poi.transport', 'poi']
    case 'aeroway': return ['transit']
    case 'poi': return categoryAndParent(poiSubId(id))
    case 'park': return ['landscape.park', 'landscape']
    case 'landuse': return categoryAndParent(landscapeSubId(id))
    case 'landcover':
    case 'mountain_peak': return ['landscape.landcover', 'landscape']
    case 'housenumber': return ['buildings']
    case 'transportation':
    case 'transportation_name': return categoryAndParent(
      TRANSIT_TRIGGERS.some((word) => id.includes(word)) ? transitSubId(id) : roadSubId(id)
    )
    default: return categoriesForLayer(id)
  }
}

export function buildLayerMapFromStyle(style: StyleSpecification): LayerMap {
  const layerMap: LayerMap = {}
  for (const group of CATEGORY_GROUPS) {
    layerMap[group.id] = { fill: [], casing: [], labels: [] }
    for (const child of group.children) {
      layerMap[child.id] = { fill: [], casing: [], labels: [] }
    }
  }
  const layers = style.layers ?? []
  for (const layer of layers) {
    const id = layer.id.toLowerCase().split(SPLIT_ID)[0]
    const slot = slotFor(layer.type ?? '', id)
    if (!slot) continue
    const categories = layerCategories(layer, id)
    for (const categoryId of categories) {
      layerMap[categoryId]?.[slot].push(layer.id)
    }
  }
  return layerMap
}
