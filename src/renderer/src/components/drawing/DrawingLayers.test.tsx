// @vitest-environment jsdom
import { cleanup, act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { syncDrawings, replaceCurvedText, prepareMarkerImages } = vi.hoisted(() => ({
  syncDrawings: vi.fn(),
  replaceCurvedText: vi.fn(),
  prepareMarkerImages: vi.fn(async () => [] as string[]),
}))
vi.mock('../../lib/drawings/syncDrawings', () => ({ syncDrawings, replaceCurvedText }))
vi.mock('../../lib/markers/images', () => ({ prepareMarkerImages }))

import DrawingLayers from './DrawingLayers'
import { useDrawingStore } from '../../stores/drawingStore'
import { useExportStore } from '../../stores/exportStore'
import { DEFAULT_PIN_STYLE } from '../../lib/drawings/model'
import { curvedTextDrawing, pinDrawing } from '../../lib/drawings/testFactories'
import { MARKER_DEFAULTS } from '../../lib/markers/model'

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
  prepareMarkerImages.mockClear()
  prepareMarkerImages.mockImplementation(async () => [])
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

  it('prepares designed markers alongside immediate sync and drops stale prepares (Ruling R4)', async () => {
    let resolveFirst!: () => void
    let resolveSecond!: () => void
    prepareMarkerImages
      .mockImplementationOnce(() => new Promise<string[]>((r) => { resolveFirst = () => r([]) }))
      .mockImplementationOnce(() => new Promise<string[]>((r) => { resolveSecond = () => r([]) }))

    const map = { ...fakeMap(), getPixelRatio: () => 2 }
    useExportStore.setState({ mapInstance: map as never })
    render(<DrawingLayers sizeScale={1} />)
    syncDrawings.mockClear()

    const first = pinDrawing({ id: 'm1', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot } })
    act(() => useDrawingStore.getState().add(first))
    expect(syncDrawings).toHaveBeenCalledTimes(1)
    expect(prepareMarkerImages).toHaveBeenCalledWith([first], 1, 2)

    const second = pinDrawing({ id: 'm2', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.iconBadge } })
    act(() => useDrawingStore.getState().add(second))
    expect(syncDrawings).toHaveBeenCalledTimes(2)

    // Resolving the superseded first prepare does NOT trigger a stale resync.
    await act(async () => { resolveFirst() })
    expect(syncDrawings).toHaveBeenCalledTimes(2)

    // Resolving the latest prepare triggers the resync.
    await act(async () => { resolveSecond() })
    expect(syncDrawings).toHaveBeenCalledTimes(3)
  })

  it('logs with console.warn and does not resync when prepareMarkerImages rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const boom = new Error('decode boom')
    prepareMarkerImages.mockRejectedValueOnce(boom)
    try {
      const map = { ...fakeMap(), getPixelRatio: () => 1 }
      useExportStore.setState({ mapInstance: map as never })
      render(<DrawingLayers sizeScale={1} />)
      syncDrawings.mockClear()

      const pin = pinDrawing({ id: 'm1', style: { ...DEFAULT_PIN_STYLE, marker: MARKER_DEFAULTS.pulseDot } })
      act(() => useDrawingStore.getState().add(pin))
      expect(syncDrawings).toHaveBeenCalledTimes(1)

      await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
      })

      expect(warn).toHaveBeenCalledWith(expect.any(String), boom)
      expect(syncDrawings).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })
})
