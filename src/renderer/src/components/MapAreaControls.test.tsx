// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MapAreaControls from './MapAreaControls'
import { useDrawingStore } from '../stores/drawingStore'
import { useExportStore } from '../stores/exportStore'
import { useMapStore } from '../stores/mapStore'
import { pinDrawing } from '../lib/drawings/testFactories'

const AREA = {
  kind: 'map-maker-area',
  version: 1,
  basemapUrl: 'https://tiles.openfreemap.org/styles/liberty',
  detailLevel: 0,
  bounds: { west: 31, south: 30, east: 31.1, north: 30.1 },
  referenceZoom: 12,
  aspectRatio: '16:9',
  longEdgePx: 3840,
  style: { version: 8, sources: {}, layers: [] },
}

const api = { saveMapArea: vi.fn(), openMapArea: vi.fn() }

beforeEach(() => {
  useDrawingStore.setState(useDrawingStore.getInitialState(), true)
  ;(window as unknown as { api: typeof api }).api = api
  api.saveMapArea.mockReset().mockResolvedValue(true)
  api.openMapArea.mockReset().mockResolvedValue(AREA)
  useMapStore.setState({ style: AREA.style as never })
  useExportStore.setState({ cropBounds: AREA.bounds })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('MapAreaControls with drawings', () => {
  it('saves drawings and marks them saved', async () => {
    const user = userEvent.setup()
    useDrawingStore.getState().add(pinDrawing({ id: 'p' }))
    render(<MapAreaControls detailLevel={0} exportZoomOffset={0} onOpen={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Save Map Area' }))
    await waitFor(() => expect(api.saveMapArea).toHaveBeenCalled())
    expect(api.saveMapArea.mock.calls[0][0].drawings).toEqual([pinDrawing({ id: 'p' })])
    await waitFor(() => expect(useDrawingStore.getState().isDirty()).toBe(false))
  })

  it('asks before replacing unsaved drawings and keeps them on cancel', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onOpen = vi.fn()
    useDrawingStore.getState().add(pinDrawing({ id: 'p' }))
    render(<MapAreaControls detailLevel={0} exportZoomOffset={0} onOpen={onOpen} />)
    await user.click(screen.getByRole('button', { name: 'Open Map Area' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('Replace your current drawings?'))
    expect(onOpen).not.toHaveBeenCalled()
    expect(useDrawingStore.getState().drawings).toHaveLength(1)
  })

  it('opens without asking when there are no unsaved drawings', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm')
    const onOpen = vi.fn()
    render(<MapAreaControls detailLevel={0} exportZoomOffset={0} onOpen={onOpen} />)
    await user.click(screen.getByRole('button', { name: 'Open Map Area' }))
    await waitFor(() => expect(onOpen).toHaveBeenCalled())
    expect(confirm).not.toHaveBeenCalled()
  })
})
