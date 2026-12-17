import type { GeoJSONSource, LayerSpecification, Map as MaplibreMap } from 'maplibre-gl'
import { DRAWING_GLYPHS, DRAWING_PREFIX, drawingsNeedText, drawingLayers, drawingSourceData, drawingSourceId } from './layers'
import type { Drawing } from './model'
import { addDrawingImages } from './images'
import { MARKER_IMAGE_PREFIX, cachedMarkerImage, pruneUnusedPhotos } from '../markers/images'
import { stopTexts } from '../markers/numbering'

type SyncMap = Pick<MaplibreMap,
  | 'getStyle' | 'getLayer' | 'addLayer' | 'removeLayer' | 'moveLayer'
  | 'getSource' | 'addSource' | 'removeSource' | 'setGlyphs' | 'getZoom' | 'getPixelRatio' | 'hasImage' | 'addImage'> &
  Partial<Pick<MaplibreMap, 'listImages' | 'removeImage'>>

interface Applied {
  layers: Map<string, string>
  data: Map<string, string>
}

// What was last applied to each map, so drags only push new data.
const applied = new WeakMap<object, Applied>()

/**
 * Makes the map's drawing sources and layers match the list, in the same order
 * as withDrawings: above every style layer, drawings[0] on top.
 */
export function syncDrawings(map: SyncMap, drawings: Drawing[], sizeScale: number): void {
  // Not isStyleLoaded(): that stays false while any source loads, including a drawing just added.
  if (!map.getStyle()) return
  try {
    applyDrawings(map, drawings, sizeScale)
  } catch (error) {
    // The style document is still loading; its styledata event syncs again.
    if (!(error instanceof Error && /not done loading/i.test(error.message))) throw error
  }
}

/**
 * Places curved text's letters again for the map's current zoom. Only their source data
 * changes, so this is cheap enough to run while the map zooms.
 */
export function replaceCurvedText(map: SyncMap, drawings: Drawing[], sizeScale: number): void {
  const state = applied.get(map)
  if (!state || !map.getStyle()) return
  for (const drawing of drawings) {
    if (drawing.kind !== 'curvedText' || drawing.hidden) continue
    const id = drawingSourceId(drawing.id)
    const source = map.getSource(id) as GeoJSONSource | undefined
    if (!source) continue
    const data = drawingSourceData(drawing, { zoom: map.getZoom(), scale: sizeScale })
    const dataKey = JSON.stringify(data)
    if (state.data.get(id) === dataKey) continue
    source.setData(data)
    state.data.set(id, dataKey)
  }
}

function applyDrawings(map: SyncMap, drawings: Drawing[], sizeScale: number): void {
  if (!map.getStyle()?.glyphs && drawingsNeedText(drawings)) map.setGlyphs(DRAWING_GLYPHS)
  const style = map.getStyle()
  const withText = true
  const pixelRatio = map.getPixelRatio?.() ?? 1
  const stops = stopTexts(drawings)
  const visible = drawings.filter((drawing) => !drawing.hidden).reverse()
  // Ruling R4: omit a designed marker's picture layer until that picture is cached at the map's pixel ratio.
  const wanted: LayerSpecification[] = visible.flatMap((drawing) =>
    drawingLayers(drawing, sizeScale, withText, stops.get(drawing.id)).filter((layer) => {
      const image = (layer as { layout?: Record<string, unknown> }).layout?.['icon-image']
      if (typeof image === 'string' && image.startsWith(MARKER_IMAGE_PREFIX)) {
        return cachedMarkerImage(image, pixelRatio) !== null || map.hasImage(image)
      }
      return true
    }),
  )
  const wantedKeys = new Map(wanted.map((layer): [string, string] => [layer.id, JSON.stringify(layer)]))
  const state = applied.get(map) ?? { layers: new Map<string, string>(), data: new Map<string, string>() }

  // Drop layers that are no longer wanted or whose spec changed.
  for (const layer of style?.layers ?? []) {
    if (!layer.id.startsWith(DRAWING_PREFIX)) continue
    if (wantedKeys.get(layer.id) !== state.layers.get(layer.id)) {
      map.removeLayer(layer.id)
      state.layers.delete(layer.id)
    }
  }

  const wantedSources = new Set<string>()
  for (const drawing of visible) {
    const id = drawingSourceId(drawing.id)
    wantedSources.add(id)
    const data = drawingSourceData(drawing, drawing.kind === 'curvedText' ? { zoom: map.getZoom(), scale: sizeScale } : undefined)
    const dataKey = JSON.stringify(data)
    const source = map.getSource(id) as GeoJSONSource | undefined
    if (!source) map.addSource(id, { type: 'geojson', data })
    else if (state.data.get(id) !== dataKey) source.setData(data)
    state.data.set(id, dataKey)
  }

  // Images first: a label laid out before its image exists never shows it.
  const images = new Set<string>()
  for (const layer of wanted) {
    const image = (layer as { layout?: Record<string, unknown> }).layout?.['icon-image']
    if (typeof image === 'string') images.add(image)
  }
  addDrawingImages(map, [...images])

  for (const layer of wanted) {
    if (!map.getLayer(layer.id)) {
      map.addLayer(layer)
      state.layers.set(layer.id, wantedKeys.get(layer.id)!)
    }
  }

  // Restore the wanted order if adds or list moves disturbed it.
  const current = (map.getStyle()?.layers ?? []).map((layer) => layer.id).filter((id) => id.startsWith(DRAWING_PREFIX))
  if (current.join('\n') !== wanted.map((layer) => layer.id).join('\n')) {
    for (const layer of wanted) map.moveLayer(layer.id)
  }

  for (const id of Object.keys(map.getStyle()?.sources ?? {})) {
    if (id.startsWith(DRAWING_PREFIX) && !wantedSources.has(id)) map.removeSource(id)
  }
  for (const id of [...state.data.keys()]) {
    if (!wantedSources.has(id)) state.data.delete(id)
  }
  // Prune stale marker images only after replacement layers are in place, so nothing blinks.
  if (typeof map.listImages === 'function' && typeof map.removeImage === 'function') {
    for (const id of map.listImages()) {
      if (id.startsWith(MARKER_IMAGE_PREFIX) && !images.has(id)) {
        map.removeImage(id)
      }
    }
  }
  pruneUnusedPhotos(drawings)
  applied.set(map, state)
}
