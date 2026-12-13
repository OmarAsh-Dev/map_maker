import { describe, expect, it } from 'vitest'
import { displayName, nextDrawingName, validateDrawings } from './model'
import { lineDrawing, pinDrawing, polygonDrawing, routeDrawing, textDrawing } from './testFactories'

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

describe('validateDrawings', () => {
  it('accepts well-formed drawings of every kind', () => {
    expect(() => validateDrawings([
      lineDrawing(), pinDrawing(), textDrawing(), polygonDrawing(), routeDrawing(),
    ])).not.toThrow()
    expect(() => validateDrawings([])).not.toThrow()
  })

  it('rejects malformed drawings', () => {
    expect(() => validateDrawings('nope')).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([{ ...lineDrawing(), points: [[0, 0]] }])).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([{ ...polygonDrawing(), points: [[0, 0], [1, 1]] }])).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([{ ...pinDrawing(), at: [0, 95] }])).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([{ ...pinDrawing(), at: [Number.NaN, 0] }])).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([{ ...pinDrawing(), kind: 'star' }])).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([{ ...lineDrawing(), style: { color: '#fff' } }])).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([{ ...routeDrawing(), legs: [] }])).toThrow('Invalid drawing data.')
    expect(() => validateDrawings([lineDrawing({ id: 'same' }), lineDrawing({ id: 'same' })])).toThrow('Invalid drawing data.')
  })
})
