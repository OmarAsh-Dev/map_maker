// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AREA_STYLE, DEFAULT_STROKE_STYLE } from '../../lib/drawings/model'
import { pinDrawing } from '../../lib/drawings/testFactories'
import DrawingInteraction from './DrawingInteraction'
import { fakeInteractionMap } from './testMap'
import type { FakeInteractionMap } from './testMap'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'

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
  useExportStore.setState({ mapInstance: null, cropMode: false })
})

function setup(tool: Parameters<ReturnType<typeof s>['setTool']>[0]) {
  act(() => s().setTool(tool))
  render(<DrawingInteraction />)
}

function click(x: number, y: number, modifiers = {}) {
  map.fire('mousedown', x, y, modifiers)
  map.fire('mouseup', x, y, modifiers)
  map.fire('click', x, y, modifiers)
}

describe('DrawingInteraction', () => {
  it('pulls mirrored pen handles and keeps a plain click sharp', () => {
    setup('line')
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 20, 0, { buttons: 1 })
      map.fire('mouseup', 20, 0)
      map.fire('mousedown', 100, 0)
      map.fire('mouseup', 100, 0)
      map.fire('dblclick', 100, 0)
    })
    const line = s().drawings[0]
    if (line?.kind !== 'line') throw new Error('Expected a line')
    expect(line.curves).toMatchObject([{ out: [31.002, 30] }, null])
    expect(line.curves?.[0]?.in[0]).toBeCloseTo(30.998, 9)
    expect(line.curves?.[0]?.in[1]).toBeCloseTo(30, 9)
    expect(s().past).toHaveLength(1)
    expect(map.dragPan.disable).toHaveBeenCalled()
  })

  it('preserves the incoming handle when Alt breaks symmetry on curved text', async () => {
    const user = userEvent.setup()
    setup('curvedText')
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 20, 0, { buttons: 1 })
      map.fire('mousemove', 40, 0, { buttons: 1, altKey: true })
      map.fire('mouseup', 40, 0)
      map.fire('mousemove', 100, 50)
    })
    const path = map.getSource('map-maker-draft:draft')?.data.features[0] as { geometry: { coordinates: unknown[] } }
    expect(path.geometry.coordinates.length).toBeGreaterThan(2)
    act(() => click(100, 50))
    await user.keyboard('{Enter}')
    await user.type(screen.getByLabelText('New text'), 'Nile{Enter}')
    const text = s().drawings[0]
    if (text?.kind !== 'curvedText') throw new Error('Expected curved text')
    expect(text.curves?.[0]?.in[0]).toBeCloseTo(30.998, 9)
    expect(text.curves?.[0]?.out).toEqual([31.004, 30])
  })

  it('locks Shift segments to the nearest 45 degrees in map pixels', async () => {
    const user = userEvent.setup()
    setup('line')
    act(() => { click(0, 0); click(100, 10, { shiftKey: true }) })
    await user.keyboard('{Enter}')
    const line = s().drawings[0]
    if (line.kind !== 'line') throw new Error('Expected a line')
    expect(line.points[1][1]).toBeCloseTo(30, 9)
    expect(line.curves).toBeUndefined()
  })

  it.each([false, true])('snaps hover and placement within 8 px unless Alt (alt=%s)', async (altKey) => {
    const user = userEvent.setup()
    s().replaceAll([pinDrawing({ at: [31.005, 30] })])
    setup('line')
    act(() => { click(0, 0); map.fire('mousemove', 55, 3, { altKey }) })
    expect(!!map.getLayer('map-maker-draft:snap')).toBe(!altKey)
    act(() => click(55, 3, { altKey }))
    await user.keyboard('{Enter}')
    const line = s().drawings[0]
    if (line.kind !== 'line') throw new Error('Expected a line')
    expect(line.points[1][0]).toBeCloseTo(altKey ? 31.0055 : 31.005, 9)
    expect(line.points[1][1]).toBeCloseTo(altKey ? 29.9997 : 30, 9)
    expect(map.getLayer('map-maker-draft:snap')).toBeUndefined()
  })

  it.each([false, true])('snaps both rectangle corners at double detail unless Ctrl (ctrl=%s)', (ctrlKey) => {
    s().replaceAll([pinDrawing({ at: [31, 30] }), pinDrawing({ at: [31.01, 29.99] })])
    s().setTool('rectangle')
    render(<DrawingInteraction detailScale={2} />)
    act(() => {
      map.fire('mousedown', 12, 0, { ctrlKey })
      map.fire('mousemove', 88, 100, { ctrlKey })
      map.fire('mouseup', 88, 100, { ctrlKey })
    })
    expect(s().drawings[0]).toMatchObject({
      corners: ctrlKey ? [[31.0012, 30], [31.0088, 29.99]] : [[31, 30], [31.01, 29.99]],
    })
  })

  it('previews a line with its last stroke and arrow and updates the same source until Esc', async () => {
    const user = userEvent.setup()
    const addImage = vi.fn()
    Object.assign(map, { hasImage: () => false, addImage })
    const line = { ...DEFAULT_STROKE_STYLE, color: '#00ff00', width: 6, dash: 'dashed' as const, arrow: true }
    useDrawingStore.setState({ lastStyles: { line } })
    setup('line')
    act(() => { click(0, 0); map.fire('mousemove', 50, 0) })
    expect(map.getStyle().layers).toMatchObject([
      { type: 'line', paint: { 'line-color': '#00ff00', 'line-width': 6, 'line-dasharray': [2, 2] } },
      { type: 'symbol', layout: { 'icon-image': 'map-maker-arrow' } },
    ])
    expect(addImage).toHaveBeenCalled()
    expect(map.getStyle().layers.every((l) => l.id.startsWith('map-maker-draft:'))).toBe(true)
    const source = map.getSource('map-maker-draft:draft')
    act(() => map.fire('mousemove', 100, 0))
    expect(source?.data.features[0]).toMatchObject({ geometry: { coordinates: [[31, 30], [31.01, 30]] } })
    expect(map.addLayer).toHaveBeenCalledTimes(2)
    await user.keyboard('{Escape}')
    expect(map.getStyle().layers).toEqual([])
    expect(map.getStyle().sources).toEqual({})
  })

  it('previews a scaled polygon edge before the third point gives it a fill', () => {
    act(() => s().setTool('polygon'))
    render(<DrawingInteraction detailScale={2} />)
    act(() => { click(0, 0); map.fire('mousemove', 100, 0) })
    const source = map.getSource('map-maker-draft:draft')
    expect(source?.data.features).toMatchObject([{ geometry: { type: 'LineString' } }])
    expect(map.getStyle().layers).toMatchObject([
      { type: 'fill' }, { type: 'line', paint: { 'line-width': DEFAULT_AREA_STYLE.strokeWidth * 2 } },
    ])
    act(() => { click(100, 0); map.fire('mousemove', 100, 100) })
    expect(source?.data.features).toMatchObject([{ geometry: { type: 'Polygon' } }])
  })

  it.each(['rectangle', 'circle'] as const)('previews %s fill and stroke during a drag', (tool) => {
    const style = { ...DEFAULT_AREA_STYLE, fillColor: '#123456', strokeWidth: 5 }
    useDrawingStore.setState({ lastStyles: { [tool]: style } })
    setup(tool)
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 80, 50) })
    expect(map.getStyle().layers).toMatchObject([
      { type: 'fill', paint: { 'fill-color': '#123456' } },
      { type: 'line', paint: { 'line-width': 5 } },
    ])
  })

  it.each(['line', 'route', 'polygon', 'curvedText'] as const)('guides an invisible %s path with vertex dots', (tool) => {
    useDrawingStore.setState({ lastStyles: {
      line: { ...DEFAULT_STROKE_STYLE, width: 0 },
      route: { ...DEFAULT_STROKE_STYLE, opacity: 0 },
      polygon: { ...DEFAULT_AREA_STYLE, strokeWidth: 0 },
    } })
    setup(tool)
    act(() => { click(0, 0); map.fire('mousemove', 50, 0) })
    expect(map.getLayer('map-maker-draft:guide')).toMatchObject({
      type: 'line', paint: { 'line-width': 1, 'line-color': '#0284c7', 'line-dasharray': [2, 2] },
    })
    expect(map.getStyle().layers).toContainEqual(expect.objectContaining({ type: 'circle' }))
    expect(map.getSource('map-maker-draft:draft')?.data.features).toContainEqual(
      expect.objectContaining({ geometry: { type: 'LineString', coordinates: [[31, 30], [31.005, 30]] } }),
    )
  })

  it('draws a line by clicks and Enter, as one undo step', async () => {
    const user = userEvent.setup()
    setup('line')
    act(() => { click(0, 0); click(100, 100) })
    await user.keyboard('{Enter}')
    expect(s().drawings).toHaveLength(1)
    expect(s().drawings[0]).toMatchObject({ kind: 'line', name: 'Line 1', points: [[31, 30], [31.01, 29.99]] })
    expect(s().tool).toBe('line')
    s().undo()
    expect(s().drawings).toHaveLength(0)
  })

  it('shows the draft while drawing and clears it when the line is finished', async () => {
    const user = userEvent.setup()
    setup('line')
    act(() => { click(0, 0); click(100, 100) })
    expect(map.getSource('map-maker-draft:draft')?.data.features.length).toBeGreaterThan(0)
    await user.keyboard('{Enter}')
    expect(map.getSource('map-maker-draft:draft')).toBeUndefined()
  })

  it('finishes a route by clicking its last stop again', () => {
    setup('route')
    act(() => { click(0, 0); click(100, 0); click(101, 1) })
    expect(s().drawings).toHaveLength(1)
    expect(s().drawings[0]).toMatchObject({ kind: 'route', stops: [[31, 30], [31.01, 30]] })
  })

  it('a double-click finishes once and starts nothing new', () => {
    setup('line')
    act(() => {
      click(0, 0)
      click(100, 0)
      click(100, 0)
      map.fire('dblclick', 100, 0)
      map.fire('mousemove', 200, 0)
    })
    expect(s().drawings).toHaveLength(1)
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.01, 30]] })
    expect(map.getSource('map-maker-draft:draft')).toBeUndefined()
  })

  it('shows how to finish while drawing', () => {
    setup('line')
    expect(screen.queryByRole('status')).toBeNull()
    act(() => { click(0, 0) })
    expect(screen.getByRole('status').textContent)
      .toBe('Double-click or click the last point to finish · Enter finishes · Esc cancels · Backspace removes the last point')
    act(() => { click(100, 0); click(100, 0) })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('draws curved text: curve, then words', async () => {
    const user = userEvent.setup()
    setup('curvedText')
    act(() => { click(0, 0); click(100, 0); click(200, 100); click(200, 100) })
    expect(s().drawings).toHaveLength(0)
    await user.type(screen.getByLabelText('New text'), 'Saudi Arabia{Enter}')
    expect(s().drawings[0]).toMatchObject({
      kind: 'curvedText', name: 'Curved text 1', text: 'Saudi Arabia', points: [[31, 30], [31.01, 30], [31.02, 29.99]],
    })
    s().undo()
    expect(s().drawings).toHaveLength(0)
  })

  it('cancels curved text with empty words', async () => {
    const user = userEvent.setup()
    setup('curvedText')
    act(() => { click(0, 0); click(100, 0) })
    await user.keyboard('{Enter}')
    await user.type(screen.getByLabelText('New text'), '{Enter}')
    expect(s().drawings).toHaveLength(0)
    expect(screen.queryByLabelText('New text')).toBeNull()
  })

  it('finishes a line on double-click without a duplicate end point', () => {
    setup('line')
    act(() => {
      click(0, 0)
      click(50, 0)
      click(50, 0)
      map.fire('dblclick', 50, 0)
    })
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.005, 30]] })
  })

  it('removes the last point with Backspace and cancels with Escape', async () => {
    const user = userEvent.setup()
    setup('line')
    act(() => { click(0, 0); click(10, 0); click(20, 0) })
    await user.keyboard('{Backspace}{Enter}')
    expect(s().drawings[0]).toMatchObject({ points: [[31, 30], [31.001, 30]] })
    act(() => { click(0, 0); click(10, 0) })
    await user.keyboard('{Escape}')
    expect(s().drawings).toHaveLength(1)
  })

  it('closes a curved polygon on its first point and preserves its handles', () => {
    setup('polygon')
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 20, 0, { buttons: 1 })
      fireEvent.mouseUp(window)
      map.fire('mousemove', 100, 0)
      click(100, 0)
      click(100, 100)
      map.fire('mousemove', 3, 2)
    })
    expect(map.getLayer('map-maker-draft:snap')).toBeDefined()
    act(() => click(3, 2))
    expect(s().drawings[0]).toMatchObject({
      kind: 'polygon', curves: [{ out: [31.002, 30] }, null, null],
    })
    expect(map.getStyle().layers).toEqual([])
  })

  it('closes a polygon by clicking the first point', () => {
    setup('polygon')
    act(() => {
      click(0, 0)
      click(100, 0)
      click(100, 100)
      click(3, 2)
    })
    expect(s().drawings[0]).toMatchObject({ kind: 'polygon', name: 'Area 1' })
    expect((s().drawings[0] as { points: unknown[] }).points).toHaveLength(3)
  })

  it('places a pin with one click', () => {
    setup('pin')
    act(() => map.fire('click', 10, 20))
    expect(s().drawings[0]).toMatchObject({ kind: 'pin', name: 'Pin 1', at: [31.001, 29.998] })
  })

  it('places text with Enter and discards empty text', async () => {
    const user = userEvent.setup()
    setup('text')
    act(() => map.fire('click', 10, 20))
    await user.type(screen.getByLabelText('New text'), 'Nile{Enter}')
    expect(s().drawings[0]).toMatchObject({ kind: 'text', text: 'Nile', at: [31.001, 29.998] })
    act(() => map.fire('click', 30, 30))
    await user.type(screen.getByLabelText('New text'), '{Enter}')
    expect(s().drawings).toHaveLength(1)
    expect(screen.queryByLabelText('New text')).toBeNull()
  })

  it('positions the text box in screen pixels at higher detail levels', () => {
    act(() => s().setTool('text'))
    render(<DrawingInteraction detailScale={2} />)
    act(() => map.fire('click', 100, 40))
    const box = screen.getByLabelText('New text') as HTMLTextAreaElement
    expect(box.style.left).toBe('50px')
    expect(box.style.top).toBe('20px')
  })

  it('drags a rectangle, with Shift making a square', () => {
    setup('rectangle')
    expect(map.dragPan.disable).toHaveBeenCalled()
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 100, 50, { shiftKey: true })
      map.fire('mouseup', 100, 50, { shiftKey: true })
    })
    expect(s().drawings[0]).toMatchObject({ kind: 'rectangle', corners: [[31, 30], [31.01, 29.99]] })
  })

  it('drags a circle with radii in metres', () => {
    setup('circle')
    act(() => {
      map.fire('mousedown', 0, 0)
      map.fire('mousemove', 100, 100)
      map.fire('mouseup', 100, 100)
    })
    const circle = s().drawings[0] as { kind: string; radiiM: [number, number] }
    expect(circle.kind).toBe('circle')
    expect(circle.radiiM[0]).toBeGreaterThan(400)
  })

  it('finishes a shape when the mouse is released off the map', () => {
    setup('rectangle')
    act(() => { map.fire('mousedown', 0, 0); map.fire('mousemove', 100, 50) })
    act(() => { fireEvent.mouseUp(window) })
    expect(s().drawings[0]).toMatchObject({ kind: 'rectangle', corners: [[31, 30], [31.01, 29.995]] })
    act(() => { map.fire('mousemove', 200, 200) })
    expect(s().drawings).toHaveLength(1)
  })

  it('ignores tiny accidental drags', () => {
    setup('rectangle')
    act(() => { map.fire('mousedown', 0, 0); map.fire('mouseup', 1, 1) })
    expect(s().drawings).toHaveLength(0)
  })

  it('places route stops on click only and snaps without creating handles', async () => {
    const user = userEvent.setup()
    s().replaceAll([pinDrawing({ at: [31.01, 30] })])
    setup('route')
    act(() => {
      map.fire('mousedown', 30, 0)
      map.fire('mousemove', 50, 20, { buttons: 1 })
      map.fire('mouseup', 50, 20)
      click(0, 0)
      click(95, 2)
    })
    await user.keyboard('{Enter}')
    expect(s().drawings[0]).toMatchObject({ kind: 'route', stops: [[31, 30], [31.01, 30]] })
    expect(s().drawings[0]).not.toHaveProperty('curves')
  })

  it('routes stops on Enter and keeps straight legs when there are no roads', async () => {
    const user = userEvent.setup()
    setup('route')
    act(() => { map.fire('click', 0, 0); map.fire('click', 100, 0) })
    await user.keyboard('{Enter}')
    expect(s().drawings[0]).toMatchObject({ kind: 'route', name: 'Route 1', stops: [[31, 30], [31.01, 30]], legs: [{ routed: false }] })
  })

  it('puts route stops clicked beside a road onto it', async () => {
    const user = userEvent.setup()
    map.querySourceFeatures.mockReturnValue([{
      properties: { class: 'primary' },
      geometry: { type: 'LineString', coordinates: [[31, 30], [31.02, 30]] },
    }] as never)
    setup('route')
    act(() => { map.fire('click', 10, 2); map.fire('click', 150, -3) })
    await user.keyboard('{Enter}')
    const route = s().drawings[0] as { stops: [number, number][]; legs: unknown[] }
    expect(route.legs).toEqual([{ routed: true }])
    expect(route.stops.map(([, lat]) => lat)).toEqual([30, 30])
  })

  it('turns off double-click zoom while drawing and restores it on Select', () => {
    setup('line')
    expect(map.doubleClickZoom.disable).toHaveBeenCalled()
    act(() => s().setTool('select'))
    expect(map.doubleClickZoom.enable).toHaveBeenCalled()
  })

  it('leaves crop mode when a drawing tool is picked, and the reverse', () => {
    render(<DrawingInteraction />)
    act(() => useExportStore.getState().setCropMode(true))
    act(() => s().setTool('pin'))
    expect(useExportStore.getState().cropMode).toBe(false)
    act(() => useExportStore.getState().setCropMode(true))
    expect(s().tool).toBe('select')
  })

  it('uses the last style picked for that kind', () => {
    setup('pin')
    act(() => map.fire('click', 0, 0))
    act(() => s().update(s().drawings[0].id, { style: { ...(s().drawings[0].style as object), color: '#00ff00' } as never }))
    act(() => map.fire('click', 10, 0))
    expect(s().drawings[0]).toMatchObject({ name: 'Pin 2', style: { color: '#00ff00' } })
    fireEvent.keyDown(window, { key: 'Escape' })
  })
})
