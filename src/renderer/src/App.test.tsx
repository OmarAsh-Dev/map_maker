// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import type { JumpToOptions, StyleSpecification } from 'maplibre-gl'
import type { MapArea } from '../../main/mapArea'
import App from './App'
import { useMapStore } from './stores/mapStore'
import { useExportStore } from './stores/exportStore'
import { useDrawingStore } from './stores/drawingStore'

const { mapInstances, FakeMap } = vi.hoisted(() => {
  class FakeMap {
    container: HTMLElement
    zoom = 12
    minZoom = -2
    maxZoom = 22
    center = { lng: 31.49, lat: 30.02 }
    bearing = 0
    pitch = 0
    roll = 0
    padding = { top: 0, bottom: 0, left: 0, right: 0 }
    load = () => {}
    setStyle = vi.fn()
    setMissingStyleImageResolver = vi.fn()
    setPixelRatio = vi.fn()
    fitBounds = vi.fn(() => { this.zoom = 10 })
    jumpTo = vi.fn(({ center, zoom, bearing, pitch, roll, padding }: JumpToOptions) => {
      if (center && 'lng' in center) this.center = center
      if (zoom !== undefined) this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoom))
      if (bearing !== undefined) this.bearing = bearing
      if (pitch !== undefined) this.pitch = pitch
      if (roll !== undefined) this.roll = roll
      if (padding) this.padding = { ...this.padding, ...padding }
    })
    remove = vi.fn()
    constructor({ container, style }: { container: HTMLElement; style: unknown }) {
      this.container = container
      this.initialStyle = style
      mapInstances.push(this)
    }
    initialStyle: unknown
    getStyle = vi.fn<() => StyleSpecification | undefined>(() => undefined)
    isStyleLoaded = vi.fn(() => false)
    getSource = vi.fn(() => undefined)
    getLayer = vi.fn(() => undefined)
    addSource = vi.fn()
    addLayer = vi.fn()
    removeLayer = vi.fn()
    removeSource = vi.fn()
    moveLayer = vi.fn()
    dragPan = { enable: vi.fn(), disable: vi.fn(), isEnabled: vi.fn(() => true) }
    boxZoom = { enable: vi.fn(), disable: vi.fn(), isEnabled: vi.fn(() => true) }
    panBy = vi.fn()
    getContainer() {
      return this.container
    }
    getCanvas() {
      return this.container
    }
    project([x, y]: [number, number]) {
      return { x, y }
    }
    off() {
      return this
    }
    getCenter() {
      return this.center
    }
    getZoom() {
      return this.zoom
    }
    getBearing() {
      return this.bearing
    }
    getPitch() {
      return this.pitch
    }
    getRoll() {
      return this.roll
    }
    getPadding() {
      return this.padding
    }
    getMinZoom() {
      return this.minZoom
    }
    getMaxZoom() {
      return this.maxZoom
    }
    setMinZoom(zoom: number) {
      this.minZoom = zoom
    }
    setMaxZoom(zoom: number) {
      this.maxZoom = zoom
    }
    stop() {}
    on(event: string, callback: () => void) {
      if (event === 'load') this.load = callback
      return this
    }
  }
  const mapInstances: FakeMap[] = []
  return { mapInstances, FakeMap }
})

vi.mock('maplibre-gl', () => ({
  Map: FakeMap,
  setWorkerUrl: () => {},
  setMaxParallelImageRequests: () => {},
}))

const STYLE_A = {
  version: 8,
  sources: {},
  layers: [{ id: 'water-fill', type: 'fill', paint: { 'fill-color': '#1191bd' } }],
} as unknown as StyleSpecification

const STYLE_B = {
  version: 8,
  sources: {},
  layers: [{ id: 'water-fill', type: 'fill', paint: { 'fill-color': '#ff0000' } }],
} as unknown as StyleSpecification

beforeEach(() => {
  ;(window as unknown as { api: unknown }).api = {
    usesWindowTitleBar: true,
    setWindowTheme: vi.fn(),
    listPresets: async () => [],
    onExportProgress: () => () => {}
  }
  mapInstances.length = 0
  window.localStorage.removeItem('map-maker-theme')
  useMapStore.setState(useMapStore.getInitialState())
  useExportStore.setState(useExportStore.getInitialState())
})

afterEach(() => {
  cleanup()
})

describe('map area files', () => {
  const bounds = { west: 31.20123456789, south: 30.011, east: 31.278, north: 30.05 }

  it('saves and reopens the exact crop and style across a new map instance', async () => {
    const saveMapArea = vi.fn(async (_area: MapArea) => true)
    const openMapArea = vi.fn(async () => saveMapArea.mock.calls[0]?.[0])
    Object.assign(window.api, { saveMapArea, openMapArea })
    useMapStore.getState().setBasemap('esri-satellite-labels', {})
    useMapStore.getState().styleLoaded(STYLE_A, {})
    const initial = render(<App />)
    expect(screen.getByRole('button', { name: 'Save Map Area' })).toBeDisabled()
    act(() => mapInstances[0].load())
    fireEvent.change(screen.getByLabelText('Level of detail'), { target: { value: '2' } })
    act(() => useExportStore.setState({ cropBounds: bounds, aspectRatio: '16:9' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save Map Area' }))
    await screen.findByText('Map area saved.')
    expect(saveMapArea).toHaveBeenCalledWith({
      kind: 'map-maker-area', version: 2, bounds, style: STYLE_A, basemapUrl: 'esri-satellite-labels',
      detailLevel: 2, aspectRatio: '16:9', longEdgePx: 3840, referenceZoom: 14, drawings: [],
    })

    initial.unmount()
    useMapStore.setState(useMapStore.getInitialState())
    useExportStore.setState(useExportStore.getInitialState())
    render(<App />)
    act(() => mapInstances[1].load())
    fireEvent.click(screen.getByRole('button', { name: 'Open Map Area' }))
    await screen.findByText('Map area opened.')
    expect(screen.getByLabelText('Basemap style')).toHaveValue('esri-satellite-labels')
    expect(screen.getByLabelText('Level of detail')).toHaveValue('2')
    expect(useExportStore.getState()).toMatchObject({ cropBounds: bounds, aspectRatio: '16:9', sizePreset: '4K' })
    expect(useMapStore.getState().style).toEqual(STYLE_A)
    expect(mapInstances[1].fitBounds).not.toHaveBeenCalled()
    expect(mapInstances[2].initialStyle).toEqual(STYLE_A)
    act(() => mapInstances[2].load())
    await waitFor(() => expect(mapInstances[2].fitBounds).toHaveBeenCalledWith(
      [[bounds.west, bounds.south], [bounds.east, bounds.north]], expect.objectContaining({ duration: 0 })
    ))
    fireEvent.click(screen.getByRole('button', { name: 'Save Map Area' }))
    await waitFor(() => expect(saveMapArea).toHaveBeenCalledTimes(2))
    expect(saveMapArea.mock.calls[1][0]).toEqual(saveMapArea.mock.calls[0][0])
  })

  it('leaves the current crop and style in place when the area file is invalid', async () => {
    Object.assign(window.api, { openMapArea: vi.fn().mockRejectedValue(new Error('Invalid map area bounds.')) })
    useMapStore.getState().styleLoaded(STYLE_B, {})
    useExportStore.getState().setCropBounds(bounds, 12)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Open Map Area' }))
    expect(await screen.findByText('Invalid map area bounds.')).toHaveAttribute('role', 'alert')
    expect(useMapStore.getState().style).toBe(STYLE_B)
    expect(useExportStore.getState().cropBounds).toBe(bounds)
  })

  it('opens a saved area while the same basemap is still loading', async () => {
    const area: MapArea = {
      kind: 'map-maker-area', version: 1, bounds, style: STYLE_B,
      basemapUrl: useMapStore.getState().basemapUrl, detailLevel: 0,
      aspectRatio: 'free', longEdgePx: 2500, referenceZoom: 12,
    }
    Object.assign(window.api, { openMapArea: vi.fn().mockResolvedValue(area) })
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Open Map Area' }))
    await screen.findByText('Map area opened.')
    expect(mapInstances).toHaveLength(2)
    expect(mapInstances[0].remove).toHaveBeenCalled()
    expect(mapInstances[1].initialStyle).toEqual(STYLE_B)
    act(() => mapInstances[1].load())
    expect(mapInstances[1].fitBounds).toHaveBeenCalledOnce()
    expect(useExportStore.getState()).toMatchObject({ sizePreset: 'custom', customLongEdge: 2500 })
  })
})

it('shows the Map Maker title and logo only in the sidebar header', () => {
  render(<App />)
  const sidebar = within(screen.getByRole('complementary', { name: 'Map controls' }))
  expect(sidebar.getByRole('heading', { level: 1, name: 'Map Maker' })).toBeInTheDocument()
  expect(screen.getByTestId('app-logo')).toBe(sidebar.getByTestId('app-logo'))
  expect(screen.getAllByText('Map Maker')).toHaveLength(2)
  expect(screen.getByText('Map Maker', { selector: '.window-titlebar span' })).toBeVisible()
  expect(screen.queryByText('map_maker')).not.toBeInTheDocument()
})

it('starts in dark mode and remembers the theme selected from the sidebar', () => {
  const first = render(<App />)
  const toggle = screen.getByRole('switch', { name: 'Dark mode' })
  expect(toggle).toBeChecked()
  expect(screen.getByRole('main')).toHaveAttribute('data-theme', 'dark')

  fireEvent.click(toggle)
  expect(toggle).not.toBeChecked()
  expect(screen.getByRole('main')).toHaveAttribute('data-theme', 'light')
  expect(window.api.setWindowTheme).toHaveBeenLastCalledWith('light')

  first.unmount()
  render(<App />)
  const savedToggle = screen.getByRole('switch', { name: 'Dark mode' })
  expect(savedToggle).not.toBeChecked()
  fireEvent.click(savedToggle)
  expect(screen.getByRole('main')).toHaveAttribute('data-theme', 'dark')
})

it('keeps the app name on one line and the theme switch as an icon button', () => {
  window.localStorage.setItem('map-maker-theme', 'light')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Map Maker' })).toHaveClass('whitespace-nowrap')
  const toggle = screen.getByRole('switch', { name: 'Dark mode' })
  expect(toggle).not.toHaveTextContent('Dark mode')
  expect(toggle).toHaveAttribute('title', 'Dark mode')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(toggle).toHaveAttribute('title', 'Light mode')
})

it('keeps map settings keyboard focusable when using a custom scrollbar', () => {
  render(<App />)
  const scrollArea = screen.getByRole('region', { name: 'Map settings' })
  expect(scrollArea).toContainElement(screen.getByLabelText('Basemap style'))
  expect(scrollArea).toHaveAttribute('tabindex', '0')
  expect(scrollArea).not.toContainElement(screen.getByRole('switch', { name: 'Dark mode' }))
})

it('keeps Updates in the sidebar header when the sidebar collapses', async () => {
  Object.assign(window.api, {
    updates: { getStatus: async () => ({ state: 'idle' }), onStatus: () => () => {} },
  })
  render(<App />)
  const sidebar = within(screen.getByRole('complementary', { name: 'Map controls' }))
  const updates = await sidebar.findByRole('button', { name: 'Updates' })
  expect(screen.getByRole('region', { name: 'Map settings' })).not.toContainElement(updates)
  fireEvent.click(sidebar.getByRole('button', { name: 'Collapse map controls' }))
  fireEvent.click(updates)
  expect(sidebar.getByRole('region', { name: 'App updates' })).toBeVisible()
})

it('toggles strokes independently from labels and restores the original strokes', () => {
  const style: StyleSpecification = {
    ...STYLE_A,
    layers: [{ id: 'water-fill', type: 'fill', source: 'osm', paint: {
      'fill-color': '#1191bd', 'fill-outline-color': '#770011',
    } }],
  }
  useMapStore.getState().styleLoaded(style, {})
  render(<App />)
  const strokes = screen.getByRole('checkbox', { name: 'Show strokes' })
  expect(strokes).toBeChecked()
  fireEvent.click(strokes)
  expect(strokes).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Show labels' })).toBeChecked()
  expect(mapInstances[0].setStyle.mock.lastCall?.[0].layers[0].paint).toEqual({ 'fill-color': '#1191bd' })
  fireEvent.click(strokes)
  expect(mapInstances[0].setStyle.mock.lastCall?.[0].layers[0].paint).toEqual({
    'fill-color': '#1191bd', 'fill-outline-color': '#770011',
  })
})

it('collapses the sidebar without resetting the selected category or remounting the map', () => {
  render(<App />)
  const map = mapInstances[0]
  fireEvent.click(screen.getByRole('button', { name: 'Road' }))
  expect(screen.getByRole('button', { name: 'Highway' })).toBeVisible()

  const collapse = screen.getByRole('button', { name: 'Collapse map controls' })
  fireEvent.click(collapse)
  const expand = screen.getByRole('button', { name: 'Expand map controls' })
  expect(expand).toBe(collapse)
  expect(expand).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('region', { name: 'Map settings' })).not.toBeInTheDocument()
  expect(screen.getByTestId('app-logo')).toBeVisible()
  const themeToggle = screen.getByRole('switch', { name: 'Dark mode' })
  expect(themeToggle).toBeVisible()
  fireEvent.click(themeToggle)
  expect(screen.getByRole('main')).toHaveAttribute('data-theme', 'light')
  expect(screen.getByRole('button', { name: 'Select area' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Export' })).toBeVisible()

  fireEvent.click(expand)
  expect(screen.getByRole('button', { name: 'Highway' })).toBeVisible()
  expect(useMapStore.getState().selectedCategoryId).toBe('road')
  expect(mapInstances).toEqual([map])
  expect(map.remove).not.toHaveBeenCalled()
})

describe('crop mode toggle', () => {
  afterEach(() => {
    useExportStore.setState({ cropMode: false, cropBounds: null, dialogOpen: false })
  })

  it('clears the crop and exits selection mode while keeping the active style', () => {
    useMapStore.getState().styleLoaded(STYLE_A, {})
    useExportStore.getState().setCropBounds({ west: 0, south: 0, east: 1, north: 1 }, 10)
    useExportStore.getState().setCropMode(true)
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))

    expect(useExportStore.getState()).toMatchObject({ cropBounds: null, cropZoom: null, cropMode: false })
    expect(useMapStore.getState().style).toBe(STYLE_A)
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Select area' })).toBeVisible()
    expect(screen.queryByText('Drag on the map to select the export area')).not.toBeInTheDocument()
  })

  it('pans with a left-drag only in crop mode', () => {
    useMapStore.getState().styleLoaded(STYLE_A, {})
    render(<App />)
    act(() => mapInstances[0].load())
    const { dragPan } = mapInstances[0]
    expect(dragPan.disable).toHaveBeenCalled()
    expect(dragPan.enable).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Select area' }))
    expect(dragPan.enable).toHaveBeenCalledTimes(1)
  })

  it('toggles crop mode off via the Done selecting button', () => {
    render(<App />)
    act(() => {
      useExportStore.getState().setCropMode(true)
    })
    expect(screen.getByText('Done selecting')).toBeInTheDocument()

    act(() => {
      screen.getByText('Done selecting').dispatchEvent(
        new MouseEvent('click', { bubbles: true })
      )
    })
    expect(useExportStore.getState().cropMode).toBe(false)
  })

  it('keeps the crop toolbar above the crop overlay so Done selecting stays clickable in a real browser', () => {
    // jsdom performs no hit-testing, so this pins the stacking contract the
    // overlay (z-20, inset-0) must not cover the toolbar: the toolbar must sit
    // strictly above z-20 or clicks land on the overlay and start a drag.
    render(<App />)
    const button = screen.getByText('Select area')
    const toolbar = button.closest('div')
    expect(toolbar?.className).toMatch(/\bz-30\b/)
  })
})

describe('store to map style sync', () => {
  it('keeps an imported style when the map finishes loading', () => {
    render(<App />)
    const map = mapInstances[0]
    act(() => useMapStore.getState().styleLoaded(STYLE_A, {}))
    map.getStyle.mockReturnValue(STYLE_B)

    act(() => map.load())

    expect(useMapStore.getState().style).toBe(STYLE_A)
    expect(useExportStore.getState().mapInstance).toBe(map)
  })

  it('does not call setStyle while the store style is null', () => {
    render(<App />)
    const map = mapInstances[mapInstances.length - 1]
    expect(map).toBeDefined()
    expect(map.setStyle).not.toHaveBeenCalled()
  })

  it('applies store style changes to the live map via setStyle', () => {
    render(<App />)
    const map = mapInstances[mapInstances.length - 1]

    act(() => {
      useMapStore.getState().styleLoaded(STYLE_A, {})
    })
    expect(map.setStyle).toHaveBeenCalledTimes(1)
    expect(map.setStyle).toHaveBeenCalledWith(STYLE_A)

    act(() => {
      useMapStore.getState().styleLoaded(STYLE_B, {})
    })
    expect(map.setStyle).toHaveBeenCalledTimes(2)
    expect(map.setStyle).toHaveBeenCalledWith(STYLE_B)
  })

  it('skips re-applying the identical style object to the live map', () => {
    render(<App />)
    const map = mapInstances[mapInstances.length - 1]

    act(() => {
      useMapStore.getState().styleLoaded(STYLE_A, {})
    })
    act(() => {
      useMapStore.getState().styleLoaded(STYLE_A, {})
    })

    expect(map.setStyle).toHaveBeenCalledTimes(1)
  })
})

describe('basemap selection', () => {
  it('lists the OpenFreeMap styles with Liberty selected by default', () => {
    render(<App />)
    const select = screen.getByLabelText('Basemap style') as HTMLSelectElement
    expect(select.value).toBe('https://tiles.openfreemap.org/styles/liberty')
    const labels = Array.from(select.options).map((option) => option.textContent)
    expect(labels).toEqual([
      'Liberty', 'Bright', 'Positron', 'Dark', 'Fiord', 'Esri World Imagery', 'Esri World Imagery + Labels',
    ])
  })

  it('mounts the satellite preview with the Esri style and shows its imagery credit', () => {
    render(<App />)
    fireEvent.change(screen.getByLabelText('Basemap style'), { target: { value: 'esri-satellite' } })

    const map = mapInstances.at(-1)!
    expect(map.initialStyle).toMatchObject({
      sources: { 'esri-world-imagery': { type: 'raster' } },
    })
    map.getStyle.mockReturnValue(map.initialStyle as StyleSpecification)
    act(() => map.load())
    expect(screen.getByText(/Source: Esri, Vantor/)).toBeVisible()
  })

  it('loads a fresh MapLibre instance and clears the previous style overrides', () => {
    render(<App />)
    const instancesBefore = mapInstances.length

    const select = screen.getByLabelText('Basemap style') as HTMLSelectElement
    act(() => {
      select.value = 'https://tiles.openfreemap.org/styles/bright'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(useMapStore.getState().basemapUrl).toBe('https://tiles.openfreemap.org/styles/bright')
    expect(useMapStore.getState().style).toBeNull()
    expect(useMapStore.getState().layerMap).toEqual({})
    expect(mapInstances.length).toBe(instancesBefore + 1)
    expect(mapInstances[instancesBefore - 1].remove).toHaveBeenCalled()
  })

  it('keeps the crop and camera across basemap switches, including an unfinished load', () => {
    render(<App />)
    const map = mapInstances[0]
    act(() => map.load())
    fireEvent.change(screen.getByLabelText('Level of detail'), { target: { value: '3' } })
    const camera = {
      center: { lng: 31.23, lat: 30.06 }, zoom: 23.75, bearing: 27, pitch: 0, roll: 0,
      padding: { top: 10, bottom: 10, left: 20, right: 20 },
    }
    const cropBounds = { west: 31.21, south: 30.04, east: 31.25, north: 30.08 }
    map.jumpTo(camera)
    act(() => useExportStore.getState().setCropBounds(cropBounds, camera.zoom))
    const select = screen.getByLabelText('Basemap style')

    fireEvent.change(select, { target: { value: 'esri-satellite' } })
    fireEvent.change(select, { target: { value: 'https://tiles.openfreemap.org/styles/bright' } })
    const replacement = mapInstances[2]
    act(() => replacement.load())

    expect(replacement).toMatchObject(camera)
    expect(useExportStore.getState().cropBounds).toEqual(cropBounds)
    expect(screen.getByLabelText('Level of detail')).toHaveValue('3')
  })

  it('reloads the previous basemap when it is chosen again after loading a preset', () => {
    render(<App />)
    act(() => mapInstances[0].load())
    const select = screen.getByLabelText('Basemap style') as HTMLSelectElement
    const previous = select.value

    act(() => useMapStore.getState().presetLoaded(STYLE_B))
    expect(select.value).toBe('')
    expect(screen.getByRole('option', { name: 'Preset style' })).toBeDisabled()
    const instancesBefore = mapInstances.length

    fireEvent.change(select, { target: { value: previous } })

    expect(select.value).toBe(previous)
    expect(useMapStore.getState().style).toBeNull()
    expect(mapInstances.length).toBe(instancesBefore + 1)
    expect(mapInstances.at(-1)!.initialStyle).toBe(previous)
  })
})

describe('level of detail', () => {
  it.each([
    [1, 1, 2],
    [2, 2, 4],
    [3, 2, 4],
    [4, 2, 4],
  ])('bounds preview work at +%i detail and preserves subsequent camera changes', (level, previewLevel, scale) => {
    render(<App />)
    const map = mapInstances[0]
    act(() => map.load())
    const select = screen.getByLabelText('Level of detail')
    expect(select).toHaveValue('0')
    expect(map.jumpTo).not.toHaveBeenCalled()

    fireEvent.change(select, { target: { value: String(level) } })
    expect(select).toHaveValue(String(level))
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: map.center, zoom: 12 + previewLevel })
    expect(map.container).toHaveStyle({
      width: `${scale * 100}%`,
      height: `${scale * 100}%`,
      transform: `scale(${1 / scale})`,
    })
    expect(map.setPixelRatio).toHaveBeenLastCalledWith(window.devicePixelRatio / scale)
    expect(map.minZoom).toBe(-2 + previewLevel)
    expect(map.maxZoom).toBe(22 + previewLevel)

    map.zoom = 13 + previewLevel
    fireEvent.change(select, { target: { value: '0' } })
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: map.center, zoom: 13 })
    expect(map.container).toHaveStyle({ width: '100%', height: '100%' })
    expect(map.setPixelRatio).toHaveBeenLastCalledWith(window.devicePixelRatio)
    expect(map.minZoom).toBe(-2)
    expect(map.maxZoom).toBe(22)
  })

  it('applies a detail level selected during basemap loading', () => {
    render(<App />)
    const map = mapInstances[0]
    fireEvent.change(screen.getByLabelText('Level of detail'), { target: { value: '2' } })
    expect(map.jumpTo).not.toHaveBeenCalled()

    act(() => map.load())
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: map.center, zoom: 14 })
    expect(useExportStore.getState().mapInstance?.getZoom()).toBe(14)
  })
})

it('shows the controls guide in a sidebar tab with the side panel scrollbar', () => {
  render(<App />)
  const sidebar = within(screen.getByRole('complementary', { name: 'Map controls' }))
  fireEvent.click(sidebar.getByRole('tab', { name: 'Controls' }))
  const panel = document.getElementById('controls-panel')!
  expect(panel).toBeVisible()
  expect(panel.closest('.sidebar-scroll-area')).not.toBeNull()
  expect(within(panel).getByRole('heading', { name: 'Pen (line) (L)' })).toBeTruthy()
  expect(document.getElementById('map-settings')).not.toBeVisible()
})

it('opens the sidebar when ? asks for the controls while it is collapsed', () => {
  render(<App />)
  const sidebar = within(screen.getByRole('complementary', { name: 'Map controls' }))
  fireEvent.click(sidebar.getByRole('tab', { name: 'Controls' }))
  fireEvent.click(sidebar.getByRole('button', { name: 'Collapse map controls' }))
  fireEvent.keyDown(window, { key: '?' })
  expect(document.getElementById('controls-panel')).toBeVisible()
})

describe('tool cursor hook', () => {
  it('exposes the active tool on the map wrapper', () => {
    const { container } = render(<App />)
    const wrapper = () => container.querySelector('[data-tool]')
    expect(wrapper()).toHaveAttribute('data-tool', 'select')
    act(() => useDrawingStore.getState().setTool('line'))
    expect(wrapper()).toHaveAttribute('data-tool', 'line')
    act(() => useDrawingStore.getState().setTool('select'))
  })
})
