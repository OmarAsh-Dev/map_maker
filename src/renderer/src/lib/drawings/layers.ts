import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { areaRing, drawnPoints } from './geometry'
import type { Dash, Drawing, FontWeight, LngLat, TextStyle } from './model'
import { placeLetters } from './curvedText'
import type { MeasureChar } from './curvedText'
import { ARROW_IMAGE_ID, BACKGROUND_IMAGE_IDS, PIN_IMAGE_IDS } from './images'
import { markerImageId, markerLayout } from '../markers/images'
import { stopTexts } from '../markers/numbering'
import { spotlightDim, spotlightRing } from '../markers/spotlight'

export const DRAWING_META = 'map-maker:drawing'
export const DRAWING_PREFIX = 'map-maker-drawing:'
export const DRAFT_PREFIX = 'map-maker-draft:'

export function draftSourceId(drawing: Drawing): string {
  return DRAFT_PREFIX + drawing.id
}

export function draftLayers(drawing: Drawing, sizeScale: number): LayerSpecification[] {
  // Hit tests use drawing metadata independently of the layer prefix.
  return drawingLayers(drawing, sizeScale).map(({ metadata, ...layer }) => ({
    ...layer,
    id: layer.id.replace(DRAWING_PREFIX, DRAFT_PREFIX),
    source: draftSourceId(drawing),
  }))
}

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

/** Where curved text is laid out: the zoom and size scale it is placed at. */
export interface LetterLayout {
  zoom: number
  scale: number
  measure?: MeasureChar
}

export function drawingSourceData(drawing: Drawing, layout?: LetterLayout): FeatureCollection {
  const features: Feature[] = []
  switch (drawing.kind) {
    case 'text':
      features.push(feature({ type: 'Point', coordinates: drawing.at }, { role: 'main', text: drawing.text }))
      break
    case 'pin':
      if (drawing.style.marker?.design === 'spotlight') {
        const { radiusM } = drawing.style.marker
        features.push(
          feature(spotlightDim(drawing.at, radiusM), { part: 'dim' }),
          feature({ type: 'LineString', coordinates: spotlightRing(drawing.at, radiusM) }, { part: 'ring' }),
          feature({ type: 'Point', coordinates: drawing.at }, { part: 'spot', role: 'main', label: drawing.label }),
        )
      } else {
        features.push(feature({ type: 'Point', coordinates: drawing.at }, { role: 'main', label: drawing.label }))
      }
      break
    case 'line':
      features.push(feature({ type: 'LineString', coordinates: drawnPoints(drawing) }, { role: 'main' }))
      if (drawing.style.arrow) features.push(arrowFeature(drawnPoints(drawing)))
      break
    case 'route':
      features.push(...routeFeatures(drawing))
      if (drawing.style.arrow) features.push(arrowFeature(drawing.path))
      break
    case 'curvedText':
      if (!layout) break
      for (const { char, at, rotate } of placeLetters(drawnPoints(drawing), drawing.text, drawing.style, layout.zoom, layout.scale, layout.measure)) {
        features.push(feature({ type: 'Point', coordinates: at }, { role: 'letter', char, rotate }))
      }
      break
    default:
      features.push(feature({ type: 'Polygon', coordinates: [areaRing(drawing)] }, { role: 'main' }))
  }
  return { type: 'FeatureCollection', features }
}

function meta(drawing: Drawing): Record<string, unknown> {
  return { [DRAWING_META]: drawing.id }
}

/** Rotation and background only apply to text drawings, not pin labels. */
interface TextOptions {
  rotatable: boolean
}

function textLayout(style: TextStyle, field: string, scale: number, { rotatable }: TextOptions): Record<string, unknown> {
  const layout: Record<string, unknown> = {
    'text-field': ['get', field],
    'text-font': FONTS[style.font],
    'text-size': style.size * scale,
    'text-transform': style.uppercase ? 'uppercase' : 'none',
    'text-letter-spacing': style.letterSpacing,
    // Labels break only where the user pressed Enter.
    'text-max-width': 1000,
    'text-allow-overlap': true,
    'text-ignore-placement': true,
  }
  // Rotatable text always lies on the map, so upright text turns with a rotated view the way rotated
  // text does (no jump when the rotation crosses 0). Exports render at bearing 0, where both look the same.
  if (rotatable) layout['text-rotation-alignment'] = 'map'
  if (rotatable && style.rotation !== 0) layout['text-rotate'] = style.rotation
  if (rotatable && style.background !== 'none') {
    const v = 0.3 * style.size * scale
    const h = 0.6 * style.size * scale
    Object.assign(layout, {
      'icon-image': BACKGROUND_IMAGE_IDS[style.background],
      'icon-text-fit': 'both',
      'icon-text-fit-padding': [v, h, v, h],
      'icon-rotate': style.rotation,
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    })
  }
  return layout
}

function textPaint(style: TextStyle, scale: number, layout: Record<string, unknown>): Record<string, unknown> {
  return {
    'text-color': style.color,
    'text-halo-color': style.haloColor,
    'text-halo-width': style.haloWidth * scale,
    'text-opacity': style.opacity,
    ...(layout['icon-image'] ? { 'icon-color': style.backgroundColor, 'icon-opacity': style.opacity } : {}),
  }
}

/** The text (and its background) again in the shadow colour, blurred and moved down-right on screen. */
function shadowPaint(style: TextStyle, scale: number, layout: Record<string, unknown>): Record<string, unknown> | null {
  const { shadow } = style
  if (!shadow) return null
  const translate = [shadow.offsetX * scale, shadow.offsetY * scale]
  return {
    'text-color': shadow.color,
    'text-halo-color': shadow.color,
    'text-halo-width': style.haloWidth * scale + shadow.blur * scale,
    'text-halo-blur': shadow.blur * scale,
    'text-opacity': shadow.opacity * style.opacity,
    'text-translate': translate,
    'text-translate-anchor': 'viewport',
    ...(layout['icon-image'] ? {
      'icon-color': shadow.color,
      'icon-opacity': shadow.opacity * style.opacity,
      'icon-translate': translate,
      'icon-translate-anchor': 'viewport',
    } : {}),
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

export function drawingLayers(drawing: Drawing, sizeScale: number, withText = true, stopText?: string): LayerSpecification[] {
  if (drawing.hidden) return []
  const source = drawingSourceId(drawing.id)
  const layers: LayerSpecification[] = []
  const add = (layer: Record<string, unknown>) => layers.push({ source, metadata: meta(drawing), ...layer } as LayerSpecification)
  // A text layer, with its shadow layer just below it when the style has a shadow.
  const addText = (style: TextStyle, layout: Record<string, unknown>) => {
    const shadow = shadowPaint(style, sizeScale, layout)
    if (shadow) add({ id: `${source}:shadow`, type: 'symbol', layout, paint: shadow })
    add({ id: `${source}:text`, type: 'symbol', layout, paint: textPaint(style, sizeScale, layout) })
  }

  switch (drawing.kind) {
    case 'text':
      if (withText) addText(drawing.style, textLayout(drawing.style, 'text', sizeScale, { rotatable: true }))
      break
    case 'pin': {
      const { style } = drawing
      if (style.marker !== null) {
        const layout = markerLayout(drawing, sizeScale, stopText)
        if (style.marker.design === 'spotlight') {
          add({
            id: `${source}:dim`,
            type: 'fill',
            filter: ['==', ['get', 'part'], 'dim'],
            paint: {
              'fill-color': '#000000',
              'fill-opacity': style.marker.dim * style.opacity,
            },
          })
          add({
            id: `${source}:ring`,
            type: 'line',
            filter: ['==', ['get', 'part'], 'ring'],
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': style.color,
              'line-width': style.marker.ringWidth * sizeScale,
              'line-opacity': style.opacity,
              ...(style.marker.ring === 'dashed' ? { 'line-dasharray': [3, 2] } : {}),
            },
          })
          add({
            id: `${source}:marker`,
            type: 'symbol',
            filter: ['==', ['get', 'part'], 'spot'],
            layout: {
              'icon-image': markerImageId(drawing, sizeScale, stopText),
              'icon-size': 1,
              'icon-anchor': 'top-left',
              'icon-offset': [-layout.anchorX, -layout.anchorY],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            },
            paint: { 'icon-opacity': style.opacity },
          })
          break
        }
        add({
          id: `${source}:marker`,
          type: 'symbol',
          layout: {
            'icon-image': markerImageId(drawing, sizeScale, stopText),
            'icon-size': 1,
            'icon-anchor': 'top-left',
            'icon-offset': [-layout.anchorX, -layout.anchorY],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: { 'icon-opacity': style.opacity },
        })
        break
      }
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
        const above = style.labelPosition === 'above'
        // Offsets are in ems of the label; 'above' clears the marker's top (a pin is taller than it is wide).
        const position = above
          ? { 'text-anchor': 'bottom', 'text-offset': [0, -(style.shape === 'pin' ? 2.2 : 1.2) * style.size] }
          : { 'text-anchor': 'left', 'text-offset': [1.2 * style.size, style.shape === 'pin' ? -1 : 0] }
        addText(style.label, { ...textLayout(style.label, 'label', sizeScale, { rotatable: false }), ...position })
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
      if (withText) {
        // Letters are already upper-cased and spaced when placed; each one is turned to the curve.
        const style = { ...drawing.style, uppercase: false, letterSpacing: 0, rotation: 0, background: 'none' as const }
        addText(style, {
          ...textLayout(style, 'char', sizeScale, { rotatable: false }),
          'text-rotate': ['get', 'rotate'],
          'text-rotation-alignment': 'map',
        })
      }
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

/** Whether any visible drawing shows text (a text drawing or a labelled Classic pin). */
export function drawingsNeedText(drawings: Drawing[]): boolean {
  return drawings.some((drawing) => !drawing.hidden &&
    (drawing.kind === 'text' || drawing.kind === 'curvedText' ||
      (drawing.kind === 'pin' && drawing.style.marker === null && drawing.label.trim() !== '')))
}

/**
 * A copy of the style with every visible drawing on top; drawings[0] ends up topmost.
 * Curved text is laid out at `layoutZoom` with sizes times `sizeScale`.
 */
export function withDrawings(style: StyleSpecification, drawings: Drawing[], sizeScale: number, layoutZoom: number): StyleSpecification {
  const sources = { ...style.sources }
  for (const id of Object.keys(sources)) {
    if (id.startsWith(DRAFT_PREFIX)) delete sources[id]
  }
  const layers = style.layers.filter((layer) => !layer.id.startsWith(DRAFT_PREFIX))
  const withText = true
  const stops = stopTexts(drawings)
  for (let index = drawings.length - 1; index >= 0; index--) {
    const drawing = drawings[index]
    if (drawing.hidden) continue
    sources[drawingSourceId(drawing.id)] = { type: 'geojson', data: drawingSourceData(drawing, { zoom: layoutZoom, scale: sizeScale }) }
    layers.push(...drawingLayers(drawing, sizeScale, withText, stops.get(drawing.id)))
  }
  const glyphs = style.glyphs ?? (drawingsNeedText(drawings) ? DRAWING_GLYPHS : undefined)
  return { ...style, ...(glyphs && { glyphs }), sources, layers }
}
