import { describe, expect, it } from 'vitest'
import { DEFAULT_PIN_STYLE } from '../drawings/model'
import { pinDrawing } from '../drawings/testFactories'
import { MARKER_DEFAULTS, MARKER_DESIGNS, checkMarker, switchDesign } from './model'

describe('marker model', () => {
  it('has 13 designs, Classic first, each non-classic with defaults that validate', () => {
    expect(MARKER_DESIGNS.map((d) => d.id)).toEqual(['classic', 'photoCircle', 'pulseCallout', 'iconBadge', 'iconPill', 'photoPin',
      'numberedStop', 'glassChip', 'infoCard', 'flag', 'spotlight', 'logoBadge', 'pulseDot'])
    for (const settings of Object.values(MARKER_DEFAULTS)) expect(() => checkMarker(settings)).not.toThrow()
    for (const s of Object.values(MARKER_DEFAULTS)) if ('text' in s) expect(s.text.font).toBe('Segoe UI')
  })
  it('switching design keeps position, label and color and takes the new defaults', () => {
    const pin = pinDrawing({ at: [31, 30], label: 'Najm', style: { ...DEFAULT_PIN_STYLE, color: '#123456', size: 2 } })
    const next = switchDesign(pin, 'pulseCallout')
    expect(next).toMatchObject({ at: [31, 30], label: 'Najm', style: { color: '#123456', size: 2, marker: MARKER_DEFAULTS.pulseCallout } })
    expect(switchDesign(next, 'classic').style.marker).toBeNull()
  })
  it('rejects a marker with a bad design, a font outside the list or a bad color', () => {
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconPill, design: 'nope' })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconPill, text: { ...MARKER_DEFAULTS.iconPill.text, font: 'Comic Sans MS' } })).toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.flag, text: { ...MARKER_DEFAULTS.flag.text, color: 'red' } })).toThrow()
  })
  it('rejects a missing field and a photo zoomed out below 1', () => {
    const { ringWidth: _unused, ...missing } = MARKER_DEFAULTS.photoCircle
    expect(() => checkMarker(missing)).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.photoCircle, photo: { src: 'data:x', zoom: 0.5, x: 0, y: 0 } })).toThrow()
  })
  it('validates marker icon names against the Lucide icon set', () => {
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconBadge, icon: 'cafe' })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconBadge, icon: 'not-an-icon' })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconBadge, icon: null })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconPill, icon: null })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconPill, icon: 'not-an-icon' })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.photoPin, icon: null })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.photoPin, icon: 'not-an-icon' })).toThrow('Invalid drawing data.')
  })
  it('validates pulseCallout cardOffset as two finite numbers', () => {
    expect(() => checkMarker({ ...MARKER_DEFAULTS.pulseCallout, cardOffset: { x: -90, y: 40 } })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.pulseCallout, cardOffset: { x: NaN, y: 0 } })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.pulseCallout, cardOffset: null })).toThrow('Invalid drawing data.')
  })
  it('rejects out-of-range opacity and negative or non-finite sizes, radii and widths', () => {
    expect(() => checkMarker({ ...MARKER_DEFAULTS.glassChip, tintOpacity: 1.2 })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.glassChip, tintOpacity: -0.1 })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.photoCircle, ringWidth: -1 })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.photoCircle, shadow: { ...MARKER_DEFAULTS.photoCircle.shadow, blur: -2 } })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.pulseCallout, radius: -4 })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconBadge, border: { width: -1, color: '#ffffff' } })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.iconPill, outline: { width: Infinity, color: '#ffffff' } })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.flag, poleHeight: -10 })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.spotlight, ringWidth: -0.5 })).toThrow('Invalid drawing data.')
    expect(() => checkMarker({ ...MARKER_DEFAULTS.spotlight, radiusM: -100 })).toThrow('Invalid drawing data.')
  })

  it('switching a red Classic marker to each design keeps red and ignores legacy duplicate color keys', () => {
    const redClassic = pinDrawing({ at: [31, 30], label: 'Red', style: { ...DEFAULT_PIN_STYLE, color: '#ef4444' } })
    for (const { id } of MARKER_DESIGNS) {
      if (id === 'classic') continue
      const switched = switchDesign(redClassic, id)
      expect(switched.style.color, `${id} keeps red`).toBe('#ef4444')
      expect(switched.style.marker?.design).toBe(id)
    }
    expect('ringColor' in MARKER_DEFAULTS.photoCircle).toBe(false)
    expect('cardColor' in MARKER_DEFAULTS.pulseCallout).toBe(false)
    expect('dotColor' in MARKER_DEFAULTS.glassChip).toBe(false)
    expect('ringColor' in MARKER_DEFAULTS.spotlight).toBe(false)
    expect('tileColor' in MARKER_DEFAULTS.logoBadge).toBe(false)

    // Old files carrying legacy duplicate keys still validate
    expect(() => checkMarker({ ...MARKER_DEFAULTS.photoCircle, ringColor: '#ffffff' })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.pulseCallout, cardColor: '#0f172a' })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.glassChip, dotColor: '#38bdf8' })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.spotlight, ringColor: '#ffffff' })).not.toThrow()
    expect(() => checkMarker({ ...MARKER_DEFAULTS.logoBadge, tileColor: '#ffffff' })).not.toThrow()
  })
})
