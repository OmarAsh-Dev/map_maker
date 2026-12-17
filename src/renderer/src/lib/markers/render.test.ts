import { describe, expect, it } from 'vitest'
import { ICONS } from './icons'
import { MARKER_DEFAULTS } from './model'
import {
  MAX_TEXT_PX,
  cssFont,
  drawMarker,
  fallbackMeasureContext,
  fitText,
  measureMarker,
} from './render'
import { recordingContext, testOpts } from './testContext'

describe('marker renderer', () => {
  it('keeps Arabic text unchanged and sizes the pill to the measured text', () => {
    const ctx = recordingContext()
    const input = { settings: { ...MARKER_DEFAULTS.iconPill, icon: null }, color: '#111827', label: 'فندق ضحى', size: 1, opacity: 1 }
    const layout = measureMarker(ctx, input)
    drawMarker(ctx, input, layout, testOpts())
    const fillTexts = ctx.calls.filter((c) => c.name === 'fillText')
    expect(fillTexts.map((c) => c.args[0])).toEqual(['فندق ضحى'])
    expect(fillTexts[0].state.direction).toBe('inherit')
    expect(layout.width).toBeGreaterThan(8 * MARKER_DEFAULTS.iconPill.text.size * 0.6)
  })

  it('cuts very long text at 480 px with an ellipsis', () => {
    const ctx = recordingContext()
    const text = fitText(ctx, 'x'.repeat(300), MAX_TEXT_PX)
    expect(text.endsWith('…')).toBe(true)
    expect(ctx.measureText(text).width).toBeLessThanOrEqual(MAX_TEXT_PX)
    expect(fitText(ctx, 'short', MAX_TEXT_PX)).toBe('short')
  })

  it('formats cssFont for bold and regular weights at any scale', () => {
    expect(cssFont(MARKER_DEFAULTS.iconPill.text, 1)).toBe('bold 14px "Segoe UI"')
    expect(cssFont({ ...MARKER_DEFAULTS.iconPill.text, weight: 'regular', font: 'Georgia', size: 12 }, 2)).toBe('24px "Georgia"')
  })

  it('uppercases callout text and places the card on the chosen side of the dot', () => {
    const ctx = recordingContext()
    const settings = { ...MARKER_DEFAULTS.pulseCallout, cardSide: 'ne' as const, text: { ...MARKER_DEFAULTS.pulseCallout.text, uppercase: true } }
    const input = { settings, color: '#0f172a', label: 'Najm', size: 1, opacity: 1 }
    const layout = measureMarker(ctx, input)
    expect(layout.anchorX).toBeLessThan(layout.width / 2)      // card to the right
    expect(layout.anchorY).toBeGreaterThan(layout.height / 2)  // card above
    drawMarker(ctx, input, layout, testOpts())
    expect(ctx.calls.some((c) => c.name === 'fillText' && c.args[0] === 'NAJM')).toBe(true)
    expect(ctx.calls.some((c) => c.name === 'createRadialGradient')).toBe(true)
  })

  it('scales the layout with size, and a pulse dot with 3 rings is wider than one with 1', () => {
    const ctx = recordingContext()
    const dot = (rings: 1 | 3, size: number) =>
      measureMarker(ctx, { settings: { ...MARKER_DEFAULTS.pulseDot, rings }, color: '#e11d48', label: '', size, opacity: 1 })
    expect(dot(1, 2).width).toBeCloseTo(dot(1, 1).width * 2)
    expect(dot(3, 1).width).toBeGreaterThan(dot(1, 1).width)
  })

  it('numbered stop draws its stop text, or "?" when none is resolved', () => {
    const ctx1 = recordingContext()
    const base = { settings: MARKER_DEFAULTS.numberedStop, color: '#f97316', label: '', size: 1, opacity: 1 }
    const l1 = measureMarker(ctx1, { ...base, stopText: '3' })
    drawMarker(ctx1, { ...base, stopText: '3' }, l1, testOpts())
    expect(ctx1.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['3'])

    const ctx2 = recordingContext()
    const l2 = measureMarker(ctx2, base)
    drawMarker(ctx2, base, l2, testOpts())
    expect(ctx2.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['?'])
  })

  it('icon badge strokes every path of its icon', () => {
    const ctx = recordingContext()
    const opts = testOpts()
    const input = { settings: { ...MARKER_DEFAULTS.iconBadge, icon: 'hotel' as const }, color: '#2b2b2b', label: '', size: 1, opacity: 1 }
    const layout = measureMarker(ctx, input)
    drawMarker(ctx, input, layout, opts)
    expect(opts.paths).toEqual(ICONS.hotel.svg)
  })

  it('draws glassChip with title, subtitle and radial glow, and applies marker opacity', () => {
    const ctx = recordingContext()
    const input = {
      settings: { ...MARKER_DEFAULTS.glassChip, subtitle: '4.2 km' },
      color: '#38bdf8',
      label: 'MSA University',
      size: 1,
      opacity: 0.65,
    }
    const layout = measureMarker(ctx, input)
    drawMarker(ctx, input, layout, testOpts())
    expect(ctx.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['MSA University', '4.2 km'])
    expect(ctx.calls.some((c) => c.name === 'createRadialGradient')).toBe(true)
    expect(ctx.calls.find((c) => c.name === 'fillText')?.state.globalAlpha).toBeCloseTo(0.65)
  })

  it('draws flag anchored at the pole base and spotlight label below the anchor', () => {
    const flagCtx = recordingContext()
    const flagInput = { settings: MARKER_DEFAULTS.flag, color: '#16a34a', label: 'START', size: 1, opacity: 1 }
    const flagLayout = measureMarker(flagCtx, flagInput)
    expect(flagLayout.anchorY).toBeGreaterThan(flagLayout.height / 2)
    drawMarker(flagCtx, flagInput, flagLayout, testOpts())
    expect(flagCtx.calls.some((c) => c.name === 'fillText' && c.args[0] === 'START')).toBe(true)

    const spotCtx = recordingContext()
    const spotInput = { settings: MARKER_DEFAULTS.spotlight, color: '#fbbf24', label: 'SITE A', size: 1, opacity: 1 }
    const spotLayout = measureMarker(spotCtx, spotInput)
    expect(spotLayout.anchorY).toBeLessThan(spotLayout.height / 2)
    drawMarker(spotCtx, spotInput, spotLayout, testOpts())
    expect(spotCtx.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['SITE A'])
  })

  it('provides a fallback measuring context that works without a real canvas', () => {
    const ctx = fallbackMeasureContext()
    const input = { settings: MARKER_DEFAULTS.iconPill, color: '#111827', label: 'Dahra Residence Hotel', size: 1, opacity: 1 }
    const layout = measureMarker(ctx, input)
    expect(layout.width).toBeGreaterThan(20 * 14 * 0.6)
    expect(layout.height).toBeGreaterThan(20)
  })

  it('draws iconPill with icon, tag shape and tail, and scales shadow blur by opts.scale * size', () => {
    const ctx = recordingContext()
    const opts = testOpts({ scale: 2 })
    const input = {
      settings: { ...MARKER_DEFAULTS.iconPill, icon: 'hotel' as const, shape: 'tag' as const, tail: true },
      color: '#2b2b2b',
      label: 'Dahra Residence Hotel',
      size: 1.5,
      opacity: 1,
    }
    const layout = measureMarker(ctx, input)
    drawMarker(ctx, input, layout, opts)
    expect(opts.paths).toEqual(ICONS.hotel.svg)
    expect(ctx.calls.some((c) => c.name === 'scale' && c.args[0] === 3 && c.args[1] === 3)).toBe(true)
    expect(ctx.calls.some((c) => c.name === 'fill' && c.state.shadowBlur === 24)).toBe(true)
  })

  it('supports pulseCallout sw side, straight/none leaders, arrow icon, and empty spotlight label', () => {
    const ctx = recordingContext()
    const swSettings = { ...MARKER_DEFAULTS.pulseCallout, cardSide: 'sw' as const, leader: 'straight' as const, arrow: true }
    const swLayout = measureMarker(ctx, { settings: swSettings, color: '#0f172a', label: 'West', size: 1, opacity: 1 })
    expect(swLayout.anchorX).toBeGreaterThan(swLayout.width / 2)
    expect(swLayout.anchorY).toBeLessThan(swLayout.height / 2)
    drawMarker(ctx, { settings: swSettings, color: '#0f172a', label: 'West', size: 1, opacity: 1 }, swLayout, testOpts())

    const emptySpot = measureMarker(ctx, { settings: MARKER_DEFAULTS.spotlight, color: '#fbbf24', label: '', size: 1, opacity: 1 })
    expect(emptySpot.width).toBeGreaterThan(0)
    expect(emptySpot.height).toBeGreaterThan(0)
  })
})
