import type { RasterSourceSpecification, StyleSpecification } from 'maplibre-gl'
import { buildLayerMapFromStyle } from './layerMapBuilder'

export { POSITRON_STYLE_URL, SATELLITE_BASEMAP, SATELLITE_LABELS_BASEMAP } from './mapSettings'
export const SATELLITE_SOURCE_ID = 'eox-satellite-2016'
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors'

const SATELLITE_ATTRIBUTION = 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)'
const SATELLITE_SOURCE: RasterSourceSpecification = {
  type: 'raster',
  tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg'],
  tileSize: 256,
  maxzoom: 14,
  attribution: SATELLITE_ATTRIBUTION,
}

export function createSatelliteStyle(overlay?: StyleSpecification): StyleSpecification {
  const style: StyleSpecification = {
    version: 8,
    name: overlay ? 'Satellite + Labels' : 'Satellite',
    sources: { [SATELLITE_SOURCE_ID]: SATELLITE_SOURCE },
    layers: [{ id: 'satellite-imagery', type: 'raster', source: SATELLITE_SOURCE_ID }],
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

export function isSatelliteImageryVisible(style: StyleSpecification | null): boolean {
  return Boolean(style?.layers.some((layer) => layer.type === 'raster' && layer.source === SATELLITE_SOURCE_ID &&
    layer.layout?.visibility !== 'none' && layer.paint?.['raster-opacity'] !== 0))
}

export function isSatelliteImageryOnly(style: StyleSpecification): boolean {
  return isSatelliteImageryVisible(style) && style.layers.every((layer) =>
    layer.type === 'raster' || layer.type === 'background' || layer.layout?.visibility === 'none')
}

export function satelliteExportAttribution(style: StyleSpecification | null): string | null {
  if (!style || !isSatelliteImageryVisible(style)) return null
  const hasOpenFreeMap = style.layers.some((layer) => {
    if (!('source' in layer) || layer.layout?.visibility === 'none') return false
    const source = style.sources[layer.source]
    return source?.type === 'vector' && source.url?.startsWith('https://tiles.openfreemap.org/')
  })
  return hasOpenFreeMap ? `${SATELLITE_ATTRIBUTION}\n${OSM_ATTRIBUTION}` : SATELLITE_ATTRIBUTION
}

export function satelliteWillUpscale(style: StyleSpecification | null, exportZoom: number): boolean {
  const source = style?.sources[SATELLITE_SOURCE_ID]
  if (source?.type !== 'raster' || !isSatelliteImageryVisible(style)) return false
  // The export planner uses a 512px zoom-zero world. The EOX pyramid starts with 256px.
  const nativeZoom = (source.maxzoom ?? 14) + Math.log2((source.tileSize ?? 256) / 512)
  return exportZoom > nativeZoom
}
