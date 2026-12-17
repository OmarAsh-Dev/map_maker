// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DrawingHandles from './DrawingHandles'
import DrawingInteraction from './DrawingInteraction'
import { fakeInteractionMap } from './testMap'
import type { FakeInteractionMap } from './testMap'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { mirrorHandle, smoothCurves } from '../../lib/drawings/curves'
import { areaRing } from '../../lib/drawings/geometry'
import { fromMapPx, toMapPx } from '../../lib/drawings/mapSpace'
import type { CurveHandles, LngLat, PinDrawing } from '../../lib/drawings/model'
import { DEFAULT_PIN_STYLE } from '../../lib/drawings/model'
import { circleDrawing, lineDrawing, pinDrawing, polygonDrawing, rectangleDrawing, routeDrawing, curvedTextDrawing, textDrawing } from '../../lib/drawings/testFactories'
import { MARKER_DEFAULTS } from '../../lib/markers/model'

const s = () => useDrawingStore.getState()
let map: FakeInteractionMap

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
  map = fakeInteractionMap()
  useExportStore.setState({ mapInstance: map as never, cropMode: false })
})

afterEach(() => {
  cleanup()
  map.remove()
  useExportStore.setState({ mapInstance: null })
})

function hitDrawing(id: string) {
  map.queryRenderedFeatures.mockReturnValue([{ layer: { id: `map-maker-drawing:${id}:line` } }])
}

/** Hits for the selection box query only: the press point itself is on empty map. */
function hitInBoxOnly(ids: string[]) {
  map.queryRenderedFeatures.mockImplementation((box: unknown) => {
    const [[x0], [x1]] = box as [[number, number], [number, number]]
    return x1 - x0 > 12 ? ids.map((id) => ({ layer: { id: `map-maker-drawing:${id}:icon` } })) : []
  })
}

function expectNear(actual: LngLat, expected: LngLat, digits = 9) {
  expect(actual[0]).toBeCloseTo(expected[0], digits)
  expect(actual[1]).toBeCloseTo(expected[1], digits)
}

function drag(handle: Element, to: { x: number; y: number }, extra: Record<string, unknown> = {}) {
  fireEvent.pointerDown(handle, { clientX: 0, clientY: 0, button: 0, pointerId: 1, ...extra })
  fireEvent.pointerMove(handle, { clientX: to.x / 2, clientY: to.y / 2, pointerId: 1 })
  fireEvent.pointerMove(handle, { clientX: to.x, clientY: to.y, pointerId: 1 })
  fireEvent.pointerUp(handle, { clientX: to.x, clientY: to.y, pointerId: 1 })
}

describe('selecting', () => {
  it('selects the drawing under a click and clears on an empty click', () => {
    s().replaceAll([lineDrawing({ id: 'l' })])
    render(<DrawingHandles />)
    hitDrawing('l')
    act(() => map.fire('click', 10, 10))
    expect(s().selectedId).toBe('l')
    map.queryRenderedFeatures.mockReturnValue([])
    act(() => map.fire('click', 300, 300))
    expect(s().selectedId).toBeNull()
  })

  it('does not select while a drawing tool is active', () => {
    s().replaceAll([lineDrawing({ id: 'l' })])
    s().setTool('line')
    render(<DrawingHandles />)
    hitDrawing('l')
    act(() => map.fire('click', 10, 10))
    expect(s().selectedId).toBeNull()
  })
})

describe('multi-select', () => {
  it('drag on empty map selects the drawings in the box, and does not pan', () => {
    act(() => s().replaceAll([pinDrawing({ id: 'a' }), pinDrawing({ id: 'b' })]))
    hitInBoxOnly(['a', 'b'])
    render(<DrawingHandles />)
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 50, 50) })
    expect(screen.getByLabelText('Selection box').className).toContain('border-sky-300')
    act(() => map.fire('mouseup', 50, 50))
    expect(s().selectedIds.sort()).toEqual(['a', 'b'])
    expect(map.queryRenderedFeatures).toHaveBeenLastCalledWith([[0, 0], [50, 50]], undefined)
    expect(map.dragPan.disable).toHaveBeenCalled()
    expect(map.dragPan.enable).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Selection box')).toBeNull()
  })

  it('a Shift selection box adds to the selection', () => {
    act(() => s().replaceAll([pinDrawing({ id: 'a' }), pinDrawing({ id: 'b' })]))
    act(() => s().select('a'))
    map.queryRenderedFeatures.mockReturnValue([{ layer: { id: 'map-maker-drawing:b:icon' } }])
    render(<DrawingHandles />)
    hitInBoxOnly(['b'])
    act(() => {
      map.fire('mousedown', 0, 0, { shiftKey: true })
      map.fire('mousemove', 50, 50, { shiftKey: true })
      map.fire('mouseup', 50, 50, { shiftKey: true })
    })
    expect(s().selectedIds).toEqual(['a', 'b'])
  })

  it('pressing an unselected drawing and dragging selects it and moves it, as one undo step', () => {
    s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] }), pinDrawing({ id: 'b', at: [31.02, 30] })])
    s().select('a')
    const past = s().past.length
    render(<DrawingHandles />)
    hitDrawing('b')
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 100, 0); map.fire('mouseup', 100, 0) })
    expect(s().selectedIds).toEqual(['b'])
    expect(s().drawings[0]).toMatchObject({ at: [31, 30] })
    expect((s().drawings[1] as { at: number[] }).at[0]).toBeCloseTo(31.03, 6)
    expect(s().past).toHaveLength(past + 1)
    s().undo()
    expect(s().drawings[1]).toMatchObject({ at: [31.02, 30] })
  })

  it('a click with a little jitter selects without moving, adding an undo step or changing the file', () => {
    s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] }), pinDrawing({ id: 'b', at: [31.02, 30] })])
    s().select('a')
    const past = s().past.length
    render(<DrawingHandles detailScale={2} />)
    hitDrawing('b')
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 2, 1)
      map.fire('mousemove', 5, 0)
      map.fire('mouseup', 5, 0)
      map.fire('click', 5, 0)
    })
    expect(s().selectedIds).toEqual(['b'])
    expect(s().drawings[1]).toMatchObject({ at: [31.02, 30] })
    expect(s().past).toHaveLength(past)
    expect(s().isDirty()).toBe(false)
    // Past 3 screen px (6 map px at detail scale 2) the press becomes a move, from the press point.
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 7, 0); map.fire('mouseup', 7, 0) })
    expect((s().drawings[1] as { at: number[] }).at[0]).toBeCloseTo(31.0207, 9)
    expect(s().past).toHaveLength(past + 1)
  })

  it('Shift-pressing an unselected drawing adds it and moves the whole selection', () => {
    s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] }), pinDrawing({ id: 'b', at: [31.02, 30] })])
    s().select('a')
    render(<DrawingHandles />)
    hitDrawing('b')
    act(() => {
      map.fire('mousedown', 0, 0, { shiftKey: true })
      map.fire('mousemove', 100, 0, { shiftKey: true })
      map.fire('mouseup', 100, 0, { shiftKey: true })
    })
    expect(s().selectedIds).toEqual(['a', 'b'])
    const [a, b] = s().drawings as { at: number[] }[]
    expect(a.at[0]).toBeCloseTo(31.01, 6)
    expect(b.at[0]).toBeCloseTo(31.03, 6)
  })

  it('a Shift-click on an unselected drawing adds it, and the click does not toggle it back off', () => {
    s().replaceAll([pinDrawing({ id: 'a' }), pinDrawing({ id: 'b' })])
    s().select('a')
    render(<DrawingHandles />)
    hitDrawing('b')
    act(() => {
      map.fire('mousedown', 10, 10, { shiftKey: true })
      map.fire('mouseup', 10, 10, { shiftKey: true })
      map.fire('click', 10, 10, { shiftKey: true })
    })
    expect(s().selectedIds).toEqual(['a', 'b'])
    act(() => {
      map.fire('mousedown', 10, 10, { shiftKey: true })
      map.fire('mouseup', 10, 10, { shiftKey: true })
      map.fire('click', 10, 10, { shiftKey: true })
    })
    expect(s().selectedIds).toEqual(['a'])
  })

  it('Shift or Ctrl click toggles a drawing in the selection', () => {
    s().replaceAll([lineDrawing({ id: 'l' }), pinDrawing({ id: 'p' })])
    s().select('l')
    render(<DrawingHandles />)
    hitDrawing('p')
    act(() => map.fire('click', 10, 10, { shiftKey: true }))
    expect(s().selectedIds).toEqual(['l', 'p'])
    act(() => map.fire('click', 10, 10, { ctrlKey: true }))
    expect(s().selectedIds).toEqual(['l'])
    map.queryRenderedFeatures.mockReturnValue([])
    act(() => map.fire('click', 300, 300, { shiftKey: true }))
    expect(s().selectedIds).toEqual(['l'])
  })

  it('moving one of several selected drawings moves all, as one undo step', () => {
    s().replaceAll([pinDrawing({ id: 'a', at: [31, 30] }), pinDrawing({ id: 'b', at: [31.02, 30.01] })])
    s().selectMany(['a', 'b'])
    const past = s().past.length
    render(<DrawingHandles />)
    hitDrawing('a')
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 50, 50)
      map.fire('mousemove', 100, 50)
      map.fire('mouseup', 100, 50)
    })
    const [a, b] = s().drawings as { at: [number, number] }[]
    expect(a.at[0]).toBeCloseTo(31.01, 6)
    expect(a.at[1]).toBeCloseTo(29.995, 6)
    expect(b.at[0]).toBeCloseTo(31.03, 6)
    expect(b.at[1]).toBeCloseTo(30.005, 5)
    expect(s().selectedIds).toEqual(['a', 'b'])
    expect(s().past).toHaveLength(past + 1)
    s().undo()
    expect(s().drawings).toMatchObject([{ at: [31, 30] }, { at: [31.02, 30.01] }])
  })

  it('shows one dashed box around several selected drawings and no point handles', () => {
    s().replaceAll([lineDrawing({ id: 'l', points: [[31, 30], [31.01, 30]] }), pinDrawing({ id: 'p', at: [31.02, 29.99] })])
    s().selectMany(['l', 'p'])
    render(<DrawingHandles />)
    expect(screen.queryByLabelText('Point 1')).toBeNull()
    const box = screen.getByLabelText('Selected drawings')
    expect(parseFloat(box.style.left)).toBeCloseTo(0, 3)
    expect(parseFloat(box.style.top)).toBeCloseTo(0, 3)
    expect(parseFloat(box.style.width)).toBeCloseTo(200, 3)
    expect(parseFloat(box.style.height)).toBeCloseTo(100, 3)
    act(() => s().select('l'))
    expect(screen.queryByLabelText('Selected drawings')).toBeNull()
    expect(screen.getByLabelText('Point 1')).toBeTruthy()
  })
})

describe('panning', () => {
  it('middle-drag pans the map and Space enables drag-pan', () => {
    render(<DrawingHandles />)
    expect(map.dragPan.disable).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(map.getContainer(), { button: 1, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 40, clientY: 30 })
    expect(map.panBy).toHaveBeenCalledWith([-30, -20], { animate: false })
    fireEvent.mouseUp(document.body, { button: 1 })
    fireEvent.mouseMove(window, { clientX: 90, clientY: 90 })
    expect(map.panBy).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    expect(map.dragPan.enable).toHaveBeenCalledTimes(1)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    expect(map.dragPan.disable).toHaveBeenCalledTimes(2)
  })

  it('middle-drag pans in map pixels at higher detail levels', () => {
    render(<DrawingHandles detailScale={2} />)
    fireEvent.mouseDown(map.getContainer(), { button: 1, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 40, clientY: 30 })
    expect(map.panBy).toHaveBeenCalledWith([-60, -40], { animate: false })
  })

  it('a left or right press on the map does not pan', () => {
    render(<DrawingHandles />)
    fireEvent.mouseDown(map.getContainer(), { button: 0, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 40, clientY: 30 })
    fireEvent.mouseDown(map.getContainer(), { button: 2, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 40, clientY: 30 })
    expect(map.panBy).not.toHaveBeenCalled()
  })

  it('Space in a text field does not enable drag-pan', () => {
    render(<><input aria-label="Search" /><DrawingHandles /></>)
    fireEvent.keyDown(screen.getByLabelText('Search'), { key: ' ', code: 'Space' })
    expect(map.dragPan.enable).not.toHaveBeenCalled()
  })

  it('a drag while Space is held pans instead of selecting or drawing', () => {
    s().replaceAll([pinDrawing({ id: 'a' })])
    map.queryRenderedFeatures.mockImplementation(() => [{ layer: { id: 'map-maker-drawing:a:icon' } }])
    render(<><DrawingHandles /><DrawingInteraction /></>)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    map.queryRenderedFeatures.mockImplementation(() => [])
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 50, 50) })
    expect(screen.queryByLabelText('Selection box')).toBeNull()
    map.queryRenderedFeatures.mockImplementation(() => [{ layer: { id: 'map-maker-drawing:a:icon' } }])
    act(() => map.fire('mouseup', 50, 50))
    expect(s().selectedIds).toEqual([])
    act(() => s().setTool('rectangle'))
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 100, 50); map.fire('mouseup', 100, 50) })
    expect(s().drawings).toHaveLength(1)
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
  })

  it('holding Space to pan does not press the focused button', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(<><button type="button" onClick={onClick}>Duplicate</button><DrawingHandles /></>)
    screen.getByRole('button', { name: 'Duplicate' }).focus()
    await user.keyboard(' ')
    expect(map.dragPan.enable).toHaveBeenCalledTimes(1)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('turns off Shift-drag box zoom in every tool while crop mode is off', () => {
    act(() => s().setTool('rectangle'))
    render(<DrawingHandles />)
    expect(map.boxZoom.disable).toHaveBeenCalledTimes(1)
    act(() => s().setTool('circle'))
    act(() => s().setTool('select'))
    expect(map.boxZoom.enable).not.toHaveBeenCalled()
  })

  it('leaves drag-pan and box zoom to the crop overlay in crop mode', () => {
    useExportStore.setState({ cropMode: true })
    render(<DrawingHandles />)
    expect(map.dragPan.disable).not.toHaveBeenCalled()
    expect(map.boxZoom.disable).not.toHaveBeenCalled()
    act(() => useExportStore.setState({ cropMode: false }))
    expect(map.dragPan.disable).toHaveBeenCalledTimes(1)
    expect(map.boxZoom.disable).toHaveBeenCalledTimes(1)
    act(() => useExportStore.setState({ cropMode: true }))
    expect(map.dragPan.enable).toHaveBeenCalledTimes(1)
    expect(map.boxZoom.enable).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(map.getContainer(), { button: 1, clientX: 10, clientY: 10 })
    fireEvent.mouseMove(window, { clientX: 40, clientY: 30 })
    expect(map.panBy).not.toHaveBeenCalled()
  })
})

describe('moving and reshaping', () => {
  it('moves the selected drawing by dragging it, as one undo step', () => {
    s().replaceAll([pinDrawing({ id: 'p', at: [31, 30] })])
    s().select('p')
    render(<DrawingHandles />)
    hitDrawing('p')
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 50, 0)
      map.fire('mousemove', 100, 0)
      map.fire('mouseup', 100, 0)
    })
    expect((s().drawings[0] as { at: number[] }).at[0]).toBeCloseTo(31.01, 9)
    expect((s().drawings[0] as { at: number[] }).at[1]).toBe(30)
    expect(map.dragPan.enable).not.toHaveBeenCalled()
    s().undo()
    expect(s().drawings[0]).toMatchObject({ at: [31, 30] })
  })

  it('ends a move when the mouse is released off the map', () => {
    s().replaceAll([pinDrawing({ id: 'p', at: [31, 30] })])
    s().select('p')
    render(<DrawingHandles />)
    hitDrawing('p')
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 100, 0) })
    fireEvent.mouseUp(window)
    act(() => map.fire('mousemove', 300, 0))
    expect((s().drawings[0] as { at: number[] }).at[0]).toBeCloseTo(31.01, 9)
  })

  it('drags a vertex as one undo step', () => {
    s().replaceAll([lineDrawing({ id: 'l', points: [[31, 30], [31.01, 30]] })])
    s().select('l')
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Point 2'), { x: 100, y: 100 })
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.01, 29.99]] })
    s().undo()
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.01, 30]] })
  })

  it('resets the dragging flag when the dragged drawing goes away mid-drag', () => {
    s().replaceAll([lineDrawing({ id: 'l', points: [[31, 30], [31.01, 30]] })])
    s().select('l')
    render(<DrawingHandles />)
    const point = screen.getByLabelText('Point 2')
    fireEvent.pointerDown(point, { clientX: 0, clientY: 0, button: 0, pointerId: 1 })
    fireEvent.pointerMove(point, { clientX: 50, clientY: 50, pointerId: 1 })
    expect(s().dragging).toBe(true)
    act(() => s().removeMany(['l']))
    expect(s().dragging).toBe(false)
  })

  it('drags a curved text point', () => {
    s().replaceAll([curvedTextDrawing({ id: 'c', points: [[31, 30], [31.01, 30]] })])
    s().select('c')
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Point 2'), { x: 100, y: 100 })
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.01, 29.99]] })
  })

  it('adds a vertex by dragging a midpoint', () => {
    s().replaceAll([lineDrawing({ id: 'l', points: [[31, 30], [31.01, 30]] })])
    s().select('l')
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Add point after 1'), { x: 50, y: 50 })
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.005, 29.995], [31.01, 30]] })
  })

  it('removes a polygon vertex with Alt-click, but never below three', () => {
    s().replaceAll([polygonDrawing({ id: 'a', points: [[31, 30], [31.01, 30], [31.01, 29.99], [31, 29.99]] })])
    s().select('a')
    render(<DrawingHandles />)
    fireEvent.pointerDown(screen.getByLabelText('Point 1'), { altKey: true, pointerId: 1 })
    expect((s().drawings[0] as { points: unknown[] }).points).toHaveLength(3)
    fireEvent.pointerDown(screen.getByLabelText('Point 1'), { altKey: true, pointerId: 1 })
    expect((s().drawings[0] as { points: unknown[] }).points).toHaveLength(3)
  })

  it('resizes a rectangle from a corner handle', () => {
    s().replaceAll([rectangleDrawing({ id: 'r', corners: [[31, 30], [31.01, 29.99]] })])
    s().select('r')
    render(<DrawingHandles />)
    const handle = screen.getByLabelText('Resize se')
    fireEvent.pointerDown(handle, { clientX: 100, clientY: 100, button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: 200, clientY: 150, pointerId: 1 })
    fireEvent.pointerUp(handle, { clientX: 200, clientY: 150, pointerId: 1 })
    const [nw, se] = (s().drawings[0] as { corners: [LngLat, LngLat] }).corners
    expectNear(nw, [31, 30])
    expectNear(se, [31.02, 29.985])
  })

  it('re-routes when a route stop is released', () => {
    s().replaceAll([routeDrawing({ id: 'r', stops: [[31, 30], [31.01, 30]] })])
    s().select('r')
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Point 2'), { x: 100, y: 50 })
    expect(s().drawings[0]).toMatchObject({ stops: [[31, 30], [31.01, 29.995]], legs: [{ routed: false }] })
    expect(map.querySourceFeatures).toHaveBeenCalled()
  })
})

describe('routes', () => {
  it('keeps the legs next to unmoved stops when one stop is dragged', () => {
    const path: [number, number][] = [[31, 30], [31.005, 30.002], [31.01, 30], [31.015, 30]]
    s().replaceAll([routeDrawing({
      id: 'r', stops: [[31, 30], [31.01, 30], [31.02, 30]],
      path: [...path.slice(0, 3), [31.02, 30]], legs: [{ routed: true }, { routed: true }],
    })])
    s().select('r')
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Point 3'), { x: 250, y: 50 })
    const route = s().drawings[0] as { path: [number, number][]; legs: { routed: boolean }[] }
    expect(route.legs).toEqual([{ routed: true }, { routed: false }])
    expect(route.path.slice(0, 3)).toEqual(path.slice(0, 3))
  })
})

describe('rotating', () => {
  // A 100 x 100 px rectangle with its center at screen (50, 50).
  const corners: [LngLat, LngLat] = [[31, 30], [31.01, 29.99]]
  const rotationOf = () => (s().drawings[0] as { rotation?: number }).rotation

  /** The screen point at an angle (degrees clockwise from north, in map px) and distance from a center. */
  function screenAt(center: LngLat, degrees: number, distancePx: number) {
    const c = toMapPx(center, 0)
    const rad = (degrees * Math.PI) / 180
    return map.project(fromMapPx({ x: c.x + Math.sin(rad) * distancePx, y: c.y - Math.cos(rad) * distancePx }, 0))
  }

  it('dragging the rotate handle to the right of the center sets rotation 90, as one undo step', () => {
    s().replaceAll([rectangleDrawing({ id: 'r', corners })])
    s().select('r')
    const past = s().past.length
    render(<DrawingHandles />)
    const handle = screen.getByLabelText('Rotate')
    expect(handle.className).toContain('cursor-grab')
    drag(handle, { x: 150, y: 50 })
    expect(rotationOf()).toBeCloseTo(90, 6)
    expect(s().drawings[0]).toMatchObject({ corners })
    expect(s().past).toHaveLength(past + 1)
    s().undo()
    expect(rotationOf()).toBeUndefined()
  })

  it('shows the grabbing cursor while the rotate handle is dragged', () => {
    s().replaceAll([rectangleDrawing({ id: 'r', corners })])
    s().select('r')
    render(<DrawingHandles />)
    const handle = screen.getByLabelText('Rotate')
    fireEvent.pointerDown(handle, { clientX: 50, clientY: -24, button: 0, pointerId: 1 })
    expect(screen.getByLabelText('Rotate').className).toContain('cursor-grabbing')
    fireEvent.pointerUp(handle, { pointerId: 1 })
    expect(screen.getByLabelText('Rotate').className).not.toContain('cursor-grabbing')
  })

  it('Shift snaps the angle to 15 degrees', () => {
    s().replaceAll([circleDrawing({ id: 'c', center: [31.005, 29.995], radiiM: [500, 300] })])
    s().select('c')
    render(<DrawingHandles />)
    const handle = screen.getByLabelText('Rotate')
    const to = screenAt([31.005, 29.995], 52, 0.01)
    fireEvent.pointerDown(handle, { clientX: 50, clientY: 0, button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: to.x, clientY: to.y, pointerId: 1 })
    expect(rotationOf()).toBeCloseTo(52, 6)
    fireEvent.pointerMove(handle, { clientX: to.x, clientY: to.y, shiftKey: true, pointerId: 1 })
    expect(rotationOf()).toBe(45)
    fireEvent.pointerUp(handle, { pointerId: 1 })
  })

  it('normalizes the angle to -180..180', () => {
    s().replaceAll([rectangleDrawing({ id: 'r', corners })])
    s().select('r')
    render(<DrawingHandles />)
    const to = screenAt([31.005, 29.995], -135, 0.01)
    drag(screen.getByLabelText('Rotate'), to)
    expect(rotationOf()).toBeCloseTo(-135, 6)
  })

  it('rotating text edits its style rotation', () => {
    s().replaceAll([textDrawing({ id: 't', at: [31.005, 29.995] })])
    s().select('t')
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Rotate'), { x: 0, y: 50 })
    const text = s().drawings[0] as { rotation?: number; style: { rotation: number } }
    expect(text.style.rotation).toBeCloseTo(-90, 6)
    expect(text.rotation).toBeUndefined()
  })

  it('measures the angle on the north-up map when the view has a bearing', () => {
    // Bearing 90: east points up on screen.
    const turn = (x: number, y: number, deg: number) => {
      const rad = (deg * Math.PI) / 180
      return { x: x * Math.cos(rad) - y * Math.sin(rad), y: x * Math.sin(rad) + y * Math.cos(rad) }
    }
    Object.assign(map, {
      getBearing: () => 90,
      project: ([lng, lat]: [number, number]) => turn((lng - 31) / 0.0001, (30 - lat) / 0.0001, -90),
      unproject: ([x, y]: [number, number]) => {
        const p = turn(x, y, 90)
        return { lng: 31 + p.x * 0.0001, lat: 30 - p.y * 0.0001 }
      },
    })
    s().replaceAll([rectangleDrawing({ id: 'r', corners })])
    s().select('r')
    render(<DrawingHandles />)
    expect(screen.getByLabelText('Selection frame').style.transform).toBe('rotate(-90deg)')
    // The center is at screen (50, -50); straight up from it on screen is east on the map.
    drag(screen.getByLabelText('Rotate'), { x: 50, y: -150 })
    expect(rotationOf()).toBeCloseTo(90, 6)
    expect(parseFloat(screen.getByLabelText('Selection frame').style.transform.slice('rotate('.length))).toBeCloseTo(0, 6)
  })

  it('draws the frame of a rotated shape rotated', () => {
    s().replaceAll([rectangleDrawing({ id: 'r', corners, rotation: 30 })])
    s().select('r')
    render(<DrawingHandles />)
    expect(screen.getByLabelText('Selection frame').style.transform).toBe('rotate(30deg)')
  })

  it('resizing a 90-degree rotated rectangle keeps the opposite corner in place', () => {
    const rect = rectangleDrawing({ id: 'r', corners, rotation: 90 })
    s().replaceAll([rect])
    s().select('r')
    const past = s().past.length
    render(<DrawingHandles />)
    const before = areaRing(rect)
    const from = map.project(before[2])
    const to = { x: from.x - 30, y: from.y + 20 }
    drag(screen.getByLabelText('Resize se'), to)
    const after = areaRing(s().drawings[0])
    // The dragged corner follows the pointer; the opposite (north-west) corner stays put.
    const pointer = map.unproject([to.x, to.y])
    expectNear(after[2], [pointer.lng, pointer.lat], 6)
    expectNear(after[0], before[0], 6)
    expect(rotationOf()).toBe(90)
    expect(s().past).toHaveLength(past + 1)
  })

  it('shows no rotate handle for lines, pins or several drawings', () => {
    s().replaceAll([lineDrawing({ id: 'l' }), pinDrawing({ id: 'p' }), rectangleDrawing({ id: 'r', corners })])
    s().select('l')
    render(<DrawingHandles />)
    expect(screen.queryByLabelText('Rotate')).toBeNull()
    act(() => s().select('p'))
    expect(screen.queryByLabelText('Rotate')).toBeNull()
    act(() => s().selectMany(['p', 'r']))
    expect(screen.queryByLabelText('Rotate')).toBeNull()
    act(() => s().select('r'))
    expect(screen.getByLabelText('Rotate')).toBeTruthy()
  })
})

describe('keys', () => {
  it('does not delete while typing in a text field', async () => {
    const user = userEvent.setup()
    s().replaceAll([pinDrawing({ id: 'p' })])
    s().select('p')
    render(<><input aria-label="Search" /><DrawingHandles /></>)
    await user.click(screen.getByLabelText('Search'))
    await user.keyboard('{Backspace}')
    expect(s().drawings).toHaveLength(1)
    await user.click(document.body)
    await user.keyboard('{Delete}')
    expect(s().drawings).toHaveLength(0)
  })

  it('undoes and redoes with Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z', async () => {
    const user = userEvent.setup()
    render(<DrawingHandles />)
    act(() => s().add(pinDrawing({ id: 'p' })))
    await user.keyboard('{Control>}z{/Control}')
    expect(s().drawings).toHaveLength(0)
    await user.keyboard('{Control>}y{/Control}')
    expect(s().drawings).toHaveLength(1)
    await user.keyboard('{Control>}z{/Control}')
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    expect(s().drawings).toHaveLength(1)
  })
})

describe('editing text', () => {
  it('double-clicking a text drawing edits it in place, and Esc restores it', async () => {
    const user = userEvent.setup()
    s().replaceAll([lineDrawing({ id: 'l' }), textDrawing({ id: 't', text: 'Nile' })])
    s().remove('l')
    const past = s().past.length
    render(<><DrawingHandles /><DrawingInteraction /></>)
    map.queryRenderedFeatures.mockReturnValue([{ layer: { id: 'map-maker-drawing:t:text' } }])
    act(() => { map.fire('click', 10, 10); map.fire('click', 10, 10); map.fire('dblclick', 10, 10) })
    expect(s().editingTextId).toBe('t')
    await user.keyboard('{Backspace}{Backspace}Cairo')
    expect(s().drawings[0]).toMatchObject({ text: 'NiCairo' })
    await user.keyboard('{Escape}')
    expect(s().drawings).toHaveLength(1)
    expect(s().drawings[0]).toMatchObject({ text: 'Nile' })
    expect(s().past).toHaveLength(past)
    expect(screen.queryByLabelText('Edit text')).toBeNull()
  })

  it('does not edit other drawings on double-click', () => {
    s().replaceAll([lineDrawing({ id: 'l' })])
    render(<><DrawingHandles /><DrawingInteraction /></>)
    hitDrawing('l')
    act(() => map.fire('dblclick', 10, 10))
    expect(s().editingTextId).toBeNull()
  })
})

describe('pen curves', () => {
  const points: LngLat[] = [[31, 30], [31.01, 30]]
  const curve: CurveHandles = { in: [30.999, 30], out: [31.001, 30] }
  const curvesOf = () => (s().drawings[0] as { curves: (CurveHandles | null)[] }).curves

  it('shows the two handles of each smooth point, joined to it by lines', () => {
    s().replaceAll([lineDrawing({ id: 'l', points, curves: [curve, null] })])
    s().select('l')
    const { container } = render(<DrawingHandles />)
    const out = screen.getByLabelText('Handle out 1')
    expect(parseFloat(out.style.left)).toBeCloseTo(10, 6)
    expect(screen.getByLabelText('Handle in 1')).toBeTruthy()
    expect(screen.queryByLabelText('Handle in 2')).toBeNull()
    expect(container.querySelectorAll('line')).toHaveLength(2)
  })

  it('dragging a handle mirrors the other one, as one undo step', () => {
    s().replaceAll([lineDrawing({ id: 'l', points, curves: [curve, null] })])
    s().select('l')
    const past = s().past.length
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Handle out 1'), { x: 20, y: 10 })
    const [moved] = curvesOf()
    expectNear(moved!.out, [31.002, 29.999])
    expectNear(moved!.in, mirrorHandle([31, 30], moved!.out))
    expect(s().past).toHaveLength(past + 1)
    s().undo()
    expect(curvesOf()).toEqual([curve, null])
  })

  it('Alt-dragging a handle moves only that handle', () => {
    s().replaceAll([lineDrawing({ id: 'l', points, curves: [curve, null] })])
    s().select('l')
    render(<DrawingHandles />)
    drag(screen.getByLabelText('Handle out 1'), { x: 20, y: 10 }, { altKey: true })
    const [moved] = curvesOf()
    expectNear(moved!.out, [31.002, 29.999])
    expect(moved!.in).toEqual(curve.in)
    expect(s().drawings[0]).toMatchObject({ points })
  })

  it('double-clicking a point toggles it between corner and smooth, one undo step each', () => {
    s().replaceAll([lineDrawing({ id: 'l', points })])
    s().select('l')
    const past = s().past.length
    render(<DrawingHandles />)
    fireEvent.doubleClick(screen.getByLabelText('Point 2'))
    expect(curvesOf()).toEqual([null, smoothCurves(points, false)[1]])
    expect(s().past).toHaveLength(past + 1)
    fireEvent.doubleClick(screen.getByLabelText('Point 2'))
    expect(curvesOf()).toEqual([null, null])
    expect(s().past).toHaveLength(past + 2)
    s().undo()
    expect(curvesOf()).toEqual([null, smoothCurves(points, false)[1]])
  })

  it('double-clicking a curved text point does not start editing its text', () => {
    const onDoubleClick = vi.fn()
    document.addEventListener('dblclick', onDoubleClick)
    s().replaceAll([curvedTextDrawing({ id: 'c', points })])
    s().select('c')
    render(<><DrawingHandles /><DrawingInteraction /></>)
    fireEvent.doubleClick(screen.getByLabelText('Point 1'))
    expect(curvesOf()[0]).not.toBeNull()
    expect(s().editingTextId).toBeNull()
    expect(onDoubleClick).not.toHaveBeenCalled()
    document.removeEventListener('dblclick', onDoubleClick)
  })

  it('the add-point handle keeps the curve shape, then drags the new point', () => {
    const curves = [{ in: [30.998, 30], out: [31.002, 30.004] }, { in: [31.008, 30.004], out: [31.012, 30] }] as CurveHandles[]
    s().replaceAll([lineDrawing({ id: 'l', points, curves })])
    s().select('l')
    const past = s().past.length
    render(<DrawingHandles />)
    const add = screen.getByLabelText('Add point after 1')
    expect(parseFloat(add.style.left)).toBeCloseTo(50, 3)
    expect(parseFloat(add.style.top)).toBeLessThan(-1)
    drag(add, { x: 50, y: -40 })
    const line = s().drawings[0] as { points: LngLat[]; curves: (CurveHandles | null)[] }
    expect(line.points).toHaveLength(3)
    expectNear(line.points[1], [31.005, 30.004])
    expect(line.curves[1]).not.toBeNull()
    expect(line.curves[0]!.out).not.toEqual(curves[0].out)
    expect(s().past).toHaveLength(past + 1)
  })

  it('clicking a point selects it, and Delete removes only that point, as one undo step', async () => {
    const user = userEvent.setup()
    s().replaceAll([lineDrawing({ id: 'l', points: [[31, 30], [31.01, 30], [31.02, 30]], curves: [null, curve, null] })])
    s().select('l')
    const past = s().past.length
    render(<DrawingHandles />)
    expect(screen.getByLabelText('Point 2').getAttribute('aria-pressed')).toBe('false')
    fireEvent.pointerDown(screen.getByLabelText('Point 2'), { button: 0, pointerId: 1 })
    fireEvent.pointerUp(screen.getByLabelText('Point 2'), { pointerId: 1 })
    expect(screen.getByLabelText('Point 2').getAttribute('aria-pressed')).toBe('true')
    await user.keyboard('{Delete}')
    expect(s().drawings).toHaveLength(1)
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.02, 30]], curves: [null, null] })
    expect(s().past).toHaveLength(past + 1)
    expect(screen.queryByLabelText('Point 3')).toBeNull()
    expect(screen.getByLabelText('Point 2').getAttribute('aria-pressed')).toBe('false')
    // With no point selected, Delete removes the drawing again.
    await user.keyboard('{Delete}')
    expect(s().drawings).toHaveLength(0)
  })

  it('Backspace removes the selected point too, but not while typing', async () => {
    const user = userEvent.setup()
    s().replaceAll([polygonDrawing({ id: 'a', points: [[31, 30], [31.01, 30], [31.01, 29.99], [31, 29.99]] })])
    s().select('a')
    render(<><input aria-label="Search" /><DrawingHandles /></>)
    fireEvent.pointerDown(screen.getByLabelText('Point 1'), { button: 0, pointerId: 1 })
    await user.click(screen.getByLabelText('Search'))
    await user.keyboard('{Backspace}')
    expect((s().drawings[0] as { points: unknown[] }).points).toHaveLength(4)
    await user.click(document.body)
    await user.keyboard('{Backspace}')
    expect(s().drawings).toHaveLength(1)
    expect((s().drawings[0] as { points: unknown[] }).points).toEqual([[31.01, 30], [31.01, 29.99], [31, 29.99]])
  })

  it('pressing the map clears the selected point', async () => {
    const user = userEvent.setup()
    s().replaceAll([lineDrawing({ id: 'l', points: [[31, 30], [31.01, 30], [31.02, 30]] })])
    s().select('l')
    render(<DrawingHandles />)
    fireEvent.pointerDown(screen.getByLabelText('Point 2'), { button: 0, pointerId: 1 })
    hitDrawing('l')
    act(() => { map.fire('mousedown', 10, 0); map.fire('mouseup', 10, 0) })
    expect(screen.getByLabelText('Point 2').getAttribute('aria-pressed')).toBe('false')
    await user.keyboard('{Delete}')
    expect(s().drawings).toHaveLength(0)
  })

  it('routes keep their plain stop handles', async () => {
    const user = userEvent.setup()
    s().replaceAll([routeDrawing({ id: 'r', stops: [[31, 30], [31.01, 30], [31.02, 30]] })])
    s().select('r')
    render(<DrawingHandles />)
    fireEvent.pointerDown(screen.getByLabelText('Point 2'), { button: 0, pointerId: 1 })
    fireEvent.doubleClick(screen.getByLabelText('Point 2'))
    expect(s().drawings[0]).not.toHaveProperty('curves')
    expect(screen.getByLabelText('Point 2').getAttribute('aria-pressed')).toBeNull()
    await user.keyboard('{Delete}')
    expect(s().drawings).toHaveLength(0)
  })
})

let frames: FrameRequestCallback[] = []
function stubFrames() {
  frames = []
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => frames.push(fn))
  vi.stubGlobal('cancelAnimationFrame', () => { frames = [] })
}
function runFrame() {
  const pending = frames
  frames = []
  act(() => pending.forEach((fn) => fn(0)))
}

describe('hover cursor', () => {
  it('shows move over a drawing and resets when leaving it', () => {
    stubFrames()
    s().replaceAll([lineDrawing({ id: 'l' })])
    render(<DrawingHandles />)
    const canvas = map.getCanvas()
    hitDrawing('l')
    act(() => map.fire('mousemove', 10, 10))
    runFrame()
    expect(canvas.style.cursor).toBe('move')
    map.queryRenderedFeatures.mockReturnValue([])
    act(() => map.fire('mousemove', 300, 300))
    runFrame()
    expect(canvas.style.cursor).toBe('')
    vi.unstubAllGlobals()
  })

  it('resets the cursor when the tool is no longer Select', () => {
    stubFrames()
    s().replaceAll([lineDrawing({ id: 'l' })])
    render(<DrawingHandles />)
    hitDrawing('l')
    act(() => map.fire('mousemove', 10, 10))
    runFrame()
    expect(map.getCanvas().style.cursor).toBe('move')
    act(() => s().setTool('line'))
    expect(map.getCanvas().style.cursor).toBe('')
    vi.unstubAllGlobals()
  })
})

describe('spotlight radius handle', () => {
  it('drags the east radius handle to resize radiusM in one undo step, clamped to >= 10 m', () => {
    const spot = pinDrawing({
      id: 'sp',
      at: [31, 30],
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.spotlight, radiusM: 500 } },
    })
    s().replaceAll([spot])
    s().select('sp')
    const past = s().past.length
    render(<DrawingHandles />)

    const handle = screen.getByRole('button', { name: 'Spotlight radius' })
    const startX = parseFloat((handle as HTMLElement).style.left)
    expect(startX).toBeGreaterThan(0)

    // Drag 50 px east from the east ring point.
    fireEvent.pointerDown(handle, { clientX: startX, clientY: 0, button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: startX + 25, clientY: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: startX + 50, clientY: 0, pointerId: 1 })
    fireEvent.pointerUp(handle, { clientX: startX + 50, clientY: 0, pointerId: 1 })

    const updated = (s().drawings[0] as PinDrawing).style.marker
    expect(updated?.design).toBe('spotlight')
    if (updated?.design === 'spotlight') {
      expect(updated.radiusM).toBeGreaterThan(900)
    }
    expect(s().past).toHaveLength(past + 1)

    // One undo restores the original 500 m radius.
    act(() => s().undo())
    const restored = (s().drawings[0] as PinDrawing).style.marker
    expect(restored?.design === 'spotlight' && restored.radiusM).toBe(500)

    // Dragging onto the center clamps to at least 10 m.
    fireEvent.pointerDown(handle, { clientX: startX, clientY: 0, button: 0, pointerId: 2 })
    fireEvent.pointerMove(handle, { clientX: 0, clientY: 0, pointerId: 2 })
    fireEvent.pointerUp(handle, { clientX: 0, clientY: 0, pointerId: 2 })
    const clamped = (s().drawings[0] as PinDrawing).style.marker
    expect(clamped?.design === 'spotlight' && clamped.radiusM).toBe(10)

    // M7: dragging past the Radius slider max (10,000 m) clamps to 10,000 m
    const farEast = map.project([31.5, 30]) // ~48 km east
    drag(screen.getByRole('button', { name: 'Spotlight radius' }), farEast)
    const maxClamped = (s().drawings[0] as PinDrawing).style.marker
    expect(maxClamped?.design === 'spotlight' && maxClamped.radiusM).toBe(10000)
  })
})

describe('pulse callout card handle', () => {
  it('drags the Callout card handle to update cardOffset in one undo step', () => {
    const callout = pinDrawing({
      id: 'pc',
      at: [31, 30],
      label: 'Hello',
      style: { ...DEFAULT_PIN_STYLE, size: 2, marker: MARKER_DEFAULTS.pulseCallout },
    })
    s().replaceAll([callout])
    s().select('pc')
    const past = s().past.length
    render(<DrawingHandles detailScale={2} />)

    const handle = screen.getByRole('button', { name: 'Callout card' })
    const startX = parseFloat((handle as HTMLElement).style.left)
    const startY = parseFloat((handle as HTMLElement).style.top)
    expect(startX).toBeGreaterThan(0)
    expect(startY).toBeLessThan(0)

    // Drag to (-100, -60) screen px from the dot at (0, 0); size = 2 => logical (-50, -30)
    fireEvent.pointerDown(handle, { clientX: startX, clientY: startY, button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: -50, clientY: -30, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: -100, clientY: -60, pointerId: 1 })
    fireEvent.pointerUp(handle, { clientX: -100, clientY: -60, pointerId: 1 })

    const updated = (s().drawings[0] as PinDrawing).style.marker
    expect(updated?.design).toBe('pulseCallout')
    if (updated?.design === 'pulseCallout') {
      expect(updated.cardOffset).toEqual({ x: -50, y: -30 })
    }
    expect(s().past).toHaveLength(past + 1)

    act(() => s().undo())
    const restored = (s().drawings[0] as PinDrawing).style.marker
    expect(restored?.design === 'pulseCallout' && restored.cardOffset).toEqual(MARKER_DEFAULTS.pulseCallout.cardOffset)
  })
})
