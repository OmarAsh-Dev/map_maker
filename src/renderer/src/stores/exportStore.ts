import type { Map as MaplibreMap } from 'maplibre-gl'
import { create } from 'zustand'
import type { ExportProgress } from '../../../main/export/exportSession'
import { MAX_EXPORT_PX, adjustBoundsToRatio } from '../lib/chunkPlan'
import type { CropBounds } from '../lib/chunkPlan'
import { ASPECT_RATIO_PRESETS } from '../lib/mapSettings'
import type { AspectRatioId } from '../lib/mapSettings'

export { ASPECT_RATIO_PRESETS } from '../lib/mapSettings'
export type { AspectRatioId } from '../lib/mapSettings'

export type ExportMode = 'flat' | 'layered'
export type ExportContainer = 'psd' | 'png-folder'
export type SizePresetId = '1080p' | '4K' | '8K' | '16K' | 'custom'

export const SIZE_PRESETS: { id: Exclude<SizePresetId, 'custom'>; label: string; longEdge: number }[] = [
  { id: '1080p', label: '1080p', longEdge: 1920 },
  { id: '4K', label: '4K', longEdge: 3840 },
  { id: '8K', label: '8K', longEdge: 8192 },
  { id: '16K', label: '16K', longEdge: 16384 },
]

export function clampLongEdge(px: number): number {
  if (!Number.isFinite(px)) return 1
  return Math.min(Math.max(Math.round(px), 1), MAX_EXPORT_PX)
}

export function effectiveLongEdge(
  state: Pick<ExportState, 'sizePreset' | 'customLongEdge'>
): number {
  if (state.sizePreset === 'custom') return clampLongEdge(state.customLongEdge)
  return SIZE_PRESETS.find((preset) => preset.id === state.sizePreset)?.longEdge ?? 1920
}

export function effectiveCropZoom(
  state: Pick<ExportState, 'areaReferenceZoom' | 'mapInstance' | 'cropZoom'>,
  exportZoomOffset = 0,
): number | null {
  if (state.areaReferenceZoom !== null) return state.areaReferenceZoom
  const liveZoom = state.mapInstance?.getZoom() ?? state.cropZoom
  return liveZoom === null ? null : liveZoom + exportZoomOffset
}

export type ExportStatus =
  | 'idle'
  | 'rendering'
  | 'collecting'
  | 'compositing'
  | 'assembling'
  | 'building-ae'
  | 'done'
  | 'cancelled'
  | 'error'

export type ExportMainProgress = ExportProgress

export interface ExportState {
  mapInstance: MaplibreMap | null
  cropMode: boolean
  cropBounds: CropBounds | null
  cropZoom: number | null
  areaReferenceZoom: number | null
  dialogOpen: boolean
  mode: ExportMode
  container: ExportContainer
  sizePreset: SizePresetId
  customLongEdge: number
  aspectRatio: AspectRatioId
  attribution: boolean
  /** Layered exports: drawings in one "Drawings" folder, or as separate layers. */
  drawingsAsFolder: boolean
  exporting: boolean
  status: ExportStatus
  renderDone: number
  renderTotal: number
  compositeDone: number
  compositeTotal: number
  outputPath: string | null
  message: string | null
  abortController: AbortController | null
  setMapInstance(map: MaplibreMap | null): void
  setCropMode(active: boolean): void
  setCropBounds(bounds: CropBounds | null, zoom?: number): void
  setDialogOpen(open: boolean): void
  setMode(mode: ExportMode): void
  setContainer(container: ExportContainer): void
  setDrawingsAsFolder(value: boolean): void
  setSizePreset(preset: SizePresetId): void
  setCustomLongEdge(px: number): void
  setAspectRatio(ratio: AspectRatioId): void
  setAttribution(value: boolean): void
  beginExportState(): AbortController
  setRenderProgress(done: number, total: number): void
  handleMainProgress(progress: ExportMainProgress): void
  endExport(status: ExportStatus, message?: string | null): void
}

export const useExportStore = create<ExportState>()((set, get) => ({
  mapInstance: null,
  cropMode: false,
  cropBounds: null,
  cropZoom: null,
  areaReferenceZoom: null,
  dialogOpen: false,
  mode: 'flat',
  container: 'psd',
  sizePreset: '4K',
  customLongEdge: 3840,
  aspectRatio: 'free',
  attribution: true,
  drawingsAsFolder: true,
  exporting: false,
  status: 'idle',
  renderDone: 0,
  renderTotal: 0,
  compositeDone: 0,
  compositeTotal: 0,
  outputPath: null,
  message: null,
  abortController: null,
  setMapInstance: (map) => set({ mapInstance: map }),
  setCropMode: (active) => set({ cropMode: active }),
  setCropBounds: (bounds, zoom) => {
    if (!bounds) {
      set({ cropBounds: null, cropZoom: null, areaReferenceZoom: null, cropMode: false })
      return
    }
    const preset = ASPECT_RATIO_PRESETS.find((entry) => entry.id === get().aspectRatio)
    set({
      cropBounds:
        preset && preset.ratio !== null ? adjustBoundsToRatio(bounds, preset.ratio) : bounds,
      cropZoom: zoom ?? get().cropZoom,
      areaReferenceZoom: null,
    })
  },
  setDialogOpen: (open) => set({ dialogOpen: open }),
  setMode: (mode) => set({ mode }),
  setContainer: (container) => set({ container }),
  setDrawingsAsFolder: (value) => set({ drawingsAsFolder: value }),
  setSizePreset: (preset) => set({ sizePreset: preset }),
  setCustomLongEdge: (px) => set({ customLongEdge: clampLongEdge(px), sizePreset: 'custom' }),
  setAspectRatio: (ratio) => {
    const preset = ASPECT_RATIO_PRESETS.find((entry) => entry.id === ratio)
    const state = get()
    if (!preset || preset.ratio === null || !state.cropBounds) {
      set({ aspectRatio: ratio })
      return
    }
    set({
      aspectRatio: ratio,
      cropBounds: adjustBoundsToRatio(state.cropBounds, preset.ratio),
    })
  },
  setAttribution: (value) => set({ attribution: value }),
  beginExportState: () => {
    const controller = new AbortController()
    set({
      abortController: controller,
      exporting: true,
      status: 'rendering',
      renderDone: 0,
      renderTotal: 0,
      compositeDone: 0,
      compositeTotal: 0,
      outputPath: null,
      message: null,
    })
    return controller
  },
  setRenderProgress: (done, total) => set({ renderDone: done, renderTotal: total }),
  handleMainProgress: (progress) => {
    if (progress.stage === 'compositing') {
      set({ status: 'compositing', compositeDone: progress.done, compositeTotal: progress.total })
      return
    }
    if (progress.stage === 'assembling') {
      set({ status: 'assembling' })
      return
    }
    if (progress.stage === 'building-ae') {
      set({ status: 'building-ae' })
      return
    }
    if (progress.stage === 'done') {
      set({ status: 'done', outputPath: progress.path, exporting: false })
      return
    }
    set({ status: 'error', message: progress.message })
  },
  endExport: (status, message = null) => set({ exporting: false, status, message }),
}))
