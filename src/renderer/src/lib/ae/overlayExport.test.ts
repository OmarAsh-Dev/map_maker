import { describe, expect, it } from 'vitest'
import type {
  AeOverlayFootageLayer,
  AeOverlayPrecompLayer,
  AeOverlayShapeLayer,
  AeOverlayTextLayer,
} from '../../../../main/export/aeTypes'
import { planChunks, type CropBounds } from '../chunkPlan'
import { DEFAULT_AREA_STYLE, DEFAULT_PIN_STYLE, DEFAULT_STROKE_STYLE, DEFAULT_TEXT_STYLE } from '../drawings/model'
import {
  circleDrawing,
  curvedTextDrawing,
  lineDrawing,
  pinDrawing,
  polygonDrawing,
  rectangleDrawing,
  routeDrawing,
  textDrawing,
} from '../drawings/testFactories'
import { MARKER_DEFAULTS } from '../markers/model'
import { markerLayout } from '../markers/images'
import { buildAeOverlays, parseColorWithAlpha } from './overlayExport'

const BOUNDS: CropBounds = { west: 31.2, south: 30.0, east: 31.3, north: 30.1 }
const PLAN = planChunks(BOUNDS, 2000)

describe('parseColorWithAlpha', () => {
  it('parses 3/4/6/8-digit hex and rgba() strings into rgb01 and alpha', () => {
    expect(parseColorWithAlpha('#ff0000')).toEqual({ rgb: [1, 0, 0], alpha: 1 })
    expect(parseColorWithAlpha('#00000066').alpha).toBeCloseTo(0x66 / 255, 4)
    expect(parseColorWithAlpha('#f0a8').rgb[0]).toBe(1)
    expect(parseColorWithAlpha('#f0a8').alpha).toBeCloseTo(0x88 / 255, 4)
    expect(parseColorWithAlpha('rgba(0, 128, 255, 0.5)').alpha).toBeCloseTo(0.5, 4)
  })
})

describe('buildAeOverlays — basic 7 drawing kinds', () => {
  it('stacks visible drawings bottom -> top, skipping hidden and out-of-crop drawings', () => {
    const top = lineDrawing({ id: 'top', name: 'Top Line', points: [[31.22, 30.05], [31.28, 30.05]] })
    const bottom = polygonDrawing({ id: 'bot', name: 'Bottom Poly', points: [[31.22, 30.02], [31.26, 30.02], [31.24, 30.06]] })
    const hidden = lineDrawing({ id: 'hid', name: 'Hidden', hidden: true, points: [[31.22, 30.05], [31.28, 30.05]] })
    const outside = lineDrawing({ id: 'out', name: 'Far Away', points: [[0, 0], [0.1, 0.1]] })

    const res = buildAeOverlays({
      drawings: [top, hidden, outside, bottom],
      bounds: BOUNDS,
      plan: PLAN,
      drawingScale: 2,
    })

    expect(res.overlays.map((o) => o.name)).toEqual(['Bottom Poly', 'Top Line'])
  })

  it('exports line with Bezier tangents, scaled width, dashed/dotted strokes, Trim Paths, and arrowhead', () => {
    const curvedArrowLine = lineDrawing({
      id: 'l1',
      name: 'Curved Arrow',
      points: [[31.22, 30.05], [31.28, 30.05]],
      curves: [
        { in: [31.22, 30.05], out: [31.24, 30.08] },
        { in: [31.26, 30.08], out: [31.28, 30.05] },
      ],
      style: { ...DEFAULT_STROKE_STYLE, color: '#e11d48', width: 4, dash: 'dashed', opacity: 0.85, arrow: true },
    })
    const dottedLine = lineDrawing({
      id: 'l2',
      name: 'Dotted',
      points: [[31.22, 30.02], [31.28, 30.02]],
      style: { ...DEFAULT_STROKE_STYLE, width: 3, dash: 'dotted', arrow: false },
    })

    const res = buildAeOverlays({
      drawings: [curvedArrowLine, dottedLine],
      bounds: BOUNDS,
      plan: PLAN,
      drawingScale: 2,
    })

    const dotLayer = res.overlays[0] as AeOverlayShapeLayer
    expect(dotLayer.kind).toBe('shape')
    expect(dotLayer.groups[0].strokes![0].width).toBeCloseTo(6, 4)
    expect(dotLayer.groups[0].strokes![0].dashes).toEqual([0.6, 12])
    expect(dotLayer.groups[0].trim).toEqual({ start: 0, end: 100, offset: 0 })

    const arrowLayer = res.overlays[1] as AeOverlayShapeLayer
    expect(arrowLayer.opacity).toBeCloseTo(0.85, 4)
    expect(arrowLayer.groups).toHaveLength(2) // Line group + Arrowhead group
    const lineGrp = arrowLayer.groups[0]
    expect(lineGrp.trim).toEqual({ start: 0, end: 100, offset: 0 })
    expect(lineGrp.strokes![0].dashes).toEqual([16, 16])
    const linePath = lineGrp.shapes[0]
    expect(linePath.kind).toBe('bezier')
    if (linePath.kind === 'bezier') {
      expect(linePath.path.closed).toBe(false)
      expect(linePath.path.outTangents![0][0]).toBeGreaterThan(0)
      expect(linePath.path.outTangents![0][1]).toBeLessThan(0) // north is negative Y in comp px
    }
    const arrowGrp = arrowLayer.groups[1]
    expect(arrowGrp.name).toBe('Arrowhead')
    expect(arrowGrp.fill).toBeDefined()
    expect(arrowGrp.trim).toBeUndefined()
  })

  it('exports route A->B with routed and unrouted gap legs, Trim Paths (Simultaneously), and optional arrowhead', () => {
    const r = routeDrawing({
      id: 'r1',
      name: 'Cairo Trip',
      stops: [[31.21, 30.05], [31.25, 30.05], [31.29, 30.06]],
      path: [[31.21, 30.05], [31.23, 30.04], [31.25, 30.05], [31.29, 30.06]],
      legs: [{ routed: true }, { routed: false }],
      style: { ...DEFAULT_STROKE_STYLE, width: 5, dash: 'none', opacity: 0.9, arrow: true },
    })

    const res = buildAeOverlays({ drawings: [r], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    expect(res.overlays).toHaveLength(1)
    const layer = res.overlays[0] as AeOverlayShapeLayer
    expect(layer.trim).toEqual({ start: 0, end: 100, offset: 0, trimType: 'simultaneously' })
    expect(layer.groups).toHaveLength(3) // Leg 1, Leg 2 (gap), Arrowhead
    expect(layer.groups[0].strokes![0].dashes).toBeUndefined()
    expect(layer.groups[0].strokes![0].width).toBeCloseTo(10, 4)
    expect(layer.groups[1].strokes![0].dashes).toEqual([20, 20])
    expect(layer.groups[1].strokes![0].opacity).toBeCloseTo(0.6, 4)
    expect(layer.groups[2].name).toBe('Arrowhead')
  })

  it('exports polygon, rotated rectangle, and rotated circle with exact Fill and Stroke', () => {
    const poly = polygonDrawing({
      id: 'p1',
      points: [[31.22, 30.02], [31.26, 30.02], [31.24, 30.06]],
      curves: [{ in: [31.22, 30.02], out: [31.24, 30.01] }, null, null],
      style: { ...DEFAULT_AREA_STYLE, fillColor: '#10b981', fillOpacity: 0.3, strokeColor: '#065f46', strokeWidth: 2, dash: 'dashed' },
    })
    const rect = rectangleDrawing({
      id: 'rect1',
      corners: [[31.22, 30.08], [31.26, 30.04]],
      rotation: 25,
      style: DEFAULT_AREA_STYLE,
    })
    const circ = circleDrawing({
      id: 'circ1',
      center: [31.25, 30.05],
      radiiM: [1000, 500],
      rotation: -15,
      style: DEFAULT_AREA_STYLE,
    })

    const res = buildAeOverlays({ drawings: [circ, rect, poly], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    expect(res.overlays).toHaveLength(3)

    const polyLayer = res.overlays[0] as AeOverlayShapeLayer
    expect(polyLayer.groups[0].fill!.opacity).toBeCloseTo(0.3, 4)
    expect(polyLayer.groups[0].strokes![0].width).toBeCloseTo(4, 4)
    expect(polyLayer.groups[0].strokes![0].dashes).toEqual([8, 8])
    const polyShape = polyLayer.groups[0].shapes[0]
    expect(polyShape.kind === 'bezier' && polyShape.path.closed).toBe(true)

    const rectLayer = res.overlays[1] as AeOverlayShapeLayer
    expect(rectLayer.rotation).toBe(25)
    expect(rectLayer.position![0]).toBeGreaterThan(0)
    expect(rectLayer.groups[0].shapes[0].kind).toBe('rect')

    const circLayer = res.overlays[2] as AeOverlayShapeLayer
    expect(circLayer.rotation).toBe(-15)
    const ellipse = circLayer.groups[0].shapes[0]
    expect(ellipse.kind).toBe('ellipse')
    if (ellipse.kind === 'ellipse') {
      expect(ellipse.width).toBeCloseTo(ellipse.height * 2, 0)
    }
  })

  it('exports text with uppercase, tracking, halo, shadow direction/opacity, and tape background, plus RTL curvedText', () => {
    const txt = textDrawing({
      id: 't1',
      at: [31.25, 30.05],
      text: 'Tahrir تحرير',
      style: {
        ...DEFAULT_TEXT_STYLE,
        font: 'bold',
        size: 20,
        uppercase: true,
        letterSpacing: 0.15,
        rotation: 10,
        haloWidth: 2,
        shadow: { color: '#000000', opacity: 0.5, offsetX: 0, offsetY: 4, blur: 6 },
        background: 'tape',
        backgroundColor: '#f5f532',
      },
    })
    const curved = curvedTextDrawing({
      id: 'ct1',
      text: 'Nile River',
      // Right-to-left drawn curve -> must reverse left-to-right and swap Bezier handles
      points: [[31.28, 30.06], [31.22, 30.04]],
      curves: [
        { in: [31.28, 30.06], out: [31.26, 30.07] },
        { in: [31.24, 30.07], out: [31.22, 30.04] },
      ],
      style: { ...DEFAULT_TEXT_STYLE, uppercase: true, letterSpacing: 0.2 },
    })

    const res = buildAeOverlays({ drawings: [curved, txt], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    expect(res.overlays).toHaveLength(2)

    const txtLayer = res.overlays[0] as AeOverlayTextLayer
    expect(txtLayer.text).toBe('TAHRIR تحرير')
    expect(txtLayer.font).toBe('Noto Sans Bold')
    expect(txtLayer.size).toBe(40)
    expect(txtLayer.tracking).toBeCloseTo(150, 4)
    expect(txtLayer.rotation).toBe(10)
    expect(txtLayer.haloWidth).toBe(4)
    expect(txtLayer.effects?.dropShadow?.direction).toBeCloseTo(180, 4)
    expect(txtLayer.effects?.dropShadow?.distance).toBeCloseTo(8, 4)
    expect(txtLayer.effects?.dropShadow?.blur).toBeCloseTo(12, 4)
    expect(txtLayer.backgroundBox?.kind).toBe('tape')
    expect(txtLayer.backgroundBox?.tiltDeg).toBeCloseTo(-1.5, 4)

    const curvedLayer = res.overlays[1] as AeOverlayTextLayer
    expect(curvedLayer.text).toBe('NILE RIVER')
    expect(curvedLayer.tracking).toBeCloseTo(200, 4)
    expect(curvedLayer.pathMask).toBeDefined()
    expect(curvedLayer.pathMask!.closed).toBe(false)
    // Reversed left-to-right: start X < end X
    expect(curvedLayer.pathMask!.vertices[0][0]).toBeLessThan(curvedLayer.pathMask!.vertices[1][0])
    expect(curvedLayer.pathMask!.outTangents![0][0]).toBeGreaterThan(0)
  })
})

describe('buildAeOverlays — Classic pin, spotlight, and 6 vector markers', () => {
  it('exports all 5 Classic pin shapes as precomps with optional right/above label and omits empty label', () => {
    const shapes = ['pin', 'dot', 'ring', 'square', 'star'] as const
    const drawings = shapes.map((shape, idx) =>
      pinDrawing({
        id: `classic-${shape}`,
        name: `Classic ${shape}`,
        at: [31.25, 30.05],
        label: idx === 0 ? 'Station' : idx === 1 ? 'Top' : '',
        style: {
          ...DEFAULT_PIN_STYLE,
          shape,
          size: 1.5,
          opacity: 0.9,
          labelPosition: idx === 1 ? 'above' : 'right',
        },
      }),
    )

    const res = buildAeOverlays({ drawings, bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    expect(res.overlays).toHaveLength(5)
    // Reverse order -> star at index 0, pin at index 4
    const pinPrecomp = res.overlays[4] as AeOverlayPrecompLayer
    expect(pinPrecomp.kind).toBe('precomp')
    expect(pinPrecomp.opacity).toBeCloseTo(0.9, 4)
    expect(pinPrecomp.layers.some((l) => l.kind === 'shape')).toBe(true)
    expect(pinPrecomp.layers.some((l) => l.kind === 'text' && l.text === 'Station')).toBe(true)
    // Anchor at bottom of pin (anchorY >= 31 * 1.5 * 2 = 93)
    expect(pinPrecomp.anchor[1]).toBeGreaterThan(60)

    const dotPrecomp = res.overlays[3] as AeOverlayPrecompLayer
    const dotLabel = dotPrecomp.layers.find((l) => l.kind === 'text') as AeOverlayTextLayer
    expect(dotLabel.anchorAlign).toBe('center-bottom')

    const ringPrecomp = res.overlays[2] as AeOverlayPrecompLayer
    expect(ringPrecomp.layers.every((l) => l.kind !== 'text')).toBe(true)
    const ringShape = ringPrecomp.layers[0] as AeOverlayShapeLayer
    expect(ringShape.groups[0].fill).toBeUndefined()
    expect(ringShape.groups[0].strokes).toHaveLength(1)

    const starPrecomp = res.overlays[0] as AeOverlayPrecompLayer
    const starShape = starPrecomp.layers[0] as AeOverlayShapeLayer
    const starItem = starShape.groups[0].shapes[0]
    expect(starItem.kind === 'bezier' && starItem.path.vertices).toHaveLength(10)
  })

  it('exports spotlight directly in Map comp with Subtract dim mask, dashed/solid Trim Paths ring, and optional label', () => {
    const spot = pinDrawing({
      id: 'sp1',
      name: 'Cairo Spot',
      at: [31.25, 30.05],
      label: 'Site A',
      style: {
        ...DEFAULT_PIN_STYLE,
        color: '#fbbf24',
        opacity: 0.8,
        marker: { ...MARKER_DEFAULTS.spotlight, radiusM: 500, dim: 0.4, ring: 'dashed', ringWidth: 3 },
      },
    })
    const emptySpot = pinDrawing({
      id: 'sp2',
      name: 'Empty Spot',
      at: [31.24, 30.04],
      label: '',
      style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.spotlight },
    })

    const res = buildAeOverlays({ drawings: [spot, emptySpot], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    // emptySpot (bottom) = 2 layers (dim + ring); spot (top) = 3 layers (dim + ring + label)
    expect(res.overlays).toHaveLength(5)
    expect(res.overlays.every((o) => o.kind !== 'precomp')).toBe(true)

    const dim = res.overlays[2] as AeOverlayShapeLayer
    expect(dim.opacity).toBeCloseTo(0.4 * 0.8, 4)
    expect(dim.masks![0].mode).toBe('subtract')
    expect(dim.masks![0].path.closed).toBe(true)
    expect(dim.masks![0].path.vertices).toHaveLength(4)

    const ring = res.overlays[3] as AeOverlayShapeLayer
    expect(ring.groups[0].trim).toEqual({ start: 0, end: 100, offset: 0 })
    expect(ring.groups[0].strokes![0].dashes).toEqual([18, 12])

    const lbl = res.overlays[4] as AeOverlayTextLayer
    expect(lbl.text).toBe('Site A')
  })

  it('exports iconBadge, numberedStop (sequential auto-numbering), and pulseDot (separate ring layers + glow)', () => {
    const badge = pinDrawing({
      id: 'b1',
      name: 'Mosque',
      at: [31.25, 30.05],
      style: {
        ...DEFAULT_PIN_STYLE,
        color: '#059669',
        size: 1.5,
        marker: { ...MARKER_DEFAULTS.iconBadge, icon: 'mosque', shape: 'hexagon' },
      },
    })
    const stop1 = pinDrawing({
      id: 's1',
      name: 'First',
      at: [31.22, 30.03],
      label: 'Stop One',
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.numberedStop, letters: true } },
    })
    const stop2 = pinDrawing({
      id: 's2',
      name: 'Second',
      at: [31.26, 30.06],
      label: '',
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.numberedStop, letters: true } },
    })
    const pulse = pinDrawing({
      id: 'pd1',
      name: 'Pulse',
      at: [31.24, 30.04],
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.pulseDot, rings: 3, glow: true } },
    })

    // drawings is top-first, so stop2 is placed earlier (sits higher) and gets 'B', stop1 gets 'A'
    const res = buildAeOverlays({
      drawings: [badge, stop2, stop1, pulse],
      bounds: BOUNDS,
      plan: PLAN,
      drawingScale: 2,
    })
    expect(res.overlays).toHaveLength(4)

    const pulsePrecomp = res.overlays[0] as AeOverlayPrecompLayer
    expect(pulsePrecomp.layers.filter((l) => l.name.startsWith('Ring '))).toHaveLength(3)
    expect(pulsePrecomp.layers.some((l) => l.name === 'Glow' && (l as AeOverlayShapeLayer).effects?.blur)).toBe(true)

    const stop1Precomp = res.overlays[1] as AeOverlayPrecompLayer
    const stop2Precomp = res.overlays[2] as AeOverlayPrecompLayer
    expect((stop1Precomp.layers.find((l) => l.name === 'Number') as AeOverlayTextLayer).text).toBe('A')
    expect((stop2Precomp.layers.find((l) => l.name === 'Number') as AeOverlayTextLayer).text).toBe('B')
    expect(stop1Precomp.layers.some((l) => l.name === 'Label' && (l as AeOverlayTextLayer).text === 'Stop One')).toBe(true)
    expect(stop2Precomp.layers.some((l) => l.name === 'Label')).toBe(false)

    const badgePrecomp = res.overlays[3] as AeOverlayPrecompLayer
    const badgeShape = badgePrecomp.layers[0] as AeOverlayShapeLayer
    expect(badgeShape.groups[0].shapes[0].kind).toBe('bezier') // hexagon
    const iconLayer = badgePrecomp.layers.find((l) => l.name === 'Icon') as AeOverlayShapeLayer
    expect(iconLayer.groups.length).toBeGreaterThan(0)
    expect(iconLayer.groups[0].strokes![0].width).toBeCloseTo(2 * (18 / 24) * 1.5 * 2, 3)
  })

  it('exports iconPill, pulseCallout (elbow leader + arrow + glow), glassChip, and markerNulls for visible pins in crop', () => {
    const pill = pinDrawing({
      id: 'ip1',
      name: 'Hotel',
      at: [31.25, 30.05],
      label: 'فندق ضحى',
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.iconPill, icon: 'hotel', shape: 'tag', tail: true } },
    })
    const callout = pinDrawing({
      id: 'pc1',
      name: 'Callout',
      at: [31.26, 30.06],
      label: 'Museum',
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.pulseCallout, leader: 'elbow', arrow: true, glow: true },
      },
    })
    const chip = pinDrawing({
      id: 'gc1',
      name: 'Chip',
      at: [31.23, 30.04],
      label: 'University',
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.glassChip, subtitle: '1.2 km', glow: true },
      },
    })
    const outPin = pinDrawing({
      id: 'out-p',
      name: 'Outside Pin',
      at: [0, 0],
      label: 'Remote',
    })
    const poly = polygonDrawing({ id: 'poly1', points: [[31.22, 30.02], [31.26, 30.02], [31.24, 30.06]] })

    const res = buildAeOverlays({
      drawings: [pill, callout, chip, outPin, poly],
      bounds: BOUNDS,
      plan: PLAN,
      drawingScale: 2,
    })

    expect(res.overlays).toHaveLength(4) // poly + chip + callout + pill
    const chipPrecomp = res.overlays[1] as AeOverlayPrecompLayer
    expect(chipPrecomp.layers.filter((l) => l.kind === 'text').map((l) => (l as AeOverlayTextLayer).text)).toEqual([
      'University',
      '1.2 km',
    ])

    const calloutPrecomp = res.overlays[2] as AeOverlayPrecompLayer
    const leader = calloutPrecomp.layers.find((l) => l.name === 'Leader') as AeOverlayShapeLayer
    expect(leader.groups[0].trim).toEqual({ start: 0, end: 100, offset: 0 })
    expect(calloutPrecomp.layers.some((l) => l.name === 'Arrow')).toBe(true)

    const pillPrecomp = res.overlays[3] as AeOverlayPrecompLayer
    expect(pillPrecomp.layers.some((l) => l.name === 'Icon')).toBe(true)
    expect(pillPrecomp.layers.some((l) => l.name === 'Divider')).toBe(true)
    expect((pillPrecomp.layers.find((l) => l.name === 'Label') as AeOverlayTextLayer).text).toBe('فندق ضحى')

    // markerNulls includes only visible pins inside the crop, in bottom->top or drawing order (non-zero, excludes outPin and poly)
    expect(res.markerNulls.map((n) => n.name)).toEqual(['Chip', 'Callout', 'Hotel'])
  })
})

describe('buildAeOverlays — flag, photo, infoCard, and logo/emoji markers', () => {
  it('exports flag with ground shadow, swallowtail/straight banner, Trim Paths pole, and label', () => {
    const sw = pinDrawing({
      id: 'f1',
      name: 'Start',
      at: [31.25, 30.05],
      label: 'START',
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.flag, flagShape: 'swallowtail', poleHeight: 44 } },
    })
    const st = pinDrawing({
      id: 'f2',
      name: 'Finish',
      at: [31.26, 30.06],
      label: 'END',
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.flag, flagShape: 'straight' } },
    })

    const res = buildAeOverlays({ drawings: [sw, st], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    expect(res.overlays).toHaveLength(2)

    const stComp = res.overlays[0] as AeOverlayPrecompLayer
    const swComp = res.overlays[1] as AeOverlayPrecompLayer
    const swBanner = swComp.layers.find((l) => l.name === 'Banner') as AeOverlayShapeLayer
    const stBanner = stComp.layers.find((l) => l.name === 'Banner') as AeOverlayShapeLayer
    const swPath = swBanner.groups[0].shapes[0]
    const stPath = stBanner.groups[0].shapes[0]
    expect(swPath.kind === 'bezier' && swPath.path.vertices).toHaveLength(5)
    expect(stPath.kind === 'bezier' && stPath.path.vertices).toHaveLength(4)

    const pole = swComp.layers.find((l) => l.name === 'Pole') as AeOverlayShapeLayer
    expect(pole.groups[0].trim).toEqual({ start: 0, end: 100, offset: 0 })
    expect(swComp.layers.some((l) => l.name === 'Ground Shadow')).toBe(true)
    expect((swComp.layers.find((l) => l.name === 'Label') as AeOverlayTextLayer).text).toBe('START')
  })

  it('exports photoCircle with masked cover footage or placeholder fallback on null/invalid data URL', () => {
    const validSrc = 'data:image/png;base64,AAAA'
    const valid = pinDrawing({
      id: 'ph1',
      name: 'Campus',
      at: [31.25, 30.05],
      label: 'Campus',
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.photoCircle, photo: { src: validSrc, zoom: 1.5, x: 0.5, y: -0.25 }, labelSide: 'right' },
      },
    })
    const invalid = pinDrawing({
      id: 'ph2',
      name: 'Broken',
      at: [31.24, 30.04],
      label: 'Broken',
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.photoCircle, photo: { src: 'not-a-data-url', zoom: 1, x: 0, y: 0 }, labelSide: 'below' },
      },
    })

    const res = buildAeOverlays({ drawings: [valid, invalid], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    expect(res.overlays).toHaveLength(2)

    const brokenComp = res.overlays[0] as AeOverlayPrecompLayer
    expect(brokenComp.layers.some((l) => l.name === 'Placeholder Icon')).toBe(true)
    expect(brokenComp.layers.some((l) => l.kind === 'footage')).toBe(false)
    expect((brokenComp.layers.find((l) => l.name === 'Label') as AeOverlayTextLayer).anchorAlign).toBe('center-top')

    const validComp = res.overlays[1] as AeOverlayPrecompLayer
    const photoLayer = validComp.layers.find((l) => l.kind === 'footage') as AeOverlayFootageLayer
    expect(photoLayer.file).toBe('images/markers/ph1-photo.png')
    expect(photoLayer.fitBox).toMatchObject({ fit: 'cover', zoom: 1.5, panX: 0.5, panY: -0.25 })
    expect(photoLayer.clipMask?.shapes[0].kind).toBe('ellipse')
    expect((validComp.layers.find((l) => l.name === 'Label') as AeOverlayTextLayer).anchorAlign).toBe('left-middle')
    expect(res.markerAssets).toEqual([{ file: 'images/markers/ph1-photo.png', dataUrl: validSrc }])
  })

  it('exports photoPin with Bezier teardrop, masked photo or icon fallback, and ground shadow', () => {
    const src = 'data:image/jpeg;base64,/9j/4AAQ'
    const withPhoto = pinDrawing({
      id: 'pp1',
      name: 'Palms',
      at: [31.25, 30.05],
      label: 'Degla Palms',
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.photoPin, photo: { src, zoom: 1, x: 0, y: 0 }, groundShadow: true },
      },
    })
    const withIcon = pinDrawing({
      id: 'pp2',
      name: 'Hotel Pin',
      at: [31.24, 30.04],
      label: '',
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.photoPin, photo: null, icon: 'hotel', groundShadow: false },
      },
    })

    const res = buildAeOverlays({ drawings: [withPhoto, withIcon], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    const iconComp = res.overlays[0] as AeOverlayPrecompLayer
    expect(iconComp.layers.some((l) => l.name === 'Ground Shadow')).toBe(false)
    expect(iconComp.layers.some((l) => l.name === 'Icon')).toBe(true)

    const photoComp = res.overlays[1] as AeOverlayPrecompLayer
    expect(photoComp.layers.some((l) => l.name === 'Ground Shadow')).toBe(true)
    const teardrop = photoComp.layers.find((l) => l.name === 'Teardrop') as AeOverlayShapeLayer
    const path = teardrop.groups[0].shapes[0]
    expect(path.kind).toBe('bezier')
    if (path.kind === 'bezier') {
      expect(path.path.closed).toBe(true)
      expect(path.path.outTangents!.some(([x, y]) => x !== 0 || y !== 0)).toBe(true)
    }
    expect(photoComp.layers.some((l) => l.kind === 'footage' && l.file === 'images/markers/pp1-photo.png')).toBe(true)
  })

  it('exports infoCard with themed bubble + tail, anchor dot, rounded-rect clipped photo, and title + detail', () => {
    const src = 'data:image/png;base64,BBBB'
    const card = pinDrawing({
      id: 'ic1',
      name: 'Info',
      at: [31.25, 30.05],
      label: 'Grand Museum',
      style: {
        ...DEFAULT_PIN_STYLE,
        color: '#38bdf8',
        marker: { ...MARKER_DEFAULTS.infoCard, theme: 'light', tailSide: 'left', detail: 'Open 9am', photo: { src, zoom: 1, x: 0, y: 0 } },
      },
    })

    const res = buildAeOverlays({ drawings: [card], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    const comp = res.overlays[0] as AeOverlayPrecompLayer
    const bubble = comp.layers.find((l) => l.name === 'Card') as AeOverlayShapeLayer
    expect(bubble.groups[0].fill!.color).toEqual([1, 1, 1]) // light theme white card
    expect(bubble.groups[0].strokes![0].width).toBeCloseTo(3, 4) // 1.5 * 2
    expect(comp.layers.some((l) => l.name === 'Anchor Dot')).toBe(true)
    const thumb = comp.layers.find((l) => l.kind === 'footage') as AeOverlayFootageLayer
    expect(thumb.clipMask?.shapes[0].kind).toBe('rect')
    expect(comp.layers.filter((l) => l.kind === 'text').map((l) => (l as AeOverlayTextLayer).text)).toEqual([
      'Grand Museum',
      'Open 9am',
    ])
  })

  it('exports logoBadge with contained logo or color-emoji PNG fallback and sanitizes/deduplicates asset names', () => {
    const logoSrc = 'data:image/svg+xml;utf8,<svg/>'
    const withLogo = pinDrawing({
      id: 'bad/id:1?',
      name: 'Logo 1',
      at: [31.25, 30.05],
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.logoBadge, image: { src: logoSrc, zoom: 1, x: 0, y: 0 }, tile: 'rounded', tail: true },
      },
    })
    const dupId = pinDrawing({
      id: 'bad/id:1?',
      name: 'Logo 2',
      at: [31.26, 30.06],
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: { ...MARKER_DEFAULTS.logoBadge, image: null, emoji: '⭐', tile: 'circle', tail: false },
      },
    })

    const emojiCalls: string[] = []
    const res = buildAeOverlays({
      drawings: [withLogo, dupId],
      bounds: BOUNDS,
      plan: PLAN,
      drawingScale: 2,
      renderEmojiPng: (emoji, sizePx) => {
        emojiCalls.push(`${emoji}@${sizePx}`)
        return 'data:image/png;base64,EMOJI'
      },
    })

    expect(emojiCalls).toEqual(['⭐@72'])
    expect(res.overlays).toHaveLength(2)
    expect(res.markerAssets.map((a) => a.file)).toEqual([
      'images/markers/bad-id-1-emoji.png',
      'images/markers/bad-id-1-logo.png',
    ])
    for (const asset of res.markerAssets) {
      expect(asset.file).toMatch(/^images\/markers\/[a-zA-Z0-9._-]+\.png$/)
    }

    const emojiComp = res.overlays[0] as AeOverlayPrecompLayer
    const emojiFootage = emojiComp.layers.find((l) => l.kind === 'footage') as AeOverlayFootageLayer
    expect(emojiFootage.file).toBe('images/markers/bad-id-1-emoji.png')
    expect(emojiFootage.fitBox?.fit).toBe('contain')

    const logoComp = res.overlays[1] as AeOverlayPrecompLayer
    const tileLayer = logoComp.layers.find((l) => l.name === 'Tile') as AeOverlayShapeLayer
    expect(tileLayer.groups.some((g) => g.name === 'Tail')).toBe(true)
    expect(tileLayer.effects?.dropShadow).toBeDefined()
    const logoFootage = logoComp.layers.find((l) => l.kind === 'footage') as AeOverlayFootageLayer
    expect(logoFootage.fitBox?.fit).toBe('contain')
    expect(logoFootage.clipMask).toBeDefined()
  })

  it('scales designed marker precomp dimensions and anchors once without squaring drawing.style.size', () => {
    const small = pinDrawing({
      id: 'sz-small',
      name: 'Small',
      at: [31.24, 30.05],
      style: { ...DEFAULT_PIN_STYLE, size: 0.5, marker: { ...MARKER_DEFAULTS.iconBadge, icon: 'star' } },
    })
    const big = pinDrawing({
      id: 'sz-big',
      name: 'Big',
      at: [31.26, 30.05],
      style: { ...DEFAULT_PIN_STYLE, size: 1.5, marker: { ...MARKER_DEFAULTS.iconBadge, icon: 'star' } },
    })

    const res = buildAeOverlays({ drawings: [big, small], bounds: BOUNDS, plan: PLAN, drawingScale: 2 })
    const smallComp = res.overlays.find((o) => o.name === 'Small') as AeOverlayPrecompLayer
    const bigComp = res.overlays.find((o) => o.name === 'Big') as AeOverlayPrecompLayer
    const expectedSmall = markerLayout(small, 2)
    const expectedBig = markerLayout(big, 2)

    expect(smallComp.width).toBe(Math.max(1, Math.ceil(expectedSmall.width)))
    expect(smallComp.height).toBe(Math.max(1, Math.ceil(expectedSmall.height)))
    expect(smallComp.anchor[0]).toBeCloseTo(expectedSmall.anchorX, 1)
    expect(smallComp.anchor[1]).toBeCloseTo(expectedSmall.anchorY, 1)

    expect(bigComp.width).toBe(Math.max(1, Math.ceil(expectedBig.width)))
    expect(bigComp.height).toBe(Math.ceil(expectedBig.height))
    expect(bigComp.anchor[0]).toBeCloseTo(expectedBig.anchorX, 1)
    expect(bigComp.anchor[1]).toBeCloseTo(expectedBig.anchorY, 1)
  })

  it('converts MarkerText pixel letterSpacing to 1/1000 em tracking, propagates opacity, clamps arrowheads, and skips empty text', () => {
    const pill = pinDrawing({
      id: 'pill-ls',
      name: 'Spaced Pill',
      at: [31.25, 30.05],
      label: 'Cafe',
      style: {
        ...DEFAULT_PIN_STYLE,
        marker: {
          ...MARKER_DEFAULTS.iconPill,
          text: { ...MARKER_DEFAULTS.iconPill.text, size: 16, letterSpacing: 2 },
        },
      },
    })
    const fadedBoxText = textDrawing({
      id: 'txt-faded',
      name: 'Faded Box',
      named: true,
      at: [31.24, 30.04],
      text: 'Hello',
      style: { ...DEFAULT_TEXT_STYLE, opacity: 0.4, background: 'box', backgroundColor: '#ffffff' },
    })
    const fadedSpot = pinDrawing({
      id: 'spot-faded',
      name: 'Faded Spot',
      at: [31.26, 30.06],
      label: 'Zone',
      style: { ...DEFAULT_PIN_STYLE, opacity: 0.4, marker: MARKER_DEFAULTS.spotlight },
    })
    const thinArrow = lineDrawing({
      id: 'thin-arrow',
      name: 'Thin Arrow',
      points: [[31.22, 30.05], [31.28, 30.05]],
      style: { ...DEFAULT_STROKE_STYLE, width: 1, arrow: true },
    })
    const blankText = textDrawing({ id: 'txt-empty', name: 'Empty', at: [31.25, 30.05], text: '   ' })
    const blankCurved = curvedTextDrawing({
      id: 'curv-empty',
      name: 'Empty Curve',
      points: [[31.22, 30.05], [31.28, 30.05]],
      text: ' \n ',
    })

    const res = buildAeOverlays({
      drawings: [blankCurved, blankText, thinArrow, fadedSpot, fadedBoxText, pill],
      bounds: BOUNDS,
      plan: PLAN,
      drawingScale: 2,
    })

    expect(res.overlays.some((o) => o.name === 'Empty' || o.name === 'Empty Curve')).toBe(false)

    const pillComp = res.overlays.find((o) => o.name === 'Spaced Pill') as AeOverlayPrecompLayer
    const pillLabel = pillComp.layers.find((l) => l.name === 'Label') as AeOverlayTextLayer
    expect(pillLabel.tracking).toBeCloseTo(125, 2) // (2 / 16) * 1000 = 125

    const boxLayer = res.overlays.find((o) => o.name === 'Faded Box') as AeOverlayTextLayer
    expect(boxLayer.opacity).toBeCloseTo(0.4, 4)
    expect(boxLayer.backgroundBox?.opacity).toBeCloseTo(0.4, 4)

    const spotLabel = res.overlays.find((o) => o.name === 'Faded Spot Label') as AeOverlayTextLayer
    expect(spotLabel.opacity).toBeCloseTo(0.4, 4)

    const arrowLayer = res.overlays.find((o) => o.name === 'Thin Arrow') as AeOverlayShapeLayer
    const head = arrowLayer.groups.find((g) => g.name === 'Arrowhead')!
    const headPath = head.shapes[0] as { kind: 'bezier'; path: { vertices: [number, number][] } }
    // style.width = 1 -> Math.max(0.5, 1/3) = 0.5; * drawingScale(2) * 0.5 = 0.5 -> halfLen = 6 -> total length = 12
    const [tip, right, left] = headPath.path.vertices
    const baseMid: [number, number] = [(right[0] + left[0]) / 2, (right[1] + left[1]) / 2]
    expect(Math.hypot(tip[0] - baseMid[0], tip[1] - baseMid[1])).toBeCloseTo(12, 2)
  })
})
