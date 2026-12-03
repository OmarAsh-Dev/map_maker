import { useCallback, useState } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import AppLogo from './components/AppLogo'
import MapCanvas from './components/MapCanvas'
import CropOverlay from './components/CropOverlay'
import ExportDialog from './components/ExportDialog'
import PresetsBar from './components/PresetsBar'
import CategoryDetailPanel from './components/sidebar/CategoryDetailPanel'
import FeatureTree from './components/sidebar/FeatureTree'
import { MAX_DETAIL_LEVEL } from './lib/mapOptions'
import type { LayerMap } from './lib/styleMap'
import { useExportStore } from './stores/exportStore'
import { useMapStore } from './stores/mapStore'
import LabelsToggle from './components/sidebar/LabelsToggle'

const EMPTY_LAYER_MAP: LayerMap = {}
const DETAIL_LEVELS = Array.from({ length: MAX_DETAIL_LEVEL }, (_, index) => index + 1)

export const BASEMAP_STYLES: { label: string; url: string }[] = [
  { label: 'Liberty', url: 'https://tiles.openfreemap.org/styles/liberty' },
  { label: 'Bright', url: 'https://tiles.openfreemap.org/styles/bright' },
  { label: 'Positron', url: 'https://tiles.openfreemap.org/styles/positron' },
  { label: 'Dark', url: 'https://tiles.openfreemap.org/styles/dark' },
  { label: 'Fiord', url: 'https://tiles.openfreemap.org/styles/fiord' },
]

function App() {
  const [detailLevel, setDetailLevel] = useState(0)
  const selectedCategoryId = useMapStore((state) => state.selectedCategoryId)
  const basemapUrl = useMapStore((state) => state.basemapUrl)
  const cropMode = useExportStore((state) => state.cropMode)

  const handleMapReady = useCallback((map: MaplibreMap | null) => {
    useExportStore.getState().setMapInstance(map)
    const style = map?.getStyle()
    if (!style) return
    useMapStore.getState().styleLoaded(style)
  }, [])

  return (
    <main className="flex h-screen w-screen overflow-hidden bg-slate-950">
      <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-r border-gray-200 bg-white">
        <div className="flex items-center gap-2.5 border-b border-slate-800 bg-slate-900 px-3.5 py-2.5 text-white">
          <AppLogo className="h-6 w-6 shrink-0" />
          <span className="text-sm font-semibold tracking-tight">Map Maker</span>
          <span className="ml-auto rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-300">
            v1.1
          </span>
        </div>
        <div className="border-b border-gray-200 p-3">
          <label
            htmlFor="basemap-select"
            className="block text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Basemap
          </label>
          <select
            id="basemap-select"
            aria-label="Basemap style"
            value={basemapUrl}
            onChange={(event) =>
              useMapStore.getState().setBasemap(event.target.value, EMPTY_LAYER_MAP)
            }
            className="mt-1 w-full rounded border border-gray-300 px-2 py-1 text-sm"
          >
            {BASEMAP_STYLES.map((style) => (
              <option key={style.url} value={style.url}>
                {style.label}
              </option>
            ))}
          </select>
          <label
            htmlFor="detail-level"
            className="mt-3 block text-xs font-medium uppercase tracking-wide text-gray-500"
          >
            Level of detail
          </label>
          <select
            id="detail-level"
            aria-describedby="detail-level-help"
            value={detailLevel}
            onChange={(event) => setDetailLevel(Number(event.target.value))}
            className="mt-1 w-full rounded border border-gray-500 px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-sky-600"
          >
            <option value={0}>Match map zoom</option>
            {DETAIL_LEVELS.map((level) => (
              <option key={level} value={level}>+{level} {level === 1 ? 'level' : 'levels'}</option>
            ))}
          </select>
          <p id="detail-level-help" className="mt-1 text-xs text-gray-600">
            Adds detail to the preview and exports while keeping the same area.
          </p>
        </div>
        <PresetsBar />
        <LabelsToggle />
        <FeatureTree />
        {selectedCategoryId !== null && <CategoryDetailPanel />}
      </aside>
      <div className="relative min-w-0 flex-1">
        <MapCanvas
          key={basemapUrl}
          styleUrl={basemapUrl}
          detailLevel={detailLevel}
          onMapReady={handleMapReady}
        />
        <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-2.5 rounded-xl border border-slate-700/60 bg-slate-900/90 px-3.5 py-2 shadow-lg backdrop-blur-sm">
          <AppLogo className="h-8 w-8 shrink-0" />
          <h1 className="text-xl font-bold tracking-tight text-white">Map Maker</h1>
        </div>
        <div className="absolute right-4 top-4 z-30 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const state = useExportStore.getState()
              state.setCropMode(!state.cropMode)
            }}
            className={`rounded-md px-3 py-1.5 text-sm font-medium shadow ${
              cropMode
                ? 'bg-sky-600 text-white hover:bg-sky-500'
                : 'bg-white/90 text-slate-800 hover:bg-white'
            }`}
          >
            {cropMode ? 'Done selecting' : 'Select area'}
          </button>
          <button
            type="button"
            onClick={() => useExportStore.getState().setDialogOpen(true)}
            className="rounded-md bg-white/90 px-3 py-1.5 text-sm font-medium text-slate-800 shadow hover:bg-white"
          >
            Export
          </button>
        </div>
        <CropOverlay detailScale={2 ** detailLevel} />
        <ExportDialog />
      </div>
    </main>
  )
}

export default App
