// @vitest-environment jsdom
import { cleanup, act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { syncDrawings, replaceCurvedText } = vi.hoisted(() => ({ syncDrawings: vi.fn(), replaceCurvedText: vi.fn() }))
vi.mock('../../lib/drawings/syncDrawings', () => ({ syncDrawings, replaceCurvedText }))

import DrawingLayers from './DrawingLayers'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { curvedTextDrawing, pinDrawing } from '../../lib/drawings/testFactories'

function fakeMap() {
  const handlers = new Map<string, () => void>()
  return {
    on: vi.fn((type: string, fn: () => void) => { handlers.set(type, fn) }),
    off: vi.fn((type: string) => { handlers.delete(type) }),
    fire: (type: string) => handlers.get(type)?.(),
  }
}

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
  syncDrawings.mockClear()
})

afterEach(() => {
  useExportStore.setState({ mapInstance: null })
})

describe('DrawingLayers', () => {
  it('syncs on mount, on drawing changes and after style reloads', () => {
    const map = fakeMap()
    useExportStore.setState({ mapInstance: map as never })
    const { unmount } = render(<DrawingLayers sizeScale={2} />)
    expect(syncDrawings).toHaveBeenLastCalledWith(map, [], 2)

    const pin = pinDrawing({ id: 'p' })
    act(() => useDrawingStore.getState().add(pin))
    expect(syncDrawings).toHaveBeenLastCalledWith(map, [pin], 2)

    syncDrawings.mockClear()
    map.fire('styledata')
    expect(syncDrawings).toHaveBeenCalledWith(map, [pin], 2)

    unmount()
    expect(map.off).toHaveBeenCalledWith('styledata', expect.any(Function))
  })

  it('re-places only the curved text while zooming, at most once a frame', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    try {
      const map = fakeMap()
      useExportStore.setState({ mapInstance: map as never })
      const { unmount } = render(<DrawingLayers sizeScale={2} />)
      act(() => useDrawingStore.getState().add(curvedTextDrawing({ id: 'c' })))
      syncDrawings.mockClear()
      replaceCurvedText.mockClear()
      map.fire('zoom')
      map.fire('zoom')
      map.fire('zoom')
      vi.advanceTimersToNextFrame()
      expect(replaceCurvedText).toHaveBeenCalledTimes(1)
      expect(replaceCurvedText).toHaveBeenCalledWith(map, useDrawingStore.getState().drawings, 2)
      expect(syncDrawings).not.toHaveBeenCalled()
      map.fire('zoom')
      unmount()
      vi.advanceTimersToNextFrame()
      expect(replaceCurvedText).toHaveBeenCalledTimes(1)
      expect(map.off).toHaveBeenCalledWith('zoom', expect.any(Function))
    } finally {
      vi.useRealTimers()
    }
  })

  it('does nothing without a map', () => {
    render(<DrawingLayers sizeScale={1} />)
    expect(syncDrawings).not.toHaveBeenCalled()
  })
})
