// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import ExportDialog from './ExportDialog'
import { useExportStore } from '../stores/exportStore'
import type { ExportMainProgress } from '../stores/exportStore'
import { useMapStore } from '../stores/mapStore'
import { useDrawingStore } from '../stores/drawingStore'
import { DEFAULT_PIN_STYLE } from '../lib/drawings/model'
import { pinDrawing } from '../lib/drawings/testFactories'
import { MARKER_DEFAULTS } from '../lib/markers/model'
import { clearMarkerImageCache, setCanvasFactory } from '../lib/markers/images'
import { recordingContext } from '../lib/markers/testContext'
import { planChunks, worldPxToLngLat } from '../lib/chunkPlan'
import { createSatelliteStyle } from '../lib/satelliteBasemaps'
import type { CropBounds } from '../lib/chunkPlan'
import type { StyleSpecification } from 'maplibre-gl'

const { renderChunkMock, rendererOptionsMock, ensureStyleMock } = vi.hoisted(() => ({
  renderChunkMock: vi.fn(),
  rendererOptionsMock: vi.fn(),
  ensureStyleMock: vi.fn(async (_style: StyleSpecification) => {}),
}))

vi.mock('../lib/chunkRenderer', () => ({
  ChunkRenderer: class {
    constructor(options: unknown) { rendererOptionsMock(options) }
    ensureStyle = ensureStyleMock
    renderChunk = renderChunkMock
    destroy = vi.fn()
  },
}))

const api = {
  beginExport: vi.fn(),
  sendChunk: vi.fn(),
  finishExport: vi.fn(async () => {}),
  cancelExport: vi.fn(),
  sendEmptyChunk: vi.fn(),
  detectAfterEffects: vi.fn(async (): Promise<{ found: boolean; exePath: string | null; version: string | null }> => ({
    found: true,
    exePath: 'C:/AE/AfterFX.exe',
    version: '2027',
  })),
  setAeData: vi.fn(async () => {}),
  onExportProgress: vi.fn((_cb: (p: ExportMainProgress) => void) => () => {}),
  selectExportPath: vi.fn(async () => 'C:/out/map.png'),
  savePreset: vi.fn(async () => {}),
  listPresets: vi.fn(async () => []),
  loadPreset: vi.fn(async () => null),
  deletePreset: vi.fn(async () => {}),
}

const BOUNDS: CropBounds = { west: 0, south: 0, east: 1, north: 1 }

const STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'water-fill', type: 'fill', paint: { 'fill-color': '#1191bd' } }],
} as unknown as StyleSpecification

beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = api
  api.finishExport.mockImplementation(async () => {})
  api.sendChunk.mockReset()
  api.onExportProgress.mockImplementation(() => () => {})
  useMapStore.setState({ style: STYLE, layerMap: {}, selectedCategoryId: null })
  renderChunkMock.mockImplementation(
    async (_plan: unknown, chunk: { col: number; row: number }) => ({
      col: chunk.col,
      row: chunk.row,
      png: new ArrayBuffer(8),
    })
  )
  useExportStore.setState({
    mapInstance: null,
    cropMode: false,
    cropBounds: null,
    cropZoom: null,
    areaReferenceZoom: null,
    dialogOpen: true,
    mode: 'flat',
    container: 'psd',
    sizePreset: '4K',
    customLongEdge: 3840,
    attribution: true,
    exporting: false,
    status: 'idle',
    renderDone: 0,
    renderTotal: 0,
    compositeDone: 0,
    compositeTotal: 0,
    outputPath: null,
    message: null,
    abortController: null,
  })
})

afterEach(() => {
  cleanup()
})

describe('ExportDialog', () => {
  it('exports the selected crop as a fresh satellite image even when the preview uses a vector style', async () => {
    useExportStore.setState({ cropBounds: BOUNDS, attribution: false })
    const user = userEvent.setup()
    render(<ExportDialog />)

    await user.click(screen.getByRole('checkbox', { name: 'Satellite imagery only' }))
    const credit = screen.getByRole('checkbox', { name: 'Include attribution' })
    expect(credit).toBeChecked()
    expect(credit).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Export' }))

    await waitFor(() => expect(api.finishExport).toHaveBeenCalledTimes(1))
    expect(ensureStyleMock).toHaveBeenLastCalledWith(createSatelliteStyle(), expect.any(AbortSignal))
    const spec = api.beginExport.mock.calls[0][0]
    expect(spec.attribution).toMatch(/^Source: Esri, Vantor/)
    expect(spec.attribution).not.toContain('OpenStreetMap')
    expect(useMapStore.getState().style).toBe(STYLE)
    expect(useExportStore.getState().cropBounds).toBe(BOUNDS)
  })

  it('requires satellite attribution and explains upscaling for a detailed crop', () => {
    // Styles saved before 1.4.2 can still use the 256px EOX imagery.
    useMapStore.setState({ style: createSatelliteStyle(undefined, 'eox') })
    useExportStore.setState({ cropBounds: BOUNDS, sizePreset: '16K', attribution: false })
    render(<ExportDialog />)
    const credit = screen.getByRole('checkbox', { name: /include attribution/i })
    expect(credit).toBeChecked()
    expect(credit).toBeDisabled()
    expect(screen.getByText(/exceeds the satellite imagery’s native detail/)).toBeVisible()
  })

  it('keeps the Esri source and its required credit when exporting imagery only', async () => {
    const style = createSatelliteStyle(undefined, 'esri')
    useMapStore.setState({ style })
    useExportStore.setState({ cropBounds: BOUNDS, attribution: false })
    const user = userEvent.setup()
    render(<ExportDialog />)

    await user.click(screen.getByRole('checkbox', { name: 'Satellite imagery only' }))
    expect(screen.getByRole('checkbox', { name: 'Include attribution' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Export' }))

    await waitFor(() => expect(api.finishExport).toHaveBeenCalledTimes(1))
    expect(ensureStyleMock).toHaveBeenLastCalledWith(style, expect.any(AbortSignal))
    expect(api.beginExport.mock.calls[0][0].attribution).toMatch(/^Source: Esri, Vantor/)
  })

  it('describes matching the preview even when output resolution derives a higher zoom', () => {
    useExportStore.setState({ cropBounds: BOUNDS, cropZoom: 10 })
    render(<ExportDialog />)
    expect(screen.getByText(/preserves map styling and detail from the app preview/i)).toBeInTheDocument()
    expect(screen.queryByText(/will look soft/i)).not.toBeInTheDocument()
  })
  it('clamps a custom size above 16K down to 16384', async () => {
    const user = userEvent.setup()
    render(<ExportDialog />)
    const input = screen.getByLabelText('Custom long edge')

    await user.clear(input)
    await user.type(input, '20000')

    expect((input as HTMLInputElement).value).toBe('16384')
    expect(useExportStore.getState().customLongEdge).toBe(16384)
    expect(useExportStore.getState().sizePreset).toBe('custom')
  })

  it('lets the user switch between the 4 formats (PNG, PSD, PNG folder, After Effects)', async () => {
    const user = userEvent.setup()
    render(<ExportDialog />)

    expect(screen.getByRole('radio', { name: 'PNG' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'PSD' }))
    expect(useExportStore.getState().mode).toBe('layered')
    expect(useExportStore.getState().container).toBe('psd')

    await user.click(screen.getByRole('radio', { name: 'PNG folder' }))
    expect(useExportStore.getState().mode).toBe('layered')
    expect(useExportStore.getState().container).toBe('png-folder')

    await user.click(screen.getByRole('radio', { name: 'After Effects' }))
    expect(useExportStore.getState().mode).toBe('layered')
    expect(useExportStore.getState().container).toBe('after-effects')
    expect(await screen.findByText('After Effects 2027 found ✓')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'PNG' }))
    expect(useExportStore.getState().mode).toBe('flat')
  })

  it('shows After Effects options, disables vector checkboxes for satellite-only, and renders AE outcome messages', async () => {
    api.detectAfterEffects.mockResolvedValueOnce({ found: false, exePath: null, version: null })
    useExportStore.setState({ cropBounds: BOUNDS, mode: 'layered', container: 'after-effects' })
    const user = userEvent.setup()
    render(<ExportDialog />)

    expect(await screen.findByText('After Effects not found')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'New project' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'One layer per road type' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Roads' })).toBeChecked()

    // Unchecking Roads disables the road grouping radios
    await user.click(screen.getByRole('checkbox', { name: 'Roads' }))
    expect(screen.getByRole('radio', { name: 'One layer per street' })).toBeDisabled()

    // Checking Satellite imagery only disables vector map Include checkboxes,
    // while keeping Drawings and Location markers enabled
    await user.click(screen.getByRole('checkbox', { name: 'Satellite imagery only' }))
    expect(screen.getByRole('checkbox', { name: 'Roads' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Borders' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Place names as text' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Drawings' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Drawings' })).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: 'Location markers' })).toBeEnabled()

    // Check AE result outcome messages
    act(() => {
      useExportStore.getState().handleMainProgress({
        stage: 'done',
        path: 'C:/out/Cairo (After Effects)',
        aeResult: {
          status: 'ok',
          folderPath: 'C:/out/Cairo (After Effects)',
          aepPath: 'C:/out/Cairo (After Effects)/Cairo.aep',
        },
      })
    })
    expect(screen.getByText(/Opened in After Effects\. Saved Cairo\.aep/i)).toBeInTheDocument()

    act(() => {
      useExportStore.getState().handleMainProgress({
        stage: 'done',
        path: 'C:/out/Cairo (After Effects)',
        aeResult: { status: 'not-found', folderPath: 'C:/out/Cairo (After Effects)' },
      })
    })
    expect(screen.getByText(/File → Scripts → Run Script File/i)).toBeInTheDocument()

    act(() => {
      useExportStore.getState().handleMainProgress({
        stage: 'done',
        path: 'C:/out/Cairo (After Effects)',
        aeResult: { status: 'timeout', folderPath: 'C:/out/Cairo (After Effects)' },
      })
    })
    expect(screen.getByText(/may still be building in AE/i)).toBeInTheDocument()
    expect(screen.getByText(/Allow Scripts to Write Files and Access Network/i)).toBeInTheDocument()
  })

  it('keeps attribution on unless the removal warning is accepted', async () => {
    const user = userEvent.setup()
    render(<ExportDialog />)
    const checkbox = screen.getByRole('checkbox', { name: 'Include attribution' })
    expect(checkbox).toBeChecked()

    await user.click(checkbox)
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/Open Database License/i)

    await user.click(screen.getByRole('button', { name: 'Keep attribution' }))
    expect(checkbox).toBeChecked()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await user.click(checkbox)
    await user.click(screen.getByRole('button', { name: 'Remove attribution' }))
    expect(checkbox).not.toBeChecked()
    expect(useExportStore.getState().attribution).toBe(false)
  })

  it('disables Export without crop bounds and enables it once bounds exist', async () => {
    render(<ExportDialog />)
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled()
    expect(screen.getByText(/select an export area/i)).toBeInTheDocument()

    useExportStore.setState({ cropBounds: BOUNDS })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled()
    )
  })

  it('applies an aspect-ratio lock by re-centering the stored crop bounds', async () => {
    const bounds: CropBounds = {
      west: -18,
      east: 18,
      south: worldPxToLngLat(0, 512 * 0.55, 0).lat,
      north: worldPxToLngLat(0, 512 * 0.45, 0).lat,
    }
    useExportStore.setState({ cropBounds: bounds })
    const user = userEvent.setup()
    render(<ExportDialog />)

    await user.click(screen.getByRole('radio', { name: '16:9' }))

    const state = useExportStore.getState()
    expect(state.aspectRatio).toBe('16:9')
    expect(state.cropBounds).not.toBe(bounds)
    expect(state.cropBounds!.south).toBeCloseTo(bounds.south, 10)
    expect(state.cropBounds!.north).toBeCloseTo(bounds.north, 10)
    expect((state.cropBounds!.east - state.cropBounds!.west) / 360).toBeCloseTo(0.1 * (16 / 9), 9)
    expect((state.cropBounds!.east + state.cropBounds!.west) / 2).toBeCloseTo(0, 9)

    await user.click(screen.getByRole('radio', { name: 'Free' }))
    expect(useExportStore.getState().aspectRatio).toBe('free')
  })

  it('clicking Export streams the chunk flow through the export IPC', async () => {
    useExportStore.setState({ cropBounds: BOUNDS })
    const user = userEvent.setup()
    render(<ExportDialog />)

    await user.click(screen.getByRole('button', { name: 'Export' }))

    await waitFor(() => expect(api.finishExport).toHaveBeenCalledTimes(1))
    const plan = planChunks(BOUNDS, 3840)
    expect(api.selectExportPath).toHaveBeenCalledWith('map.png', 'png')
    expect(api.beginExport).toHaveBeenCalledTimes(1)
    expect(api.beginExport.mock.calls[0][0]).toMatchObject({
      mode: 'flat',
      cols: plan.cols,
      rows: plan.rows,
      outPath: 'C:/out/map.png',
      attribution: '© OpenStreetMap contributors',
    })
    expect(api.sendChunk).toHaveBeenCalledTimes(plan.chunks.length)
    expect(useExportStore.getState().status).toBe('done')
  })

  it.each([
    ['a new crop uses the current preview zoom', null, 12],
    ['a reopened area uses its saved reference zoom', 10, 10],
  ] as const)('%s', async (_case, areaReferenceZoom, expectedZoom) => {
    useExportStore.setState({
      cropBounds: BOUNDS,
      cropZoom: 10,
      areaReferenceZoom,
      mapInstance: { getZoom: () => 12 } as NonNullable<ReturnType<typeof useExportStore.getState>['mapInstance']>,
    })
    const user = userEvent.setup()
    render(<ExportDialog />)
    await user.click(screen.getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(useExportStore.getState().status).toBe('done'))
    expect(rendererOptionsMock).toHaveBeenLastCalledWith({
      chunkPx: 2048,
      pixelRatio: Math.pow(2, planChunks(BOUNDS, 3840).zoom - expectedZoom),
    })
  })

  it('exports the drawings as their own layers, sized for the preview detail level', async () => {
    useExportStore.setState({ cropBounds: BOUNDS, mode: 'layered' })
    useDrawingStore.getState().replaceAll([pinDrawing({ id: 'p', name: 'Cairo', at: [0.5, 0.5] })])
    const user = userEvent.setup()
    render(<ExportDialog previewDetailLevel={1} />)
    await user.click(screen.getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(api.finishExport).toHaveBeenCalledTimes(1))
    expect(api.beginExport.mock.calls.at(-1)![0].groups.at(-1)).toEqual(
      { id: 'p', label: 'Drawing: Cairo', name: 'Cairo', folder: 'Drawings' })
    const [style] = ensureStyleMock.mock.calls.at(-1)!
    const icon = style.layers.find((layer) => layer.id.endsWith(':icon')) as { layout: Record<string, unknown> }
    expect(icon.layout['icon-size']).toBeCloseTo(2 * pinDrawing().style.size)
    useDrawingStore.getState().replaceAll([])
  })

  it('offers the drawings option only for layered exports with visible drawings', () => {
    const fieldset = () => screen.queryByRole('group', { name: 'Drawings' })
    useExportStore.setState({ mode: 'layered' })
    const { rerender } = render(<ExportDialog />)
    expect(fieldset()).toBeNull()
    act(() => useDrawingStore.getState().replaceAll([pinDrawing({ id: 'p', hidden: true })]))
    rerender(<ExportDialog />)
    expect(fieldset()).toBeNull()
    act(() => useDrawingStore.getState().replaceAll([pinDrawing({ id: 'p' })]))
    rerender(<ExportDialog />)
    expect(fieldset()).not.toBeNull()
    expect(screen.getByRole('radio', { name: 'In a "Drawings" folder' })).toBeChecked()
    act(() => useExportStore.setState({ mode: 'flat' }))
    rerender(<ExportDialog />)
    expect(fieldset()).toBeNull()
    act(() => useDrawingStore.getState().replaceAll([]))
  })

  it('passes the drawings choice to the export', async () => {
    useExportStore.setState({ cropBounds: BOUNDS, mode: 'layered' })
    useDrawingStore.getState().replaceAll([pinDrawing({ id: 'p', name: 'Cairo', at: [0.5, 0.5] })])
    const user = userEvent.setup()
    render(<ExportDialog />)
    await user.click(screen.getByRole('radio', { name: 'As separate layers' }))
    expect(useExportStore.getState().drawingsAsFolder).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(api.finishExport).toHaveBeenCalled())
    expect(api.beginExport.mock.calls.at(-1)![0].groups.at(-1)).toEqual({ id: 'p', label: 'Drawing: Cairo', name: 'Cairo' })
    useDrawingStore.getState().replaceAll([])
    useExportStore.setState({ drawingsAsFolder: true })
  })

  it('allows cancellation during the After Effects build', async () => {
    const controller = useExportStore.getState().beginExportState()
    useExportStore.getState().handleMainProgress({ stage: 'building-ae' })
    render(<ExportDialog />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(controller.signal.aborted).toBe(true)
    expect(api.cancelExport).toHaveBeenCalledTimes(1)
  })

  it('cancel aborts the run and notifies the main process', async () => {
    useExportStore.setState({ cropBounds: BOUNDS })
    renderChunkMock.mockImplementation(() => new Promise(() => {}))
    const user = userEvent.setup()
    render(<ExportDialog />)

    await user.click(screen.getByRole('button', { name: 'Export' }))
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    expect(api.cancelExport).toHaveBeenCalledTimes(1)
    expect(useExportStore.getState().abortController?.signal.aborted).toBe(true)
  })

  it('keeps the main-process error message instead of double-reporting the finish rejection', async () => {
    let progressCb: ((p: ExportMainProgress) => void) | null = null
    api.onExportProgress.mockImplementation((cb: (p: ExportMainProgress) => void) => {
      progressCb = cb
      return () => {}
    })
    api.sendChunk.mockImplementation(() => {
      progressCb?.({ stage: 'error', message: 'Composite failed' })
    })
    api.finishExport.mockRejectedValueOnce(new Error('Export failed: Composite failed'))
    useExportStore.setState({ cropBounds: BOUNDS })
    const user = userEvent.setup()
    render(<ExportDialog />)

    await user.click(screen.getByRole('button', { name: 'Export' }))

    await waitFor(() => expect(useExportStore.getState().status).toBe('error'))
    expect(useExportStore.getState().message).toBe('Composite failed')
    expect(useExportStore.getState().exporting).toBe(false)
    expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled()
  })

  it('unwedges the dialog when main reports done before finishExport resolves', async () => {
    let progressCb: ((p: ExportMainProgress) => void) | null = null
    api.onExportProgress.mockImplementation((cb: (p: ExportMainProgress) => void) => {
      progressCb = cb
      return () => {}
    })
    let resolveFinish: (() => void) | null = null
    api.finishExport.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveFinish = resolve
        })
    )
    api.sendChunk.mockImplementation(() => {
      progressCb?.({ stage: 'done', path: 'C:/out/map.png' })
    })
    useExportStore.setState({ cropBounds: BOUNDS })
    const user = userEvent.setup()
    render(<ExportDialog />)

    await user.click(screen.getByRole('button', { name: 'Export' }))

    await waitFor(() => expect(useExportStore.getState().status).toBe('done'))
    expect(useExportStore.getState().outputPath).toBe('C:/out/map.png')
    expect(useExportStore.getState().exporting).toBe(false)
    expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument()

    await act(async () => {
      resolveFinish?.()
    })
    await waitFor(() => expect(useExportStore.getState().exporting).toBe(false))
    expect(useExportStore.getState().status).toBe('done')
  })

  it('displays export warnings under the progress bar and clears them on a new export', async () => {
    setCanvasFactory((w, h) => ({ width: w, height: h, getContext: () => recordingContext() }) as never)
    try {
      const plan = planChunks(BOUNDS, 3840)
      useExportStore.setState({ cropBounds: BOUNDS, cropZoom: plan.zoom - 2 })
      useDrawingStore.getState().replaceAll([
        pinDrawing({
          id: 'big',
          name: 'Hero Callout',
          at: [0.5, 0.5],
          label: 'A'.repeat(200),
          style: { ...DEFAULT_PIN_STYLE, size: 3, marker: MARKER_DEFAULTS.pulseCallout },
        }),
      ])
      const user = userEvent.setup()
      render(<ExportDialog />)
      await user.click(screen.getByRole('button', { name: 'Export' }))
      expect(
        await screen.findByText('Hero Callout is drawn at reduced detail (its picture would be wider than 4096 px).'),
      ).toBeInTheDocument()

      // Starting a new export without oversized markers clears previous warnings.
      act(() => useDrawingStore.getState().replaceAll([]))
      await user.click(screen.getByRole('button', { name: 'Export' }))
      await waitFor(() => expect(api.finishExport).toHaveBeenCalledTimes(2))
      expect(
        screen.queryByText('Hero Callout is drawn at reduced detail (its picture would be wider than 4096 px).'),
      ).toBeNull()
    } finally {
      useDrawingStore.getState().replaceAll([])
      setCanvasFactory()
      clearMarkerImageCache()
    }
  })

  it('toggles After Effects Drawings include option and passes it to setAeData via runExport', async () => {
    useExportStore.setState({
      cropBounds: BOUNDS,
      mode: 'layered',
      container: 'after-effects',
      aeInclude: {
        roads: false,
        borders: false,
        rivers: false,
        rail: false,
        placeNames: false,
        locationMarkers: true,
        drawings: true,
      },
    })
    useDrawingStore.getState().replaceAll([pinDrawing({ id: 'p-ae', name: 'Cairo', at: [0.5, 0.5] })])
    const user = userEvent.setup()
    try {
      render(<ExportDialog />)

      const drawingsBox = screen.getByRole('checkbox', { name: 'Drawings' })
      expect(drawingsBox).toBeChecked()

      await user.click(drawingsBox)
      expect(drawingsBox).not.toBeChecked()
      expect(useExportStore.getState().aeInclude.drawings).toBe(false)

      await user.click(screen.getByRole('button', { name: 'Export' }))
      await waitFor(() => expect(api.setAeData).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(drawingsBox).toBeEnabled())
      const uncheckedPayload = (api.setAeData.mock.calls[0] as unknown[])[0] as { overlays: unknown[] }
      expect(uncheckedPayload.overlays).toEqual([])

      await user.click(drawingsBox)
      expect(drawingsBox).toBeChecked()
      expect(useExportStore.getState().aeInclude.drawings).toBe(true)

      await user.click(screen.getByRole('button', { name: 'Export' }))
      await waitFor(() => expect(api.setAeData).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(useExportStore.getState().exporting).toBe(false))
      const checkedPayload = (api.setAeData.mock.calls[1] as unknown[])[0] as { overlays: { name: string }[] }
      expect(checkedPayload.overlays.length).toBeGreaterThan(0)
    } finally {
      useDrawingStore.getState().replaceAll([])
      useExportStore.setState({
        aeInclude: {
          roads: true,
          borders: false,
          rivers: false,
          rail: false,
          placeNames: true,
          locationMarkers: true,
          drawings: true,
        },
      })
    }
  })
})
