import { describe, expect, it } from 'vitest'
import { placeLetters } from './curvedText'
import { DEFAULT_TEXT_STYLE } from './model'
import type { LngLat, TextStyle } from './model'

const measure = () => 0.6
const style = (patch: Partial<TextStyle> = {}): TextStyle => ({ ...DEFAULT_TEXT_STYLE, size: 10, ...patch })
// At this zoom 0.01° of longitude at the equator is 100 world px.
const ZOOM = Math.log2((100 * 360) / 0.01 / 512)
const pxLng = (px: number) => (px * 0.01) / 100

describe('placeLetters', () => {
  it('centres the letters on the curve and turns them with it', () => {
    // East for 100 px, then south (down the screen) for 100 px.
    const curve: LngLat[] = [[0, 0], [0.01, 0], [0.01, -0.01]]
    const letters = placeLetters(curve, 'ABCDEFGHI', style(), ZOOM, 1, measure)
    expect(letters.map((letter) => letter.char).join('')).toBe('ABCDEFGHI')
    // 9 letters × 6 px = 54 px centred on the 200 px curve: the middle one sits on the corner.
    expect(letters[4].at[0]).toBeCloseTo(0.01, 6)
    expect(letters[4].at[1]).toBeCloseTo(0, 6)
    expect(letters[0].at[0]).toBeCloseTo(0.01 - pxLng(24), 6)
    for (const letter of letters.slice(0, 4)) expect(letter.rotate).toBeCloseTo(0, 6)
    for (const letter of letters.slice(5)) expect(letter.rotate).toBeCloseTo(90, 3)
  })

  it('keeps every letter when the text is longer than the curve', () => {
    const curve: LngLat[] = [[0, 0], [pxLng(30), 0]]
    const letters = placeLetters(curve, 'ABCDEFGHIJKLMNOPQRST', style(), ZOOM, 1, measure)
    expect(letters).toHaveLength(20)
    const xs = letters.map((letter) => letter.at[0])
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeCloseTo(pxLng(6), 9)
    expect(xs[0]).toBeLessThan(0)
    expect(xs.at(-1)!).toBeGreaterThan(pxLng(30))
    expect(letters.every((letter) => Math.abs(letter.rotate) < 1e-9)).toBe(true)
  })

  it('spacing and size scale together', () => {
    const curve: LngLat[] = [[31, 30], [31.02, 30.01], [31.05, 30]]
    const at = (zoom: number, scale: number) =>
      placeLetters(curve, 'Saudi Arabia', style({ letterSpacing: 0.3 }), zoom, scale, measure)
    const one = at(10, 1)
    const two = at(11, 2)
    two.forEach((letter, i) => {
      expect(letter.at[0]).toBeCloseTo(one[i].at[0], 9)
      expect(letter.at[1]).toBeCloseTo(one[i].at[1], 9)
      expect(letter.rotate).toBeCloseTo(one[i].rotate, 9)
    })
  })

  it('applies uppercase and letter spacing', () => {
    const curve: LngLat[] = [[0, 0], [pxLng(200), 0]]
    const letters = placeLetters(curve, 'ab', style({ uppercase: true, letterSpacing: 0.4 }), ZOOM, 1, measure)
    expect(letters.map((letter) => letter.char)).toEqual(['A', 'B'])
    // Each letter is 6 px wide plus 4 px spacing between them.
    expect(letters[1].at[0] - letters[0].at[0]).toBeCloseTo(pxLng(10), 9)
  })

  it('spaces leave gaps without letters', () => {
    const curve: LngLat[] = [[0, 0], [pxLng(200), 0]]
    const letters = placeLetters(curve, 'a b', style(), ZOOM, 1, measure)
    expect(letters.map((letter) => letter.char)).toEqual(['a', 'b'])
    expect(letters[1].at[0] - letters[0].at[0]).toBeCloseTo(pxLng(12), 9)
  })

  it('reads left to right even when the curve was drawn right to left', () => {
    const curve: LngLat[] = [[pxLng(200), 0], [0, 0]]
    const letters = placeLetters(curve, 'ab', style(), ZOOM, 1, measure)
    expect(letters[0].at[0]).toBeLessThan(letters[1].at[0])
    expect(Math.abs(letters[0].rotate)).toBeLessThan(1e-9)
  })
})
