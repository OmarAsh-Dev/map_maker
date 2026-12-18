import type { Map as MaplibreMap } from 'maplibre-gl'
import { create } from 'zustand'
import type {
  AeIncludeOptions,
  AeProjectMode,
  AeResult,
  AeRoadGrouping,
} from '../../../main/export/aeTypes'
import type { ExportProgress } from '../../../main/export/exportSession'
import { MAX_EXPORT_PX, adjustBoundsToRatio } from '../lib/chunkPlan'
import type { CropBounds } from '../lib/chunkPlan'
import { ASPECT_RATIO_PRESETS } from '../lib/mapSettings'
import type { AspectRatioId } from '../lib/mapSettings'

export { ASPECT_RATIO_PRESETS } from '../lib/mapSettings'
export type { AspectRatioId } from '../lib/mapSettings'

export type ExportMode = 'flat' | 'layered'
export type ExportContainer = 'psd' | 'png-folder' | 'after-effects'
export type ExportFormat = 'png' | 'psd' | 'png-folder' | 'after-effects'
export type SizePresetId = '1080p' | '4K' | '8K' | '16K' | 'custom'
export type AeDeliveryPresetId =
  | '1080p'
  | '4k-uhd'
  | 'vertical-1080'
  | 'vertical-4k'
  | 'same-as-map'
  | 'custom'

export interface SearchedPlace {
  name: string
  lng: number
  lat: number
}

export const SIZE_PRESETS: { id: Exclude<SizePresetId, 'custom'>; label: string; longEdge: number }[] = [
  { id: '1080p', label: '1080p', longEdge: 1920 },
  { id: '4K', label: '4K', longEdge: 3840 },
  { id: '8K', label: '8K', longEdge: 8192 },
  { id: '16K', label: '16K', longEdge: 16384 },
]

export const AE_DELIVERY_PRESETS: { id: AeDeliveryPresetId; label: string; width?: number; height?: number }[] = [
  { id: '1080p', label: '1920 × 1080 (1080p)', width: 1920, height: 1080 },
  { id: '4k-uhd', label: '3840 × 2160 (4K UHD)', width: 3840, height: 2160 },
  { id: 'vertical-1080', label: '1080 × 1920 (Vertical)', width: 1080, height: 1920 },
  { id: 'vertical-4k', label: '2160 × 3840 (Vertical 4K)', width: 2160, height: 3840 },
  { id: 'same-as-map', label: 'Same as map' },
  { id: 'custom', label: 'Custom' },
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

export function resolveAeDeliverySize(
  state: Pick<
    ExportState,
    'aeDeliveryPreset' | 'aeDeliveryCustomWidth' | 'aeDeliveryCustomHeight' | 'aeDeliveryTouched'
  >,
  mapW: number,
  mapH: number,
): { width: number; height: number } {
  if (!state.aeDeliveryTouched && mapH > mapW) {
    return { width: 1080, height: 1920 }
  }
  if (state.aeDeliveryPreset === 'same-as-map') {
    return { width: Math.max(1, Math.round(mapW)), height: Math.max(1, Math.round(mapH)) }
  }
  if (state.aeDeliveryPreset === 'custom') {
    return {
      width: clampLongEdge(state.aeDeliveryCustomWidth),
      height: clampLongEdge(state.aeDeliveryCustomHeight),
    }
  }
  const preset = AE_DELIVERY_PRESETS.find((p) => p.id === state.aeDeliveryPreset)
  return { width: preset?.width ?? 1920, height: preset?.height ?? 1080 }
}

export function activeExportFormat(mode: ExportMode, container: ExportContainer): ExportFormat {
  if (mode === 'flat') return 'png'
  return container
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
  lastSearchedPlace: SearchedPlace | null
  dialogOpen: boolean
  mode: ExportMode
  container: ExportContainer
  sizePreset: SizePresetId
  customLongEdge: number
  aspectRatio: AspectRatioId
  attribution: boolean
  /** Layered exports: drawings in one "Drawings" folder, or as separate layers. */
  drawingsAsFolder: boolean
  aeProjectMode: AeProjectMode
  aeRoadGrouping: AeRoadGrouping
  aeDeliveryPreset: AeDeliveryPresetId
  aeDeliveryCustomWidth: number
  aeDeliveryCustomHeight: number
  aeDeliveryTouched: boolean
  aeInclude: AeIncludeOptions
  aeResult: AeResult | null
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
  setLastSearchedPlace(place: SearchedPlace | null): void
  setDialogOpen(open: boolean): void
  setFormat(format: ExportFormat): void
  setMode(mode: ExportMode): void
  setContainer(container: ExportContainer): void
  setDrawingsAsFolder(value: boolean): void
  setAeProjectMode(mode: AeProjectMode): void
  setAeRoadGrouping(grouping: AeRoadGrouping): void
  setAeDeliveryPreset(preset: AeDeliveryPresetId): void
  setAeDeliveryCustomWidth(px: number): void
  setAeDeliveryCustomHeight(px: number): void
  setAeInclude(patch: Partial<AeIncludeOptions>): void
  setSizePreset(preset: SizePresetId): void
  setCustomLongEdge(px: number): void
  setAspectRatio(ratio: AspectRatioId): void
  setAttribution(value: boolean): void
  beginExportState(): AbortController
  setExportStage(stage: 'rendering' | 'collecting'): void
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
  lastSearchedPlace: null,
  dialogOpen: false,
  mode: 'flat',
  container: 'psd',
  sizePreset: '4K',
  customLongEdge: 3840,
  aspectRatio: 'free',
  attribution: true,
  drawingsAsFolder: true,
  aeProjectMode: 'new',
  aeRoadGrouping: 'per-street',
  aeDeliveryPreset: '1080p',
  aeDeliveryCustomWidth: 1920,
  aeDeliveryCustomHeight: 1080,
  aeDeliveryTouched: false,
  aeInclude: {
    roads: true,
    borders: false,
    rivers: false,
    rail: false,
    placeNames: true,
    locationMarkers: true,
    drawings: true,
  },
  aeResult: null,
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
    const ratio = ASPECT_RATIO_PRESETS.find((entry) => entry.id === get().aspectRatio)?.ratio ?? null
    set({
      cropBounds: ratio !== null ? adjustBoundsToRatio(bounds, ratio) : bounds,
      cropZoom: zoom ?? get().cropZoom,
      areaReferenceZoom: null,
    })
  },
  setLastSearchedPlace: (place) => set({ lastSearchedPlace: place }),
  setDialogOpen: (open) =>
    set(
      open
        ? { dialogOpen: true }
        : {
            dialogOpen: false,
            status: get().exporting ? get().status : 'idle',
            message: get().exporting ? get().message : null,
            aeResult: get().exporting ? get().aeResult : null,
          }
    ),
  setFormat: (format) => {
    if (format === 'png') {
      set({ mode: 'flat' })
      return
    }
    set({ mode: 'layered', container: format })
  },
  setMode: (mode) => set({ mode }),
  setContainer: (container) => set({ container }),
  setDrawingsAsFolder: (value) => set({ drawingsAsFolder: value }),
  setAeProjectMode: (aeProjectMode) => set({ aeProjectMode }),
  setAeRoadGrouping: (aeRoadGrouping) => set({ aeRoadGrouping }),
  setAeDeliveryPreset: (aeDeliveryPreset) => set({ aeDeliveryPreset, aeDeliveryTouched: true }),
  setAeDeliveryCustomWidth: (px) =>
    set({ aeDeliveryCustomWidth: clampLongEdge(px), aeDeliveryPreset: 'custom', aeDeliveryTouched: true }),
  setAeDeliveryCustomHeight: (px) =>
    set({ aeDeliveryCustomHeight: clampLongEdge(px), aeDeliveryPreset: 'custom', aeDeliveryTouched: true }),
  setAeInclude: (patch) => set((state) => ({ aeInclude: { ...state.aeInclude, ...patch } })),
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
      aeResult: null,
    })
    return controller
  },
  setExportStage: (stage) => set({ status: stage }),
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
      set({
        status: 'done',
        outputPath: progress.path,
        aeResult: progress.aeResult ?? null,
        exporting: false,
      })
      return
    }
    set({ status: 'error', message: progress.message, exporting: false })
  },
  endExport: (status, message = null) => set({ exporting: false, status, message }),
}))
