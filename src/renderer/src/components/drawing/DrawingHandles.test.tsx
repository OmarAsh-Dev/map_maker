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
import { lineDrawing, pinDrawing, polygonDrawing, rectangleDrawing, routeDrawing, curvedTextDrawing, textDrawing } from '../../lib/drawings/testFactories'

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
    expect(s().drawings[0]).toMatchObject({ corners: [[31, 30], [31.02, 29.985]] })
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
