import { setMaxParallelImageRequests } from 'maplibre-gl'
import type { MapOptions } from 'maplibre-gl'
import { MAX_MAP_ZOOM, MIN_MAP_ZOOM } from './mapSettings'

export { MAX_RENDER_ZOOM } from './mapSettings'

export const MAX_PARALLEL_REQUESTS = 4

export function applyRequestCaps(): void {
  setMaxParallelImageRequests(MAX_PARALLEL_REQUESTS)
}

export function createMapOptions(container: HTMLElement, style: MapOptions['style']): MapOptions {
  applyRequestCaps()
  const options = {
    container,
    style,
    pitch: 0,
    maxPitch: 0,
    minZoom: MIN_MAP_ZOOM,
    maxZoom: MAX_MAP_ZOOM,
    renderWorldCopies: false,
    attributionControl: false as const,
  }
  return options
}
