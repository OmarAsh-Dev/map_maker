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
    expect(s().drawings[0]).toMatchObject({ at: [31.01, 30] })
    expect(map.dragPan.disable).toHaveBeenCalled()
    expect(map.dragPan.enable).toHaveBeenCalled()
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
    expect(map.dragPan.enable).toHaveBeenCalled()
    act(() => map.fire('mousemove', 300, 0))
    expect(s().drawings[0]).toMatchObject({ at: [31.01, 30] })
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
