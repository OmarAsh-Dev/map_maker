import { expect, it } from 'vitest'
import { cloneDrawings } from './duplicate'
import { lineDrawing, pinDrawing } from './testFactories'

it('clones with new ids and the next free names', () => {
  const existing = [lineDrawing({ id: 'a', name: 'Line 3', named: true })]
  const [copy] = cloneDrawings(existing, existing, (d) => d)
  expect(copy.id).not.toBe('a')
  expect(copy.name).toBe('Line 4')
  expect(copy.named).toBe(false)
})

it('uses shifted geometry and counts earlier clones of the same kind', () => {
  const originals = [pinDrawing({ id: 'a' }), pinDrawing({ id: 'b' })]
  const copies = cloneDrawings(originals, [pinDrawing({ name: 'Marker 5' })], (d) =>
    d.kind === 'pin' ? { ...d, at: [4, 2] } : d,
  )
  expect(copies).toMatchObject([{ name: 'Marker 6', at: [4, 2] }, { name: 'Marker 7', at: [4, 2] }])
  expect(copies[0].id).not.toBe(copies[1].id)
})
