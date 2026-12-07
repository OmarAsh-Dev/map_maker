import { setMaxParallelImageRequests } from 'maplibre-gl'
import type { MapOptions } from 'maplibre-gl'
import { MAX_DETAIL_LEVEL } from './mapSettings'

export const MAX_PARALLEL_REQUESTS = 4
const MAX_MAP_ZOOM = 22
export const MAX_RENDER_ZOOM = MAX_MAP_ZOOM + MAX_DETAIL_LEVEL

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
    maxZoom: MAX_MAP_ZOOM,
    renderWorldCopies: false,
    attributionControl: false as const,
    preserveDrawingBuffer: true,
    canvasContextAttributes: { preserveDrawingBuffer: true }
  }
  return options
}
