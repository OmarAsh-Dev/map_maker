import { useCallback, useEffect, useState } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import type { MapArea } from '../../main/mapArea'
import AppLogo from './components/AppLogo'
import MapAreaControls from './components/MapAreaControls'
import MapCanvas from './components/MapCanvas'
import CropOverlay from './components/CropOverlay'
import DrawingLayers from './components/drawing/DrawingLayers'
import DrawingInteraction from './components/drawing/DrawingInteraction'
import DrawingHandles from './components/drawing/DrawingHandles'
import StyleBar from './components/drawing/StyleBar'
import DrawingToolbar from './components/drawing/DrawingToolbar'
import DrawingsPanel from './components/drawing/DrawingsPanel'
import ControlsGuide from './components/drawing/ControlsGuide'
import SidebarTabs from './components/sidebar/SidebarTabs'
import { useDrawingStore } from './stores/drawingStore'
import PlaceSearch from './components/PlaceSearch'
import ExportDialog from './components/ExportDialog'
import PresetsBar from './components/PresetsBar'
import CategoryDetailPanel from './components/sidebar/CategoryDetailPanel'
import FeatureTree from './components/sidebar/FeatureTree'
import SidebarScrollArea from './components/sidebar/SidebarScrollArea'
import UpdateControl from './components/UpdateControl'
import type { CropBounds } from './lib/chunkPlan'
import { buildLayerMapFromStyle } from './lib/layerMapBuilder'
import { BASEMAP_STYLES, MAX_DETAIL_LEVEL, MAX_PREVIEW_DETAIL_LEVEL } from './lib/mapSettings'
import type { LayerMap } from './lib/styleMap'
import { SIZE_PRESETS, useExportStore } from './stores/exportStore'
import { useMapStore } from './stores/mapStore'
import StyleVisibilityToggle from './components/sidebar/StyleVisibilityToggle'

const EMPTY_LAYER_MAP: LayerMap = {}
const DETAIL_LEVELS = Array.from({ length: MAX_DETAIL_LEVEL }, (_, index) => index + 1)
const THEME_STORAGE_KEY = 'map-maker-theme'
const MAP_SETTINGS_ID = 'map-settings'
const DRAWINGS_PANEL_ID = 'drawings-panel'
const CONTROLS_PANEL_ID = 'controls-panel'
type Theme = 'light' | 'dark'

function readTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function App() {
  const [theme, setTheme] = useState(readTheme)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [detailLevel, setDetailLevel] = useState(0)
  const previewDetailLevel = Math.min(detailLevel, MAX_PREVIEW_DETAIL_LEVEL)
  const exportZoomOffset = detailLevel - previewDetailLevel
  const [areaToFrame, setAreaToFrame] = useState<CropBounds | null>(null)
  const [mapAreaRevision, setMapAreaRevision] = useState(0)
  const selectedCategoryId = useMapStore((state) => state.selectedCategoryId)
  const basemapUrl = useMapStore((state) => state.basemapUrl)
  const basemapRevision = useMapStore((state) => state.basemapRevision)
  const presetActive = useMapStore((state) => state.presetActive)
  const cropMode = useExportStore((state) => state.cropMode)
  const sidebarTab = useDrawingStore((state) => state.sidebarTab)
  const tool = useDrawingStore((state) => state.tool)
  const cropBounds = useExportStore((state) => state.cropBounds)
  const mapInstance = useExportStore((state) => state.mapInstance)
  const sidebarAction = sidebarCollapsed ? 'Expand map controls' : 'Collapse map controls'
  const usesWindowTitleBar = window.api?.usesWindowTitleBar

  // Asking for the controls (the ? key or button) opens a collapsed sidebar to show them.
  useEffect(
    () =>
      useDrawingStore.subscribe((state, previous) => {
        if (state.controlsRequests !== previous.controlsRequests) setSidebarCollapsed(false)
      }),
    [],
  )

  useEffect(() => {
    if (usesWindowTitleBar) window.api.setWindowTheme(theme)
  }, [theme, usesWindowTitleBar])

  useEffect(() => {
    if (!mapInstance || !areaToFrame) return
    const { west, south, east, north } = areaToFrame
    mapInstance.fitBounds([[west, south], [east, north]], { bearing: 0, duration: 0, padding: 24 * 2 ** previewDetailLevel })
    setAreaToFrame(null)
  }, [mapInstance, areaToFrame, previewDetailLevel])

  function changeDetailLevel(level: number) {
    const { areaReferenceZoom } = useExportStore.getState()
    if (areaReferenceZoom !== null) {
      useExportStore.setState({ areaReferenceZoom: areaReferenceZoom + level - detailLevel })
    }
    setDetailLevel(level)
  }

  function openMapArea(area: MapArea) {
    const map = useMapStore.getState()
    const layerMap = buildLayerMapFromStyle(area.style)
    const sizePreset = SIZE_PRESETS.find(({ longEdge }) => longEdge === area.longEdgePx)?.id ?? 'custom'
    useExportStore.setState({
      mapInstance: null,
      cropMode: false,
      cropBounds: area.bounds,
      cropZoom: area.referenceZoom,
      areaReferenceZoom: area.referenceZoom,
      aspectRatio: area.aspectRatio,
      sizePreset,
      customLongEdge: area.longEdgePx,
    })
    map.styleLoaded(area.style, layerMap, area.basemapUrl)
    setDetailLevel(area.detailLevel)
    useDrawingStore.getState().replaceAll(area.drawings ?? [])
    setAreaToFrame(area.bounds)
    // Start with the saved style even if the previous basemap was still loading.
    setMapAreaRevision((revision) => revision + 1)
  }

  function toggleTheme() {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    } catch {
      // The current window can still use the theme when storage is unavailable.
    }
  }

  const handleMapReady = useCallback((map: MaplibreMap | null) => {
    useExportStore.getState().setMapInstance(map)
    const { style: activeStyle, styleLoaded } = useMapStore.getState()
    if (activeStyle) return
    const style = map?.getStyle()
    if (style) styleLoaded(style)
  }, [])

  return (
    <main data-theme={theme} className="map-maker grid h-screen w-screen grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-slate-950">
      {usesWindowTitleBar && (
        <div className="window-titlebar col-span-2 border-b border-ui-line bg-ui-field text-xs text-ui-ink">
          <span>Map Maker</span>
        </div>
      )}
      <aside
        aria-label="Map controls"
        className={`row-start-2 flex min-h-0 flex-col border-r border-ui-line bg-ui-surface ${sidebarCollapsed ? 'w-12' : 'w-80'}`}
      >
        <div className={`flex shrink-0 items-center gap-2 border-b border-ui-line bg-ui-field text-ui-ink ${
          sidebarCollapsed ? 'flex-col py-2.5' : 'h-12 px-3'
        }`}>
          <AppLogo className="h-6 w-6 shrink-0" />
          <h1 className={sidebarCollapsed ? 'sr-only' : 'whitespace-nowrap text-sm font-semibold tracking-tight'}>Map Maker</h1>
          <button
            type="button"
            aria-controls={MAP_SETTINGS_ID}
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarAction}
            title={sidebarAction}
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            className={`grid size-8 shrink-0 place-items-center rounded-md text-ui-ink hover:bg-ui-hover ${
              sidebarCollapsed ? '' : 'order-last'
            }`}
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4.5" width="18" height="15" rx="2" />
              <path d="M9 5v14" />
              <path d={sidebarCollapsed ? 'm13 9 3 3-3 3' : 'm16 9-3 3 3 3'} />
            </svg>
          </button>
          <button
            type="button"
            role="switch"
            aria-label="Dark mode"
            aria-checked={theme === 'dark'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            onClick={toggleTheme}
            className={`grid size-8 shrink-0 place-items-center rounded-md text-ui-ink hover:bg-ui-hover ${
              sidebarCollapsed ? 'aria-checked:bg-sky-500/20 aria-checked:text-sky-200' : 'ml-auto'
            }`}
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {theme === 'dark' ? (
                <>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
                </>
              ) : (
                <path d="M20.5 14a8.5 8.5 0 0 1-10.5-10.5A8.5 8.5 0 1 0 20.5 14Z" />
              )}
            </svg>
          </button>
          <UpdateControl sidebarCollapsed={sidebarCollapsed} />
        </div>
        {!sidebarCollapsed && <SidebarTabs />}
        <SidebarScrollArea id={MAP_SETTINGS_ID} hidden={sidebarCollapsed || sidebarTab !== 'style'}>
          <div className="border-b border-ui-line p-3">
            <label
              htmlFor="basemap-select"
              className="block text-xs font-medium uppercase tracking-wide text-ui-muted"
            >
              Basemap
            </label>
            <select
              id="basemap-select"
              aria-label="Basemap style"
              value={presetActive ? '' : basemapUrl}
              onChange={(event) =>
                useMapStore.getState().setBasemap(event.target.value, EMPTY_LAYER_MAP)
              }
              className="mt-1 w-full rounded border border-ui-edge bg-ui-field px-2 py-1 text-sm"
            >
              {presetActive && <option value="" disabled>Preset style</option>}
              {BASEMAP_STYLES.map((style) => (
                <option key={style.url} value={style.url}>
                  {style.label}
                </option>
              ))}
            </select>
            <label
              htmlFor="detail-level"
              className="mt-3 block text-xs font-medium uppercase tracking-wide text-ui-muted"
            >
              Level of detail
            </label>
            <select
              id="detail-level"
              aria-describedby="detail-level-help"
              value={detailLevel}
              onChange={(event) => changeDetailLevel(Number(event.target.value))}
              className="mt-1 w-full rounded border border-ui-edge bg-ui-field px-2 py-1 text-sm"
            >
              <option value={0}>Match map zoom</option>
              {DETAIL_LEVELS.map((level) => (
                <option key={level} value={level}>+{level} {level === 1 ? 'level' : 'levels'}</option>
              ))}
            </select>
            <p id="detail-level-help" className="mt-1 text-xs text-ui-muted">
              The preview shows up to +{MAX_PREVIEW_DETAIL_LEVEL} levels. Exports use the selected level.
            </p>
          </div>
          <MapAreaControls detailLevel={detailLevel} exportZoomOffset={exportZoomOffset} onOpen={openMapArea} />
          <PresetsBar />
          <StyleVisibilityToggle feature="Labels" />
          <StyleVisibilityToggle feature="Strokes" />
          <FeatureTree />
          {selectedCategoryId !== null && <CategoryDetailPanel />}
        </SidebarScrollArea>
        <SidebarScrollArea id={DRAWINGS_PANEL_ID} hidden={sidebarCollapsed || sidebarTab !== 'draw'}>
          <DrawingsPanel />
        </SidebarScrollArea>
        <SidebarScrollArea id={CONTROLS_PANEL_ID} hidden={sidebarCollapsed || sidebarTab !== 'controls'}>
          <ControlsGuide />
        </SidebarScrollArea>
      </aside>
      <div className="relative row-start-2 min-w-0" data-tool={tool}>
        <MapCanvas
          key={mapAreaRevision}
          styleUrl={basemapUrl}
          styleRevision={basemapRevision}
          detailLevel={previewDetailLevel}
          onMapReady={handleMapReady}
        />
        <DrawingLayers sizeScale={2 ** previewDetailLevel} />
        <PlaceSearch />
        <div className="absolute right-4 top-4 z-30 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const state = useExportStore.getState()
              state.setCropMode(!state.cropMode)
            }}
            className={`rounded-md px-3 py-1.5 text-sm font-medium shadow ${
              cropMode
                ? 'bg-ui-primary text-white hover:bg-ui-primary-hover'
                : 'bg-ui-surface text-ui-ink hover:bg-ui-hover'
            }`}
          >
            {cropMode ? 'Done selecting' : 'Select area'}
          </button>
          {cropBounds && (
            <button
              type="button"
              onClick={() => useExportStore.getState().setCropBounds(null)}
              className="rounded-md bg-ui-surface px-3 py-1.5 text-sm font-medium text-ui-ink shadow hover:bg-ui-hover"
            >
              Clear selection
            </button>
          )}
          <button
            type="button"
            onClick={() => useExportStore.getState().setDialogOpen(true)}
            className="rounded-md bg-ui-surface px-3 py-1.5 text-sm font-medium text-ui-ink shadow hover:bg-ui-hover"
          >
            Export
          </button>
        </div>
        <DrawingInteraction detailScale={2 ** previewDetailLevel} />
        <DrawingHandles detailScale={2 ** previewDetailLevel} />
        <StyleBar detailScale={2 ** previewDetailLevel} />
        <DrawingToolbar />
        <CropOverlay detailScale={2 ** previewDetailLevel} />
        <ExportDialog exportZoomOffset={exportZoomOffset} previewDetailLevel={previewDetailLevel} />
      </div>
    </main>
  )
}

export default App
