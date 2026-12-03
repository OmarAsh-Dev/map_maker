import type {
  ExpressionFilterSpecification, LayerSpecification, LineLayerSpecification, StyleSpecification,
} from 'maplibre-gl'
import type { LayerMap } from './styleMap'

export const LAYER_CATEGORY_KEY = 'map-maker:category'

export const POI_CLASSES = {
  'transit.bus': ['bus', 'bus_stop', 'bus_station'],
  'poi.transport': ['airport', 'rail', 'railway', 'aerialway', 'entrance', 'ferry_terminal', 'harbor'],
  'poi.shop': ['shop', 'grocery', 'clothing_store', 'alcohol_shop', 'music', 'bakery', 'butcher', 'hairdresser'],
  'poi.landmark': ['attraction', 'historic', 'castle', 'monument', 'museum', 'art_gallery', 'zoo'],
}

const TILE_URL = /^https:\/\/tiles\.openfreemap\.org\/(?:backup_)?planet(?:\/|$)/

export function openFreeMapSource(style: StyleSpecification): string | undefined {
  return Object.entries(style.sources).find(([, source]) =>
    source.type === 'vector' && [source.url, ...(source.tiles ?? [])].some((url) => url && TILE_URL.test(url))
  )?.[0]
}

function matchesClass(classes: string[], matches = true): ExpressionFilterSpecification {
  return ['match', ['get', 'class'], classes, matches, !matches]
}

export function addMissingOpenFreeMapLayers(
  style: StyleSpecification,
  layerMap: LayerMap,
  source: string
): StyleSpecification {
  const lines: LayerSpecification[] = []
  const symbols: LayerSpecification[] = []

  function addLine(
    category: string, minzoom: number, filter: ExpressionFilterSpecification, paint: LineLayerSpecification['paint']
  ) {
    const entry = layerMap[category]
    if (entry.fill.length || entry.casing.length) return
    lines.push({
      id: `map-maker-optional:${category}`, type: 'line', source, 'source-layer': 'transportation',
      metadata: { [LAYER_CATEGORY_KEY]: category },
      filter: ['all', ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], filter],
      minzoom, layout: { visibility: 'none', 'line-join': 'round' }, paint,
    })
  }

  function addSymbol(category: string, minzoom: number, filter: ExpressionFilterSpecification, icon: string) {
    if (layerMap[category].labels.length || !style.glyphs) return
    const hasSprite = Boolean(style.sprite)
    symbols.push({
      id: `map-maker-optional:${category}-label`, type: 'symbol', source, 'source-layer': 'poi',
      metadata: { [LAYER_CATEGORY_KEY]: category },
      filter, minzoom,
      layout: {
        visibility: 'none',
        ...(hasSprite && { 'icon-image': icon, 'icon-size': 0.8, 'icon-optional': true }),
        'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name'], ''],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-anchor': 'top',
        'text-offset': [0, 0.6],
        'text-optional': true,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 0],
      },
      paint: { 'text-color': '#29394a', 'text-halo-color': '#ffffff', 'text-halo-width': 1 },
    })
  }

  addLine('transit.ferry', 8, matchesClass(['ferry']), {
    'line-color': '#648eae', 'line-width': 1.8, 'line-dasharray': [2, 2],
  })
  addLine('transit.aerialway', 12, matchesClass(['aerialway']), {
    'line-color': '#8c65a6', 'line-width': 2.2, 'line-dasharray': [2, 1],
  })
  addLine('transit.bus', 12, matchesClass(['busway', 'bus_guideway']), {
    'line-color': '#397e78', 'line-width': 2.8,
  })
  addLine('road.street-limits', 12, ['all',
    matchesClass(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'street', 'service', 'track', 'street_limited']),
    ['any', ['==', ['get', 'class'], 'street_limited'],
      ['match', ['to-string', ['get', 'access']], ['no', 'private', 'false'], true, false]],
  ], { 'line-color': '#a53c55', 'line-width': 2.8, 'line-dasharray': [2, 1.5] })

  addSymbol('transit.bus', 14, matchesClass(POI_CLASSES['transit.bus']), 'bus')
  addSymbol('poi.transport', 14, matchesClass(POI_CLASSES['poi.transport']), 'railway')
  addSymbol('poi.shop', 15, matchesClass(POI_CLASSES['poi.shop']), 'shop')
  addSymbol('poi.landmark', 15, matchesClass(POI_CLASSES['poi.landmark']), 'attraction')
  addSymbol('poi.amenity', 15, matchesClass(Object.values(POI_CLASSES).flat(), false), 'circle_11_black')

  if (lines.length === 0 && symbols.length === 0) return style
  const afterGeometry = style.layers.findLastIndex((layer) => layer.type !== 'symbol') + 1
  return {
    ...style,
    layers: [...style.layers.slice(0, afterGeometry), ...lines, ...style.layers.slice(afterGeometry), ...symbols],
  }
}
