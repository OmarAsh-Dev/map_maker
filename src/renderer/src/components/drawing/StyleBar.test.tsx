// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StyleBar from './StyleBar'
import DrawingHandles from './DrawingHandles'
import { fakeInteractionMap } from './testMap'
import type { FakeInteractionMap } from './testMap'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { toMapPx } from '../../lib/drawings/mapSpace'
import type { Drawing, PinDrawing } from '../../lib/drawings/model'
import { DEFAULT_PIN_STYLE } from '../../lib/drawings/model'
import { curvedTextDrawing, lineDrawing, pinDrawing, polygonDrawing, rectangleDrawing, routeDrawing, textDrawing } from '../../lib/drawings/testFactories'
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

/** Fake-map pixels: 1 px = 0.0001° from (31, 30), y down. */
const at = (x: number, y: number): [number, number] => [31 + x * 0.0001, 30 - y * 0.0001]

function load(drawings: Drawing[], selected = drawings.map((d) => d.id)) {
  act(() => {
    s().replaceAll(drawings)
    s().selectMany(selected)
  })
}

const bar = () => screen.getByRole('toolbar', { name: 'Style bar' })

describe('StyleBar', () => {
  it('shows line controls above a selected line and changes its color in one undo step', () => {
    load([lineDrawing({ id: 'l', points: [at(100, 200), at(300, 250)] })])
    render(<StyleBar />)
    for (const label of ['Color', 'Width', 'Dashes', 'Opacity', 'Arrowhead', 'More style options']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
    expect(screen.queryByLabelText('Fill color')).toBeNull()
    expect(parseFloat(bar().style.top)).toBeLessThan(200)

    const color = screen.getByLabelText('Color')
    fireEvent.focus(color)
    fireEvent.change(color, { target: { value: '#00ff00' } })
    fireEvent.change(color, { target: { value: '#0000ff' } })
    expect(s().drawings[0]).toMatchObject({ style: { color: '#0000ff' } })
    act(() => s().undo())
    expect(s().drawings[0]).toMatchObject({ style: { color: '#e11d48' } })
  })

  it('leaves room above a lone rectangle for its rotate handle', () => {
    load([rectangleDrawing({ id: 'r', corners: [at(100, 200), at(300, 300)] })])
    render(<StyleBar />)
    // The rotate handle sits 24 px above the shape's top (y 200); the bar must clear it.
    expect(parseFloat(bar().style.top)).toBeLessThan(200 - 24 - 12 - 12 + 0.01)
  })

  it('sits below the selection when it is near the top of the map', () => {
    load([lineDrawing({ id: 'l', points: [at(100, 20), at(300, 80)] })])
    render(<StyleBar />)
    expect(parseFloat(bar().style.top)).toBeGreaterThan(80)
  })

  it('follows the map when it moves', () => {
    load([pinDrawing({ id: 'p', at: at(100, 200) })])
    render(<StyleBar />)
    const before = bar().style.top
    const project = map.project
    map.project = ([lng, lat]) => ({ ...project([lng, lat]), y: project([lng, lat]).y + 50 })
    act(() => map.fire('move'))
    expect(parseFloat(bar().style.top)).toBeCloseTo(parseFloat(before) + 50)
  })

  it('shows area, text and pin controls', () => {
    load([polygonDrawing({ id: 'a', points: [at(0, 100), at(50, 100), at(50, 150)] })])
    const { unmount } = render(<StyleBar />)
    for (const label of ['Fill color', 'Fill opacity', 'Stroke color', 'Stroke width', 'Dashes', 'Smooth']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
    unmount()
    load([textDrawing({ id: 't', at: at(10, 100) })])
    render(<StyleBar />)
    for (const label of ['Color', 'Size', 'Weight', 'Halo width']) expect(screen.getByLabelText(label)).toBeTruthy()
    expect(screen.queryByLabelText('Smooth')).toBeNull()
    cleanup()
    load([pinDrawing({ id: 'p', at: at(10, 100) })])
    render(<StyleBar />)
    for (const label of ['Shape', 'Color', 'Size']) expect(screen.getByLabelText(label)).toBeTruthy()
  })

  it('switches marker design from the StyleBar in one undo step and shows Opacity for designed markers', async () => {
    const user = userEvent.setup()
    load([pinDrawing({ id: 'p', at: at(10, 100), label: 'Spot', style: { ...DEFAULT_PIN_STYLE, color: '#123456' } })])
    render(<StyleBar />)

    const design = screen.getByLabelText('Design') as HTMLSelectElement
    expect(design.value).toBe('classic')
    expect(screen.queryByLabelText('Opacity')).toBeNull()

    await user.selectOptions(design, 'Icon badge')
    const updated = s().drawings[0] as PinDrawing
    expect(updated.style.marker?.design).toBe('iconBadge')
    expect(updated.style.color).toBe('#123456')
    expect(screen.getByLabelText('Opacity')).toBeTruthy()
    expect(screen.queryByLabelText('Shape')).toBeNull()

    act(() => s().undo())
    expect((s().drawings[0] as PinDrawing).style.marker).toBeNull()

    // Several designed markers share Color, Opacity and Size.
    load([
      pinDrawing({ id: 'a', at: at(10, 100), style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot } }),
      pinDrawing({ id: 'b', at: at(80, 120), style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconBadge } }),
    ])
    expect(screen.getByLabelText('Color')).toBeTruthy()
    expect(screen.getByLabelText('Opacity')).toBeTruthy()
    expect(screen.getByLabelText('Size')).toBeTruthy()
  })

  it('offers Smooth for lines and curved text with 3+ points, never for routes', async () => {
    const user = userEvent.setup()
    load([lineDrawing({ id: 'l', points: [at(0, 100), at(50, 150)] })])
    const { unmount } = render(<StyleBar />)
    expect(screen.queryByLabelText('Smooth')).toBeNull()
    unmount()
    load([routeDrawing({ id: 'r', stops: [at(0, 100), at(50, 150), at(80, 100)] })])
    render(<StyleBar />)
    expect(screen.queryByLabelText('Smooth')).toBeNull()
    cleanup()
    load([curvedTextDrawing({ id: 'c', points: [at(0, 100), at(50, 150), at(80, 100)] })])
    render(<StyleBar />)
    await user.click(screen.getByLabelText('Smooth'))
    expect((s().drawings[0] as Extract<Drawing, { kind: 'curvedText' }>).curves).toHaveLength(3)
    act(() => s().undo())
    expect((s().drawings[0] as Extract<Drawing, { kind: 'curvedText' }>).curves).toBeUndefined()
  })

  it('aligns three selected pins left in one undo step', async () => {
    const user = userEvent.setup()
    load([
      pinDrawing({ id: 'a', at: at(100, 100) }),
      pinDrawing({ id: 'b', at: at(200, 150) }),
      pinDrawing({ id: 'c', at: at(300, 200) }),
    ])
    render(<StyleBar />)
    expect(screen.getByText('3 selected')).toBeTruthy()
    expect(screen.getByLabelText('Distribute horizontally')).toBeTruthy()
    await user.click(screen.getByLabelText('Align left'))
    for (const pin of s().drawings) expect((pin as Extract<Drawing, { kind: 'pin' }>).at[0]).toBeCloseTo(at(100, 0)[0], 9)
    act(() => s().undo())
    expect(s().drawings.map((d) => (d as Extract<Drawing, { kind: 'pin' }>).at[0])).toEqual([at(100, 0)[0], at(200, 0)[0], at(300, 0)[0]])
  })

  it('shows shared fields for several and duplicates them', async () => {
    const user = userEvent.setup()
    load([lineDrawing({ id: 'l', points: [at(0, 100), at(50, 150)] }), pinDrawing({ id: 'p', at: at(80, 120) })])
    render(<StyleBar />)
    expect(screen.queryByLabelText('Distribute horizontally')).toBeNull()
    expect(screen.queryByLabelText('Width')).toBeNull()
    const color = screen.getByLabelText('Color')
    fireEvent.focus(color)
    fireEvent.change(color, { target: { value: '#00ff00' } })
    expect(s().drawings.map((d) => (d.style as { color: string }).color)).toEqual(['#00ff00', '#00ff00'])
    await user.click(screen.getByRole('button', { name: 'Duplicate' }))
    expect(s().drawings).toHaveLength(4)
    expect(s().selectedIds).toHaveLength(2)
  })

  it('offers one Size only when every selected drawing measures size the same way', () => {
    load([textDrawing({ id: 't', at: at(10, 100) }), pinDrawing({ id: 'p', at: at(80, 120) })])
    const { unmount } = render(<StyleBar />)
    expect(screen.queryByLabelText('Size')).toBeNull()
    unmount()
    load([pinDrawing({ id: 'a', at: at(10, 100) }), pinDrawing({ id: 'b', at: at(80, 120) })])
    render(<StyleBar />)
    expect(screen.getByLabelText('Size').getAttribute('max')).toBe('4')
  })

  it('duplicates 16 screen px away at a higher detail level', async () => {
    const user = userEvent.setup()
    load([pinDrawing({ id: 'a', at: at(100, 100) }), pinDrawing({ id: 'b', at: at(200, 150) })])
    render(<StyleBar detailScale={2} />)
    await user.click(screen.getByRole('button', { name: 'Duplicate' }))
    const copy = toMapPx((s().drawings[0] as Extract<Drawing, { kind: 'pin' }>).at, map.getZoom())
    const original = toMapPx(at(100, 100), map.getZoom())
    expect(copy.x - original.x).toBeCloseTo(32, 6)
    expect(copy.y - original.y).toBeCloseTo(32, 6)
  })

  it('typing a width does not nudge or delete the drawing', async () => {
    const user = userEvent.setup()
    const points = [at(100, 200), at(300, 250)]
    load([lineDrawing({ id: 'l', points })])
    render(<><DrawingHandles /><StyleBar /></>)
    const width = screen.getByLabelText('Width')
    await user.click(width)
    await user.keyboard('{Backspace}9')
    expect(s().drawings[0]).toMatchObject({ style: { width: 9 } })
    await user.keyboard('{ArrowLeft}{ArrowRight}{Delete}{Backspace}')
    expect(s().drawings).toHaveLength(1)
    expect(s().drawings[0]).toMatchObject({ points })
    act(() => s().undo())
    expect(s().drawings[0]).toMatchObject({ style: { width: 3 } })
  })

  it('⋯ opens the Draw tab', async () => {
    const user = userEvent.setup()
    const panel = document.createElement('div')
    panel.id = 'drawing-style'
    panel.scrollIntoView = vi.fn()
    document.body.appendChild(panel)
    load([lineDrawing({ id: 'l', points: [at(100, 200), at(300, 250)] })])
    act(() => s().setSidebarTab('style'))
    render(<StyleBar />)
    await user.click(screen.getByLabelText('More style options'))
    expect(s().sidebarTab).toBe('draw')
    expect(panel.scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
    panel.remove()
  })

  it('hides while dragging, in crop mode, while editing text, with another tool, or without a selection', () => {
    load([lineDrawing({ id: 'l', points: [at(100, 200), at(300, 250)] })])
    render(<StyleBar />)
    expect(screen.queryByRole('toolbar')).toBeTruthy()
    act(() => s().setDragging(true))
    expect(screen.queryByRole('toolbar')).toBeNull()
    act(() => s().setDragging(false))
    expect(screen.queryByRole('toolbar')).toBeTruthy()
    act(() => useExportStore.setState({ cropMode: true }))
    expect(screen.queryByRole('toolbar')).toBeNull()
    act(() => useExportStore.setState({ cropMode: false }))
    expect(screen.queryByRole('toolbar')).toBeTruthy()
    act(() => s().editText('l'))
    expect(screen.queryByRole('toolbar')).toBeNull()
    act(() => s().editText(null))
    expect(screen.queryByRole('toolbar')).toBeTruthy()
    act(() => s().setTool('line'))
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('keeps presses on the bar from reaching window listeners', () => {
    load([lineDrawing({ id: 'l', points: [at(100, 200), at(300, 250)] })])
    render(<StyleBar />)
    const onDown = vi.fn()
    window.addEventListener('mousedown', onDown)
    fireEvent.mouseDown(screen.getByLabelText('Width'))
    window.removeEventListener('mousedown', onDown)
    expect(onDown).not.toHaveBeenCalled()
  })
})

describe('dragging flag', () => {
  it('is set once a handle or the selection is actually dragged, not on a press', () => {
    load([lineDrawing({ id: 'l', points: [at(100, 200), at(300, 250)] })])
    render(<DrawingHandles />)
    const point = screen.getByLabelText('Point 1')
    fireEvent.pointerDown(point, { clientX: 0, clientY: 0, button: 0, pointerId: 1 })
    expect(s().dragging).toBe(false)
    fireEvent.pointerMove(point, { clientX: 10, clientY: 0, pointerId: 1 })
    expect(s().dragging).toBe(true)
    fireEvent.pointerUp(point, { pointerId: 1 })
    expect(s().dragging).toBe(false)

    map.queryRenderedFeatures.mockReturnValue([{ layer: { id: 'map-maker-drawing:l:line' } }])
    act(() => map.fire('mousedown', 150, 220))
    expect(s().dragging).toBe(false)
    act(() => map.fire('mousemove', 160, 220))
    expect(s().dragging).toBe(true)
    act(() => map.fire('mouseup', 160, 220))
    expect(s().dragging).toBe(false)

    map.queryRenderedFeatures.mockReturnValue([])
    act(() => map.fire('mousedown', 500, 500))
    expect(s().dragging).toBe(false)
    act(() => map.fire('mousemove', 520, 520))
    expect(s().dragging).toBe(true)
    act(() => { window.dispatchEvent(new MouseEvent('mouseup')) })
    expect(s().dragging).toBe(false)
  })
})
