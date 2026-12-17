import { describe, expect, it } from 'vitest'
import { DEFAULT_PIN_STYLE } from '../drawings/model'
import { lineDrawing, pinDrawing } from '../drawings/testFactories'
import { MARKER_DEFAULTS } from './model'
import { stopTexts } from './numbering'

function stopPin(
  id: string,
  opts: { auto?: boolean; value?: string; letters?: boolean; hidden?: boolean } = {},
) {
  const { auto = true, value = '1', letters = false, hidden = false } = opts
  return pinDrawing({
    id,
    hidden,
    style: {
      ...DEFAULT_PIN_STYLE,
      marker: {
        ...MARKER_DEFAULTS.numberedStop,
        letters,
        number: auto ? { auto: true } : { auto: false, value },
      },
    },
  })
}

describe('stopTexts', () => {
  it('numbers auto stops from the bottom of the list (placement order)', () => {
    const c = stopPin('c')
    const b = stopPin('b')
    const a = stopPin('a')
    expect(Object.fromEntries(stopTexts([c, b, a]))).toEqual({ a: '1', b: '2', c: '3' })
  })

  it('formats auto stops as A, B, C when letters is true', () => {
    const c = stopPin('c', { letters: true })
    const b = stopPin('b', { letters: true })
    const a = stopPin('a', { letters: true })
    expect(Object.fromEntries(stopTexts([c, b, a]))).toEqual({ a: 'A', b: 'B', c: 'C' })
  })

  it('keeps manual stop values without skipping automatic numbers and ignores hidden or other drawings', () => {
    const list = [
      stopPin('c'),
      stopPin('manual', { auto: false, value: '9' }),
      stopPin('hidden', { hidden: true }),
      lineDrawing({ id: 'line' }),
      pinDrawing({ id: 'classic' }),
      stopPin('a'),
    ]
    expect(Object.fromEntries(stopTexts(list))).toEqual({
      a: '1',
      manual: '9',
      c: '2',
    })
  })
})
