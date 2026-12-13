// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import type { Map as MaplibreMap } from 'maplibre-gl'
import CropOverlay from './CropOverlay'
import { useExportStore } from '../stores/exportStore'

function createFakeMap(scale = 1) {
  const canvasContainer = document.createElement('div')
  // Simple linear projection: 1 deg lng = 100 px from x=500, 1 deg lat = -100 px from y=500
  return {
    project: vi.fn(([lng, lat]: [number, number]) => ({
      x: (500 + lng * 100) * scale,
      y: (500 - lat * 100) * scale,
    })),
    unproject: vi.fn(([x, y]: [number, number]) => ({
      lng: (x / scale - 500) / 100,
      lat: (500 - y / scale) / 100,
    })),
    getZoom: vi.fn(() => 10),
    getCanvasContainer: () => canvasContainer,
    on: vi.fn(),
    off: vi.fn(),
  } as unknown as MaplibreMap
}

beforeEach(() => {
  const map = createFakeMap()
  useExportStore.setState({
    mapInstance: map,
    cropMode: true,
    cropBounds: null,
    cropZoom: null,
    sizePreset: '4K',
    customLongEdge: 3840,
    aspectRatio: 'free',
  })
})

afterEach(() => {
  cleanup()
  useExportStore.setState({
    mapInstance: null,
    cropMode: false,
    cropBounds: null,
    cropZoom: null,
  })
})

describe('CropOverlay', () => {
  it('passes wheel zoom in either direction to the map while selecting an area', () => {
    const { mapInstance, setCropBounds } = useExportStore.getState()
    const bounds = { west: -1, north: 1, east: 1, south: -1 }
    setCropBounds(bounds, 10)
    const received = vi.fn((event: Event) => event.preventDefault())
    mapInstance!.getCanvasContainer().addEventListener('wheel', received)
    render(<CropOverlay />)

    const handle = screen.getByTestId('crop-handle-se')
    for (const deltaY of [-120, 120]) {
      expect(fireEvent.wheel(handle, { deltaY, deltaMode: 1, clientX: 600, clientY: 550, shiftKey: true })).toBe(false)
      expect(received).toHaveBeenLastCalledWith(expect.objectContaining({
        deltaY, deltaMode: 1, clientX: 600, clientY: 550, shiftKey: true,
      }))
    }
    expect(useExportStore.getState()).toMatchObject({ cropMode: true, cropBounds: bounds, cropZoom: 10 })
  })

  it('holds framing while a crop handle is dragged and resumes wheel zoom after cancellation', () => {
    const { mapInstance, setCropBounds } = useExportStore.getState()
    setCropBounds({ west: -1, north: 1, east: 1, south: -1 }, 10)
    const received = vi.fn()
    mapInstance!.getCanvasContainer().addEventListener('wheel', received)
    render(<CropOverlay />)

    const handle = screen.getByTestId('crop-handle-se')
    fireEvent.pointerDown(handle, { button: 0, clientX: 600, clientY: 600, pointerId: 1 })
    fireEvent.wheel(handle, { deltaY: -120 })
    expect(received).not.toHaveBeenCalled()

    fireEvent.pointerCancel(handle, { pointerId: 1 })
    fireEvent.wheel(handle, { deltaY: 120 })
    expect(received).toHaveBeenCalledOnce()
  })

  it('renders 8 resize handles and live pixel dimensions when cropBounds is set in cropMode', () => {
    act(() => {
      useExportStore.getState().setCropBounds(
        { west: -1, north: 1, east: 1, south: -1 },
        10
      )
    })

    render(<CropOverlay />)

    expect(screen.getByTestId('crop-rect')).toBeInTheDocument()
    for (const dir of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      expect(screen.getByTestId(`crop-handle-${dir}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('crop-dimensions')).toHaveTextContent(/3,840\s*×\s*3,840\s*px/)
  })

  it('resizes the crop bounds when dragging the southeast handle', () => {
    // Initial rect: west=-1 (x=400), north=1 (y=400), east=1 (x=600), south=-1 (y=600)
    act(() => {
      useExportStore.getState().setCropBounds(
        { west: -1, north: 1, east: 1, south: -1 },
        10
      )
    })

    render(<CropOverlay />)

    const seHandle = screen.getByTestId('crop-handle-se')
    fireEvent.pointerDown(seHandle, { button: 0, clientX: 600, clientY: 600, pointerId: 1 })
    fireEvent.pointerMove(seHandle, { clientX: 700, clientY: 800, pointerId: 1 })
    fireEvent.pointerUp(seHandle, { clientX: 700, clientY: 800, pointerId: 1 })

    const updated = useExportStore.getState().cropBounds
    expect(updated).not.toBeNull()
    expect(updated!.west).toBeCloseTo(-1, 5)
    expect(updated!.north).toBeCloseTo(1, 5)
    expect(updated!.east).toBeCloseTo(2, 5) // x=700 -> lng=2
    expect(updated!.south).toBeCloseTo(-3, 5) // y=800 -> lat=-3
  })

  it('moves the crop bounds when dragging inside the crop rectangle', () => {
    // Initial rect: x=400..600, y=400..600
    act(() => {
      useExportStore.getState().setCropBounds(
        { west: -1, north: 1, east: 1, south: -1 },
        10
      )
    })

    render(<CropOverlay />)

    const cropRect = screen.getByTestId('crop-rect')
    // Drag center (500, 500) by +100px right, +50px down -> x=500..700, y=450..650
    fireEvent.pointerDown(cropRect, { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(cropRect, { clientX: 600, clientY: 550, pointerId: 1 })
    fireEvent.pointerUp(cropRect, { clientX: 600, clientY: 550, pointerId: 1 })

    const updated = useExportStore.getState().cropBounds
    expect(updated).not.toBeNull()
    expect(updated!.west).toBeCloseTo(0, 5) // x=500 -> lng=0
    expect(updated!.east).toBeCloseTo(2, 5) // x=700 -> lng=2
    expect(updated!.north).toBeCloseTo(0.5, 5) // y=450 -> lat=0.5
    expect(updated!.south).toBeCloseTo(-1.5, 5) // y=650 -> lat=-1.5
  })

  it('projects and resizes a saved crop in visible pixels at increased detail', () => {
    const map = createFakeMap(8)
    useExportStore.getState().setMapInstance(map)
    useExportStore.getState().setCropBounds({ west: -1, north: 1, east: 1, south: -1 }, 10)
    render(<CropOverlay detailScale={8} />)

    expect(screen.getByTestId('crop-rect')).toHaveStyle({
      left: '400px', top: '400px', width: '200px', height: '200px'
    })
    const handle = screen.getByTestId('crop-handle-se')
    fireEvent.pointerDown(handle, { button: 0, clientX: 600, clientY: 600, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: 700, clientY: 800, pointerId: 1 })
    expect(map.unproject).toHaveBeenLastCalledWith([5600, 6400])
    fireEvent.pointerUp(handle, { clientX: 700, clientY: 800, pointerId: 1 })

    expect(useExportStore.getState().cropBounds).toEqual({ west: -1, north: 1, east: 2, south: -3 })
  })
})

describe('CropOverlay shortcuts', () => {
  const overlay = () => screen.getByTestId('crop-overlay')
  const expectBounds = (expected: { west: number; north: number; east: number; south: number }) => {
    const bounds = useExportStore.getState().cropBounds
    expect(bounds).not.toBeNull()
    for (const key of ['west', 'north', 'east', 'south'] as const) {
      expect(bounds![key]).toBeCloseTo(expected[key], 5)
    }
  }

  it('Shift while drawing makes a square', () => {
    render(<CropOverlay />)
    fireEvent.pointerDown(overlay(), { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(overlay(), { clientX: 540, clientY: 520, pointerId: 1, shiftKey: true })
    fireEvent.pointerUp(overlay(), { clientX: 540, clientY: 520, pointerId: 1, shiftKey: true })
    expectBounds({ west: 0, north: 0, east: 0.4, south: -0.4 })
  })

  it('Alt while drawing grows from the center', () => {
    render(<CropOverlay />)
    fireEvent.pointerDown(overlay(), { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerUp(overlay(), { clientX: 530, clientY: 520, pointerId: 1, altKey: true })
    expectBounds({ west: -0.3, north: 0.2, east: 0.3, south: -0.2 })
  })

  it('releasing Shift mid-drag goes back to free', () => {
    render(<CropOverlay />)
    fireEvent.pointerDown(overlay(), { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(overlay(), { clientX: 540, clientY: 520, pointerId: 1, shiftKey: true })
    fireEvent.pointerUp(overlay(), { clientX: 540, clientY: 520, pointerId: 1, shiftKey: false })
    expectBounds({ west: 0, north: 0, east: 0.4, south: -0.2 })
  })

  it('Escape cancels the drag and keeps the previous crop', () => {
    const saved = { west: -1, north: 1, east: 1, south: -1 }
    act(() => {
      useExportStore.getState().setCropBounds(saved, 10)
    })
    render(<CropOverlay />)
    const handle = screen.getByTestId('crop-handle-se')
    fireEvent.pointerDown(handle, { button: 0, clientX: 600, clientY: 600, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: 700, clientY: 800, pointerId: 1 })
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(handle, { clientX: 700, clientY: 800, pointerId: 1 })
    expect(useExportStore.getState().cropBounds).toEqual(saved)
    expect(screen.getByTestId('crop-rect')).toHaveStyle({ left: '400px', top: '400px', width: '200px', height: '200px' })
  })

  it('Space moves the rectangle being drawn', () => {
    render(<CropOverlay />)
    fireEvent.pointerDown(overlay(), { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(overlay(), { clientX: 540, clientY: 520, pointerId: 1 })
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    fireEvent.pointerMove(overlay(), { clientX: 560, clientY: 530, pointerId: 1 })
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    fireEvent.pointerUp(overlay(), { clientX: 560, clientY: 530, pointerId: 1 })
    expectBounds({ west: 0.2, north: -0.1, east: 0.6, south: -0.3 })
  })
})

describe('Escape in selection mode', () => {
  it('leaves selection mode and keeps the crop', () => {
    const saved = { west: -1, north: 1, east: 1, south: -1 }
    act(() => {
      useExportStore.getState().setCropBounds(saved, 10)
    })
    render(<CropOverlay />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useExportStore.getState().cropMode).toBe(false)
    expect(useExportStore.getState().cropBounds).toEqual(saved)
  })

  it('first cancels a drag in progress, then leaves on the next press', () => {
    render(<CropOverlay />)
    const overlay = screen.getByTestId('crop-overlay')
    fireEvent.pointerDown(overlay, { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(overlay, { clientX: 540, clientY: 520, pointerId: 1 })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useExportStore.getState().cropMode).toBe(true)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useExportStore.getState().cropMode).toBe(false)
  })

  it('ignores Escape typed in a text box', () => {
    render(<><input aria-label="other" /><CropOverlay /></>)
    fireEvent.keyDown(screen.getByLabelText('other'), { key: 'Escape' })
    expect(useExportStore.getState().cropMode).toBe(true)
  })
})

describe('modifier keys without moving the mouse', () => {
  const rectStyle = () => screen.getByTestId('crop-rect').style

  it('releasing Shift reshapes at once', () => {
    render(<CropOverlay />)
    const overlay = screen.getByTestId('crop-overlay')
    fireEvent.pointerDown(overlay, { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(overlay, { clientX: 540, clientY: 520, pointerId: 1, shiftKey: true })
    expect(rectStyle().height).toBe('40px')
    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false })
    expect(rectStyle().height).toBe('20px')
  })

  it('pressing Alt reshapes at once', () => {
    render(<CropOverlay />)
    const overlay = screen.getByTestId('crop-overlay')
    fireEvent.pointerDown(overlay, { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(overlay, { clientX: 540, clientY: 520, pointerId: 1 })
    fireEvent.keyDown(window, { key: 'Alt', altKey: true })
    expect(rectStyle()).toMatchObject({ left: '460px', top: '480px', width: '80px', height: '40px' })
  })
})
