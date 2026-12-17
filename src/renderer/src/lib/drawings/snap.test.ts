import { expect, it } from 'vitest'
import { areaRing } from './geometry'
import { lockAngle, snapCandidates, snapToPoints } from './snap'
import { circleDrawing, lineDrawing, pinDrawing, rectangleDrawing, routeDrawing, textDrawing } from './testFactories'

const origin = { x: 0, y: 0 }

it('locks to the nearest 45 degrees while keeping the distance', () => {
  const p = lockAngle(origin, { x: 10, y: 1 })
  expect(p.y).toBeCloseTo(0)
  expect(p.x).toBeCloseTo(Math.hypot(10, 1))
  const diagonal = lockAngle(origin, { x: 10, y: 9 })
  expect(diagonal.x).toBeCloseTo(diagonal.y)
  expect(lockAngle({ x: 3, y: 4 }, { x: 1, y: -4 }, 90).x).toBeCloseTo(3)
})

it('picks the nearest candidate within an inclusive 8 px radius', () => {
  expect(snapToPoints(origin, [{ x: 5, y: 0 }, { x: 3, y: 0 }])).toEqual({ x: 3, y: 0 })
  expect(snapToPoints(origin, [{ x: 9, y: 0 }])).toBeNull()
  expect(snapToPoints(origin, [{ x: 8, y: 0 }])).toEqual({ x: 8, y: 0 })
  expect(snapToPoints(origin, [{ x: 3, y: 4 }], 4)).toBeNull()
})

it('uses visible anchors, stops and rotated corners without the closing point', () => {
  const rect = rectangleDrawing({ rotation: 30 })
  const drawings = [
    lineDrawing(), pinDrawing({ hidden: true }), textDrawing({ id: 'skip' }),
    pinDrawing({ at: [2, 3] }), textDrawing({ at: [3, 4] }), circleDrawing({ center: [4, 5] }),
    routeDrawing({ stops: [[5, 6], [7, 8]], path: [[5, 6], [6, 7], [7, 8]] }), rect,
  ]
  expect(snapCandidates(drawings, ['skip'])).toEqual([
    [0, 0], [1, 1], [2, 3], [3, 4], [4, 5], [5, 6], [7, 8], ...areaRing(rect).slice(0, 4),
  ])
})
