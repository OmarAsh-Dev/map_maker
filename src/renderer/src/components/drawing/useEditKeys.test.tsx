// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeInteractionMap } from './testMap'
import type { FakeInteractionMap } from './testMap'
import { useEditKeys } from './useEditKeys'
import { toMapPx } from '../../lib/drawings/mapSpace'
import { pinDrawing } from '../../lib/drawings/testFactories'
import { useDrawingStore } from '../../stores/drawingStore'

const s = () => useDrawingStore.getState()
let map: FakeInteractionMap

function Harness({ detailScale }: { detailScale?: number }) {
  useEditKeys(map as never, detailScale)
  return <input aria-label="field" />
}

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
  map = fakeInteractionMap()
  map.getZoom = () => 10
  map.getBearing = () => 30
})
afterEach(() => {
  cleanup()
  map.remove()
})

const at = (index = 0) => (s().drawings[index] as { at: [number, number] }).at
const px = (p: [number, number]) => toMapPx(p, 10)

describe('edit keys', () => {
  it('arrow keys nudge the selection by 1 map px and Shift by 10, merging repeats into one undo step', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    render(<Harness />)
    await user.keyboard('{ArrowRight}{ArrowRight}{Shift>}{ArrowRight}{/Shift}')
    expect(px(at()).x - px([31, 30]).x).toBeCloseTo(12, 5)
    expect(px(at()).y - px([31, 30]).y).toBeCloseTo(0, 5)
    s().undo()
    expect(at()).toEqual([31, 30])
  })

  it('different arrows or an edit in between start a new undo step', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    render(<Harness />)
    await user.keyboard('{ArrowRight}{ArrowDown}')
    expect(px(at()).y - px([31, 30]).y).toBeCloseTo(1, 5)
    s().undo()
    expect(px(at()).x - px([31, 30]).x).toBeCloseTo(1, 5)
    expect(px(at()).y - px([31, 30]).y).toBeCloseTo(0, 5)
  })

  it('Delete removes every selected drawing', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a' }), pinDrawing({ id: 'b' }), pinDrawing({ id: 'c' })]); s().selectMany(['a', 'b']) })
    render(<Harness />)
    await user.keyboard('{Delete}')
    expect(s().drawings.map((d) => d.id)).toEqual(['c'])
    s().undo()
    expect(s().drawings).toHaveLength(3)
  })

  it('Ctrl+D duplicates the selection as Marker 2, offset, selected, one undo step', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    render(<Harness />)
    await user.keyboard('{Control>}d{/Control}')
    expect(s().drawings).toHaveLength(2)
    const copy = s().drawings[0]
    expect(copy.id).not.toBe('a')
    expect(copy.name).toBe('Marker 2')
    expect(s().selectedIds).toEqual([copy.id])
    expect(px(at()).x - px([31, 30]).x).toBeCloseTo(16, 5)
    expect(px(at()).y - px([31, 30]).y).toBeCloseTo(16, 5)
    s().undo()
    expect(s().drawings.map((d) => d.id)).toEqual(['a'])
  })

  it('Ctrl+C then Ctrl+V pastes at the mouse', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    render(<Harness />)
    await user.keyboard('{Control>}c{/Control}')
    act(() => map.fire('mousemove', 100, 50))
    await user.keyboard('{Control>}v{/Control}')
    expect(s().drawings).toHaveLength(2)
    const target = px([31 + 100 * 0.0001, 30 - 50 * 0.0001])
    expect(px(at()).x).toBeCloseTo(target.x, 3)
    expect(px(at()).y).toBeCloseTo(target.y, 3)
  })

  it('pastes with a 16 px offset once the mouse has left the map', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    render(<Harness />)
    await user.keyboard('{Control>}c{/Control}')
    act(() => { map.fire('mousemove', 100, 50); map.fire('mouseout') })
    await user.keyboard('{Control>}v{/Control}')
    expect(px(at()).x - px([31, 30]).x).toBeCloseTo(16, 5)
    expect(px(at()).y - px([31, 30]).y).toBeCloseTo(16, 5)
  })

  it('a nudge after the selection changed is a new undo step', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] }), pinDrawing({ id: 'b', at: [31.01, 30] })]); s().select('a') })
    render(<Harness />)
    await user.keyboard('{ArrowRight}')
    act(() => s().select('b'))
    await user.keyboard('{ArrowRight}')
    s().undo()
    expect(px(at(0)).x - px([31, 30]).x).toBeCloseTo(1, 5)
    expect(at(1)).toEqual([31.01, 30])
  })

  it('nudges, duplicates and pastes in screen px at a higher detail level', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    render(<Harness detailScale={4} />)
    await user.keyboard('{ArrowRight}{Shift>}{ArrowDown}{/Shift}')
    expect(px(at()).x - px([31, 30]).x).toBeCloseTo(4, 5)
    expect(px(at()).y - px([31, 30]).y).toBeCloseTo(40, 5)
    const moved = at()
    await user.keyboard('{Control>}d{/Control}')
    expect(px(at()).x - px(moved).x).toBeCloseTo(64, 5)
    expect(px(at()).y - px(moved).y).toBeCloseTo(64, 5)
    await user.keyboard('{Control>}c{/Control}')
    const copied = at()
    await user.keyboard('{Control>}v{/Control}')
    expect(px(at()).x - px(copied).x).toBeCloseTo(64, 5)
    expect(px(at()).y - px(copied).y).toBeCloseTo(64, 5)
  })

  it('arrow keys on the focused map nudge the selection without panning or rotating the map', () => {
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    render(<Harness />)
    const arrow = (shiftKey: boolean) => map.getCanvas().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey, bubbles: true, cancelable: true }))
    act(() => { arrow(false); arrow(true) })
    expect(px(at()).x - px([31, 30]).x).toBeCloseTo(11, 5)
    expect(map.panBy).not.toHaveBeenCalled()
    expect(map.rotateTo).not.toHaveBeenCalled()
    // With nothing selected the arrows are the map's again.
    act(() => s().select(null))
    act(() => { arrow(false) })
    expect(map.panBy).toHaveBeenCalledTimes(1)
  })

  it('keys typed in an input do nothing', async () => {
    const user = userEvent.setup()
    act(() => { s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] })]); s().select('a') })
    const { getByLabelText } = render(<Harness />)
    await user.click(getByLabelText('field'))
    await user.keyboard('{ArrowRight}{Delete}')
    expect(s().drawings).toHaveLength(1)
    expect(at()).toEqual([31, 30])
  })

  it('ignores keys whose default was already prevented', () => {
    act(() => { s().replaceAll([pinDrawing({ id: 'a' })]); s().select('a') })
    render(<Harness />)
    window.addEventListener('keydown', (e) => e.preventDefault(), { capture: true, once: true })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }))
    expect(s().drawings).toHaveLength(1)
  })
})
