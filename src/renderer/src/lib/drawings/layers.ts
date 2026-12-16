import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { areaRing } from './geometry'
import type { Dash, Drawing, FontWeight, LngLat, TextStyle } from './model'
import { ARROW_IMAGE_ID, PIN_IMAGE_IDS } from './images'

export const DRAWING_META = 'map-maker:drawing'
export const DRAWING_PREFIX = 'map-maker-drawing:'

export function drawingSourceId(id: string): string {
  return DRAWING_PREFIX + id
}

export function drawingIdOf(layer: { metadata?: unknown }): string | null {
  const metadata = layer.metadata
  if (metadata === null || typeof metadata !== 'object') return null
  const id = (metadata as Record<string, unknown>)[DRAWING_META]
  return typeof id === 'string' ? id : null
}

export function isDrawingLayer(layer: { metadata?: unknown }): boolean {
  return drawingIdOf(layer) !== null
}

const FONTS: Record<FontWeight, string[]> = {
  regular: ['Noto Sans Regular'],
  bold: ['Noto Sans Bold'],
  italic: ['Noto Sans Italic'],
}

function dashArray(dash: Dash): number[] | undefined {
  if (dash === 'dashed') return [2, 2]
  if (dash === 'dotted') return [0.1, 2]
  return undefined
}

function feature(geometry: Geometry, properties: Record<string, unknown>): Feature {
  return { type: 'Feature', geometry, properties }
}

/** Compass bearing in degrees from a to b, on the screen (Web Mercator) plane. */
function screenBearing(a: LngLat, b: LngLat): number {
  const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
  const dx = ((b[0] - a[0]) * Math.PI) / 180
  const dy = y(b[1]) - y(a[1])
  return (Math.atan2(dx, dy) * 180) / Math.PI
}

function arrowFeature(points: LngLat[]): Feature {
  const end = points[points.length - 1]
  const before = points[points.length - 2]
  return feature({ type: 'Point', coordinates: end }, { role: 'arrow', bearing: screenBearing(before, end) })
}

function routeFeatures(drawing: Extract<Drawing, { kind: 'route' }>): Feature[] {
  // Split the path at each stop, in order, then tag each leg routed or not.
  const features: Feature[] = []
  let cursor = 0
  drawing.legs.forEach((leg, index) => {
    const target = drawing.stops[index + 1]
    let end = cursor + 1
    while (end < drawing.path.length - 1 &&
      (drawing.path[end][0] !== target[0] || drawing.path[end][1] !== target[1])) end++
    const coords = drawing.path.slice(cursor, end + 1)
    if (coords.length >= 2) {
      features.push(feature({ type: 'LineString', coordinates: coords }, { role: leg.routed ? 'main' : 'gap' }))
    }
    cursor = end
  })
  return features
}

export function drawingSourceData(drawing: Drawing): FeatureCollection {
  const features: Feature[] = []
  switch (drawing.kind) {
    case 'text':
      features.push(feature({ type: 'Point', coordinates: drawing.at }, { role: 'main', text: drawing.text }))
      break
    case 'pin':
      features.push(feature({ type: 'Point', coordinates: drawing.at }, { role: 'main', label: drawing.label }))
      break
    case 'line':
      features.push(feature({ type: 'LineString', coordinates: drawing.points }, { role: 'main' }))
      if (drawing.style.arrow) features.push(arrowFeature(drawing.points))
      break
    case 'route':
      features.push(...routeFeatures(drawing))
      if (drawing.style.arrow) features.push(arrowFeature(drawing.path))
      break
    case 'curvedText':
      // Letter features come with curved-text placement (Task 4).
      break
    default:
      features.push(feature({ type: 'Polygon', coordinates: [areaRing(drawing)] }, { role: 'main' }))
  }
  return { type: 'FeatureCollection', features }
}

function meta(drawing: Drawing): Record<string, unknown> {
  return { [DRAWING_META]: drawing.id }
}

function textLayout(style: TextStyle, field: string, scale: number): Record<string, unknown> {
  return {
    'text-field': ['get', field],
    'text-font': FONTS[style.font],
    'text-size': style.size * scale,
    'text-allow-overlap': true,
    'text-ignore-placement': true,
  }
}

function textPaint(style: TextStyle, scale: number): Record<string, unknown> {
  return {
    'text-color': style.color,
    'text-halo-color': style.haloColor,
    'text-halo-width': style.haloWidth * scale,
    'text-opacity': style.opacity,
  }
}

function strokeLayers(
  drawing: Drawing,
  color: string,
  width: number,
  dash: Dash,
  opacity: number,
  scale: number,
  filterRole: string | null,
): LayerSpecification[] {
  const id = drawing.id
  const source = drawingSourceId(id)
  const dashes = dashArray(dash)
  const line = {
    id: `${source}:line`,
    type: 'line',
    source,
    metadata: meta(drawing),
    ...(filterRole && { filter: ['==', ['get', 'role'], filterRole] }),
    layout: { 'line-join': 'round', 'line-cap': dash === 'dotted' ? 'round' : 'butt' },
    paint: {
      'line-color': color,
      'line-width': width * scale,
      'line-opacity': opacity,
      ...(dashes && { 'line-dasharray': dashes }),
    },
  }
  return [line as LayerSpecification]
}

export function drawingLayers(drawing: Drawing, sizeScale: number, withText = true): LayerSpecification[] {
  if (drawing.hidden) return []
  const source = drawingSourceId(drawing.id)
  const layers: LayerSpecification[] = []
  const add = (layer: Record<string, unknown>) => layers.push({ source, metadata: meta(drawing), ...layer } as LayerSpecification)

  switch (drawing.kind) {
    case 'text':
      if (withText) {
        add({
          id: `${source}:text`,
          type: 'symbol',
          layout: textLayout(drawing.style, 'text', sizeScale),
          paint: textPaint(drawing.style, sizeScale),
        })
      }
      break
    case 'pin': {
      const { style } = drawing
      add({
        id: `${source}:icon`,
        type: 'symbol',
        layout: {
          'icon-image': PIN_IMAGE_IDS[style.shape],
          'icon-size': style.size * sizeScale,
          'icon-anchor': style.shape === 'pin' ? 'bottom' : 'center',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'icon-color': style.color },
      })
      if (withText && drawing.label.trim()) {
        add({
          id: `${source}:text`,
          type: 'symbol',
          layout: {
            ...textLayout(style.label, 'label', sizeScale),
            'text-anchor': 'left',
            'text-offset': [1.2 * style.size, style.shape === 'pin' ? -1 : 0],
          },
          paint: textPaint(style.label, sizeScale),
        })
      }
      break
    }
    case 'line':
    case 'route': {
      const { style } = drawing
      layers.push(...strokeLayers(drawing, style.color, style.width, style.dash, style.opacity, sizeScale,
        drawing.kind === 'route' ? 'main' : null))
      if (drawing.kind === 'route') {
        add({
          id: `${source}:gap`,
          type: 'line',
          filter: ['==', ['get', 'role'], 'gap'],
          layout: { 'line-join': 'round' },
          paint: {
            'line-color': style.color,
            'line-width': style.width * sizeScale,
            'line-opacity': style.opacity * 0.6,
            'line-dasharray': [2, 2],
          },
        })
      }
      if (style.arrow) {
        add({
          id: `${source}:arrow`,
          type: 'symbol',
          filter: ['==', ['get', 'role'], 'arrow'],
          layout: {
            'icon-image': ARROW_IMAGE_ID,
            'icon-size': Math.max(0.5, style.width / 3) * sizeScale * 0.5,
            'icon-rotate': ['get', 'bearing'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: { 'icon-color': style.color, 'icon-opacity': style.opacity },
        })
      }
      break
    }
    case 'curvedText':
      // Letters are placed in Task 4 (curved text).
      break
    default: {
      const { style } = drawing
      add({
        id: `${source}:fill`,
        type: 'fill',
        paint: { 'fill-color': style.fillColor, 'fill-opacity': style.fillOpacity },
      })
      layers.push(...strokeLayers(drawing, style.strokeColor, style.strokeWidth, style.dash, 1, sizeScale, null))
    }
  }
  return layers
}

/** Fonts for drawing text on styles that have none (satellite-only basemaps). Same host as the tiles. */
export const DRAWING_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'

/** Whether any visible drawing shows text (a text drawing or a labelled pin). */
export function drawingsNeedText(drawings: Drawing[]): boolean {
  return drawings.some((drawing) => !drawing.hidden &&
    (drawing.kind === 'text' || (drawing.kind === 'pin' && drawing.label.trim() !== '')))
}

/** A copy of the style with every visible drawing on top; drawings[0] ends up topmost. */
export function withDrawings(style: StyleSpecification, drawings: Drawing[], sizeScale: number): StyleSpecification {
  const sources = { ...style.sources }
  const layers = [...style.layers]
  const withText = true
  for (let index = drawings.length - 1; index >= 0; index--) {
    const drawing = drawings[index]
    if (drawing.hidden) continue
    sources[drawingSourceId(drawing.id)] = { type: 'geojson', data: drawingSourceData(drawing) }
    layers.push(...drawingLayers(drawing, sizeScale, withText))
  }
  const glyphs = style.glyphs ?? (drawingsNeedText(drawings) ? DRAWING_GLYPHS : undefined)
  return { ...style, ...(glyphs && { glyphs }), sources, layers }
}
