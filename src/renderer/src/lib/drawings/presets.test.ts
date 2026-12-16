import { describe, expect, it } from 'vitest'
import { CITY_PRESET, TEXT_PRESETS } from './presets'
import { normalizeDrawings } from './model'
import { pinDrawing, textDrawing } from './testFactories'

describe('label presets', () => {
  it('are complete styles that survive saving and opening', () => {
    expect(TEXT_PRESETS.map((preset) => preset.name)).toEqual(['Country', 'Big name', 'Banner'])
    for (const { style } of TEXT_PRESETS) {
      const drawing = { ...textDrawing({ id: 't' }), style }
      expect(normalizeDrawings([drawing])).toEqual([drawing])
    }
    const city = { ...pinDrawing({ id: 'p' }), style: CITY_PRESET }
    expect(normalizeDrawings([city])).toEqual([city])
  })

  it('match the design', () => {
    const banner = TEXT_PRESETS.find((preset) => preset.name === 'Banner')!.style
    expect(banner).toMatchObject({ font: 'bold', size: 36, uppercase: true, background: 'tape', backgroundColor: '#f5f532', rotation: -3 })
    expect(CITY_PRESET).toMatchObject({ shape: 'dot', labelPosition: 'above', label: { font: 'bold', size: 13, uppercase: true } })
  })
})
