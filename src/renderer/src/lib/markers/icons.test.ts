import { describe, expect, it } from 'vitest'
import { ICON_NAMES, ICONS, isIconName, searchIcons } from './icons'

const PATH_DATA_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/

const EXPECTED_NAMES = [
  'hotel', 'hospital', 'pharmacy', 'shop', 'mall', 'restaurant', 'cafe', 'school', 'university', 'museum',
  'mosque', 'church', 'park', 'beach', 'airport', 'train', 'bus', 'metro', 'parking', 'fuel',
  'bank', 'office', 'home', 'stadium', 'gym', 'viewpoint', 'star', 'heart', 'flag', 'info',
] as const

describe('marker icons', () => {
  it('defines all 30 expected icon names with valid Path2D path data', () => {
    expect(ICON_NAMES).toHaveLength(30)
    expect([...ICON_NAMES]).toEqual([...EXPECTED_NAMES])
    expect(Object.keys(ICONS)).toHaveLength(30)

    for (const name of ICON_NAMES) {
      const icon = ICONS[name]
      expect(icon).toBeDefined()
      expect(icon.label.length).toBeGreaterThan(0)
      expect(icon.svg.length).toBeGreaterThan(0)
      for (const d of icon.svg) {
        expect(d.trim().length).toBeGreaterThan(0)
        expect(d).toMatch(PATH_DATA_RE)
      }
    }
  })

  it('validates icon names with isIconName', () => {
    for (const name of ICON_NAMES) expect(isIconName(name)).toBe(true)
    for (const bad of ['', 'not-an-icon', 'Hotel', 'toString', '__proto__', 'constructor', null, undefined, 42, {}]) {
      expect(isIconName(bad)).toBe(false)
    }
  })

  it('searches icons case-insensitively over name and label', () => {
    expect(searchIcons('caf')).toEqual(['cafe'])
    expect(searchIcons('CAF')).toEqual(['cafe'])
    expect(searchIcons('café')).toEqual(['cafe'])
    expect(searchIcons('CAFÉ')).toEqual(['cafe'])
    expect(searchIcons('HOSPITAL')).toEqual(['hospital'])
    expect(searchIcons('')).toHaveLength(30)
    expect(searchIcons('')).toEqual([...ICON_NAMES])
    expect(searchIcons('   ')).toEqual([...ICON_NAMES])
    expect(searchIcons('nonexistent-place')).toEqual([])
  })
})
