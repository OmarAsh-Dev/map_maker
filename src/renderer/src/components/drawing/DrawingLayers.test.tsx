// @vitest-environment jsdom
import { cleanup, act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { syncDrawings } = vi.hoisted(() => ({ syncDrawings: vi.fn() }))
vi.mock('../../lib/drawings/syncDrawings', () => ({ syncDrawings }))

import DrawingLayers from './DrawingLayers'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { pinDrawing } from '../../lib/drawings/testFactories'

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

  it('does nothing without a map', () => {
    render(<DrawingLayers sizeScale={1} />)
    expect(syncDrawings).not.toHaveBeenCalled()
  })
})
