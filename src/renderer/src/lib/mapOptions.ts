import { setMaxParallelImageRequests } from 'maplibre-gl'
import type { MapOptions } from 'maplibre-gl'

export const MAX_PARALLEL_REQUESTS = 4
const MAX_MAP_ZOOM = 22
export const MAX_DETAIL_LEVEL = 4
export const MAX_RENDER_ZOOM = MAX_MAP_ZOOM + MAX_DETAIL_LEVEL

export function applyRequestCaps(): void {
  setMaxParallelImageRequests(MAX_PARALLEL_REQUESTS)
}

export function createMapOptions(container: HTMLElement, styleUrl: string): MapOptions {
  applyRequestCaps()
  const options = {
    container,
    style: styleUrl,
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
