import { expect, it } from 'vitest'
import { boxUnion, drawingBox, fromMapPx, toMapPx, translateByPx } from './mapSpace'
import { lineDrawing, pinDrawing } from './testFactories'

it('translates a pin by one north-up map pixel', () => {
  const pin = pinDrawing({ at: [31, 30] })
  const moved = translateByPx(pin, 1, 0, 10)
  if (moved.kind !== 'pin') throw new Error('Expected a pin')
  expect(toMapPx(moved.at, 10).x - toMapPx(pin.at, 10).x).toBeCloseTo(1, 6)
})

it('uses one degree delta measured at the geographic bounds center', () => {
  const line = lineDrawing({ points: [[10, 20], [30, 60]] })
  const moved = translateByPx(line, -4, 12, 6.5)
  if (moved.kind !== 'line') throw new Error('Expected a line')
  const center = toMapPx([20, 40], 6.5)
  const [lng, lat] = fromMapPx({ x: center.x - 4, y: center.y + 12 }, 6.5)
  expect(moved.points[0][0]).toBeCloseTo(lng - 10, 8)
  expect(moved.points[0][1]).toBeCloseTo(lat - 20, 8)
  expect(moved.points[1][1]).toBeCloseTo(lat + 20, 8)
})

it('projects north to the top and includes point drawings in the union', () => {
  const a = toMapPx([0, 1], 5)
  const b = toMapPx([1, 0], 5)
  const box = drawingBox(lineDrawing(), 5)
  expect(box).toEqual({ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y })
  const pin = drawingBox(pinDrawing({ at: [2, 0] }), 5)
  expect(boxUnion([pin, box])).toEqual({ ...box, width: pin.x - a.x })
})
