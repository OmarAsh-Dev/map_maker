export const DEFAULT_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
export const POSITRON_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
export const MAX_DETAIL_LEVEL = 4
export const MAX_PREVIEW_DETAIL_LEVEL = 2
export const MIN_MAP_ZOOM = -2
export const MAX_MAP_ZOOM = 22
export const MAX_RENDER_ZOOM = MAX_MAP_ZOOM + MAX_DETAIL_LEVEL

export const SATELLITE_BASEMAPS = [
  { label: 'Esri World Imagery', url: 'esri-satellite', provider: 'esri', withLabels: false },
  { label: 'Esri World Imagery + Labels', url: 'esri-satellite-labels', provider: 'esri', withLabels: true },
] as const

/** Basemaps that are no longer offered, and the closest one still in the menu. */
export const RETIRED_BASEMAPS: Readonly<Record<string, string>> = {
  satellite: 'esri-satellite',
  'satellite-labels': 'esri-satellite-labels',
}

/** 'eox' stays so styles saved by earlier versions keep their imagery credit. */
export type SatelliteProvider = 'eox' | (typeof SATELLITE_BASEMAPS)[number]['provider']

export const BASEMAP_STYLES = [
  { label: 'Liberty', url: DEFAULT_STYLE_URL },
  { label: 'Bright', url: 'https://tiles.openfreemap.org/styles/bright' },
  { label: 'Positron', url: POSITRON_STYLE_URL },
  { label: 'Dark', url: 'https://tiles.openfreemap.org/styles/dark' },
  { label: 'Fiord', url: 'https://tiles.openfreemap.org/styles/fiord' },
  ...SATELLITE_BASEMAPS,
]

export const ASPECT_RATIO_PRESETS = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '1:1', label: '1:1', ratio: 1 },
] as const

export type AspectRatioId = (typeof ASPECT_RATIO_PRESETS)[number]['id']
