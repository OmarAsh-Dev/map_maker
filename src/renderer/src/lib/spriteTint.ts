import type { Map as MaplibreMap, StyleSpecification } from 'maplibre-gl'

const TINT_PREFIX = 'map-maker:tint:'
const HEX_COLOR = /^#[0-9a-f]{6}$/i
const OPENFREEMAP_SPRITES = 'https://tiles.openfreemap.org/sprites/'

export function addSpriteTint(style: StyleSpecification): StyleSpecification {
  if (typeof style.sprite !== 'string' || !style.sprite.startsWith(OPENFREEMAP_SPRITES)) return style

  const layers = style.layers.map((layer) => {
    if (layer.type !== 'symbol' || !layer.layout?.['icon-image']) return layer
    const color = layer.paint?.['icon-color']
    if (typeof color !== 'string' || !HEX_COLOR.test(color)) return layer
    const { 'icon-color': _iconColor, ...paint } = layer.paint!
    const original = layer.layout['icon-image']
    return {
      ...layer,
      paint,
      layout: {
        ...layer.layout,
        'icon-image': tintIconName(original, TINT_PREFIX + color.slice(1).toLowerCase() + ':') as typeof original,
      },
    }
  })
  return { ...style, layers }
}

function tintIconName(value: unknown, prefix: string): unknown {
  if (typeof value === 'string') {
    if (!value) return value
    if (!value.includes('{')) return prefix + value
    const parts = value.split(/(\{[^{}]+\})/).map((part) =>
      part.startsWith('{') ? ['to-string', ['get', part.slice(1, -1)]] : part
    )
    value = ['concat', ...parts]
  }
  // A zoom-based step must stay at the top level of the expression.
  if (Array.isArray(value) && value[0] === 'step' && Array.isArray(value[1]) && value[1][0] === 'zoom') {
    return value.map((part, index) => index >= 2 && index % 2 === 0 ? tintIconName(part, prefix) : part)
  }
  return ['let', 'sprite', ['to-string', value], [
    'case', ['==', ['var', 'sprite'], ''], '', ['concat', prefix, ['var', 'sprite']],
  ]]
}

export function registerSpriteTint(map: Pick<MaplibreMap, 'setMissingStyleImageResolver' | 'getImage' | 'addImage'>): void {
  map.setMissingStyleImageResolver((id) => {
    if (!id.startsWith(TINT_PREFIX)) return
    const parts = /^([0-9a-f]{6}):(.+)$/.exec(id.slice(TINT_PREFIX.length))
    if (!parts) return
    const [, color, name] = parts
    const original = map.getImage(name)
    if (!original) return
    const { width, height, data } = original.data
    const pixels = new Uint8Array(data)
    const rgb = Number.parseInt(color, 16)
    for (let index = 0; index < pixels.length; index += 4) {
      pixels[index] = (rgb >> 16) & 255
      pixels[index + 1] = (rgb >> 8) & 255
      pixels[index + 2] = rgb & 255
    }
    map.addImage(id, { width, height, data: pixels }, {
      pixelRatio: original.pixelRatio,
      content: original.content,
      stretchX: original.stretchX,
      stretchY: original.stretchY,
      textFitWidth: original.textFitWidth,
      textFitHeight: original.textFitHeight,
    })
  })
}
