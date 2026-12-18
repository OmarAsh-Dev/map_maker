import { describe, expect, it } from 'vitest'
import type { AeOverlayShapeLayer, AeOverlayTextLayer } from '../../../../main/export/aeTypes'
import { planChunks, type CropBounds } from '../chunkPlan'
import { DEFAULT_AREA_STYLE, DEFAULT_STROKE_STYLE, DEFAULT_TEXT_STYLE } from '../drawings/model'
import {
  circleDrawing,
  curvedTextDrawing,
  lineDrawing,
  polygonDrawing,
  rectangleDrawing,
  routeDrawing,
  textDrawing,
} from '../drawings/testFactories'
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
