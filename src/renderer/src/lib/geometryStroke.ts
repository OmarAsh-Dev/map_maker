import type { LayerSpecification, LineLayerSpecification, StyleSpecification } from 'maplibre-gl'

export const STROKE_COLOR = 'map-maker:stroke-color'
export const STROKE_SOURCE = 'map-maker:stroke-source'

export function addGeometryStrokes(style: StyleSpecification): StyleSpecification {
  const occupied = new Set(style.layers.map((layer) => layer.id))
  const layers = style.layers.flatMap((layer): LayerSpecification[] => {
    const color = (layer.metadata as Record<string, unknown> | undefined)?.[STROKE_COLOR]
    if (typeof color !== 'string' || (layer.type !== 'line' && layer.type !== 'fill')) return [layer]

    let id = `${layer.id}:map-maker-stroke`
    while (occupied.has(id)) id += ':stroke'
    occupied.add(id)
    const stroke: LineLayerSpecification = {
      id,
      type: 'line',
      source: layer.source,
      ...(layer['source-layer'] !== undefined && { 'source-layer': layer['source-layer'] }),
      ...(layer.minzoom !== undefined && { minzoom: layer.minzoom }),
      ...(layer.maxzoom !== undefined && { maxzoom: layer.maxzoom }),
      ...(layer.filter !== undefined && { filter: layer.filter }),
      metadata: { [STROKE_SOURCE]: layer.id },
      layout: { visibility: layer.layout?.visibility ?? 'visible', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': 2 },
    }
    if (layer.type === 'line') {
      stroke.paint = {
        ...stroke.paint,
        'line-gap-width': layer.paint?.['line-width'] ?? 1,
        'line-opacity': layer.paint?.['line-opacity'] ?? 1,
        'line-translate': layer.paint?.['line-translate'] ?? [0, 0],
        'line-translate-anchor': layer.paint?.['line-translate-anchor'] ?? 'map',
        'line-offset': layer.paint?.['line-offset'] ?? 0,
      }
    } else {
      stroke.paint = {
        ...stroke.paint,
        'line-opacity': layer.paint?.['fill-opacity'] ?? 1,
        'line-translate': layer.paint?.['fill-translate'] ?? [0, 0],
        'line-translate-anchor': layer.paint?.['fill-translate-anchor'] ?? 'map',
      }
    }
    return layer.type === 'line' ? [stroke, layer] : [layer, stroke]
  })
  return layers.length === style.layers.length ? style : { ...style, layers }
}
