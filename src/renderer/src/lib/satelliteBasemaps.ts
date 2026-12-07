import type { RasterSourceSpecification, StyleSpecification } from 'maplibre-gl'
import { buildLayerMapFromStyle } from './layerMapBuilder'
import type { SatelliteProvider } from './mapSettings'

export { POSITRON_STYLE_URL, SATELLITE_BASEMAP, SATELLITE_LABELS_BASEMAP } from './mapSettings'
export const SATELLITE_SOURCE_ID = 'eox-satellite-2016'
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors'

const SATELLITE_PROVIDERS = {
  eox: {
    id: SATELLITE_SOURCE_ID,
    name: 'Satellite',
    source: {
      type: 'raster',
      tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg'],
      tileSize: 256,
      maxzoom: 14,
      attribution: 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
    },
  },
  esri: {
    id: 'esri-world-imagery',
    name: 'Esri World Imagery',
    source: {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 23,
      attribution: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
    },
  },
} satisfies Record<SatelliteProvider, { id: string; name: string; source: RasterSourceSpecification }>

export function createSatelliteStyle(overlay?: StyleSpecification, provider: SatelliteProvider = 'eox'): StyleSpecification {
  const { id, name, source } = SATELLITE_PROVIDERS[provider]
  const style: StyleSpecification = {
    version: 8,
    name: overlay ? `${name} + Labels` : name,
    sources: { [id]: source },
    layers: [{ id: 'satellite-imagery', type: 'raster', source: id }],
  }
  if (!overlay) return style

  const { road, administrative } = buildLayerMapFromStyle(overlay)
  const overlayIds = new Set([...road.fill, ...road.casing, ...road.labels, ...administrative.labels])
  for (const layer of overlay.layers) {
    if (!overlayIds.has(layer.id) || !('source' in layer)) continue
    style.sources[layer.source] = overlay.sources[layer.source]
    if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      // A dark halo keeps labels readable over both sand and water.
      style.layers.push({ ...layer, paint: {
        ...layer.paint, 'text-color': '#fff', 'text-halo-color': '#182230', 'text-halo-width': 1.5, 'text-halo-blur': 0,
      } })
    } else {
      style.layers.push(layer)
    }
  }
  if (overlay.glyphs) style.glyphs = overlay.glyphs
  if (overlay.sprite) style.sprite = overlay.sprite
  return style
}

export function createSatelliteOnlyStyle(style: StyleSpecification | null): StyleSpecification {
  const provider = (Object.keys(SATELLITE_PROVIDERS) as SatelliteProvider[]).find(
    (key) => style?.sources[SATELLITE_PROVIDERS[key].id]?.type === 'raster',
  )
  return createSatelliteStyle(undefined, provider)
}

function visibleSatelliteProviders(style: StyleSpecification | null) {
  return Object.values(SATELLITE_PROVIDERS).filter(({ id }) =>
    style?.layers.some((layer) =>
      layer.type === 'raster' && layer.source === id &&
      layer.layout?.visibility !== 'none' && layer.paint?.['raster-opacity'] !== 0))
}

export function isSatelliteImageryVisible(style: StyleSpecification | null): boolean {
  return visibleSatelliteProviders(style).length > 0
}

export function isSatelliteImageryOnly(style: StyleSpecification): boolean {
  return isSatelliteImageryVisible(style) && style.layers.every((layer) =>
    layer.type === 'raster' || layer.type === 'background' || layer.layout?.visibility === 'none')
}

export function satelliteExportAttribution(style: StyleSpecification | null): string | null {
  if (!style) return null
  const credits = visibleSatelliteProviders(style).map(({ source }) => source.attribution)
  if (credits.length === 0) return null
  const hasOpenFreeMap = style.layers.some((layer) => {
    if (!('source' in layer) || layer.layout?.visibility === 'none') return false
    const source = style.sources[layer.source]
    return source?.type === 'vector' && source.url?.startsWith('https://tiles.openfreemap.org/')
  })
  if (hasOpenFreeMap) credits.push(`© OpenMapTiles · ${OSM_ATTRIBUTION}`)
  return credits.join('\n')
}

export function satelliteWillUpscale(style: StyleSpecification | null, exportZoom: number): boolean {
  return visibleSatelliteProviders(style).some(({ id, source: defaults }) => {
    const source = style?.sources[id]
    if (source?.type !== 'raster') return false
    // The export planner uses a 512px zoom-zero world.
    const nativeZoom = (source.maxzoom ?? defaults.maxzoom) + Math.log2((source.tileSize ?? defaults.tileSize) / 512)
    return exportZoom > nativeZoom
  })
}
