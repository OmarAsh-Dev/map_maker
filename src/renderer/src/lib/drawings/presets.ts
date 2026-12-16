import { DEFAULT_PIN_STYLE, DEFAULT_TEXT_STYLE } from './model'
import type { PinStyle, TextShadow, TextStyle } from './model'

export type TextPresetName = 'Country' | 'Big name' | 'Banner'

const shadow = (opacity: number, offsetX: number, offsetY: number, blur: number): TextShadow =>
  ({ color: '#000000', opacity, offsetX, offsetY, blur })

/** The shadow a label gets when the Shadow box is ticked. */
export const DEFAULT_SHADOW: TextShadow = shadow(0.4, 2, 3, 3)

/** One-click label looks for explainer maps; every value can be changed afterwards. */
export const TEXT_PRESETS: { name: TextPresetName; style: TextStyle }[] = [
  {
    name: 'Country',
    style: {
      ...DEFAULT_TEXT_STYLE, font: 'bold', size: 28, uppercase: true, letterSpacing: 0.3,
      color: '#3a3a3a', haloColor: '#f2ead8', haloWidth: 1, shadow: shadow(0.35, 2, 3, 3),
    },
  },
  {
    name: 'Big name',
    style: {
      ...DEFAULT_TEXT_STYLE, font: 'bold', size: 44, uppercase: true, letterSpacing: 0.15,
      color: '#ffffff', haloColor: '#000000', haloWidth: 1, shadow: shadow(0.5, 3, 4, 4),
    },
  },
  {
    name: 'Banner',
    style: {
      ...DEFAULT_TEXT_STYLE, font: 'bold', size: 36, uppercase: true, letterSpacing: 0.1,
      color: '#111111', haloColor: '#ffffff', haloWidth: 0, rotation: -3,
      background: 'tape', backgroundColor: '#f5f532', shadow: shadow(0.4, 3, 4, 4),
    },
  },
]

export const CITY_PRESET: PinStyle = {
  ...DEFAULT_PIN_STYLE,
  shape: 'dot',
  size: 0.5,
  color: '#f28c28',
  labelPosition: 'above',
  label: {
    ...DEFAULT_TEXT_STYLE, font: 'bold', size: 13, uppercase: true, letterSpacing: 0.1,
    color: '#ffffff', haloColor: '#000000', haloWidth: 1.5,
  },
}
