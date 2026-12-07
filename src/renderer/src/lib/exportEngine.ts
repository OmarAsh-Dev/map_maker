import type { StyleSpecification } from 'maplibre-gl'
import { planChunks } from './chunkPlan'
import type { Chunk, ChunkPlan, CropBounds } from './chunkPlan'
import { exportGroups } from './maskPasses'
import type { ExportGroup, PassKind } from './maskPasses'
import { isSatelliteImageryOnly, OSM_ATTRIBUTION, satelliteExportAttribution } from './satelliteBasemaps'
import { MAX_RENDER_ZOOM, MIN_MAP_ZOOM } from './mapSettings'
import type { LayerMap } from './styleMap'
import { styleForRendering } from './styleMap'

const FLAT_GROUP = 'Flat'
const LARGE_EXPORT_EDGE_PX = 8192
const LARGE_EXPORT_MAP_WAIT_MS = 5 * 60_000

export const ATTRIBUTION_TEXT = OSM_ATTRIBUTION

export interface ExportChunkImage {
  col: number
  row: number
  png: ArrayBuffer
}

export interface ExportRenderer {
  ensureStyle(style: StyleSpecification, signal?: AbortSignal): Promise<void>
  renderChunk(
    plan: ChunkPlan,
    chunk: Chunk,
    pass: PassKind,
    layerMap: LayerMap,
    style: StyleSpecification,
    signal?: AbortSignal
  ): Promise<ExportChunkImage>
  destroy(): void
}

export interface EnginePass {
  pass: PassKind
  groupLabel: string
}

export function computePasses(
  mode: 'flat' | 'layered',
  groups: ExportGroup[]
): EnginePass[] {
  if (mode === 'flat') {
    return [{ pass: { type: 'flat' }, groupLabel: FLAT_GROUP }]
  }
  const passes: EnginePass[] = []
  for (const group of groups) {
    passes.push({ pass: { type: 'geometry', groupId: group.id }, groupLabel: group.label })
    if (!group.geometryOnly) {
      passes.push({ pass: { type: 'labels', groupId: group.id }, groupLabel: `${group.label} labels` })
    }
  }
  return passes
}

export function flattenGroupsForExport(
  groups: ExportGroup[],
  embedSatelliteCredit = false
): { id: string; label: string; embedAttribution?: boolean }[] {
  const entries: { id: string; label: string; embedAttribution?: boolean }[] = []
  for (const group of groups) {
    entries.push({ id: group.id, label: group.label, ...(embedSatelliteCredit && group.geometryOnly && { embedAttribution: true }) })
    if (!group.geometryOnly) entries.push({ id: group.id, label: `${group.label} labels` })
  }
  return entries
}

export interface RunExportOptions {
  bounds: CropBounds
  longEdgePx: number
  mode: 'flat' | 'layered'
  container: 'psd' | 'png-folder'
  style: StyleSpecification
  layerMap: LayerMap
  outPath: string
  attribution: boolean
  cropZoom?: number | null
  renderer?: ExportRenderer
  onProgress: (done: number, total: number) => void
  signal: AbortSignal
}

export function exportScaleFactor(planZoom: number, cropZoom: number | null | undefined): number {
  if (cropZoom == null || !Number.isFinite(cropZoom)) return 1
  return Math.pow(2, planZoom - cropZoom)
}

export async function runExport(opts: RunExportOptions): Promise<void> {
  const plan = planChunks(opts.bounds, opts.longEdgePx)
  const style = styleForRendering(opts.style)
  // A satellite plate has no vector styling to preserve at the preview zoom.
  const referenceZoom = isSatelliteImageryOnly(style)
    ? Math.min(MAX_RENDER_ZOOM, Math.max(MIN_MAP_ZOOM, plan.zoom))
    : opts.cropZoom
  const factor = exportScaleFactor(plan.zoom, referenceZoom)
  const groups = opts.mode === 'flat' ? [] : exportGroups(opts.layerMap, style)
  const passes = computePasses(opts.mode, groups)
  if (opts.signal.aborted) {
    throw new Error('Export cancelled')
  }

  window.api.beginExport({
    mode: opts.mode,
    container: opts.container,
    cols: plan.cols,
    rows: plan.rows,
    chunkPx: plan.chunkPx,
    actualWidth: plan.actualWidth,
    actualHeight: plan.actualHeight,
    outWidth: plan.actualWidth,
    outHeight: plan.actualHeight,
    groups: flattenGroupsForExport(groups, opts.container === 'png-folder'),
    outPath: opts.outPath,
    attribution: satelliteExportAttribution(style) ?? (opts.attribution ? ATTRIBUTION_TEXT : null),
  })

  let renderer = opts.renderer
  try {
    if (!renderer) {
      const { ChunkRenderer } = await import('./chunkRenderer')
      const longEdge = Math.max(plan.actualWidth, plan.actualHeight)
      renderer = new ChunkRenderer({
        chunkPx: plan.chunkPx,
        pixelRatio: factor,
        mapWaitTimeoutMs: longEdge >= LARGE_EXPORT_EDGE_PX ? LARGE_EXPORT_MAP_WAIT_MS : undefined,
      })
    }
    const total = passes.length * plan.chunks.length
    let done = 0
    opts.onProgress(0, total)
    if (total > 0) {
      await renderer.ensureStyle(style, opts.signal)
    }
    for (const { pass, groupLabel } of passes) {
      for (const chunk of plan.chunks) {
        if (opts.signal.aborted) {
          throw new Error('Export cancelled')
        }
        const image = await renderer.renderChunk(
          plan,
          chunk,
          pass,
          opts.layerMap,
          style,
          opts.signal
        )
        window.api.sendChunk(groupLabel, image.col, image.row, image.png)
        done += 1
        opts.onProgress(done, total)
      }
    }
    await window.api.finishExport()
  } catch (err) {
    if (!opts.signal.aborted) {
      window.api.cancelExport()
    }
    throw err
  } finally {
    if (renderer) {
      renderer.destroy()
    }
  }
}
