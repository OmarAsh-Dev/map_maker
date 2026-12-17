import type { Drawing } from './model'

/** Style settings the style bar can change on several drawings of different kinds at once. */
export type SharedField = 'color' | 'opacity' | 'width' | 'size'

const FIELDS: SharedField[] = ['color', 'opacity', 'width', 'size']

type Family = 'stroke' | 'text' | 'pin' | 'marker' | 'area'

function family(drawing: Drawing): Family {
  switch (drawing.kind) {
    case 'line':
    case 'route':
      return 'stroke'
    case 'text':
    case 'curvedText':
      return 'text'
    case 'pin':
      return drawing.style.marker === null ? 'pin' : 'marker'
    default:
      return 'area'
  }
}

/** The style keys each field maps to, per family; the first key is the one read back. */
const KEYS: Record<Family, Partial<Record<SharedField, string[]>>> = {
  stroke: { color: ['color'], opacity: ['opacity'], width: ['width'] },
  text: { color: ['color'], opacity: ['opacity'], size: ['size'] },
  pin: { color: ['color'], size: ['size'] },
  marker: { color: ['color'], opacity: ['opacity'], size: ['size'] },
  // Color is the fill only, so a shared color change keeps contrasting outlines.
  area: { color: ['fillColor'], opacity: ['fillOpacity'], width: ['strokeWidth'] },
}

/** What a family's size means: text px or a marker multiplier. One number is never written to both. */
const SIZE_UNIT: Partial<Record<Family, string>> = { text: 'px', pin: 'multiplier', marker: 'multiplier' }

/** The fields every one of the drawings has, in a fixed order; size only when they all measure it the same way. */
export function sharedFields(drawings: Drawing[]): SharedField[] {
  if (!drawings.length) return []
  const sizeUnits = new Set(drawings.map((drawing) => SIZE_UNIT[family(drawing)]))
  return FIELDS.filter((field) => drawings.every((drawing) => KEYS[family(drawing)][field]) &&
    (field !== 'size' || sizeUnits.size === 1))
}

/** A field's value on a drawing that has it (see sharedFields). */
export function readShared(drawing: Drawing, field: SharedField): number | string {
  const keys = KEYS[family(drawing)][field]
  if (!keys) throw new Error(`A ${drawing.kind} has no ${field}.`)
  return (drawing.style as unknown as Record<string, number | string>)[keys[0]]
}

/** The drawing with a field set; drawings without the field are returned unchanged. */
export function applyShared(drawing: Drawing, field: SharedField, value: number | string): Drawing {
  const keys = KEYS[family(drawing)][field]
  if (!keys) return drawing
  const style = { ...drawing.style } as unknown as Record<string, number | string>
  for (const key of keys) style[key] = value
  return { ...drawing, style } as unknown as Drawing
}
