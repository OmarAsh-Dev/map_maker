import type { Point } from '../cropGeometry'
import { boxUnion, type Box } from './mapSpace'

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'

export function alignOffsets(boxes: Box[], mode: AlignMode): Point[] {
  const union = boxUnion(boxes)
  return boxes.map((box) => {
    const x = union.x - box.x
    const y = union.y - box.y
    const width = union.width - box.width
    const height = union.height - box.height
    switch (mode) {
      case 'left': return { x, y: 0 }
      case 'hcenter': return { x: x + width / 2, y: 0 }
      case 'right': return { x: x + width, y: 0 }
      case 'top': return { x: 0, y }
      case 'vcenter': return { x: 0, y: y + height / 2 }
      case 'bottom': return { x: 0, y: y + height }
    }
  })
}

export function distributeOffsets(boxes: Box[], axis: 'x' | 'y'): Point[] {
  const offsets = boxes.map(() => ({ x: 0, y: 0 }))
  if (boxes.length < 3) return offsets
  const size = axis === 'x' ? 'width' : 'height'
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a][axis] - boxes[b][axis])
  const first = boxes[order[0]]
  const last = boxes[order[order.length - 1]]
  const occupied = boxes.reduce((sum, box) => sum + box[size], 0)
  const gap = (last[axis] + last[size] - first[axis] - occupied) / (boxes.length - 1)
  let position = first[axis] + first[size] + gap
  for (const index of order.slice(1, -1)) {
    offsets[index][axis] = position - boxes[index][axis]
    position += boxes[index][size] + gap
  }
  return offsets
}
