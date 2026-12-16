import { describe, expect, it } from 'vitest'
import { displayName, nextDrawingName, normalizeDrawings } from './model'
import { curvedTextDrawing, lineDrawing, pinDrawing, polygonDrawing, routeDrawing, textDrawing } from './testFactories'

describe('nextDrawingName', () => {
  it('numbers names per kind from the highest existing', () => {
    const existing = [lineDrawing({ name: 'Line 1' }), lineDrawing({ name: 'Line 4' }), polygonDrawing({ name: 'Area 2' })]
    expect(nextDrawingName('line', existing)).toBe('Line 5')
    expect(nextDrawingName('polygon', existing)).toBe('Area 3')
    expect(nextDrawingName('circle', existing)).toBe('Circle 1')
  })

  it('ignores renamed drawings that do not follow the pattern', () => {
    expect(nextDrawingName('pin', [pinDrawing({ name: 'Cairo Tower' })])).toBe('Pin 1')
  })
})

describe('displayName', () => {
  it('shows a text drawing by its text until renamed', () => {
    expect(displayName(textDrawing({ text: ' Nile ', named: false, name: 'Text 1' }))).toBe('Nile')
    expect(displayName(textDrawing({ text: '   ', named: false, name: 'Text 1' }))).toBe('Text')
    expect(displayName(textDrawing({ text: 'Nile', named: true, name: 'River' }))).toBe('River')
    expect(displayName(pinDrawing({ name: 'Pin 3' }))).toBe('Pin 3')
  })
})

describe('normalizeDrawings', () => {
  it('accepts well-formed drawings of every kind', () => {
    expect(() => normalizeDrawings([
      lineDrawing(), pinDrawing(), textDrawing(), polygonDrawing(), routeDrawing(),
    ])).not.toThrow()
    expect(() => normalizeDrawings([])).not.toThrow()
  })

  it('rejects malformed drawings', () => {
    expect(() => normalizeDrawings('nope')).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([{ ...lineDrawing(), points: [[0, 0]] }])).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([{ ...polygonDrawing(), points: [[0, 0], [1, 1]] }])).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([{ ...pinDrawing(), at: [0, 95] }])).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([{ ...pinDrawing(), at: [Number.NaN, 0] }])).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([{ ...pinDrawing(), kind: 'star' }])).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([{ ...lineDrawing(), style: { color: '#fff' } }])).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([{ ...routeDrawing(), legs: [] }])).toThrow('Invalid drawing data.')
    expect(() => normalizeDrawings([lineDrawing({ id: 'same' }), lineDrawing({ id: 'same' })])).toThrow('Invalid drawing data.')
  })
})

describe('labels in saved files', () => {
  const OLD_TEXT = { font: 'bold', size: 20, color: '#111111', haloColor: '#ffffff', haloWidth: 2, opacity: 1 }
  const FILLED = { uppercase: false, letterSpacing: 0, rotation: 0, shadow: null, background: 'none', backgroundColor: '#f5f532' }

  it('fills new text fields on drawings saved before labels', () => {
    const oldPin = { ...pinDrawing({ id: 'p' }), style: { shape: 'dot', color: '#ff0000', size: 1, label: OLD_TEXT } }
    const [text, pin] = normalizeDrawings([{ ...textDrawing({ id: 't' }), style: OLD_TEXT }, oldPin])
    expect(text.style).toEqual({ ...OLD_TEXT, ...FILLED })
    expect(pin.style).toEqual({ shape: 'dot', color: '#ff0000', size: 1, labelPosition: 'right', label: { ...OLD_TEXT, ...FILLED } })
  })

  it('accepts curved text and star pins', () => {
    const star = pinDrawing({ id: 'p' })
    const drawings = [curvedTextDrawing({ id: 'c' }), { ...star, style: { ...star.style, shape: 'star' as const } }]
    expect(normalizeDrawings(drawings)).toEqual(drawings)
  })

  it('rejects bad label fields', () => {
    const text = textDrawing({ id: 't' })
    const pin = pinDrawing({ id: 'p' })
    for (const bad of [
      { ...text, style: { ...text.style, letterSpacing: 'wide' } },
      { ...text, style: { ...text.style, background: 'cloud' } },
      { ...text, style: { ...text.style, shadow: { color: '#000' } } },
      { ...pin, style: { ...pin.style, labelPosition: 'below' } },
      curvedTextDrawing({ id: 'c', points: [[0, 0]] }),
    ]) expect(() => normalizeDrawings([bad])).toThrow('Invalid drawing data.')
  })
})
