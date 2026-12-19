import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { AeInfo, AeResult } from '../../../main/export/aeTypes'
import { MAX_EXPORT_PX, planChunks } from '../lib/chunkPlan'
import { runExport } from '../lib/exportEngine'
import { buildLayerMapFromStyle } from '../lib/layerMapBuilder'
import { createSatelliteOnlyStyle, isSatelliteImageryVisible, satelliteWillUpscale } from '../lib/satelliteBasemaps'
import {
  AE_DELIVERY_PRESETS,
  ASPECT_RATIO_PRESETS,
  SIZE_PRESETS,
  activeExportFormat,
  effectiveCropZoom,
  effectiveLongEdge,
  resolveAeDeliverySize,
  useExportStore,
} from '../stores/exportStore'
import type { AeDeliveryPresetId, ExportFormat } from '../stores/exportStore'
import { useMapStore } from '../stores/mapStore'
import { useDrawingStore } from '../stores/drawingStore'

function progressPercent(
  status: string,
  renderDone: number,
  renderTotal: number,
  compositeDone: number,
  compositeTotal: number
): number | null {
  if (status === 'done') return 100
  if (status === 'rendering' && renderTotal > 0) {
    return Math.round((renderDone / renderTotal) * 100)
  }
  if (status === 'compositing' && compositeTotal > 0) {
    return Math.round((compositeDone / compositeTotal) * 100)
  }
  return null
}

function formatAeOutcome(aeResult: AeResult, projectMode: 'new' | 'add'): string {
  const folder = aeResult.folderPath
  if (aeResult.status === 'ok') {
    if (projectMode === 'add') {
      return `Added to your open After Effects project. Save it in AE to keep it. Keep "${folder}" together so linked footage stays intact.`
    }
    const aepName = aeResult.aepPath?.split(/[\\/]/).pop() ?? 'project.aep'
    return `Opened in After Effects. Saved ${aepName}. Keep "${folder}" together so linked footage stays intact.`
  }
  if (aeResult.status === 'cancelled') {
    return `Cancelled. Export files saved in ${folder}.`
  }
  if (aeResult.status === 'timeout') {
    return `After Effects did not reply within 3 minutes — the project may still be building in AE. Check that Edit → Preferences → Scripting & Expressions → "Allow Scripts to Write Files and Access Network" is enabled in AE. Folder: ${folder}.`
  }
  const reason = aeResult.status === 'error' && aeResult.message ? ` (${aeResult.message})` : ''
  return `Saved AE folder to ${folder}${reason}. Run build.jsx from After Effects (File → Scripts → Run Script File).`
}

function statusText(
  status: string,
  isAe: boolean,
  renderDone: number,
  renderTotal: number,
  compositeDone: number,
  compositeTotal: number,
  outputPath: string | null,
  message: string | null,
  aeResult: AeResult | null,
  aeProjectMode: 'new' | 'add',
): string | null {
  switch (status) {
    case 'rendering':
      return isAe
        ? `Rendering pictures ${renderDone}/${renderTotal}`
        : `Rendering chunks ${renderDone}/${renderTotal}`
    case 'collecting':
      return 'Collecting roads and place names…'
    case 'compositing':
      return `Compositing layers ${compositeDone}/${compositeTotal}`
    case 'assembling':
      return 'Assembling output…'
    case 'building-ae':
      return 'Building in After Effects…'
    case 'done':
      if (aeResult) return formatAeOutcome(aeResult, aeProjectMode)
      return `Saved to ${outputPath ?? 'file'}`
    case 'cancelled':
      return 'Export cancelled'
    case 'error':
      return `Export failed: ${message ?? 'unknown error'}`
    default:
      return null
  }
}

interface ExportDialogProps {
  exportZoomOffset?: number
  /** The preview's detail level: drawings are drawn 2 ** level times larger in the style. */
  previewDetailLevel?: number
}

const FORMAT_OPTIONS: { id: ExportFormat; label: string }[] = [
  { id: 'png', label: 'PNG' },
  { id: 'psd', label: 'PSD' },
  { id: 'png-folder', label: 'PNG folder' },
  { id: 'after-effects', label: 'After Effects' },
]

export default function ExportDialog({ exportZoomOffset = 0, previewDetailLevel = 0 }: ExportDialogProps) {
  const dialogOpen = useExportStore((state) => state.dialogOpen)
  const mode = useExportStore((state) => state.mode)
  const container = useExportStore((state) => state.container)
  const drawingsAsFolder = useExportStore((state) => state.drawingsAsFolder)
  const hasVisibleDrawings = useDrawingStore((state) => state.drawings.some((drawing) => !drawing.hidden))
  const sizePreset = useExportStore((state) => state.sizePreset)
  const customLongEdge = useExportStore((state) => state.customLongEdge)
  const aspectRatio = useExportStore((state) => state.aspectRatio)
  const attribution = useExportStore((state) => state.attribution)
  const cropBounds = useExportStore((state) => state.cropBounds)
  const aeProjectMode = useExportStore((state) => state.aeProjectMode)
  const aeRoadGrouping = useExportStore((state) => state.aeRoadGrouping)
  const aeDeliveryPreset = useExportStore((state) => state.aeDeliveryPreset)
  const aeDeliveryCustomWidth = useExportStore((state) => state.aeDeliveryCustomWidth)
  const aeDeliveryCustomHeight = useExportStore((state) => state.aeDeliveryCustomHeight)
  const aeDeliveryTouched = useExportStore((state) => state.aeDeliveryTouched)
  const aeInclude = useExportStore((state) => state.aeInclude)
  const aeResult = useExportStore((state) => state.aeResult)
  const exporting = useExportStore((state) => state.exporting)
  const status = useExportStore((state) => state.status)
  const renderDone = useExportStore((state) => state.renderDone)
  const renderTotal = useExportStore((state) => state.renderTotal)
  const compositeDone = useExportStore((state) => state.compositeDone)
  const compositeTotal = useExportStore((state) => state.compositeTotal)
  const outputPath = useExportStore((state) => state.outputPath)
  const message = useExportStore((state) => state.message)
  const style = useMapStore((state) => state.style)
  const layerMap = useMapStore((state) => state.layerMap)
  const [warnAttribution, setWarnAttribution] = useState(false)
  const [satelliteOnly, setSatelliteOnly] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])
  const [aeInfo, setAeInfo] = useState<AeInfo | null>(null)

  const format = activeExportFormat(mode, container)
  const isAe = format === 'after-effects'

  useEffect(() => {
    if (typeof window.api === 'undefined') return
    return window.api.onExportProgress((progress) => {
      useExportStore.getState().handleMainProgress(progress)
    })
  }, [])

  useEffect(() => {
    if (!dialogOpen || !isAe || typeof window.api?.detectAfterEffects !== 'function') return
    let alive = true
    void window.api.detectAfterEffects().then((info) => {
      if (alive) setAeInfo(info)
    })
    return () => { alive = false }
  }, [dialogOpen, isAe])

  if (!dialogOpen) return null

  const longEdge = effectiveLongEdge({ sizePreset, customLongEdge })
  const dims = cropBounds ? planChunks(cropBounds, longEdge) : null
  const exportStyle = satelliteOnly ? createSatelliteOnlyStyle(style) : style
  const includeRequiredAttribution = isSatelliteImageryVisible(exportStyle)
  const percent = progressPercent(status, renderDone, renderTotal, compositeDone, compositeTotal)
  const line = statusText(
    status,
    isAe,
    renderDone,
    renderTotal,
    compositeDone,
    compositeTotal,
    outputPath,
    message,
    aeResult,
    aeProjectMode,
  )
  const indeterminate = status === 'assembling' || status === 'collecting' || status === 'building-ae'
  const effectiveDeliveryPreset: AeDeliveryPresetId =
    !aeDeliveryTouched && dims && dims.actualHeight > dims.actualWidth ? 'vertical-1080' : aeDeliveryPreset
  const vectorControlsDisabled = exporting || satelliteOnly

  const handleCustomChange = (event: ChangeEvent<HTMLInputElement>) => {
    const parsed = Number.parseInt(event.target.value, 10)
    if (Number.isNaN(parsed)) return
    useExportStore.getState().setCustomLongEdge(parsed)
  }

  const handleAttributionChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.checked) {
      useExportStore.getState().setAttribution(true)
      return
    }
    setWarnAttribution(true)
  }

  const handleCancel = () => {
    const state = useExportStore.getState()
    state.abortController?.abort()
    if (typeof window.api !== 'undefined') {
      window.api.cancelExport()
    }
  }

  const handleExport = async () => {
    const state = useExportStore.getState()
    if (!state.cropBounds || !exportStyle || state.exporting || typeof window.api === 'undefined') {
      return
    }
    const fmt = activeExportFormat(state.mode, state.container)
    const kind = fmt
    const defaultName = fmt === 'png'
      ? 'map.png'
      : fmt === 'psd'
        ? 'map.psd'
        : fmt === 'after-effects'
          ? 'map'
          : 'map-layers'
    const outPath = await window.api.selectExportPath(defaultName, kind)
    if (!outPath) return
    setWarnings([])
    const controller = state.beginExportState()
    const planDims = planChunks(state.cropBounds, longEdge)
    const delivery = resolveAeDeliverySize(state, planDims.actualWidth, planDims.actualHeight)
    try {
      await runExport({
        bounds: state.cropBounds,
        longEdgePx: longEdge,
        mode: state.mode,
        container: state.container,
        style: exportStyle,
        layerMap: satelliteOnly ? buildLayerMapFromStyle(exportStyle) : layerMap,
        outPath,
        attribution: state.attribution,
        cropZoom: effectiveCropZoom(state, exportZoomOffset),
        drawings: useDrawingStore.getState().drawings,
        drawingsAsFolder: state.drawingsAsFolder,
        sizeScale: 2 ** previewDetailLevel,
        ...(fmt === 'after-effects' && {
          ae: {
            projectMode: state.aeProjectMode,
            roadGrouping: state.aeRoadGrouping,
            deliveryWidth: delivery.width,
            deliveryHeight: delivery.height,
            include: state.aeInclude,
            originPlace: state.lastSearchedPlace,
            confirmLargeBuild: (message) => {
              if (!window.confirm(message)) handleCancel()
            },
            onStage: (stage) => useExportStore.getState().setExportStage(stage),
          },
        }),
        onProgress: (done, total) => useExportStore.getState().setRenderProgress(done, total),
        onWarning: (warning) => setWarnings((prev) => [...prev, warning]),
        signal: controller.signal,
      })
      const after = useExportStore.getState()
      after.endExport('done')
    } catch (err) {
      const after = useExportStore.getState()
      if (controller.signal.aborted) {
        after.endExport('cancelled', 'Export cancelled')
      } else if (after.status !== 'error') {
        after.endExport('error', err instanceof Error ? err.message : String(err))
      }
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Export map"
      className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/50"
    >
      <div className="relative max-h-full w-[28rem] max-w-full overflow-y-auto rounded-lg bg-ui-surface p-5 shadow-xl">
        <h2 className="text-base font-semibold text-ui-ink">Export map</h2>

        <fieldset className="mt-4" aria-label="Export format">
          <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">Format</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {FORMAT_OPTIONS.map((opt) => (
              <label key={opt.id} className="flex items-center gap-1.5 text-sm text-ui-ink">
                <input
                  type="radio"
                  name="export-format"
                  checked={format === opt.id}
                  disabled={exporting}
                  onChange={() => useExportStore.getState().setFormat(opt.id)}
                />
                {opt.label}
              </label>
            ))}
          </div>
          {isAe && aeInfo && (
            <p className="mt-1 text-xs text-ui-muted">
              {aeInfo.found
                ? `After Effects ${aeInfo.version ?? ''} found ✓`.replace(/\s+/g, ' ')
                : 'After Effects not found'}
            </p>
          )}
        </fieldset>

        {isAe && (
          <>
            <fieldset className="mt-3" aria-label="After Effects project">
              <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">Project</legend>
              <div className="mt-1 flex gap-4">
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="radio"
                    name="ae-project-mode"
                    checked={aeProjectMode === 'new'}
                    disabled={exporting}
                    onChange={() => useExportStore.getState().setAeProjectMode('new')}
                  />
                  New project
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="radio"
                    name="ae-project-mode"
                    checked={aeProjectMode === 'add'}
                    disabled={exporting}
                    onChange={() => useExportStore.getState().setAeProjectMode('add')}
                  />
                  Add to open project
                </label>
              </div>
            </fieldset>

            <fieldset className="mt-3" aria-label="Road grouping">
              <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">Roads</legend>
              <div className="mt-1 flex flex-col gap-1">
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="radio"
                    name="ae-road-grouping"
                    checked={aeRoadGrouping === 'per-street'}
                    disabled={vectorControlsDisabled || !aeInclude.roads}
                    onChange={() => useExportStore.getState().setAeRoadGrouping('per-street')}
                  />
                  One layer per street
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="radio"
                    name="ae-road-grouping"
                    checked={aeRoadGrouping === 'per-type'}
                    disabled={vectorControlsDisabled || !aeInclude.roads}
                    onChange={() => useExportStore.getState().setAeRoadGrouping('per-type')}
                  />
                  One layer per road type
                </label>
              </div>
            </fieldset>

            <fieldset className="mt-3" aria-label="Delivery size">
              <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">Delivery</legend>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <select
                  aria-label="Delivery preset"
                  value={effectiveDeliveryPreset}
                  disabled={exporting}
                  onChange={(e) =>
                    useExportStore.getState().setAeDeliveryPreset(e.target.value as AeDeliveryPresetId)
                  }
                  className="rounded border border-ui-edge bg-ui-field px-2 py-1 text-sm text-ui-ink"
                >
                  {AE_DELIVERY_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
                {effectiveDeliveryPreset === 'custom' && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      aria-label="Delivery width"
                      min={1}
                      max={MAX_EXPORT_PX}
                      value={aeDeliveryCustomWidth}
                      disabled={exporting}
                      onChange={(e) => {
                        const v = Number.parseInt(e.target.value, 10)
                        if (!Number.isNaN(v)) useExportStore.getState().setAeDeliveryCustomWidth(v)
                      }}
                      className="w-20 rounded border border-ui-edge bg-ui-field px-2 py-1 text-sm"
                    />
                    <span className="text-xs text-ui-muted">×</span>
                    <input
                      type="number"
                      aria-label="Delivery height"
                      min={1}
                      max={MAX_EXPORT_PX}
                      value={aeDeliveryCustomHeight}
                      disabled={exporting}
                      onChange={(e) => {
                        const v = Number.parseInt(e.target.value, 10)
                        if (!Number.isNaN(v)) useExportStore.getState().setAeDeliveryCustomHeight(v)
                      }}
                      className="w-20 rounded border border-ui-edge bg-ui-field px-2 py-1 text-sm"
                    />
                  </div>
                )}
              </div>
            </fieldset>

            <fieldset className="mt-3" aria-label="Include in After Effects">
              <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">Include</legend>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="checkbox"
                    checked={aeInclude.roads}
                    disabled={vectorControlsDisabled}
                    onChange={(e) => useExportStore.getState().setAeInclude({ roads: e.target.checked })}
                  />
                  Roads
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="checkbox"
                    checked={aeInclude.borders}
                    disabled={vectorControlsDisabled}
                    onChange={(e) => useExportStore.getState().setAeInclude({ borders: e.target.checked })}
                  />
                  Borders
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="checkbox"
                    checked={aeInclude.rivers}
                    disabled={vectorControlsDisabled}
                    onChange={(e) => useExportStore.getState().setAeInclude({ rivers: e.target.checked })}
                  />
                  Rivers
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="checkbox"
                    checked={aeInclude.rail}
                    disabled={vectorControlsDisabled}
                    onChange={(e) => useExportStore.getState().setAeInclude({ rail: e.target.checked })}
                  />
                  Rail
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="checkbox"
                    checked={aeInclude.placeNames}
                    disabled={vectorControlsDisabled}
                    onChange={(e) => useExportStore.getState().setAeInclude({ placeNames: e.target.checked })}
                  />
                  Place names as text
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="checkbox"
                    checked={aeInclude.drawings}
                    disabled={exporting}
                    onChange={(e) => useExportStore.getState().setAeInclude({ drawings: e.target.checked })}
                  />
                  Drawings
                </label>
                <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                  <input
                    type="checkbox"
                    checked={aeInclude.locationMarkers}
                    disabled={exporting}
                    onChange={(e) => useExportStore.getState().setAeInclude({ locationMarkers: e.target.checked })}
                  />
                  Location markers
                </label>
              </div>
            </fieldset>
          </>
        )}

        {mode === 'layered' && !isAe && hasVisibleDrawings && (
          <fieldset className="mt-3" aria-label="Drawings">
            <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">Drawings</legend>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                <input
                  type="radio"
                  name="export-drawings"
                  checked={drawingsAsFolder}
                  onChange={() => useExportStore.getState().setDrawingsAsFolder(true)}
                />
                In a &quot;Drawings&quot; folder
              </label>
              <label className="flex items-center gap-1.5 text-sm text-ui-ink">
                <input
                  type="radio"
                  name="export-drawings"
                  checked={!drawingsAsFolder}
                  onChange={() => useExportStore.getState().setDrawingsAsFolder(false)}
                />
                As separate layers
              </label>
            </div>
          </fieldset>
        )}

        <fieldset className="mt-3" aria-label="Output size">
          <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">Size (long edge)</legend>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
            {SIZE_PRESETS.map((preset) => (
              <label key={preset.id} className="flex items-center gap-1.5 text-sm text-ui-ink">
                <input
                  type="radio"
                  name="export-size"
                  checked={sizePreset === preset.id}
                  onChange={() => useExportStore.getState().setSizePreset(preset.id)}
                />
                {preset.label}
              </label>
            ))}
            <label className="flex items-center gap-1.5 text-sm text-ui-ink">
              <input
                type="radio"
                name="export-size"
                checked={sizePreset === 'custom'}
                onChange={() => useExportStore.getState().setSizePreset('custom')}
              />
              Custom
            </label>
            <input
              type="number"
              aria-label="Custom long edge"
              min={1}
              max={MAX_EXPORT_PX}
              value={customLongEdge}
              onChange={handleCustomChange}
              className="w-24 rounded border border-ui-edge bg-ui-field px-2 py-1 text-sm"
            />
            <span className="text-xs text-ui-muted">px, max {MAX_EXPORT_PX}</span>
          </div>
        </fieldset>

        <fieldset className="mt-3" aria-label="Aspect ratio">
          <legend className="text-xs font-medium uppercase tracking-wide text-ui-muted">
            Aspect ratio
          </legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
            {ASPECT_RATIO_PRESETS.map((preset) => (
              <label key={preset.id} className="flex items-center gap-1.5 text-sm text-ui-ink">
                <input
                  type="radio"
                  name="export-ratio"
                  checked={aspectRatio === preset.id}
                  onChange={() => useExportStore.getState().setAspectRatio(preset.id)}
                />
                {preset.label}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="mt-3 flex items-center gap-2 text-sm text-ui-ink">
          <input type="checkbox" checked={satelliteOnly} disabled={exporting} onChange={(event) => setSatelliteOnly(event.target.checked)} />
          Satellite imagery only
        </label>

        <p className="mt-3 text-xs text-ui-muted">
          {cropBounds && dims
            ? `Output ${dims.actualWidth} × ${dims.actualHeight} px.${satelliteOnly ? '' : exportZoomOffset > 0
              ? ' Uses the selected detail level for export.' : ' Preserves map styling and detail from the app preview.'}`
            : 'Select an export area on the map first. The output size derives from the crop aspect ratio.'}
        </p>
        {dims && satelliteWillUpscale(exportStyle, dims.zoom) && (
          <p className="mt-2 text-xs text-ui-muted">
            This crop exceeds the satellite imagery’s native detail. The export scales up the imagery.
          </p>
        )}

        <label className="mt-3 flex items-center gap-2 text-sm text-ui-ink">
          <input type="checkbox" checked={attribution || includeRequiredAttribution} disabled={includeRequiredAttribution} onChange={handleAttributionChange} />
          Include attribution
        </label>
        {includeRequiredAttribution && <p className="mt-1 text-xs text-ui-muted">Satellite imagery requires visible attribution.</p>}

        {(exporting || line) && (
          <div className="mt-4">
            <div
              className={`h-2 w-full overflow-hidden rounded bg-ui-line ${
                indeterminate ? 'animate-pulse' : ''
              }`}
            >
              <div
                className="h-full bg-ui-primary transition-[width]"
                style={{ width: `${percent ?? 100}%` }}
              />
            </div>
            {line && <p className="mt-1 text-xs text-ui-muted">{line}</p>}
            {warnings.length > 0 && (
              <div className="mt-2 space-y-1">
                {warnings.map((warning, index) => (
                  <p key={index} className="text-xs text-ui-muted">
                    {warning}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => useExportStore.getState().setDialogOpen(false)}
            disabled={exporting}
            className="rounded-md border border-ui-edge px-3 py-1.5 text-sm text-ui-ink hover:bg-ui-hover disabled:opacity-40"
          >
            Close
          </button>
          {exporting ? (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-md bg-ui-danger px-3 py-1.5 text-sm font-medium text-white hover:bg-ui-danger-hover disabled:opacity-40"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={!cropBounds || !exportStyle}
              className="rounded-md bg-ui-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-ui-primary-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              Export
            </button>
          )}
        </div>

        {warnAttribution && (
          <div
            role="alertdialog"
            aria-label="Attribution notice"
            className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-slate-950/60 p-4"
          >
            <div className="rounded-lg bg-ui-surface p-4 shadow-xl">
              <h3 className="text-sm font-semibold text-ui-ink">Remove attribution?</h3>
              <p className="mt-2 text-xs leading-relaxed text-ui-muted">
                OpenStreetMap data is licensed under the Open Database License (ODbL), and
                OpenFreeMap&apos;s terms likewise require visible attribution. Both require
                attribution in published media, including still images and video. Removing it may
                violate these licenses; if you proceed, compliance is your responsibility.
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setWarnAttribution(false)}
                  className="rounded-md border border-ui-edge px-3 py-1.5 text-sm text-ui-ink hover:bg-ui-hover"
                >
                  Keep attribution
                </button>
                <button
                  type="button"
                  onClick={() => {
                    useExportStore.getState().setAttribution(false)
                    setWarnAttribution(false)
                  }}
                  className="rounded-md bg-ui-danger px-3 py-1.5 text-sm font-medium text-white hover:bg-ui-danger-hover"
                >
                  Remove attribution
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
