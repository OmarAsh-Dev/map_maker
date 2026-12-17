import { expect, it } from 'vitest'
import { alignOffsets, distributeOffsets } from './align'

const boxes = [{ x: 0, y: 0, width: 10, height: 10 }, { x: 30, y: 5, width: 10, height: 15 }]

it('aligns both edges and centers against the union', () => {
  expect(alignOffsets(boxes, 'left')).toEqual([{ x: 0, y: 0 }, { x: -30, y: 0 }])
  expect(alignOffsets(boxes, 'right')[0].x).toBe(30)
  expect(alignOffsets(boxes, 'hcenter')[1].x).toBe(-15)
  expect(alignOffsets(boxes, 'top')[1].y).toBe(-5)
  expect(alignOffsets(boxes, 'bottom')[0].y).toBe(10)
  expect(alignOffsets(boxes, 'vcenter')[1].y).toBe(-2.5)
})

it('distributes horizontally with equal gaps', () => {
  const row = [0, 12, 60].map((x) => ({ x, y: 0, width: 10, height: 1 }))
  expect(distributeOffsets(row, 'x')[1].x).toBeCloseTo(18)
})

it('keeps the outer boxes fixed and returns offsets in input order for unequal heights', () => {
  const column = [{ ...boxes[1], y: 12 }, { ...boxes[0], y: 65 }, boxes[0]]
  expect(distributeOffsets(column, 'y')).toEqual([{ x: 0, y: 18 }, { x: 0, y: 0 }, { x: 0, y: 0 }])
  expect(distributeOffsets(boxes, 'x')).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }])
})
