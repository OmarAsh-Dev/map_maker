import { describe, expect, it } from 'vitest'
import { DEFAULT_PIN_STYLE } from '../drawings/model'
import { drawingLayers } from '../drawings/layers'
import { pinDrawing } from '../drawings/testFactories'
import { ICONS } from './icons'
import { MARKER_DEFAULTS, MARKER_DESIGNS, defaultCardOffset, type CardSide, type MarkerSettings } from './model'
import {
  MAX_TEXT_PX,
  cssFont,
  drawMarker,
  fallbackMeasureContext,
  fitText,
  measureMarker,
  textDirection,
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
    expect(fillTexts[0].state.direction).toBe('rtl')
    expect(layout.width).toBeGreaterThan(8 * MARKER_DEFAULTS.iconPill.text.size * 0.6)
  })

  it('sets ctx.direction from the first strong character for mixed RTL/LTR and cut Arabic labels', () => {
    // Mixed Arabic-first label draws rtl
    const rtlCtx = recordingContext()
    const rtlInput = { settings: MARKER_DEFAULTS.pulseCallout, color: '#0f172a', label: 'مطعم KFC', size: 1, opacity: 1 }
    const rtlLayout = measureMarker(rtlCtx, rtlInput)
    drawMarker(rtlCtx, rtlInput, rtlLayout, testOpts())
    const rtlCall = rtlCtx.calls.find((c) => c.name === 'fillText')
    expect(rtlCall?.args[0]).toBe('مطعم KFC')
    expect(rtlCall?.state.direction).toBe('rtl')

    // Latin-first label with Arabic-Indic digits draws ltr
    const ltrCtx = recordingContext()
    const ltrInput = { settings: MARKER_DEFAULTS.iconPill, color: '#0f172a', label: 'Cafe ١٢', size: 1, opacity: 1 }
    const ltrLayout = measureMarker(ltrCtx, ltrInput)
    drawMarker(ltrCtx, ltrInput, ltrLayout, testOpts())
    const ltrCall = ltrCtx.calls.find((c) => c.name === 'fillText')
    expect(ltrCall?.args[0]).toBe('Cafe ١٢')
    expect(ltrCall?.state.direction).toBe('ltr')

    // Cut Arabic title still ends in '…' and draws rtl
    const longArabic = 'مطعم الشرق الأوسط للمأكولات التقليدية والحلويات الفاخرة في وسط المدينة التاريخية الجميلة '.repeat(3)
    const cutCtx = recordingContext()
    const cutInput = { settings: MARKER_DEFAULTS.infoCard, color: '#0f172a', label: longArabic, size: 1, opacity: 1 }
    const cutLayout = measureMarker(cutCtx, cutInput)
    drawMarker(cutCtx, cutInput, cutLayout, testOpts())
    const cutCall = cutCtx.calls.find((c) => c.name === 'fillText')
    expect(String(cutCall?.args[0]).endsWith('…')).toBe(true)
    expect(cutCall?.state.direction).toBe('rtl')

    // Neutral-only / numeric strings default to ltr (e.g. numberedStop badgeText '3' and logoBadge emoji)
    const stopCtx = recordingContext()
    const stopInput = { settings: MARKER_DEFAULTS.numberedStop, color: '#f97316', label: '', size: 1, opacity: 1, stopText: '3' }
    drawMarker(stopCtx, stopInput, measureMarker(stopCtx, stopInput), testOpts())
    expect(stopCtx.calls.find((c) => c.name === 'fillText')?.state.direction).toBe('ltr')

    const emojiCtx = recordingContext()
    const emojiInput = { settings: MARKER_DEFAULTS.logoBadge, color: '#ffffff', label: '', size: 1, opacity: 1 }
    drawMarker(emojiCtx, emojiInput, measureMarker(emojiCtx, emojiInput), testOpts())
    expect(emojiCtx.calls.find((c) => c.name === 'fillText')?.state.direction).toBe('ltr')

    // Hebrew, Syriac, Thaana, leading digits/punctuation, and no strong characters
    expect(textDirection('שלום world')).toBe('rtl')
    expect(textDirection('ܫܠܡܐ')).toBe('rtl')
    expect(textDirection('ދިވެހި')).toBe('rtl')
    expect(textDirection('123 - مطعم')).toBe('rtl')
    expect(textDirection('١٢٣ Cafe')).toBe('ltr')
    expect(textDirection('12345 !?')).toBe('ltr')
    expect(textDirection('')).toBe('ltr')
  })

  it('cuts very long text at 480 px with an ellipsis', () => {
    const ctx = recordingContext()
    const text = fitText(ctx, 'x'.repeat(300), MAX_TEXT_PX)
    expect(text.endsWith('…')).toBe(true)
    expect(ctx.measureText(text).width).toBeLessThanOrEqual(MAX_TEXT_PX)
    expect(fitText(ctx, 'short', MAX_TEXT_PX)).toBe('short')
  })

  it('cuts long Arabic text with harakat on grapheme boundaries and never leaves a split cluster', () => {
    const ctx = recordingContext()
    const arabic = 'فُنْدُقُ الدَّهْرَةِ السَّاحِلِيَّةِ '.repeat(8)
    const fitted = fitText(ctx, arabic, MAX_TEXT_PX)
    expect(fitted.endsWith('…')).toBe(true)
    expect(ctx.measureText(fitted).width).toBeLessThanOrEqual(MAX_TEXT_PX)

    for (let maxPx = 40; maxPx <= 200; maxPx += 4) {
      const cut = fitText(ctx, arabic, maxPx)
      expect(cut.endsWith('…')).toBe(true)
      expect(ctx.measureText(cut).width).toBeLessThanOrEqual(maxPx)
      const body = cut.slice(0, -1)
      expect(arabic.startsWith(body)).toBe(true)
      // Must never cut right before a combining mark (splitting base + haraka or shadda + fatha)
      const nextChar = arabic.slice(body.length)
      expect(/^\p{M}/u.test(nextChar)).toBe(false)
      // Must never end in a lone combining mark
      expect(/(?:^|\s)\p{M}+$/u.test(body)).toBe(false)
    }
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
    const swSettings = {
      ...MARKER_DEFAULTS.pulseCallout,
      cardSide: 'sw' as const,
      cardOffset: defaultCardOffset('sw'),
      leader: 'straight' as const,
      arrow: true,
    }
    const swLayout = measureMarker(ctx, { settings: swSettings, color: '#0f172a', label: 'West', size: 1, opacity: 1 })
    expect(swLayout.anchorX).toBeGreaterThan(swLayout.width / 2)
    expect(swLayout.anchorY).toBeLessThan(swLayout.height / 2)
    drawMarker(ctx, { settings: swSettings, color: '#0f172a', label: 'West', size: 1, opacity: 1 }, swLayout, testOpts())

    const emptySpot = measureMarker(ctx, { settings: MARKER_DEFAULTS.spotlight, color: '#fbbf24', label: '', size: 1, opacity: 1 })
    expect(emptySpot.width).toBeGreaterThan(0)
    expect(emptySpot.height).toBeGreaterThan(0)
  })

  it('places pulseCallout card at cardOffset (left & above dot) and draws leaders in style.color to the card edge', () => {
    // Elbow leader to a card dragged left of and above the dot
    const elbowCtx = recordingContext()
    const elbowSettings = {
      ...MARKER_DEFAULTS.pulseCallout,
      leader: 'elbow' as const,
      cardOffset: { x: -120, y: -80 },
    }
    const elbowInput = { settings: elbowSettings, color: '#1e293b', label: 'Hello', size: 1, opacity: 1 }
    const elbowLayout = measureMarker(elbowCtx, elbowInput)
    expect(elbowLayout.anchorX).toBeGreaterThan(elbowLayout.width / 2)
    expect(elbowLayout.anchorY).toBeGreaterThan(elbowLayout.height / 2)
    drawMarker(elbowCtx, elbowInput, elbowLayout, testOpts())

    const leaderStrokeIdx = elbowCtx.calls.findIndex((c) => c.name === 'stroke' && c.state.strokeStyle === '#1e293b')
    expect(leaderStrokeIdx).toBeGreaterThan(-1)
    const leaderLines = elbowCtx.calls.slice(0, leaderStrokeIdx).filter((c) => c.name === 'lineTo')
    expect(leaderLines).toHaveLength(2) // horizontal then vertical
    // First bend keeps anchorY (horizontal), second reaches card bottom edge (above anchorY)
    expect(leaderLines[0].args[1]).toBeCloseTo(elbowLayout.anchorY, 5)
    expect(leaderLines[1].args[0]).toBeCloseTo(leaderLines[0].args[0] as number, 5)
    expect(leaderLines[1].args[1] as number).toBeLessThan(elbowLayout.anchorY)

    // Straight leader draws one segment in cardColor
    const straightCtx = recordingContext()
    const straightInput = {
      ...elbowInput,
      settings: { ...elbowSettings, leader: 'straight' as const },
    }
    const straightLayout = measureMarker(straightCtx, straightInput)
    drawMarker(straightCtx, straightInput, straightLayout, testOpts())
    const straightStrokeIdx = straightCtx.calls.findIndex((c) => c.name === 'stroke' && c.state.strokeStyle === '#1e293b')
    expect(straightStrokeIdx).toBeGreaterThan(-1)
    const straightLines = straightCtx.calls.slice(0, straightStrokeIdx).filter((c) => c.name === 'lineTo')
    expect(straightLines).toHaveLength(1)
  })

  it('keeps the pulseCallout card clear of the dot ring and inside the picture extent for every cardSide with a 30-char label', () => {
    const sides: CardSide[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']
    const longLabel = 'Grand Museum of Ancient History' // 31 chars
    const cardColor = '#1e293b'
    const ringRadius = 16

    for (const cardSide of sides) {
      const ctx = recordingContext()
      const offset = defaultCardOffset(cardSide)
      const settings = { ...MARKER_DEFAULTS.pulseCallout, cardSide, cardOffset: offset }
      const input = { settings, color: cardColor, label: longLabel, size: 1, opacity: 1 }
      const layout = measureMarker(ctx, input)
      drawMarker(ctx, input, layout, testOpts())

      // Find the card body fill call (fillStyle === cardColor) and extract its path bounds
      const cardFillIdx = ctx.calls.findIndex((c) => c.name === 'fill' && c.state.fillStyle === cardColor)
      expect(cardFillIdx, `${cardSide} card fill`).toBeGreaterThan(-1)
      let beginIdx = cardFillIdx - 1
      while (beginIdx >= 0 && ctx.calls[beginIdx].name !== 'beginPath') beginIdx--
      const pathCalls = ctx.calls.slice(beginIdx + 1, cardFillIdx)
      const xs: number[] = []
      const ys: number[] = []
      for (const c of pathCalls) {
        if (c.name === 'moveTo' || c.name === 'lineTo') {
          xs.push(c.args[0] as number)
          ys.push(c.args[1] as number)
        } else if (c.name === 'arcTo') {
          xs.push(c.args[0] as number, c.args[2] as number)
          ys.push(c.args[1] as number, c.args[3] as number)
        }
      }
      const left = Math.min(...xs)
      const right = Math.max(...xs)
      const top = Math.min(...ys)
      const bottom = Math.max(...ys)

      // Closest point on card rectangle to the dot anchor must be strictly outside the ring circle
      const ax = layout.anchorX
      const ay = layout.anchorY
      const nearX = Math.max(left, Math.min(ax, right))
      const nearY = Math.max(top, Math.min(ay, bottom))
      const dist = Math.hypot(nearX - ax, nearY - ay)
      expect(dist, `${cardSide} gap between dot and card`).toBeGreaterThan(ringRadius)

      // Near attach point equals anchor + offset
      if (offset.x > 0) expect(left, `${cardSide} left`).toBeCloseTo(ax + offset.x, 5)
      else if (offset.x < 0) expect(right, `${cardSide} right`).toBeCloseTo(ax + offset.x, 5)
      else expect((left + right) / 2, `${cardSide} centerX`).toBeCloseTo(ax, 5)

      if (offset.y > 0) expect(top, `${cardSide} top`).toBeCloseTo(ay + offset.y, 5)
      else if (offset.y < 0) expect(bottom, `${cardSide} bottom`).toBeCloseTo(ay + offset.y, 5)
      else expect((top + bottom) / 2, `${cardSide} centerY`).toBeCloseTo(ay, 5)

      // Picture extent contains both the ring circle and the card rectangle
      expect(ax - ringRadius, `${cardSide} dot left in extent`).toBeGreaterThanOrEqual(0)
      expect(ax + ringRadius, `${cardSide} dot right in extent`).toBeLessThanOrEqual(layout.width)
      expect(ay - ringRadius, `${cardSide} dot top in extent`).toBeGreaterThanOrEqual(0)
      expect(ay + ringRadius, `${cardSide} dot bottom in extent`).toBeLessThanOrEqual(layout.height)
      expect(left, `${cardSide} card left in extent`).toBeGreaterThanOrEqual(0)
      expect(right, `${cardSide} card right in extent`).toBeLessThanOrEqual(layout.width)
      expect(top, `${cardSide} card top in extent`).toBeGreaterThanOrEqual(0)
      expect(bottom, `${cardSide} card bottom in extent`).toBeLessThanOrEqual(layout.height)
    }
  })
})

function hexLuminance(color: unknown): number {
  if (typeof color !== 'string') return -1
  const m = color.match(/^#([0-9a-f]{6})$/i)
  if (!m) return -1
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('photo marker designs', () => {
  const fakeImage = { width: 200, height: 100 } as unknown as CanvasImageSource

  it('photo circle with a decoded photo calls arc, then clip, then drawImage once', () => {
    const ctx = recordingContext()
    const src = 'data:image/png;base64,AAA'
    const input = {
      settings: { ...MARKER_DEFAULTS.photoCircle, photo: { src, zoom: 1.5, x: 0.5, y: -0.25 } },
      color: '#111827',
      label: 'Campus',
      size: 1,
      opacity: 1,
    }
    const layout = measureMarker(ctx, input)
    drawMarker(ctx, input, layout, testOpts({ photos: new Map([[src, fakeImage]]) }))

    const clipIdx = ctx.calls.findIndex((c) => c.name === 'clip')
    const arcBeforeClipIdx = ctx.calls.slice(0, clipIdx).findLastIndex((c) => c.name === 'arc')
    const drawImageCalls = ctx.calls
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => c.name === 'drawImage')

    expect(clipIdx).toBeGreaterThan(0)
    expect(arcBeforeClipIdx).toBeGreaterThanOrEqual(0)
    expect(arcBeforeClipIdx).toBeLessThan(clipIdx)
    expect(drawImageCalls).toHaveLength(1)
    expect(drawImageCalls[0].idx).toBeGreaterThan(clipIdx)
    expect(drawImageCalls[0].c.args[0]).toBe(fakeImage)
    // Zoom 1.5x over a 64x64 frame with a 200x100 image -> drawW = 192, drawH = 96
    expect(drawImageCalls[0].c.args[3]).toBeCloseTo(192)
    expect(drawImageCalls[0].c.args[4]).toBeCloseTo(96)
  })

  it('photo circle with a failed or missing photo draws grey placeholder and info icon without throwing', () => {
    const src = 'data:image/png;base64,BROKEN'
    for (const photos of [new Map<string, CanvasImageSource | 'failed'>([[src, 'failed']]), new Map<string, CanvasImageSource | 'failed'>()]) {
      const ctx = recordingContext()
      const opts = testOpts({ photos })
      const input = {
        settings: { ...MARKER_DEFAULTS.photoCircle, photo: { src, zoom: 1, x: 0, y: 0 } },
        color: '#111827',
        label: '',
        size: 1,
        opacity: 1,
      }
      const layout = measureMarker(ctx, input)
      expect(() => drawMarker(ctx, input, layout, opts)).not.toThrow()
      expect(ctx.calls.filter((c) => c.name === 'drawImage')).toHaveLength(0)
      expect(opts.paths).toEqual(ICONS.info.svg)
      expect(ctx.calls.some((c) => c.name === 'fill' && hexLuminance(c.state.fillStyle) > 0.15 && hexLuminance(c.state.fillStyle) < 0.7)).toBe(true)
    }
  })

  it('photo circle with labelSide below places the label under anchorY', () => {
    const ctx = recordingContext()
    const input = {
      settings: { ...MARKER_DEFAULTS.photoCircle, labelSide: 'below' as const },
      color: '#111827',
      label: 'Ahram University',
      size: 1,
      opacity: 1,
    }
    const layout = measureMarker(ctx, input)
    drawMarker(ctx, input, layout, testOpts())

    const labelCall = ctx.calls.find((c) => c.name === 'fillText' && c.args[0] === 'Ahram University')
    expect(labelCall).toBeDefined()
    expect(layout.anchorY).toBeLessThan(labelCall!.args[2] as number)
    expect(layout.anchorY).toBeLessThan(layout.height / 2 + 8)
  })

  it('info card fills dark theme with luminance < 0.2 and light theme with luminance > 0.8', () => {
    const darkCtx = recordingContext()
    const darkInput = {
      settings: { ...MARKER_DEFAULTS.infoCard, theme: 'dark' as const, detail: 'Founded 2004' },
      color: '#0f172a',
      label: 'Campus',
      size: 1,
      opacity: 1,
    }
    const darkLayout = measureMarker(darkCtx, darkInput)
    drawMarker(darkCtx, darkInput, darkLayout, testOpts())
    const darkFills = darkCtx.calls.filter((c) => c.name === 'fill').map((c) => hexLuminance(c.state.fillStyle)).filter((l) => l >= 0)
    expect(darkFills.some((l) => l < 0.2)).toBe(true)
    expect(darkCtx.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['Campus', 'Founded 2004'])

    const lightCtx = recordingContext()
    const lightInput = {
      settings: { ...MARKER_DEFAULTS.infoCard, theme: 'light' as const, detail: 'Founded 2004' },
      color: '#0f172a',
      label: 'Campus',
      size: 1,
      opacity: 1,
    }
    const lightLayout = measureMarker(lightCtx, lightInput)
    drawMarker(lightCtx, lightInput, lightLayout, testOpts())
    const lightFills = lightCtx.calls.filter((c) => c.name === 'fill').map((c) => hexLuminance(c.state.fillStyle)).filter((l) => l >= 0)
    expect(lightFills.some((l) => l > 0.8)).toBe(true)
  })

  it('logo badge draws emoji when image is null, and clips image when present', () => {
    const emojiCtx = recordingContext()
    const emojiInput = {
      settings: { ...MARKER_DEFAULTS.logoBadge, image: null, emoji: '🏨' },
      color: '#dc2626',
      label: '',
      size: 1,
      opacity: 1,
    }
    const emojiLayout = measureMarker(emojiCtx, emojiInput)
    drawMarker(emojiCtx, emojiInput, emojiLayout, testOpts())
    expect(emojiCtx.calls.some((c) => c.name === 'fillText' && c.args[0] === '🏨')).toBe(true)

    const imgCtx = recordingContext()
    const src = 'data:image/png;base64,LOGO'
    const imgInput = {
      settings: { ...MARKER_DEFAULTS.logoBadge, image: { src, zoom: 1, x: 0, y: 0 }, emoji: '🏨' },
      color: '#dc2626',
      label: '',
      size: 1,
      opacity: 1,
    }
    const imgLayout = measureMarker(imgCtx, imgInput)
    drawMarker(imgCtx, imgInput, imgLayout, testOpts({ photos: new Map([[src, fakeImage]]) }))
    const logoDraws = imgCtx.calls.filter((c) => c.name === 'drawImage')
    expect(logoDraws).toHaveLength(1)
    // M4: 200x100 logo inside 40x40 inner tile uses "contain" (40x20 centered), not "cover" (80x40 cropped)
    expect(logoDraws[0].args[3]).toBeCloseTo(40, 5)
    expect(logoDraws[0].args[4]).toBeCloseTo(20, 5)
    expect(imgCtx.calls.some((c) => c.name === 'fillText' && c.args[0] === '🏨')).toBe(false)
  })

  it('photo pin draws decoded photo, falls back to icon when photo is null, and anchors at tip', () => {
    const src = 'data:image/png;base64,PIN'
    const photoCtx = recordingContext()
    const photoInput = {
      settings: { ...MARKER_DEFAULTS.photoPin, photo: { src, zoom: 1, x: 0, y: 0 } },
      color: '#e11d48',
      label: 'Degla Palms',
      size: 1,
      opacity: 1,
    }
    const photoLayout = measureMarker(photoCtx, photoInput)
    drawMarker(photoCtx, photoInput, photoLayout, testOpts({ photos: new Map([[src, fakeImage]]) }))
    expect(photoCtx.calls.filter((c) => c.name === 'drawImage')).toHaveLength(1)
    expect(photoCtx.calls.some((c) => c.name === 'fillText' && c.args[0] === 'Degla Palms')).toBe(true)

    const iconCtx = recordingContext()
    const opts = testOpts()
    const iconInput = {
      settings: { ...MARKER_DEFAULTS.photoPin, photo: null, icon: 'hotel' as const },
      color: '#e11d48',
      label: '',
      size: 1,
      opacity: 1,
    }
    const iconLayout = measureMarker(iconCtx, iconInput)
    drawMarker(iconCtx, iconInput, iconLayout, opts)
    expect(opts.paths).toEqual(ICONS.hotel.svg)
    expect(iconLayout.anchorY).toBeGreaterThan(iconLayout.height / 2)
  })

  it('uses style.color (input.color) in fillStyle or strokeStyle for every one of the 12 designs', () => {
    const color = '#a1b2c3'
    const designs = MARKER_DESIGNS.map((d) => d.id).filter(
      (d): d is MarkerSettings['design'] => d !== 'classic',
    )
    expect(designs).toHaveLength(12)

    for (const design of designs) {
      const settings = MARKER_DEFAULTS[design]
      if (design === 'spotlight') {
        const pin = pinDrawing({
          id: 'sp-color',
          label: 'Site',
          style: { ...DEFAULT_PIN_STYLE, color, marker: settings },
        })
        const ringLayer = drawingLayers(pin, 1).find((l) => l.id.endsWith(':ring')) as
          | { paint?: Record<string, unknown> }
          | undefined
        expect(ringLayer?.paint?.['line-color'], `${design} ring color`).toBe(color)
        continue
      }

      const ctx = recordingContext()
      const input = { settings, color, label: 'Test', size: 1, opacity: 1, stopText: '1' }
      const layout = measureMarker(ctx, input)
      drawMarker(ctx, input, layout, testOpts())
      const usedColor = ctx.calls.some(
        (c) =>
          (c.name === 'fill' && c.state.fillStyle === color) ||
          (c.name === 'stroke' && c.state.strokeStyle === color),
      )
      expect(usedColor, `${design} should use style.color in fillStyle or strokeStyle`).toBe(true)
    }
  })
})
